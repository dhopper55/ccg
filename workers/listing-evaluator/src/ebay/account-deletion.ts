// eBay Marketplace Account Deletion endpoint — eBay won't activate production API keys without
// one. Public (no admin session), registered in the developer portal with EBAY_VERIFICATION_TOKEN.
//
// GET ?challenge_code=X -> { challengeResponse: hex(SHA-256(X + verificationToken + endpointUrl)) }
// POST (a deleted eBay user)  -> logged and acknowledged. CCG keeps no eBay user ids; buyer names
// on orders came from sales and are handled with the order records.
import type { Env } from '../env.js';
import { jsonResponse } from '../utils/misc.js';
import { ebayAccountDeletionUrl } from './config.js';

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function handleEbayAccountDeletion(request: Request, env: Env): Promise<Response> {
  if (request.method === 'GET') {
    const challengeCode = new URL(request.url).searchParams.get('challenge_code');
    if (!challengeCode) return jsonResponse({ message: 'Missing challenge_code.' }, 400);
    if (!env.EBAY_VERIFICATION_TOKEN) return jsonResponse({ message: 'EBAY_VERIFICATION_TOKEN is not set.' }, 500);
    const challengeResponse = await sha256Hex(challengeCode + env.EBAY_VERIFICATION_TOKEN + ebayAccountDeletionUrl(env));
    return jsonResponse({ challengeResponse });
  }
  if (request.method === 'POST') {
    const payload = await request.text();
    try {
      await env.DB.prepare('INSERT INTO ebay_account_deletion_events (payload_json) VALUES (?)').bind(payload.slice(0, 20000)).run();
    } catch (error) {
      console.error('ebay account deletion log failed', { error });
    }
    return new Response(null, { status: 204 });
  }
  return jsonResponse({ message: 'Method not allowed.' }, 405);
}
