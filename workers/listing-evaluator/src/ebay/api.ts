import type { Env } from '../env.js';
import { EBAY_API_BASE, EBAY_MARKETPLACE_ID } from './config.js';
import { getEbayAccessToken } from './auth.js';

export type EbayResult<T> = { ok: true; status: number; data: T } | { ok: false; status: number; message: string; data?: unknown };

// eBay errors come back as { errors: [{ errorId, message, longMessage, parameters }] }.
function errorMessage(data: unknown, status: number): string {
  const errors = (data as { errors?: Array<{ message?: string; longMessage?: string }> } | null)?.errors;
  if (Array.isArray(errors) && errors.length) {
    return errors.map((e) => e.longMessage || e.message || 'error').join(' | ').slice(0, 1000);
  }
  return `eBay request failed (HTTP ${status}).`;
}

// Authenticated call to an eBay REST API path (e.g. '/sell/account/v1/payment_policy').
export async function ebayFetch<T = unknown>(
  env: Env,
  path: string,
  init: { method?: string; body?: unknown; query?: Record<string, string>; contentLanguage?: boolean } = {},
): Promise<EbayResult<T>> {
  let token: string;
  try {
    token = await getEbayAccessToken(env);
  } catch (error) {
    return { ok: false, status: 401, message: error instanceof Error ? error.message : String(error) };
  }
  const url = new URL(`${EBAY_API_BASE}${path}`);
  for (const [key, value] of Object.entries(init.query || {})) url.searchParams.set(key, value);
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/json',
    'X-EBAY-C-MARKETPLACE-ID': EBAY_MARKETPLACE_ID,
  };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  // Inventory API create/replace calls require Content-Language.
  if (init.contentLanguage) headers['Content-Language'] = 'en-US';
  const response = await fetch(url.toString(), {
    method: init.method || 'GET',
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const text = await response.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!response.ok) return { ok: false, status: response.status, message: errorMessage(data, response.status), data };
  return { ok: true, status: response.status, data: data as T };
}
