// System Settings > eBay: connection status, RuName / markup / business policies / location.
//
// GET  /api/admin-v2/ebay/status    -> keys + connection + saved settings, and (when connected)
//                                      the account's business policies and inventory locations
// POST /api/admin-v2/ebay/settings  { ruName?, markupPercent?, paymentPolicyId?, returnPolicyId?,
//                                     shippingPolicyId?, pickupPolicyId?, merchantLocationKey? }
// POST /api/admin-v2/ebay/location  { name, addressLine1, city, stateOrProvince, postalCode }
//                                   -> creates the shop's eBay inventory location (key CCG-SHOP)
import type { Env } from '../env.js';
import { jsonResponse } from '../utils/misc.js';
import { normalizeText } from '../utils/text.js';
import { EBAY_MARKETPLACE_ID, ebayAccountDeletionUrl, ebayOAuthCallbackUrl } from './config.js';
import { dbGetEbaySettings, ebayKeysConfigured } from './auth.js';
import { ebayFetch } from './api.js';

const SHOP_LOCATION_KEY = 'CCG-SHOP';

type PolicyOption = { id: string; name: string; detail?: string };

async function loadPolicies(env: Env): Promise<{ payment: PolicyOption[]; return: PolicyOption[]; fulfillment: PolicyOption[]; error: string | null }> {
  const query = { marketplace_id: EBAY_MARKETPLACE_ID };
  const [payment, returns, fulfillment] = await Promise.all([
    ebayFetch<{ paymentPolicies?: Array<{ paymentPolicyId: string; name: string }> }>(env, '/sell/account/v1/payment_policy', { query }),
    ebayFetch<{ returnPolicies?: Array<{ returnPolicyId: string; name: string }> }>(env, '/sell/account/v1/return_policy', { query }),
    ebayFetch<{
      fulfillmentPolicies?: Array<{ fulfillmentPolicyId: string; name: string; localPickup?: boolean; shippingOptions?: unknown[] }>;
    }>(env, '/sell/account/v1/fulfillment_policy', { query }),
  ]);
  const error = [payment, returns, fulfillment].map((r) => (r.ok ? null : r.message)).find(Boolean) || null;
  return {
    payment: payment.ok ? (payment.data.paymentPolicies || []).map((p) => ({ id: p.paymentPolicyId, name: p.name })) : [],
    return: returns.ok ? (returns.data.returnPolicies || []).map((p) => ({ id: p.returnPolicyId, name: p.name })) : [],
    fulfillment: fulfillment.ok
      ? (fulfillment.data.fulfillmentPolicies || []).map((p) => ({
          id: p.fulfillmentPolicyId,
          name: p.name,
          detail: p.localPickup && !(p.shippingOptions || []).length ? 'local pickup only' : p.localPickup ? 'ships + local pickup' : 'ships',
        }))
      : [],
    error,
  };
}

async function loadLocations(env: Env): Promise<{ locations: Array<{ key: string; name: string; address: string }>; error: string | null }> {
  const result = await ebayFetch<{
    locations?: Array<{ merchantLocationKey: string; name?: string; location?: { address?: Record<string, string> } }>;
  }>(env, '/sell/inventory/v1/location', { query: { limit: '100' } });
  if (!result.ok) return { locations: [], error: result.message };
  return {
    locations: (result.data.locations || []).map((l) => {
      const a = l.location?.address || {};
      return {
        key: l.merchantLocationKey,
        name: l.name || l.merchantLocationKey,
        address: [a.addressLine1, a.city, a.stateOrProvince, a.postalCode].filter(Boolean).join(', '),
      };
    }),
    error: null,
  };
}

export async function handleEbayStatus(env: Env): Promise<Response> {
  const row = await dbGetEbaySettings(env);
  const connected = Boolean(row?.refresh_token_enc) && ebayKeysConfigured(env);
  let listedCount = 0;
  try {
    const counted = await env.DB.prepare('SELECT COUNT(*) AS n FROM ccg_inventory_ebay_listings').first<{ n: number }>();
    listedCount = Number(counted?.n || 0);
  } catch {
    // table missing until d1-add-ebay.sql is applied
  }
  const base = {
    keysConfigured: ebayKeysConfigured(env),
    verificationTokenSet: Boolean(env.EBAY_VERIFICATION_TOKEN),
    accountDeletionUrl: ebayAccountDeletionUrl(env),
    callbackUrl: ebayOAuthCallbackUrl(env),
    connected,
    connectedAt: row?.connected_at || null,
    refreshTokenExpiresAt: row?.refresh_token_expires_at || null,
    listedCount,
    settings: {
      ruName: row?.ru_name || '',
      markupPercent: Number(row?.markup_percent ?? 5),
      paymentPolicyId: row?.payment_policy_id || '',
      returnPolicyId: row?.return_policy_id || '',
      shippingPolicyId: row?.shipping_policy_id || '',
      pickupPolicyId: row?.pickup_policy_id || '',
      merchantLocationKey: row?.merchant_location_key || '',
    },
  };
  if (!connected) return jsonResponse({ ...base, policies: null, locations: [], apiError: null });
  const [policies, locations] = await Promise.all([loadPolicies(env), loadLocations(env)]);
  return jsonResponse({
    ...base,
    policies: { payment: policies.payment, return: policies.return, fulfillment: policies.fulfillment },
    locations: locations.locations,
    apiError: policies.error || locations.error,
  });
}

const SETTINGS_COLUMNS: Record<string, string> = {
  ruName: 'ru_name',
  paymentPolicyId: 'payment_policy_id',
  returnPolicyId: 'return_policy_id',
  shippingPolicyId: 'shipping_policy_id',
  pickupPolicyId: 'pickup_policy_id',
  merchantLocationKey: 'merchant_location_key',
};

export async function handleEbaySettingsSave(request: Request, env: Env): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ message: 'Invalid JSON payload.' }, 400);
  }
  const sets: string[] = [];
  const binds: unknown[] = [];
  for (const [field, column] of Object.entries(SETTINGS_COLUMNS)) {
    if (field in body) {
      sets.push(`${column} = ?`);
      binds.push(normalizeText(body[field], '').trim().slice(0, 200) || null);
    }
  }
  if ('markupPercent' in body) {
    const pct = Number(body.markupPercent);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) return jsonResponse({ message: 'Markup must be between 0 and 100.' }, 400);
    sets.push('markup_percent = ?');
    binds.push(pct);
  }
  if (!sets.length) return jsonResponse({ message: 'Nothing to save.' }, 400);
  await env.DB.prepare(`UPDATE ebay_settings SET ${sets.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = 1`).bind(...binds).run();
  return jsonResponse({ ok: true });
}

export async function handleEbayCreateLocation(request: Request, env: Env): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ message: 'Invalid JSON payload.' }, 400);
  }
  const field = (key: string) => normalizeText(body[key], '').trim();
  const address = {
    addressLine1: field('addressLine1'),
    city: field('city'),
    stateOrProvince: field('stateOrProvince'),
    postalCode: field('postalCode'),
    country: 'US',
  };
  if (!address.addressLine1 || !address.city || !address.stateOrProvince || !address.postalCode) {
    return jsonResponse({ message: 'Street, city, state and ZIP are required.' }, 400);
  }
  const result = await ebayFetch(env, `/sell/inventory/v1/location/${SHOP_LOCATION_KEY}`, {
    method: 'POST',
    body: {
      name: field('name') || 'Coal Creek Guitars',
      location: { address },
      locationTypes: ['STORE'],
      merchantLocationStatus: 'ENABLED',
    },
  });
  if (!result.ok) return jsonResponse({ message: `eBay refused the location: ${result.message}` }, 502);
  await env.DB.prepare('UPDATE ebay_settings SET merchant_location_key = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1')
    .bind(SHOP_LOCATION_KEY).run();
  return jsonResponse({ ok: true, merchantLocationKey: SHOP_LOCATION_KEY });
}

// GET /api/admin-v2/ebay/taxonomy?q=guitar+effects+pedal   eBay category suggestions, with every
//                                                          ancestor's id
// GET /api/admin-v2/ebay/taxonomy?subtree=<categoryId>      that category's children (id, name, leaf)
// Admin lookup for picking the right eBay categories (used to re-file pedals 2026-12-04).
export async function handleEbayTaxonomy(request: Request, env: Env): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const subtree = normalizeText(params.get('subtree'), '').trim();
  if (subtree) {
    const result = await ebayFetch<{
      categorySubtreeNode?: { childCategoryTreeNodes?: Array<{ category: { categoryId: string; categoryName: string }; leafCategoryTreeNode?: boolean }> };
    }>(env, '/commerce/taxonomy/v1/category_tree/0/get_category_subtree', { query: { category_id: subtree } });
    if (!result.ok) return jsonResponse({ message: result.message }, 502);
    return jsonResponse({
      children: (result.data.categorySubtreeNode?.childCategoryTreeNodes || []).map((n) => ({
        id: n.category.categoryId,
        name: n.category.categoryName,
        leaf: Boolean(n.leafCategoryTreeNode),
      })),
    });
  }
  const q = normalizeText(params.get('q'), '').trim();
  if (!q) return jsonResponse({ message: 'Pass q or subtree.' }, 400);
  const result = await ebayFetch<{
    categorySuggestions?: Array<{
      category: { categoryId: string; categoryName: string };
      categoryTreeNodeAncestors?: Array<{ categoryId: string; categoryName: string; categoryTreeNodeLevel: number }>;
    }>;
  }>(env, '/commerce/taxonomy/v1/category_tree/0/get_category_suggestions', { query: { q: q.slice(0, 100) } });
  if (!result.ok) return jsonResponse({ message: result.message }, 502);
  return jsonResponse({
    suggestions: (result.data.categorySuggestions || []).map((s) => ({
      id: s.category.categoryId,
      name: s.category.categoryName,
      ancestors: [...(s.categoryTreeNodeAncestors || [])]
        .sort((a, b) => a.categoryTreeNodeLevel - b.categoryTreeNodeLevel)
        .map((a) => ({ id: a.categoryId, name: a.categoryName })),
    })),
  });
}
