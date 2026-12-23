/**
 * Calls from one of our server functions to another.
 * @module _shared/internal-functions
 */

import type { FunctionContext } from "./function-context.ts";

/**
 * Call one of our own functions with the service key. Used for emails and other
 * work that must not undo what is already recorded, so a failure is only logged.
 * @param context - Database and settings
 * @param name - Function name
 * @param body - JSON body
 */
export async function callFunction(
  context: FunctionContext,
  name: string,
  body: unknown,
): Promise<void> {
  try {
    const response = await fetch(
      `${context.supabaseUrl}/functions/v1/${name}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${context.serviceKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      },
    );
    if (!response.ok) console.error(`${name} answered ${response.status}`);
  } catch (error) {
    console.error(`${name} failed:`, error);
  }
}
