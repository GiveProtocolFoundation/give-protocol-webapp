/**
 * A small in-memory stand-in for the Supabase client, for handler tests.
 * Supports only the calls the payment functions make.
 * @module _shared/testing/fake-supabase
 */

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export type Row = Record<string, unknown>;
type RpcHandler = (args: Row) => unknown;

export interface FakeDatabase {
  client: SupabaseClient;
  tables: Record<string, Row[]>;
  rpcCalls: Array<{ name: string; args: Row }>;
}

export interface FakeOptions {
  tables?: Record<string, Row[]>;
  rpc?: Record<string, RpcHandler>;
  /** Users by sign-in token */
  users?: Record<string, { id: string; email?: string }>;
}

/** Column defaults the real tables would fill in */
const DEFAULTS: Record<string, () => Row> = {
  checkout_sessions: () => ({
    state: "created",
    validated: false,
    capture_attempts: 0,
    paypal_order_id: null,
    expires_at: new Date(Date.now() + 3_600_000).toISOString(),
  }),
  checkout_handoffs: () => ({
    redeemed_at: null,
    gift_minor: null,
    currency: null,
    cover_fees: null,
    consent_version: null,
    expires_at: new Date(Date.now() + 600_000).toISOString(),
  }),
};

/** One query being built, run when awaited */
class FakeQuery {
  private readonly rows: Row[];
  private readonly table: string;
  private readonly filters: Array<(row: Row) => boolean> = [];
  private changes: Row | null = null;
  private inserted: Row | null = null;
  private maxRows = Infinity;
  private isDelete = false;

  constructor(rows: Row[], table: string) {
    this.rows = rows;
    this.table = table;
  }

  select(): this {
    return this;
  }

  insert(row: Row): this {
    this.inserted = {
      id: crypto.randomUUID(),
      ...DEFAULTS[this.table]?.(),
      ...row,
    };
    return this;
  }

  update(changes: Row): this {
    this.changes = changes;
    return this;
  }

  delete(): this {
    this.isDelete = true;
    return this;
  }

  /** Rows keep their order; no handler depends on it */
  order(): this {
    return this;
  }

  eq(column: string, value: unknown): this {
    this.filters.push((row) => row[column] === value);
    return this;
  }

  is(column: string, value: unknown): this {
    return this.eq(column, value);
  }

  /** Handlers only ask for "is not" */
  not(column: string, _operator: "is", value: unknown): this {
    this.filters.push((row) => row[column] !== value);
    return this;
  }

  gt(column: string, value: string): this {
    this.filters.push((row) => String(row[column]) > value);
    return this;
  }

  lt(column: string, value: string): this {
    this.filters.push((row) => String(row[column]) < value);
    return this;
  }

  lte(column: string, value: string): this {
    this.filters.push((row) => String(row[column]) <= value);
    return this;
  }

  in(column: string, values: unknown[]): this {
    this.filters.push((row) => values.includes(row[column]));
    return this;
  }

  limit(count: number): this {
    this.maxRows = count;
    return this;
  }

  /** Run the query against the rows */
  private run(): Row[] {
    if (this.inserted) {
      this.rows.push(this.inserted);
      return [{ ...this.inserted }];
    }
    const found = this.rows
      .filter((row) => this.filters.every((matches) => matches(row)))
      .slice(0, this.maxRows);
    if (this.isDelete) {
      for (const row of found) this.rows.splice(this.rows.indexOf(row), 1);
    }
    if (this.changes) {
      for (const row of found) Object.assign(row, this.changes);
    }
    return found.map((row) => ({ ...row }));
  }

  maybeSingle(): Promise<{ data: Row | null; error: null }> {
    return Promise.resolve({ data: this.run()[0] ?? null, error: null });
  }

  single(): Promise<{ data: Row | null; error: null }> {
    return this.maybeSingle();
  }

  then<Result>(
    onDone: (value: { data: Row[]; error: null }) => Result,
  ): Promise<Result> {
    return Promise.resolve({ data: this.run(), error: null }).then(onDone);
  }
}

/**
 * Create the fake
 * @param options - Starting rows, database functions and users
 * @returns The client and what it recorded
 */
export function createFakeDatabase(options: FakeOptions = {}): FakeDatabase {
  const tables = options.tables ?? {};
  const users = options.users ?? {};
  const rpcCalls: FakeDatabase["rpcCalls"] = [];
  const client = {
    from: (table: string) => {
      tables[table] ??= [];
      return new FakeQuery(tables[table], table);
    },
    rpc: (name: string, args: Row) => {
      rpcCalls.push({ name, args });
      try {
        const handler = options.rpc?.[name];
        const data = handler ? handler(args) : 0;
        return Promise.resolve({ data, error: null });
      } catch (error) {
        return Promise.resolve({ data: null, error });
      }
    },
    auth: {
      getUser: (token: string) =>
        Promise.resolve({ data: { user: users[token] ?? null }, error: null }),
      admin: {
        getUserById: (id: string) =>
          Promise.resolve({
            data: {
              user: Object.values(users).find((user) => user.id === id) ?? null,
            },
            error: null,
          }),
      },
    },
  };
  return { client: client as unknown as SupabaseClient, tables, rpcCalls };
}

/**
 * Build the rows of a claimed, verified charity
 * @param id - charity_profiles.id
 * @returns Its page, its account, and the database's check of that account
 */
export function verifiedCharity(id: string) {
  const accountId = `account-of-${id}`;
  return {
    page: {
      id,
      name: "Test Charity",
      status: "verified",
      claimed_by: "charity-user",
    },
    account: { id: accountId, user_id: "charity-user", type: "charity" },
    rpc: {
      is_verified_charity_profile: (args: Row): boolean =>
        args.p_profile_id === accountId,
    },
  };
}

/**
 * Build a sign-in token with the shape of a real one
 * @param role - Role claim: "authenticated" for a user, "anon" for the public key
 * @returns Unsigned token
 */
export function fakeToken(role: string): string {
  return `header.${btoa(JSON.stringify({ role }))}.signature`;
}

/**
 * Build a request as the checkout page would send it
 * @param token - Bearer token
 * @returns POST request
 */
export function fakeRequest(token = fakeToken("anon")): Request {
  return new Request("https://functions.example/", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Origin: "https://giveprotocol.io",
      "x-forwarded-for": "192.0.2.1",
    },
  });
}
