// OfferUp listing link for inventory items, the OfferUp counterpart of fb_listing_id /
// cl_listing_id (d1-add-offerup-listing.sql). An OfferUp listing id on the item is the source of
// truth for "listed on OfferUp"; the old manual sales_channel_offerup checkbox is retired. The
// column lives on ccg_inventory_items_addtl (the main table is at D1's 100-column limit).
// Endpoints here are for the ccg-offerup-sync tool (same shape as the Craigslist ones).
import type { Env } from '../env.js';
import { jsonResponse, normalizeInventoryDate, currentDateYmd } from '../utils/misc.js';
import { normalizeText } from '../utils/text.js';
import { dbGetInventoryItem } from './db-core.js';
import { endGxListingForItem } from '../gx/sales.js';

// OfferUp listing ids are the last path segment of https://offerup.com/item/detail/<id> — a UUID
// for listings posted in 2026 (older listings used a plain number). Accepts a bare id or a link
// to the listing; returns null when the input isn't either.
export function resolveOfferUpListingId(raw: unknown): string | null {
  const value = normalizeText(raw, '').trim();
  if (!value) return null;
  const link = value.match(/^https?:\/\/(?:www\.)?offerup\.com\/item\/detail\/([A-Za-z0-9-]{4,64})\/?(?:[?#].*)?$/i);
  if (link) return link[1].toLowerCase();
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) return value.toLowerCase();
  if (/^\d{4,20}$/.test(value)) return value;
  return null;
}

// For the inventory save handlers. Returns undefined when the body doesn't carry the field at
// all (older clients, other callers) so the stored link is left untouched; otherwise the id to
// store (null clears it), or an error message for something that isn't an OfferUp listing.
export function offerUpFieldsFromBody(
  body: Record<string, unknown>,
): { offerUpListingId: string | null } | { error: string } | undefined {
  if (!('offerUpListingId' in body)) return undefined;
  const rawId = normalizeText(body.offerUpListingId, '').trim();
  if (!rawId) return { offerUpListingId: null };
  const offerUpListingId = resolveOfferUpListingId(rawId);
  if (!offerUpListingId) {
    return { error: 'OfferUp Listing ID must be the id at the end of the listing link (offerup.com/item/detail/<id>) or the link itself.' };
  }
  return { offerUpListingId };
}

export async function dbSetInventoryOfferUpListing(inventoryItemId: number, offerUpListingId: string | null, env: Env): Promise<boolean> {
  if (!Number.isFinite(inventoryItemId)) return false;
  try {
    await env.DB.prepare(
      `INSERT INTO ccg_inventory_items_addtl (inventory_item_id, offerup_listing_id, updated_at)
       VALUES (?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(inventory_item_id) DO UPDATE SET
         offerup_listing_id = excluded.offerup_listing_id,
         updated_at = CURRENT_TIMESTAMP`
    ).bind(inventoryItemId, offerUpListingId).run();
    return true;
  } catch (error) {
    console.error('Inventory OfferUp link update failed', { error, inventoryItemId });
    return false;
  }
}

export async function dbSetInventoryOfferUpSyncState(inventoryItemId: number, state: string | null, env: Env): Promise<boolean> {
  if (!Number.isFinite(inventoryItemId)) return false;
  try {
    await env.DB.prepare(
      `INSERT INTO ccg_inventory_items_addtl (inventory_item_id, offerup_sync_state, updated_at)
       VALUES (?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(inventory_item_id) DO UPDATE SET
         offerup_sync_state = excluded.offerup_sync_state,
         updated_at = CURRENT_TIMESTAMP`
    ).bind(inventoryItemId, state).run();
    return true;
  } catch (error) {
    console.error('Inventory offerup_sync_state update failed', { error, inventoryItemId });
    return false;
  }
}

async function dbMarkInventorySoldFromOfferUp(
  inventoryItemId: number,
  fields: { soldDate: string; sellNotes: string },
  env: Env,
): Promise<boolean> {
  try {
    const result = await env.DB.prepare(
      `UPDATE ccg_inventory_items
       SET for_sale = 0,
           is_sold = 1,
           sold_date = ?,
           sold_channel = 'OfferUp',
           sell_notes = ?,
           queue = 'Sold',
           sales_channel_ccg = 0,
           sales_channel_cl = 0,
           sales_channel_reverb = 0,
           sales_channel_gear_exchange = 0,
           sales_channel_offerup = 0,
           sales_channel_ebay = 0,
           sales_channel_nextdoor = 0,
           sales_channel_other = 0,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`
    ).bind(fields.soldDate, fields.sellNotes, inventoryItemId).run();
    if (Number(result.meta?.changes || 0) === 0) return false;
    return dbSetInventoryOfferUpListing(inventoryItemId, null, env);
  } catch (error) {
    console.error('Inventory mark-sold-from-OfferUp update failed', { error, inventoryItemId });
    return false;
  }
}

function recordIdFromPath(path: string, action: string): number | null {
  const parts = path.split('/').filter(Boolean);
  const index = parts.indexOf(action);
  const id = index > 0 ? Number.parseInt(parts[index - 1], 10) : Number.NaN;
  return Number.isFinite(id) ? id : null;
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    return (await request.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function linkedOfferUpId(record: unknown): string {
  return normalizeText((record as { offerUpListingId?: unknown } | null)?.offerUpListingId, '');
}

// POST /api/inventory/:id/offerup-link  { offerUpListingId } — used by ccg-offerup-sync after
// posting. Refuses to overwrite an existing link.
export async function handleInventoryOfferUpLink(request: Request, path: string, env: Env): Promise<Response> {
  const recordId = recordIdFromPath(path, 'offerup-link');
  if (recordId === null) return jsonResponse({ message: 'Missing inventory ID.' }, 400);
  const body = await readJson(request);
  if (!body) return jsonResponse({ message: 'Invalid JSON payload.' }, 400);
  const offerUpListingId = resolveOfferUpListingId(body.offerUpListingId);
  if (!offerUpListingId) return jsonResponse({ message: 'Missing or invalid offerUpListingId.' }, 400);
  const current = await dbGetInventoryItem(String(recordId), env);
  if (!current) return jsonResponse({ message: 'Inventory item not found.' }, 404);
  if (linkedOfferUpId(current)) return jsonResponse({ message: 'Item is already linked to an OfferUp listing.' }, 400);
  const ok = await dbSetInventoryOfferUpListing(recordId, offerUpListingId, env);
  if (!ok) return jsonResponse({ message: 'Failed to save the OfferUp link.' }, 500);
  return jsonResponse({ ok: true, offerUpListingId });
}

// POST /api/inventory/:id/offerup-remove — clears the link (listing archived / gone).
export async function handleInventoryOfferUpRemove(_request: Request, path: string, env: Env): Promise<Response> {
  const recordId = recordIdFromPath(path, 'offerup-remove');
  if (recordId === null) return jsonResponse({ message: 'Missing inventory ID.' }, 400);
  const current = await dbGetInventoryItem(String(recordId), env);
  if (!current) return jsonResponse({ message: 'Inventory item not found.' }, 404);
  if (!linkedOfferUpId(current)) return jsonResponse({ message: 'Item is not currently linked to an OfferUp listing.' }, 400);
  const ok = await dbSetInventoryOfferUpListing(recordId, null, env);
  if (!ok) return jsonResponse({ message: 'Failed to clear the OfferUp link.' }, 500);
  return jsonResponse({ ok: true, offerUpListingId: null });
}

// POST /api/inventory/:id/offerup-mark-sold  { soldDate?, sellNotes? } — sold on OfferUp. Like
// cl-mark-sold: no external API to call first; ends a GX listing best-effort.
export async function handleInventoryOfferUpMarkSold(request: Request, path: string, env: Env): Promise<Response> {
  const recordId = recordIdFromPath(path, 'offerup-mark-sold');
  if (recordId === null) return jsonResponse({ message: 'Missing inventory ID.' }, 400);
  const body = (await readJson(request)) ?? {};
  if (!(await dbGetInventoryItem(String(recordId), env))) return jsonResponse({ message: 'Inventory item not found.' }, 404);
  const ok = await dbMarkInventorySoldFromOfferUp(recordId, {
    soldDate: normalizeInventoryDate(body.soldDate) || currentDateYmd(),
    sellNotes: normalizeText(body.sellNotes, 'Marked sold via ccg-offerup-sync tool.').slice(0, 4000),
  }, env);
  if (!ok) return jsonResponse({ message: 'Failed to mark the item sold.' }, 500);
  const gxEnded = await endGxListingForItem(String(recordId), env);
  return jsonResponse({ ok: true, gxWarning: gxEnded.status === 'failed' ? gxEnded.message : null });
}

// POST /api/inventory/:id/offerup-exclude — "never offer this item for OfferUp".
// POST /api/inventory/:id/offerup-include — undo that.
export async function handleInventoryOfferUpExclude(_request: Request, path: string, env: Env): Promise<Response> {
  return setOfferUpSyncState(path, 'offerup-exclude', 'excluded', env);
}

export async function handleInventoryOfferUpInclude(_request: Request, path: string, env: Env): Promise<Response> {
  return setOfferUpSyncState(path, 'offerup-include', null, env);
}

async function setOfferUpSyncState(path: string, action: string, state: string | null, env: Env): Promise<Response> {
  const recordId = recordIdFromPath(path, action);
  if (recordId === null) return jsonResponse({ message: 'Missing inventory ID.' }, 400);
  if (!(await dbGetInventoryItem(String(recordId), env))) return jsonResponse({ message: 'Inventory item not found.' }, 404);
  const ok = await dbSetInventoryOfferUpSyncState(recordId, state, env);
  if (!ok) return jsonResponse({ message: 'Failed to update the item’s OfferUp sync state.' }, 500);
  return jsonResponse({ ok: true, offerUpSyncState: state });
}

// ---- offerup_ignore_list: OfferUp listings that are not CCG inventory (personal items) --------

export async function handleOfferUpIgnoreListGet(_request: Request, env: Env): Promise<Response> {
  type Row = { offerup_listing_id: string; note: string | null; created_at: string | null };
  const result = await env.DB.prepare(
    'SELECT offerup_listing_id, note, created_at FROM offerup_ignore_list ORDER BY created_at DESC'
  ).all<Row>();
  return jsonResponse({
    records: (result.results || []).map((row: Row) => ({
      offerUpListingId: row.offerup_listing_id,
      note: row.note,
      createdAt: row.created_at,
    })),
  });
}

export async function handleOfferUpIgnoreListPost(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  if (!body) return jsonResponse({ message: 'Invalid JSON payload.' }, 400);
  const offerUpListingId = resolveOfferUpListingId(body.offerUpListingId);
  if (!offerUpListingId) return jsonResponse({ message: 'Missing or invalid offerUpListingId.' }, 400);
  const note = normalizeText(body.note, '').slice(0, 500) || null;
  try {
    await env.DB.prepare(
      'INSERT INTO offerup_ignore_list (offerup_listing_id, note) VALUES (?, ?) ON CONFLICT(offerup_listing_id) DO UPDATE SET note = excluded.note'
    ).bind(offerUpListingId, note).run();
  } catch (error) {
    console.error('offerup_ignore_list insert failed', { error });
    return jsonResponse({ message: 'Failed to add to the ignore list.' }, 500);
  }
  return jsonResponse({ ok: true, offerUpListingId });
}
