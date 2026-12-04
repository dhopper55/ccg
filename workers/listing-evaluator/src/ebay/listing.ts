// eBay listings for CCG inventory items (Phase B), via the Inventory API:
//   inventory item (SKU = CCG number) -> offer (price, category, policies, location) -> publish.
//
// Endpoints (inventory item page):
//   GET  /api/inventory/:id/ebay-prepare[?categoryId=]  what the Add to eBay wizard needs
//   POST /api/inventory/:id/ebay-add       { categoryId, conditionId, aspects, saveCategoryDefault }
//   POST /api/inventory/:id/ebay-remove    end the listing and unlink
//   POST /api/admin-v2/ebay/sync-sold      mark eBay sales sold in CCG
// plus syncEbayListingOnSave, called before every inventory save (fail-closed like Reverb/GX).
//
// Rules (David 2026-12-01): price = CCG sale price + markup %, nearest $10 (min $10); shipping =
// the item's Allow Shipping / Shipping Price as a flat-rate override, local-pickup-only policy
// when it doesn't ship; Best Offer off; fixed price, good 'til cancelled.
import type { Env } from '../env.js';
import { jsonResponse } from '../utils/misc.js';
import { escapeHtml, normalizeText } from '../utils/text.js';
import { dbGetInventoryItem } from '../inventory/db-core.js';
import { dbSetInventorySoldAvailability } from '../inventory/db-write.js';
import { gxPublicImageUrls } from '../gx/listing.js';
import { fetchImageSize } from './image-size.js';
import { endGxListingForItem } from '../gx/sales.js';
import { channelCategoryFor } from '../inventory/channel-category.js';
import { EBAY_MARKETPLACE_ID, ebayPriceFor } from './config.js';
import { dbGetEbaySettings } from './auth.js';
import { ebayFetch } from './api.js';

const EBAY_MAX_TITLE = 80;
const EBAY_MAX_IMAGES = 24;
const CATEGORY_TREE_ID = '0'; // EBAY_US

// eBay condition ids -> Inventory API enum values.
const CONDITION_ENUM: Record<string, string> = {
  '1000': 'NEW',
  '1500': 'NEW_OTHER',
  '1750': 'NEW_WITH_DEFECTS',
  '2000': 'CERTIFIED_REFURBISHED',
  '2010': 'EXCELLENT_REFURBISHED',
  '2020': 'VERY_GOOD_REFURBISHED',
  '2030': 'GOOD_REFURBISHED',
  '2500': 'SELLER_REFURBISHED',
  '2750': 'LIKE_NEW',
  '3000': 'USED_EXCELLENT',
  '4000': 'USED_VERY_GOOD',
  '5000': 'USED_GOOD',
  '6000': 'USED_ACCEPTABLE',
  '7000': 'FOR_PARTS_OR_NOT_WORKING',
};

// CCG condition -> preferred eBay condition ids, best first (the first one the category allows wins).
const CCG_CONDITION_PREFERENCE: Record<string, string[]> = {
  'New': ['1000', '1500'],
  'Used - Like New': ['2750', '3000', '4000'],
  'Used - Good': ['5000', '4000', '3000'],
  'Used - Fair': ['6000', '5000', '3000'],
};

// Item specifics CCG can fill from the item itself (never saved as a category default).
const ITEM_ASPECT_SOURCES: Record<string, (r: Record<string, unknown>) => string> = {
  'Brand': (r) => normalizeText(r.brand, ''),
  'Model': (r) => normalizeText(r.model, ''),
  'Model Year': (r) => (normalizeText(r.yearRange, '').match(/\b(19|20)\d{2}\b/) || [''])[0],
  'Year Manufactured': (r) => (normalizeText(r.yearRange, '').match(/\b(19|20)\d{2}\b/) || [''])[0],
  'Body Color': (r) => normalizeText(r.finish, ''),
  'Color': (r) => normalizeText(r.finish, ''),
};

export type EbayLinkRow = {
  inventory_item_id: number;
  sku: string;
  offer_id: string | null;
  ebay_listing_id: string | null;
  ebay_status: string | null;
  ebay_category_id: string | null;
  aspects_json: string | null;
  ebay_price: number | null;
  last_error: string | null;
  created_at: string | null;
};

// ---- DB ------------------------------------------------------------------------------------

export async function dbGetEbayLink(inventoryItemId: number, env: Env): Promise<EbayLinkRow | null> {
  try {
    return await env.DB.prepare('SELECT * FROM ccg_inventory_ebay_listings WHERE inventory_item_id = ?')
      .bind(inventoryItemId).first<EbayLinkRow>();
  } catch {
    return null; // table missing until d1-add-ebay.sql is applied
  }
}

async function dbSaveEbayLink(row: Omit<EbayLinkRow, 'created_at'>, env: Env): Promise<void> {
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO ccg_inventory_ebay_listings
         (inventory_item_id, sku, offer_id, ebay_listing_id, ebay_status, ebay_category_id, aspects_json, ebay_price, last_error, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       ON CONFLICT(inventory_item_id) DO UPDATE SET
         sku = excluded.sku, offer_id = excluded.offer_id, ebay_listing_id = excluded.ebay_listing_id,
         ebay_status = excluded.ebay_status, ebay_category_id = excluded.ebay_category_id,
         aspects_json = excluded.aspects_json, ebay_price = excluded.ebay_price,
         last_error = excluded.last_error, updated_at = CURRENT_TIMESTAMP`
    ).bind(row.inventory_item_id, row.sku, row.offer_id, row.ebay_listing_id, row.ebay_status, row.ebay_category_id,
      row.aspects_json, row.ebay_price, row.last_error),
    env.DB.prepare('UPDATE ccg_inventory_items SET sales_channel_ebay = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
      .bind(row.inventory_item_id),
  ]);
}

async function dbDeleteEbayLink(inventoryItemId: number, env: Env): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM ccg_inventory_ebay_listings WHERE inventory_item_id = ?').bind(inventoryItemId),
    env.DB.prepare('UPDATE ccg_inventory_items SET sales_channel_ebay = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
      .bind(inventoryItemId),
  ]);
}

async function dbSetEbayLinkError(inventoryItemId: number, message: string | null, env: Env): Promise<void> {
  await env.DB.prepare('UPDATE ccg_inventory_ebay_listings SET last_error = ?, updated_at = CURRENT_TIMESTAMP WHERE inventory_item_id = ?')
    .bind(message, inventoryItemId).run();
}

async function dbGetCategoryDefault(ccgCategoryId: number | null, env: Env): Promise<{ categoryId: string | null; aspects: Record<string, string[]> }> {
  if (!ccgCategoryId) return { categoryId: null, aspects: {} };
  const row = await env.DB.prepare('SELECT ebay_category_id, ebay_aspects_json FROM ccg_inventory_categories WHERE id = ?')
    .bind(ccgCategoryId).first<{ ebay_category_id: string | null; ebay_aspects_json: string | null }>();
  let aspects: Record<string, string[]> = {};
  try {
    aspects = row?.ebay_aspects_json ? JSON.parse(row.ebay_aspects_json) : {};
  } catch {
    aspects = {};
  }
  return { categoryId: row?.ebay_category_id || null, aspects };
}

async function dbSetCategoryDefault(ccgCategoryId: number, categoryId: string, aspects: Record<string, string[]>, env: Env): Promise<void> {
  const shared = Object.fromEntries(Object.entries(aspects).filter(([name]) => !(name in ITEM_ASPECT_SOURCES)));
  await env.DB.prepare('UPDATE ccg_inventory_categories SET ebay_category_id = ?, ebay_aspects_json = ? WHERE id = ?')
    .bind(categoryId, JSON.stringify(shared), ccgCategoryId).run();
}

// Ids (of the given items) that have an eBay listing — for list rows, without adding a column
// to the list queries (several are at D1's 100-column limit).
export async function dbGetEbayListedIds(inventoryItemIds: number[], env: Env): Promise<Set<number>> {
  const ids = inventoryItemIds.filter((id) => Number.isFinite(id));
  const listed = new Set<number>();
  try {
    for (let offset = 0; offset < ids.length; offset += 100) {
      const chunk = ids.slice(offset, offset + 100);
      const result = await env.DB.prepare(
        `SELECT inventory_item_id FROM ccg_inventory_ebay_listings WHERE inventory_item_id IN (${chunk.map(() => '?').join(', ')})`
      ).bind(...chunk).all<{ inventory_item_id: number }>();
      for (const row of result.results ?? []) listed.add(row.inventory_item_id);
    }
  } catch {
    // table missing until d1-add-ebay.sql is applied
  }
  return listed;
}

// ---- building blocks -----------------------------------------------------------------------

function shorten(text: string, limit: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= limit) return clean;
  const cut = clean.slice(0, limit + 1);
  const space = cut.lastIndexOf(' ');
  return (space > limit * 0.6 ? cut.slice(0, space) : clean.slice(0, limit)).replace(/[\s\-–—,;:/|&+]+$/, '');
}

// eBay refuses used-item titles containing "Like New" ("improper words", seen
// 2026-12-04 on three guitars). The condition is set separately, so condition phrases (Like/Brand/
// Near New, New in Box, New Condition) come out of the eBay title of anything not in New condition;
// other uses ("new strings") stay. The CCG title is untouched.
export function ebayTitleText(title: string, ccgCondition: string): string {
  let text = title.replace(/\s+/g, ' ').trim();
  if (ccgCondition.trim().toLowerCase() !== 'new') {
    text = text
      .replace(/\b(like|brand|almost|near)[\s-]+new\b/gi, ' ')
      .replace(/\bnew\s+(in\s+box|condition)\b/gi, ' ')
      .replace(/\s+([,;:])/g, '$1')
      .replace(/([-–—,;:])(\s*[-–—,;:])+/g, '$1')
      .replace(/\s{2,}/g, ' ')
      .replace(/^[\s\-–—,;:]+|[\s\-–—,;:]+$/g, '')
      .trim();
  }
  return text;
}

function ebayTitle(record: Record<string, unknown>): string {
  const title = normalizeText(record.saleTitle, normalizeText(record.title, ''));
  return shorten(ebayTitleText(title, normalizeText(record.condition, '')), EBAY_MAX_TITLE);
}

// The inventory item's own description is capped at 4,000 characters (an ETG-150 at 5,132 was
// refused 2026-12-04). The offer's listingDescription — what buyers see — keeps the full text.
const EBAY_ITEM_DESCRIPTION_MAX = 4000;

function ebayItemDescription(record: Record<string, unknown>): string {
  const html = ebayDescription(record);
  if (html.length <= EBAY_ITEM_DESCRIPTION_MAX) return html;
  const plain = html.replace(/<br>/g, '\n');
  return `${plain.slice(0, EBAY_ITEM_DESCRIPTION_MAX - 3).replace(/&[a-z#0-9]*$/i, '').trimEnd()}...`;
}

// Sale description + Serial/Year/Finish lines (same as FBM/Craigslist), as simple HTML.
function ebayDescription(record: Record<string, unknown>): string {
  const details = [
    ['Serial #', normalizeText(record.serialNumber, '')],
    ['Year', normalizeText(record.yearRange, '')],
    ['Finish', normalizeText(record.finish, '')],
  ].filter(([, value]) => value && value.toLowerCase() !== 'unknown');
  const text = [normalizeText(record.saleDescription, ''), details.map(([k, v]) => `${k}: ${v}`).join('\n')]
    .filter(Boolean).join('\n\n');
  return escapeHtml(text).replace(/\n/g, '<br>');
}

function itemAspects(record: Record<string, unknown>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [name, source] of Object.entries(ITEM_ASPECT_SOURCES)) {
    const value = source(record);
    if (value) out[name] = [value.slice(0, 65)];
  }
  return out;
}

function skuFor(record: Record<string, unknown>): string {
  return normalizeText(record.ccgNumber, '') || `CCG-ID-${normalizeText(record.id, '')}`;
}

type EbaySetup = {
  markupPercent: number;
  paymentPolicyId: string;
  returnPolicyId: string;
  shippingPolicyId: string;
  pickupPolicyId: string;
  merchantLocationKey: string;
};

async function loadSetup(env: Env): Promise<{ setup: EbaySetup } | { missing: string[] }> {
  const row = await dbGetEbaySettings(env);
  const missing: string[] = [];
  if (!row?.refresh_token_enc) missing.push('Connect eBay (System Settings)');
  if (!row?.payment_policy_id) missing.push('eBay payment policy (System Settings)');
  if (!row?.return_policy_id) missing.push('eBay return policy (System Settings)');
  if (!row?.shipping_policy_id) missing.push('eBay flat-rate shipping policy (System Settings)');
  if (!row?.pickup_policy_id) missing.push('eBay local pickup policy (System Settings)');
  if (!row?.merchant_location_key) missing.push('eBay shop location (System Settings)');
  if (missing.length || !row) return { missing };
  return {
    setup: {
      markupPercent: Number(row.markup_percent ?? 5),
      paymentPolicyId: row.payment_policy_id as string,
      returnPolicyId: row.return_policy_id as string,
      shippingPolicyId: row.shipping_policy_id as string,
      pickupPolicyId: row.pickup_policy_id as string,
      merchantLocationKey: row.merchant_location_key as string,
    },
  };
}

// Public photos eBay will accept: at least 500 px on the longest side (photos whose size can't be
// read are kept). Checked in parallel from the first bytes of each file.
const EBAY_MIN_PHOTO_PX = 500;

export async function ebayImageUrls(record: Record<string, unknown>, env: Env): Promise<{ urls: string[]; dropped: number }> {
  const all = gxPublicImageUrls(record, env);
  const sizes = await Promise.all(all.map((url) => fetchImageSize(url, env)));
  const urls = all.filter((_, i) => {
    const size = sizes[i];
    return !size || Math.max(size.width, size.height) >= EBAY_MIN_PHOTO_PX;
  });
  return { urls: urls.slice(0, EBAY_MAX_IMAGES), dropped: all.length - urls.length };
}

function inventoryItemBody(
  record: Record<string, unknown>,
  conditionId: string,
  aspects: Record<string, string[]>,
  env: Env,
  imageUrls?: string[],
) {
  return {
    availability: { shipToLocationAvailability: { quantity: Math.max(1, Number(record.quantity ?? 1)) } },
    condition: CONDITION_ENUM[conditionId] || 'USED_EXCELLENT',
    product: {
      title: ebayTitle(record),
      description: ebayItemDescription(record),
      aspects,
      imageUrls: imageUrls ?? gxPublicImageUrls(record, env).slice(0, EBAY_MAX_IMAGES),
    },
  };
}

function offerBody(record: Record<string, unknown>, sku: string, categoryId: string, setup: EbaySetup) {
  const ships = Boolean(record.allowShipping);
  const price = ebayPriceFor(Number(record.salePrice || 0), setup.markupPercent);
  return {
    sku,
    marketplaceId: EBAY_MARKETPLACE_ID,
    format: 'FIXED_PRICE',
    listingDuration: 'GTC',
    availableQuantity: Math.max(1, Number(record.quantity ?? 1)),
    categoryId,
    listingDescription: ebayDescription(record),
    merchantLocationKey: setup.merchantLocationKey,
    pricingSummary: { price: { value: price.toFixed(2), currency: 'USD' } },
    listingPolicies: {
      paymentPolicyId: setup.paymentPolicyId,
      returnPolicyId: setup.returnPolicyId,
      fulfillmentPolicyId: ships ? setup.shippingPolicyId : setup.pickupPolicyId,
      bestOfferTerms: { bestOfferEnabled: false },
      ...(ships
        ? {
            shippingCostOverrides: [{
              priority: 1,
              shippingServiceType: 'DOMESTIC',
              shippingCost: { value: Math.max(0, Number(record.fixedShippingAmount || 0)).toFixed(2), currency: 'USD' },
            }],
          }
        : {}),
    },
  };
}

// ---- taxonomy ------------------------------------------------------------------------------

type AspectInfo = { name: string; required: boolean; mode: string; multi: boolean; values: string[] };

async function categorySuggestions(query: string, env: Env): Promise<Array<{ id: string; path: string }>> {
  if (!query.trim()) return [];
  const result = await ebayFetch<{
    categorySuggestions?: Array<{ category: { categoryId: string; categoryName: string }; categoryTreeNodeAncestors?: Array<{ categoryName: string; categoryTreeNodeLevel: number }> }>;
  }>(env, `/commerce/taxonomy/v1/category_tree/${CATEGORY_TREE_ID}/get_category_suggestions`, { query: { q: query.slice(0, 100) } });
  if (!result.ok) return [];
  return (result.data.categorySuggestions || []).slice(0, 10).map((s) => {
    const ancestors = [...(s.categoryTreeNodeAncestors || [])].sort((a, b) => a.categoryTreeNodeLevel - b.categoryTreeNodeLevel);
    return { id: s.category.categoryId, path: [...ancestors.map((a) => a.categoryName), s.category.categoryName].join(' > ') };
  });
}

async function categoryDetails(categoryId: string, env: Env): Promise<{ aspects: AspectInfo[]; conditions: Array<{ id: string; name: string }>; error: string | null }> {
  const [aspects, conditions] = await Promise.all([
    ebayFetch<{
      aspects?: Array<{
        localizedAspectName: string;
        aspectConstraint?: { aspectRequired?: boolean; aspectMode?: string; itemToAspectCardinality?: string; aspectUsage?: string };
        aspectValues?: Array<{ localizedValue: string }>;
      }>;
    }>(env, `/commerce/taxonomy/v1/category_tree/${CATEGORY_TREE_ID}/get_item_aspects_for_category`, { query: { category_id: categoryId } }),
    ebayFetch<{ itemConditionPolicies?: Array<{ itemConditions?: Array<{ conditionId: string; conditionDescription: string }> }> }>(
      env, `/sell/metadata/v1/marketplace/${EBAY_MARKETPLACE_ID}/get_item_condition_policies`, { query: { filter: `categoryIds:{${categoryId}}` } },
    ),
  ]);
  return {
    aspects: aspects.ok
      ? (aspects.data.aspects || [])
          .filter((a) => a.aspectConstraint?.aspectRequired || a.aspectConstraint?.aspectUsage === 'RECOMMENDED')
          .map((a) => ({
            name: a.localizedAspectName,
            required: Boolean(a.aspectConstraint?.aspectRequired),
            mode: a.aspectConstraint?.aspectMode || 'FREE_TEXT',
            multi: a.aspectConstraint?.itemToAspectCardinality === 'MULTI',
            values: (a.aspectValues || []).slice(0, 200).map((v) => v.localizedValue),
          }))
      : [],
    conditions: conditions.ok
      ? (conditions.data.itemConditionPolicies?.[0]?.itemConditions || [])
          .filter((c) => CONDITION_ENUM[c.conditionId])
          .map((c) => ({ id: c.conditionId, name: c.conditionDescription }))
      : [],
    error: !aspects.ok ? aspects.message : !conditions.ok ? conditions.message : null,
  };
}

function inventoryIdFromPath(path: string, action: string): number | null {
  const parts = path.split('/').filter(Boolean);
  const index = parts.indexOf(action);
  const id = index > 0 ? Number.parseInt(parts[index - 1], 10) : Number.NaN;
  return Number.isFinite(id) ? id : null;
}

async function loadRecord(path: string, action: string, env: Env): Promise<{ id: number; record: Record<string, unknown> } | Response> {
  const id = inventoryIdFromPath(path, action);
  if (id === null) return jsonResponse({ message: 'Missing inventory ID.' }, 400);
  const record = await dbGetInventoryItem(String(id), env);
  if (!record) return jsonResponse({ message: 'Inventory item not found.' }, 404);
  return { id, record: record as Record<string, unknown> };
}

// ---- handlers ------------------------------------------------------------------------------

// GET /api/inventory/:id/ebay-prepare[?categoryId=X]
export async function handleEbayPrepare(request: Request, path: string, env: Env): Promise<Response> {
  const loaded = await loadRecord(path, 'ebay-prepare', env);
  if (loaded instanceof Response) return loaded;
  const { id, record } = loaded;
  const setupResult = await loadSetup(env);
  const missing = 'missing' in setupResult ? [...setupResult.missing] : [];
  if (!normalizeText(record.saleTitle, '')) missing.push('For Sale Title');
  if (!normalizeText(record.saleDescription, '')) missing.push('Sale Description');
  if (!(Number(record.salePrice) > 0)) missing.push('Sale Price');
  if (!gxPublicImageUrls(record, env).length) missing.push('at least one public photo');
  if (record.isSold) missing.push('item is sold');
  if (await dbGetEbayLink(id, env)) missing.push('already listed on eBay');

  const { ccgCategoryId, path: ccgPath } = channelCategoryFor(record);
  const saved = await dbGetCategoryDefault(ccgCategoryId, env);
  const requested = normalizeText(new URL(request.url).searchParams.get('categoryId'), '');
  const connected = !('missing' in setupResult) || !setupResult.missing.some((m) => m.startsWith('Connect'));
  const suggestions = connected ? await categorySuggestions(ebayTitle(record), env) : [];
  const categoryId = requested || saved.categoryId || suggestions[0]?.id || '';
  const details = categoryId && connected ? await categoryDetails(categoryId, env) : { aspects: [], conditions: [], error: null };

  // Prefill: item fields first, then the CCG category's saved answers.
  const prefill: Record<string, string[]> = { ...saved.aspects, ...itemAspects(record) };
  const preferred = CCG_CONDITION_PREFERENCE[normalizeText(record.condition, '')] || ['3000'];
  const conditionId = preferred.find((c) => details.conditions.some((d) => d.id === c)) || details.conditions[0]?.id || '';
  const markup = 'setup' in setupResult ? setupResult.setup.markupPercent : 5;

  return jsonResponse({
    ready: missing.length === 0,
    missing,
    title: ebayTitle(record),
    price: ebayPriceFor(Number(record.salePrice || 0), markup),
    ccgPrice: Number(record.salePrice || 0),
    markupPercent: markup,
    shipping: record.allowShipping ? { ships: true, cost: Number(record.fixedShippingAmount || 0) } : { ships: false, cost: 0 },
    photos: Math.min(EBAY_MAX_IMAGES, gxPublicImageUrls(record, env).length),
    ccgCategoryPath: ccgPath,
    category: {
      id: categoryId,
      source: requested ? 'chosen' : saved.categoryId ? 'saved default for this CCG category' : 'eBay suggestion',
    },
    suggestions,
    aspects: details.aspects,
    conditions: details.conditions,
    conditionId,
    prefill,
    apiError: details.error,
  });
}

// POST /api/inventory/:id/ebay-add
export async function handleEbayAdd(request: Request, path: string, env: Env): Promise<Response> {
  const loaded = await loadRecord(path, 'ebay-add', env);
  if (loaded instanceof Response) return loaded;
  const { id, record } = loaded;
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ message: 'Invalid JSON payload.' }, 400);
  }
  const setupResult = await loadSetup(env);
  if ('missing' in setupResult) return jsonResponse({ message: `Finish eBay setup first: ${setupResult.missing.join(', ')}.` }, 400);
  const { setup } = setupResult;
  if (await dbGetEbayLink(id, env)) return jsonResponse({ message: 'Item is already listed on eBay.' }, 400);
  if (record.isSold) return jsonResponse({ message: 'This item is sold.' }, 400);

  const categoryId = normalizeText(body.categoryId, '');
  const conditionId = normalizeText(body.conditionId, '');
  if (!categoryId) return jsonResponse({ message: 'Pick an eBay category.' }, 400);
  if (!CONDITION_ENUM[conditionId]) return jsonResponse({ message: 'Pick a condition.' }, 400);
  const aspects: Record<string, string[]> = {};
  for (const [name, value] of Object.entries((body.aspects as Record<string, unknown>) || {})) {
    const values = (Array.isArray(value) ? value : [value]).map((v) => normalizeText(v, '').trim()).filter(Boolean);
    if (values.length) aspects[name] = values.map((v) => v.slice(0, 65));
  }

  const photos = await ebayImageUrls(record, env);
  if (!photos.urls.length) {
    return jsonResponse({ message: 'No photo is at least 500 pixels on its longest side, which eBay requires. Add a larger photo.' }, 400);
  }
  const sku = skuFor(record);
  const item = await ebayFetch(env, `/sell/inventory/v1/inventory_item/${encodeURIComponent(sku)}`, {
    method: 'PUT', body: inventoryItemBody(record, conditionId, aspects, env, photos.urls), contentLanguage: true,
  });
  if (!item.ok) return jsonResponse({ message: `eBay rejected the item: ${item.message}` }, 502);

  const offer = offerBody(record, sku, categoryId, setup);
  let offerId = '';
  const created = await ebayFetch<{ offerId?: string }>(env, '/sell/inventory/v1/offer', { method: 'POST', body: offer, contentLanguage: true });
  if (created.ok) {
    offerId = created.data.offerId || '';
  } else {
    // An offer for this SKU already exists (e.g. a retry after a failed publish): reuse it.
    const existing = await ebayFetch<{ offers?: Array<{ offerId: string }> }>(env, '/sell/inventory/v1/offer', { query: { sku } });
    offerId = existing.ok ? existing.data.offers?.[0]?.offerId || '' : '';
    if (!offerId) return jsonResponse({ message: `eBay rejected the offer: ${created.message}` }, 502);
    const updated = await ebayFetch(env, `/sell/inventory/v1/offer/${offerId}`, { method: 'PUT', body: offer, contentLanguage: true });
    if (!updated.ok) return jsonResponse({ message: `eBay rejected the offer: ${updated.message}` }, 502);
  }

  const published = await ebayFetch<{ listingId?: string }>(env, `/sell/inventory/v1/offer/${offerId}/publish`, { method: 'POST' });
  if (!published.ok || !published.data.listingId) {
    const message = published.ok ? 'eBay did not return a listing id.' : published.message;
    return jsonResponse({ message: `eBay didn't publish the listing: ${message}` }, 502);
  }

  await dbSaveEbayLink({
    inventory_item_id: id,
    sku,
    offer_id: offerId,
    ebay_listing_id: published.data.listingId,
    ebay_status: 'published',
    ebay_category_id: categoryId,
    aspects_json: JSON.stringify({ conditionId, aspects }),
    ebay_price: Number(offer.pricingSummary.price.value),
    last_error: null,
  }, env);
  const { ccgCategoryId } = channelCategoryFor(record);
  if (body.saveCategoryDefault !== false && ccgCategoryId) await dbSetCategoryDefault(ccgCategoryId, categoryId, aspects, env);
  return jsonResponse({ ok: true, ebayListingId: published.data.listingId, price: offer.pricingSummary.price.value });
}

// Ends the eBay listing (withdraw) and removes the inventory item, then unlinks.
export async function endEbayListingForItem(inventoryItemId: number, env: Env): Promise<{ ok: boolean; message: string }> {
  const link = await dbGetEbayLink(inventoryItemId, env);
  if (!link) return { ok: true, message: 'Not on eBay.' };
  if (link.offer_id) {
    const withdrawn = await ebayFetch(env, `/sell/inventory/v1/offer/${link.offer_id}/withdraw`, { method: 'POST' });
    // 25713 / "not published" means it already ended (sold, or ended on eBay) — fine.
    if (!withdrawn.ok && withdrawn.status !== 404 && !/not\s+(in\s+)?published|already ended|25713/i.test(withdrawn.message)) {
      await dbSetEbayLinkError(inventoryItemId, withdrawn.message, env);
      return { ok: false, message: withdrawn.message };
    }
  }
  await ebayFetch(env, `/sell/inventory/v1/inventory_item/${encodeURIComponent(link.sku)}`, { method: 'DELETE' });
  await dbDeleteEbayLink(inventoryItemId, env);
  return { ok: true, message: 'Ended on eBay.' };
}

// POST /api/inventory/:id/ebay-remove
export async function handleEbayRemove(_request: Request, path: string, env: Env): Promise<Response> {
  const loaded = await loadRecord(path, 'ebay-remove', env);
  if (loaded instanceof Response) return loaded;
  if (!(await dbGetEbayLink(loaded.id, env))) return jsonResponse({ message: 'Item is not listed on eBay.' }, 400);
  const ended = await endEbayListingForItem(loaded.id, env);
  if (!ended.ok) return jsonResponse({ message: `Unable to end the eBay listing: ${ended.message}` }, 502);
  return jsonResponse({ ok: true });
}

// Before every inventory save: if the item is on eBay and something eBay shows changed, update
// the inventory item + offer first; a rejection blocks the CCG save (same rule as Reverb/GX).
export async function syncEbayListingOnSave(
  recordId: string,
  current: Record<string, unknown>,
  next: Record<string, unknown>,
  env: Env,
): Promise<{ ok: true; synced: boolean } | { ok: false; status: number; message: string }> {
  const link = await dbGetEbayLink(Number(recordId), env);
  if (!link || link.ebay_status !== 'published') return { ok: true, synced: false };
  const setupResult = await loadSetup(env);
  if ('missing' in setupResult) return { ok: false, status: 503, message: `eBay setup incomplete: ${setupResult.missing.join(', ')}` };
  const merged = { ...current, ...next };
  let stored: { conditionId?: string; aspects?: Record<string, string[]> } = {};
  try {
    stored = link.aspects_json ? JSON.parse(link.aspects_json) : {};
  } catch {
    stored = {};
  }
  const aspects = { ...(stored.aspects || {}), ...itemAspects(merged) };
  const conditionId = stored.conditionId || '3000';
  const before = JSON.stringify([inventoryItemBody(current, conditionId, aspects, env), offerBody(current, link.sku, link.ebay_category_id || '', setupResult.setup)]);
  const afterRaw = inventoryItemBody(merged, conditionId, aspects, env);
  const afterOffer = offerBody(merged, link.sku, link.ebay_category_id || '', setupResult.setup);
  if (before === JSON.stringify([afterRaw, afterOffer])) return { ok: true, synced: false };
  const photos = await ebayImageUrls(merged, env);
  if (!photos.urls.length) {
    return { ok: false, status: 400, message: 'No photo is at least 500 pixels on its longest side, which eBay requires.' };
  }
  const afterItem = inventoryItemBody(merged, conditionId, aspects, env, photos.urls);

  const item = await ebayFetch(env, `/sell/inventory/v1/inventory_item/${encodeURIComponent(link.sku)}`, { method: 'PUT', body: afterItem, contentLanguage: true });
  if (!item.ok) {
    await dbSetEbayLinkError(link.inventory_item_id, item.message, env);
    return { ok: false, status: 502, message: item.message };
  }
  if (link.offer_id) {
    const offer = await ebayFetch(env, `/sell/inventory/v1/offer/${link.offer_id}`, { method: 'PUT', body: afterOffer, contentLanguage: true });
    if (!offer.ok) {
      await dbSetEbayLinkError(link.inventory_item_id, offer.message, env);
      return { ok: false, status: 502, message: offer.message };
    }
  }
  await env.DB.prepare('UPDATE ccg_inventory_ebay_listings SET ebay_price = ?, last_error = NULL, updated_at = CURRENT_TIMESTAMP WHERE inventory_item_id = ?')
    .bind(Number(afterOffer.pricingSummary.price.value), link.inventory_item_id).run();
  return { ok: true, synced: true };
}

// POST /api/admin-v2/ebay/sync-sold — orders from the last 30 days; each line whose SKU is a
// linked, unsold CCG item marks it sold (channel eBay, amount = the line's total), unlinks it,
// and ends its Gear Exchange listing. Multi-unit items are reported, not split.
export async function handleEbaySyncSold(env: Env): Promise<Response> {
  const since = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
  const orders = await ebayFetch<{
    orders?: Array<{
      orderId: string;
      creationDate: string;
      lineItems?: Array<{ sku?: string; legacyItemId?: string; quantity?: number; total?: { value?: string }; lineItemCost?: { value?: string } }>;
    }>;
  }>(env, '/sell/fulfillment/v1/order', { query: { filter: `creationdate:[${since}..]`, limit: '200' } });
  if (!orders.ok) return jsonResponse({ message: `Couldn't read eBay orders: ${orders.message}` }, 502);

  const processed: Array<Record<string, unknown>> = [];
  const skipped: Array<Record<string, unknown>> = [];
  for (const order of orders.data.orders || []) {
    for (const line of order.lineItems || []) {
      if (!line.sku) continue;
      const link = await env.DB.prepare('SELECT * FROM ccg_inventory_ebay_listings WHERE sku = ?').bind(line.sku).first<EbayLinkRow>();
      if (!link) continue;
      const record = await dbGetInventoryItem(String(link.inventory_item_id), env) as Record<string, unknown> | null;
      if (!record || record.isSold) continue;
      const ccgNumber = normalizeText(record.ccgNumber, '');
      if (Number(record.quantity ?? 1) > (line.quantity ?? 1)) {
        skipped.push({ ccgNumber, reason: `sold ${line.quantity ?? 1} of ${record.quantity} on eBay order ${order.orderId} — split it by hand` });
        continue;
      }
      const soldAmount = Number(line.total?.value ?? line.lineItemCost?.value ?? 0);
      await env.DB.prepare(
        `UPDATE ccg_inventory_items
           SET for_sale = 0, is_sold = 1, sold_date = ?, sold_amount = ?, sold_channel = 'eBay', queue = 'Sold',
               sell_notes = ?, sales_channel_ccg = 0, sales_channel_ebay = 0, updated_at = CURRENT_TIMESTAMP
         WHERE id = ? AND COALESCE(is_sold, 0) = 0`
      ).bind(order.creationDate.slice(0, 10), soldAmount, `Sold on eBay, order ${order.orderId}.`, link.inventory_item_id).run();
      await dbSetInventorySoldAvailability(String(link.inventory_item_id), true, env);
      await env.DB.prepare("UPDATE ccg_inventory_ebay_listings SET ebay_status = 'sold', updated_at = CURRENT_TIMESTAMP WHERE inventory_item_id = ?")
        .bind(link.inventory_item_id).run();
      const gx = await endGxListingForItem(String(link.inventory_item_id), env);
      const warnings: string[] = [];
      if (gx.status === 'failed') warnings.push(`GX: ${gx.message}`);
      if (record.reverbListingId) warnings.push('Still live on Reverb — end it there.');
      if (record.fbListingId) warnings.push('Still on FBM — mark it sold on Facebook.');
      if (record.clListingId) warnings.push('Still on Craigslist — delete the post.');
      if ((record as { offerUpListingId?: unknown }).offerUpListingId) warnings.push('Still on OfferUp — mark it sold there.');
      processed.push({ ccgNumber, title: normalizeText(record.saleTitle, ''), soldAmount, orderId: order.orderId, warnings });
    }
  }
  return jsonResponse({ processedCount: processed.length, processed, skippedCount: skipped.length, skipped });
}

// For the item page: the link as the admin shows it.
export function describeEbayLink(link: EbayLinkRow | null): Record<string, unknown> | null {
  if (!link) return null;
  return {
    ebayListingId: link.ebay_listing_id,
    ebayCategoryId: link.ebay_category_id,
    ebayStatus: link.ebay_status,
    ebayPrice: link.ebay_price,
    lastError: link.last_error,
  };
}
