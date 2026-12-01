/**
 * Supabase Edge Function for linking a wallet to an existing authenticated user
 * @module link-wallet
 * @description Verifies a signature over a server-issued link challenge and
 * links the wallet to the calling user's user_identities record (GP-80).
 *
 * Flow: the signed-in client requests a challenge from wallet-auth-challenge
 * with purpose "link" (the challenge is bound to that user), signs the
 * returned message verbatim, and posts { nonce, signature } here with its user
 * JWT. A signature over any other text, or a challenge issued to another
 * user, is refused.
 * @version 2 — server-issued challenges
 */

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { ethers } from 'https://esm.sh/ethers@6.9.0';
import {
  checkChallenge,
  validateVerifyRequest,
  type ChallengeRow,
} from '../_shared/wallet-auth-challenge.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

/** Build a JSON response with CORS headers */
function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(
    JSON.stringify(body),
    { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
  );
}

serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    if (req.method !== 'POST') {
      return jsonResponse({ success: false, error: 'Method not allowed' }, 405);
    }

    // Extract the auth token from the request
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return jsonResponse({ success: false, error: 'Authorization required' }, 401);
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ success: false, error: 'Invalid JSON body' }, 400);
    }

    const parsed = validateVerifyRequest(body);
    if (!parsed.ok) {
      return jsonResponse({ success: false, error: parsed.error }, 400);
    }
    const { nonce, signature } = parsed.value;

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceKey) {
      return jsonResponse({ success: false, error: 'Server configuration error' }, 503);
    }

    // Create a client with the user's auth token to get their user_id
    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: { user }, error: userError } = await userClient.auth.getUser();
    if (userError || !user) {
      return jsonResponse({ success: false, error: 'Invalid authentication' }, 401);
    }

    // Use service role client for database operations
    const serviceClient = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // Atomic single-use consume, bound to this user and to purpose "link".
    const { data: row, error: consumeError } = await serviceClient
      .from('wallet_auth_challenges')
      .update({ consumed_at: new Date().toISOString() })
      .eq('nonce', nonce)
      .eq('purpose', 'link')
      .eq('user_id', user.id)
      .is('consumed_at', null)
      .gt('expires_at', new Date().toISOString())
      .select()
      .maybeSingle();

    if (consumeError || !row) {
      return jsonResponse({
        success: false,
        error: 'Link request expired or already used. Please try again.',
      }, 401);
    }

    const challenge = row as ChallengeRow;
    const checkError = checkChallenge(
      challenge,
      signature,
      { purpose: 'link', userId: user.id },
      ethers.verifyMessage,
    );
    if (checkError) {
      return jsonResponse({ success: false, error: checkError }, 401);
    }

    const normalizedAddress = challenge.address; // stored lowercased

    // Check if this wallet is already linked to another user
    const { data: existingLink } = await serviceClient
      .from('user_identities')
      .select('user_id')
      .eq('wallet_address', normalizedAddress)
      .maybeSingle();

    if (existingLink && existingLink.user_id !== user.id) {
      return jsonResponse({
        success: false,
        error: 'This wallet is already linked to another account',
      }, 409);
    }

    // Link the wallet to the current user's identity record
    const { error: updateError } = await serviceClient
      .from('user_identities')
      .upsert({
        user_id: user.id,
        wallet_address: normalizedAddress,
        wallet_linked_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }, { onConflict: 'user_id' });

    if (updateError) {
      console.error('Failed to link wallet:', updateError);
      return jsonResponse({ success: false, error: 'Failed to link wallet' }, 500);
    }

    return jsonResponse({
      success: true,
      walletAddress: normalizedAddress,
      linkedAt: new Date().toISOString(),
    }, 200);
  } catch (error) {
    console.error('Link wallet error:', error);
    return jsonResponse({ success: false, error: 'Failed to link wallet' }, 500);
  }
});
