/**
 * Supabase Edge Function for initializing HelcimPay.js sessions
 * @module helcim-pay
 * @description Generates a secure checkoutToken for rendering HelcimPay.js hosted fields.
 * This token is required to initialize the client-side card input form.
 */

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { fiatMinimumError } from '../_shared/fiat-minimums.ts';
import {
  buildCorsHeaders,
  handleCorsPreflight,
  isOriginDisallowed,
} from '../_shared/cors.ts';
import {
  SlidingWindowRateLimiter,
  extractClientIp,
} from '../_shared/rate-limit.ts';
import {
  resolveNames,
  buildHelcimReceiptFields,
} from '../_shared/receipt-context.ts';

// Per-isolate abuse control for HelcimPay checkout initialization (GIV-1065):
// Default 10 initialization requests per 60s per client IP (overrideable via
// HELCIM_PAY_RATE_LIMIT_MAX / HELCIM_PAY_RATE_LIMIT_WINDOW_MS), layered on top
// of Supabase Edge gateway limits.
const RATE_LIMIT_MAX = Math.max(
  1,
  Number.parseInt(Deno.env.get('HELCIM_PAY_RATE_LIMIT_MAX') ?? '10', 10) || 10,
);
const RATE_LIMIT_WINDOW_MS = Math.max(
  1_000,
  Number.parseInt(Deno.env.get('HELCIM_PAY_RATE_LIMIT_WINDOW_MS') ?? '60000', 10) || 60_000,
);
const initRateLimiter = new SlidingWindowRateLimiter(
  RATE_LIMIT_MAX,
  RATE_LIMIT_WINDOW_MS,
);

interface InitializeRequest {
  amount: number; // Amount in dollars
  currency?: string;
  customerEmail?: string;
  donationType: 'one-time' | 'subscription';
  givingType?: 'direct' | 'cef' | 'cif';
  charityId?: string;
  causeId?: string;
  fundId?: string;
}

interface HelcimPayInitResponse {
  checkoutToken: string;
  secretToken: string;
}

/**
 * Validate the initialization request body
 * @param body - Request body to validate
 * @returns Whether the body is a valid InitializeRequest
 */
function validateRequest(body: unknown): body is InitializeRequest {
  if (typeof body !== 'object' || body === null) {
    return false;
  }

  const req = body as Record<string, unknown>;

  return (
    typeof req.amount === 'number' &&
    req.amount > 0 &&
    (req.donationType === 'one-time' || req.donationType === 'subscription')
  );
}

/** Receipt fields resolved from donation context */
interface ReceiptFields {
  comments: string;
  invoiceNumber: string;
  lineItemDescription: string;
}

/**
 * Initialize HelcimPay.js session
 * @param amount - Payment amount in dollars
 * @param currency - Currency code (default: USD)
 * @param paymentType - Payment type for Helcim
 * @param apiToken - Helcim API token
 * @param receiptFields - Optional receipt context for Helcim payload
 * @returns Checkout token and secret token
 */
async function initializeHelcimPaySession(
  amount: number,
  currency: string,
  paymentType: string,
  apiToken: string,
  receiptFields?: ReceiptFields
): Promise<HelcimPayInitResponse> {
  // Build the Helcim initialization payload
  const helcimPayload: Record<string, unknown> = {
    paymentType,
    amount,
    currency,
    // Enable Address Verification Service
    hasAvs: true,
    // Enable CVV verification
    hasCvv: true,
    // Allow card to be stored for future use (needed for subscriptions)
    allowCardStorage: paymentType === 'verify',
  };

  // Add receipt fields if available
  if (receiptFields) {
    helcimPayload.comments = receiptFields.comments;
    helcimPayload.invoice = {
      invoiceNumber: receiptFields.invoiceNumber,
      lineItems: [
        {
          description: receiptFields.lineItemDescription,
          quantity: 1,
          price: amount,
          total: amount,
        },
      ],
    };
  }

  // Helcim's HelcimPay.js initialization endpoint
  const response = await fetch('https://api.helcim.com/v2/helcim-pay/initialize', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'api-token': apiToken,
      'accept': 'application/json',
    },
    body: JSON.stringify(helcimPayload),
  });

  if (!response.ok) {
    const errorText = await response.text();

    // Parse error for more specific message
    try {
      const errorJson = JSON.parse(errorText);
      throw new Error(errorJson.message || errorJson.error || 'Failed to initialize payment form');
    } catch {
      throw new Error(`Payment system error (status ${response.status})`);
    }
  }

  const result = await response.json();

  if (!result.checkoutToken) {
    console.error('Missing checkoutToken in Helcim API response');
    throw new Error('Invalid response from payment processor');
  }

  return {
    checkoutToken: result.checkoutToken,
    secretToken: result.secretToken || '',
  };
}

serve(async (req: Request) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return handleCorsPreflight(req);
  }

  const corsHeaders = buildCorsHeaders(req);

  if (isOriginDisallowed(req)) {
    return new Response(
      JSON.stringify({ success: false, error: 'Origin not allowed' }),
      { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  try {
    // Only allow POST requests
    if (req.method !== 'POST') {
      return new Response(
        JSON.stringify({ success: false, error: 'Method not allowed' }),
        { status: 405, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Per-IP abuse control on checkout initialization
    const rateLimit = initRateLimiter.check(extractClientIp(req));
    if (!rateLimit.allowed) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Too many payment initialization requests. Please try again shortly.',
        }),
        {
          status: 429,
          headers: {
            ...corsHeaders,
            'Content-Type': 'application/json',
            'Retry-After': String(rateLimit.retryAfterSeconds),
          },
        }
      );
    }

    // Parse request body
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return new Response(
        JSON.stringify({ success: false, error: 'Invalid JSON body' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Validate request
    if (!validateRequest(body)) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Invalid request. Required: amount (number > 0), donationType ("one-time" | "subscription")'
        }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const minimumError = fiatMinimumError(body.amount, 'USD');
    if (minimumError) {
      return new Response(
        JSON.stringify({ success: false, error: minimumError }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Get Helcim API token from environment
    const apiToken = Deno.env.get('HELCIM_API_TOKEN');

    if (!apiToken) {
      console.error('HELCIM_API_TOKEN not configured');
      return new Response(
        JSON.stringify({ success: false, error: 'Payment system offline' }),
        { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Determine payment type based on donation type
    // 'purchase' for one-time, 'verify' for subscription (stores card)
    const paymentType = body.donationType === 'subscription' ? 'verify' : 'purchase';
    const currency = body.currency || 'USD';

    // Store the secretToken server-side for hash validation.
    // The helcim-validate function will look it up by checkoutToken.
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

    // Resolve human-readable names and build receipt fields
    let receiptFields: ReceiptFields | undefined;
    if (supabaseUrl && supabaseKey) {
      const supabase = createClient(supabaseUrl, supabaseKey);

      // Generate internal reference for this session
      const internalRef = crypto.randomUUID().slice(0, 8);

      const donationContext = {
        charityId: body.charityId,
        causeId: body.causeId,
        fundId: body.fundId,
        amountUsd: body.amount,
        donationType: body.donationType,
        givingType: body.givingType ?? 'direct' as const,
      };

      // Resolve names (non-blocking — returns nulls on failure)
      const names = await resolveNames(supabase, donationContext);
      receiptFields = buildHelcimReceiptFields(names, donationContext, internalRef);
    }

    // Initialize HelcimPay.js session
    const initResult = await initializeHelcimPaySession(
      body.amount,
      currency,
      paymentType,
      apiToken,
      receiptFields
    );

    if (supabaseUrl && supabaseKey) {
      const supabase = createClient(supabaseUrl, supabaseKey);
      const { error: insertError } = await supabase
        .from('checkout_sessions')
        .insert({
          checkout_token: initResult.checkoutToken,
          secret_token: initResult.secretToken,
          amount: body.amount,
          currency,
          donation_type: body.donationType,
          // Donation context columns
          charity_id: body.charityId ?? null,
          cause_id: body.causeId ?? null,
          fund_id: body.fundId ?? null,
        });

      if (insertError) {
        console.error('Failed to store checkout session:', insertError);
        // Non-fatal: validation won't work but payment can still proceed
      }
    } else {
      console.warn('SUPABASE_URL/SERVICE_ROLE_KEY not set — secretToken not persisted');
    }

    // Return only the checkoutToken — secretToken stays server-side.
    // The secretToken field is kept (empty) for API backward compatibility.
    return new Response(
      JSON.stringify({
        success: true,
        checkoutToken: initResult.checkoutToken,
        secretToken: '',
      }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  } catch (error) {
    console.error('HelcimPay initialization error:', error);

    const errorMessage = error instanceof Error ? error.message : 'Failed to initialize payment form';

    return new Response(
      JSON.stringify({
        success: false,
        error: errorMessage,
      }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
