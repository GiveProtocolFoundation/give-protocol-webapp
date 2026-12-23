/**
 * Refunds through Helcim. Removed with the rest of Helcim after the cutover.
 * @module process-refund/helcim-refund
 */

/**
 * Process a refund via Helcim API
 * @param transactionId - Original Helcim transaction ID
 * @param amountCents - Refund amount in cents
 * @returns Helcim refund response
 */
export async function refundViaHelcim(
  transactionId: string,
  amountCents: number,
): Promise<{
  refundTransactionId: string;
  rawResponse: Record<string, unknown>;
}> {
  const apiToken = Deno.env.get("HELCIM_API_TOKEN");
  if (!apiToken) {
    throw new Error("HELCIM_API_TOKEN not configured");
  }

  const amount = (amountCents / 100).toFixed(2);

  const response = await fetch("https://api.helcim.com/v2/payments/refund", {
    method: "POST",
    headers: {
      "api-token": apiToken,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      originalTransactionId: Number(transactionId),
      amount: Number(amount),
      ipAddress: "0.0.0.0",
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error("Helcim refund API error:", response.status, errorText);
    throw new Error(
      `Helcim refund failed (${response.status}): ${errorText.slice(0, 300)}`,
    );
  }

  const data = await response.json();
  return {
    refundTransactionId: String(data.transactionId || ""),
    rawResponse: data as Record<string, unknown>,
  };
}
