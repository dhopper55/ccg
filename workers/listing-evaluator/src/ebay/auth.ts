// eBay OAuth (authorization code grant) for the shop's own seller account.
//
// Connect eBay: GET /api/admin-v2/ebay/connect redirects to eBay's consent page with a random
// state; eBay sends the browser back to the key set's RuName "auth accepted" URL
// (/api/admin-v2/ebay/oauth/callback), which trades the code for a refresh token (~18 months)
// and an access token (~2 hours). Both are stored encrypted in ebay_settings; access tokens are
// refreshed on demand.
import type { Env } from '../env.js';
import { jsonResponse } from '../utils/misc.js';
import { EBAY_AUTHORIZE_URL, EBAY_SCOPES, EBAY_TOKEN_URL, siteBaseUrl } from './config.js';

export type EbaySettingsRow = {
  ru_name: string | null;
  refresh_token_enc: string | null;
  refresh_token_expires_at: string | null;
  access_token_enc: string | null;
  access_token_expires_at: string | null;
  connected_at: string | null;
  oauth_state: string | null;
  oauth_state_created_at: string | null;
  markup_percent: number;
  payment_policy_id: string | null;
  return_policy_id: string | null;
  shipping_policy_id: string | null;
  pickup_policy_id: string | null;
  merchant_location_key: string | null;
};

export function ebayKeysConfigured(env: Env): boolean {
  return Boolean(env.EBAY_CLIENT_ID && env.EBAY_CLIENT_SECRET);
}

export async function dbGetEbaySettings(env: Env): Promise<EbaySettingsRow | null> {
  return env.DB.prepare('SELECT * FROM ebay_settings WHERE id = 1').first<EbaySettingsRow>();
}

// ---- token encryption (AES-GCM, key derived from EBAY_CLIENT_SECRET) -----------------------

async function tokenKey(env: Env): Promise<CryptoKey> {
  const material = new TextEncoder().encode(`${env.EBAY_CLIENT_SECRET || ''}:ccg-ebay-token-v1`);
  const digest = await crypto.subtle.digest('SHA-256', material);
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function encryptToken(plain: string, env: Env): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await tokenKey(env), new TextEncoder().encode(plain));
  return `${toBase64(iv)}.${toBase64(new Uint8Array(data))}`;
}

async function decryptToken(stored: string | null, env: Env): Promise<string | null> {
  if (!stored) return null;
  try {
    const [iv, data] = stored.split('.');
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(iv) }, await tokenKey(env), fromBase64(data));
    return new TextDecoder().decode(plain);
  } catch {
    return null; // client secret rotated: the stored tokens are unreadable -> reconnect
  }
}

// ---- token endpoint ------------------------------------------------------------------------

type TokenResponse = {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  refresh_token_expires_in?: number;
  error?: string;
  error_description?: string;
};

async function callTokenEndpoint(body: URLSearchParams, env: Env): Promise<TokenResponse & { ok: boolean; status: number }> {
  const basic = btoa(`${env.EBAY_CLIENT_ID}:${env.EBAY_CLIENT_SECRET}`);
  const response = await fetch(EBAY_TOKEN_URL, {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const data = (await response.json().catch(() => ({}))) as TokenResponse;
  return { ...data, ok: response.ok && Boolean(data.access_token), status: response.status };
}

function isoIn(seconds: number | undefined): string | null {
  return seconds ? new Date(Date.now() + seconds * 1000).toISOString() : null;
}

// Valid access token for the connected account, refreshing it when it's within 5 minutes of
// expiring. Throws when eBay isn't connected (or the refresh token was revoked/expired).
export async function getEbayAccessToken(env: Env): Promise<string> {
  if (!ebayKeysConfigured(env)) throw new Error('eBay keys are not configured on the Worker.');
  const row = await dbGetEbaySettings(env);
  if (!row?.refresh_token_enc) throw new Error('eBay is not connected. Use Connect eBay in System Settings.');
  const cached = await decryptToken(row.access_token_enc, env);
  if (cached && row.access_token_expires_at && Date.parse(row.access_token_expires_at) - Date.now() > 5 * 60 * 1000) {
    return cached;
  }
  const refreshToken = await decryptToken(row.refresh_token_enc, env);
  if (!refreshToken) throw new Error('Stored eBay connection is unreadable. Reconnect eBay in System Settings.');
  const result = await callTokenEndpoint(
    new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, scope: EBAY_SCOPES.join(' ') }),
    env,
  );
  if (!result.ok || !result.access_token) {
    throw new Error(`eBay token refresh failed (${result.status}): ${result.error_description || result.error || 'unknown error'}. Reconnect eBay in System Settings.`);
  }
  await env.DB.prepare(
    'UPDATE ebay_settings SET access_token_enc = ?, access_token_expires_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1'
  ).bind(await encryptToken(result.access_token, env), isoIn(result.expires_in)).run();
  return result.access_token;
}

// ---- Connect / callback / disconnect handlers ------------------------------------------------

// GET /api/admin-v2/ebay/connect -> 302 to eBay's consent page.
export async function handleEbayConnect(env: Env): Promise<Response> {
  if (!ebayKeysConfigured(env)) {
    return jsonResponse({ message: 'eBay keys are not configured (EBAY_CLIENT_ID, EBAY_CLIENT_SECRET Worker secrets).' }, 400);
  }
  const ruName = (await dbGetEbaySettings(env))?.ru_name;
  if (!ruName) return jsonResponse({ message: 'Enter the eBay RuName in System Settings first.' }, 400);
  const state = crypto.randomUUID();
  await env.DB.prepare(
    'UPDATE ebay_settings SET oauth_state = ?, oauth_state_created_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = 1'
  ).bind(state).run();
  const url = new URL(EBAY_AUTHORIZE_URL);
  url.searchParams.set('client_id', env.EBAY_CLIENT_ID as string);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('redirect_uri', ruName);
  url.searchParams.set('scope', EBAY_SCOPES.join(' '));
  url.searchParams.set('state', state);
  return Response.redirect(url.toString(), 302);
}

function settingsRedirect(env: Env, result: string, message?: string): Response {
  const url = new URL(`${siteBaseUrl(env)}/admin/system-settings`);
  url.searchParams.set('ebay', result);
  if (message) url.searchParams.set('ebayMessage', message.slice(0, 300));
  return Response.redirect(url.toString(), 302);
}

// GET /api/admin-v2/ebay/oauth/callback?code=...&state=... (admin session required; the admin
// cookie is SameSite=Lax, so it rides along on eBay's top-level redirect back).
export async function handleEbayOAuthCallback(request: Request, env: Env): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const code = params.get('code');
  const state = params.get('state');
  if (!code) return settingsRedirect(env, 'error', params.get('error_description') || params.get('error') || 'eBay did not return a code.');
  const row = await dbGetEbaySettings(env);
  const stateAgeMs = row?.oauth_state_created_at ? Date.now() - Date.parse(`${row.oauth_state_created_at.replace(' ', 'T')}Z`) : Infinity;
  if (!row?.oauth_state || row.oauth_state !== state || stateAgeMs > 30 * 60 * 1000) {
    return settingsRedirect(env, 'error', 'The Connect eBay request expired or did not match. Try again.');
  }
  const result = await callTokenEndpoint(
    new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: row.ru_name || '' }),
    env,
  );
  if (!result.ok || !result.refresh_token || !result.access_token) {
    return settingsRedirect(env, 'error', `eBay token exchange failed (${result.status}): ${result.error_description || result.error || 'unknown error'}`);
  }
  await env.DB.prepare(
    `UPDATE ebay_settings
       SET refresh_token_enc = ?, refresh_token_expires_at = ?, access_token_enc = ?, access_token_expires_at = ?,
           connected_at = CURRENT_TIMESTAMP, oauth_state = NULL, oauth_state_created_at = NULL, updated_at = CURRENT_TIMESTAMP
     WHERE id = 1`
  ).bind(
    await encryptToken(result.refresh_token, env),
    isoIn(result.refresh_token_expires_in),
    await encryptToken(result.access_token, env),
    isoIn(result.expires_in),
  ).run();
  return settingsRedirect(env, 'connected');
}

// POST /api/admin-v2/ebay/disconnect — forgets the stored tokens (doesn't touch listings).
export async function handleEbayDisconnect(env: Env): Promise<Response> {
  await env.DB.prepare(
    `UPDATE ebay_settings
       SET refresh_token_enc = NULL, refresh_token_expires_at = NULL, access_token_enc = NULL,
           access_token_expires_at = NULL, connected_at = NULL, updated_at = CURRENT_TIMESTAMP
     WHERE id = 1`
  ).run();
  return jsonResponse({ ok: true });
}
