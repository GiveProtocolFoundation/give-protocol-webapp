import { supabase } from "@/lib/supabase";
import { acceptCurrentTerms, type TermsAcceptance } from "@/constants/terms";
import { Logger } from "@/utils/logger";

const PENDING_KEY = "gp-terms-pending";
const RECORDED_KEY = "gp-terms-recorded";

/** The parts of a signed-in user that are needed here */
interface SignedInUser {
  id: string;
  user_metadata?: Record<string, unknown>;
}

/**
 * Check a stored acceptance
 * @param value - Value from the browser or from the account
 * @returns The acceptance, or null when it is not one
 */
function parseAcceptance(value: unknown): TermsAcceptance | null {
  const { version, locale } = (value ?? {}) as Partial<
    Record<keyof TermsAcceptance, unknown>
  >;
  return typeof version === "string" && typeof locale === "string"
    ? { version, locale }
    : null;
}

/**
 * Read the acceptance kept in this tab
 * @returns The acceptance, or null
 */
function readPending(): TermsAcceptance | null {
  try {
    return parseAcceptance(
      JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? "null"),
    );
  } catch {
    return null;
  }
}

/**
 * Keep an acceptance in this tab until the person is signed in. For Google and
 * wallets, where the account cannot carry it; email sign-up sends it with the
 * account instead, because the link can be opened on another device.
 * @param locale - Language of the page
 */
export function rememberTermsAcceptance(locale?: string): void {
  try {
    sessionStorage.setItem(
      PENDING_KEY,
      JSON.stringify(acceptCurrentTerms(locale)),
    );
  } catch (error) {
    Logger.warn("Terms acceptance was not kept", { error: String(error) });
  }
}

/**
 * Store which version of the Terms a signed-in person accepted. Storing the
 * same version again changes nothing.
 * @param user - Signed-in user
 */
export async function recordTermsAcceptance(user: SignedInUser): Promise<void> {
  const acceptance =
    readPending() ?? parseAcceptance(user.user_metadata?.terms);
  if (!acceptance) return;
  const mark = `${user.id}:${acceptance.version}`;
  if (localStorage.getItem(RECORDED_KEY) !== mark) {
    const { error } = await supabase.from("terms_acceptances").upsert(
      {
        user_id: user.id,
        terms_version: acceptance.version,
        locale: acceptance.locale,
      },
      { onConflict: "user_id,terms_version", ignoreDuplicates: true },
    );
    if (error) {
      // Tried again on the next visit.
      Logger.error("Terms acceptance was not recorded", {
        error: error.message,
      });
      return;
    }
    localStorage.setItem(RECORDED_KEY, mark);
  }
  sessionStorage.removeItem(PENDING_KEY);
}
