import type { Env } from '../env.js';

// eBay production endpoints. Sandbox isn't used (decided 2026-12-01: test with one real listing).
export const EBAY_API_BASE = 'https://api.ebay.com';
export const EBAY_AUTHORIZE_URL = 'https://auth.ebay.com/oauth2/authorize';
export const EBAY_TOKEN_URL = 'https://api.ebay.com/identity/v1/oauth2/token';
export const EBAY_MARKETPLACE_ID = 'EBAY_US';

// What CCG asks the seller to allow: listings (inventory), business policies + locations
// (account), and orders (fulfillment) for the sales sync.
export const EBAY_SCOPES = [
  'https://api.ebay.com/oauth/api_scope',
  'https://api.ebay.com/oauth/api_scope/sell.inventory',
  'https://api.ebay.com/oauth/api_scope/sell.account',
  'https://api.ebay.com/oauth/api_scope/sell.fulfillment',
];

export const EBAY_ACCOUNT_DELETION_PATH = '/api/ebay/account-deletion';
export const EBAY_OAUTH_CALLBACK_PATH = '/api/admin-v2/ebay/oauth/callback';

export function siteBaseUrl(env: Env): string {
  return (env.SITE_BASE_URL || 'https://www.coalcreekguitars.com').replace(/\/+$/, '');
}

export function ebayAccountDeletionUrl(env: Env): string {
  return `${siteBaseUrl(env)}${EBAY_ACCOUNT_DELETION_PATH}`;
}

export function ebayOAuthCallbackUrl(env: Env): string {
  return `${siteBaseUrl(env)}${EBAY_OAUTH_CALLBACK_PATH}`;
}

// eBay price = CCG sale price + markup %, rounded to the nearest $10, never below $10, no cents
// (David 2026-12-01: "991.07" -> 990).
export function ebayPriceFor(salePrice: number, markupPercent: number): number {
  const base = Number.isFinite(salePrice) ? salePrice : 0;
  const pct = Number.isFinite(markupPercent) ? markupPercent : 0;
  const raw = base * (1 + pct / 100);
  return Math.max(10, Math.round(raw / 10) * 10);
}
