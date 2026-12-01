// Craigslist listing link for inventory items — the CL counterpart of fb_listing_id /
// fb_sync_state / fb_ignore_list (d1-add-craigslist-listing.sql). A Craigslist post id on the
// item is the source of truth for "listed on Craigslist"; the old manual sales_channel_cl
// checkbox is retired. Columns live on ccg_inventory_items_addtl (the main table is at D1's
// 100-column limit). Endpoints here are for the admin item page and the ccg-cl-sync tool.
import type { Env } from '../env.js';
import { jsonResponse, normalizeInventoryDate, currentDateYmd } from '../utils/misc.js';
import { normalizeText } from '../utils/text.js';
import { dbGetInventoryItem } from './db-core.js';
import { endGxListingForItem } from '../gx/sales.js';

export type ClPostType = 'owner' | 'dealer';

export type ClListingFields = {
  clListingId: string | null;
  clPostType: ClPostType | null;
  clPostedAt: string | null;
};

const CL_BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
};

// Craigslist post ids are numeric ("post id: 8009317569" at the bottom of every post). Accepts a
// bare id, a classic link ending in /<id>.html, or a 2026-style www.craigslist.org/view/... link
// (alphanumeric token, no id in the URL) — that one is resolved by reading the post's page.
// Returns null when the input can't be turned into a post id.
export async function resolveClListingId(raw: unknown): Promise<string | null> {
  const value = normalizeText(raw, '').trim();
  if (!value) return null;
  if (/^\d{6,12}$/.test(value)) return value;
  const classic = value.match(/\/(\d{6,12})\.html(?:[?#].*)?$/i);
  if (classic) return classic[1];
  if (!/^https?:\/\/([a-z0-9-]+\.)*craigslist\.org\//i.test(value)) return null;
  try {
    const response = await fetch(value, { headers: CL_BROWSER_HEADERS, redirect: 'follow' });
    if (!response.ok) return null;
    const html = await response.text();
    const match = html.match(/post id:\s*(\d{6,12})/i);
    return match ? match[1] : null;
  } catch (error) {
    console.warn('Craigslist post id lookup failed', { error, value });
    return null;
  }
}

export function normalizeClPostType(raw: unknown): ClPostType | null {
  const value = normalizeText(raw, '').trim().toLowerCase();
  return value === 'owner' || value === 'dealer' ? value : null;
}

// For the inventory save handlers. Returns undefined when the body doesn't carry CL fields at
// all (older clients, other callers) so the stored link is left untouched; otherwise the
// fields to store, or an error message for a link that isn't a Craigslist post.
export async function clFieldsFromBody(
  body: Record<string, unknown>,
): Promise<{ fields: ClListingFields } | { error: string } | undefined> {
  if (!('clListingId' in body)) return undefined;
  const rawId = normalizeText(body.clListingId, '').trim();
  if (!rawId) return { fields: { clListingId: null, clPostType: null, clPostedAt: null } };
  const clListingId = await resolveClListingId(rawId);
  if (!clListingId) {
    return {
      error: 'CL Listing ID must be a Craigslist post id (the "post id" number at the bottom of the post) or a link to the post.',
    };
  }
  const postedDate = normalizeInventoryDate(body.clPostedAt);
  return {
    fields: {
      clListingId,
      clPostType: normalizeClPostType(body.clPostType),
      clPostedAt: postedDate || currentDateYmd(),
    },
  };
}

export async function dbSetInventoryClListing(inventoryItemId: number, fields: ClListingFields, env: Env): Promise<boolean> {
  if (!Number.isFinite(inventoryItemId)) return false;
  try {
    await env.DB.prepare(
      `INSERT INTO ccg_inventory_items_addtl (inventory_item_id, cl_listing_id, cl_post_type, cl_posted_at, updated_at)
       VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(inventory_item_id) DO UPDATE SET
         cl_listing_id = excluded.cl_listing_id,
         cl_post_type = excluded.cl_post_type,
         cl_posted_at = excluded.cl_posted_at,
         updated_at = CURRENT_TIMESTAMP`
    ).bind(inventoryItemId, fields.clListingId, fields.clPostType, fields.clPostedAt).run();
    return true;
  } catch (error) {
    console.error('Inventory Craigslist link update failed', { error, inventoryItemId });
    return false;
  }
}

export function dbClearInventoryClListing(inventoryItemId: number, env: Env): Promise<boolean> {
  return dbSetInventoryClListing(inventoryItemId, { clListingId: null, clPostType: null, clPostedAt: null }, env);
}

export async function dbSetInventoryClSyncState(inventoryItemId: number, clSyncState: string | null, env: Env): Promise<boolean> {
  if (!Number.isFinite(inventoryItemId)) return false;
  try {
    await env.DB.prepare(
      `INSERT INTO ccg_inventory_items_addtl (inventory_item_id, cl_sync_state, updated_at)
       VALUES (?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(inventory_item_id) DO UPDATE SET
         cl_sync_state = excluded.cl_sync_state,
         updated_at = CURRENT_TIMESTAMP`
    ).bind(inventoryItemId, clSyncState).run();
    return true;
  } catch (error) {
    console.error('Inventory cl_sync_state update failed', { error, inventoryItemId });
    return false;
  }
}

async function dbMarkInventorySoldFromCl(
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
           sold_channel = 'Craigslist',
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
    return dbClearInventoryClListing(inventoryItemId, env);
  } catch (error) {
    console.error('Inventory mark-sold-from-Craigslist update failed', { error, inventoryItemId });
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

// POST /api/inventory/:id/cl-link  { clListingId, clPostType: 'owner' | 'dealer', clPostedAt? }
// Used by ccg-cl-sync after posting. Refuses to overwrite an existing link.
export async function handleInventoryClLink(request: Request, path: string, env: Env): Promise<Response> {
  const recordId = recordIdFromPath(path, 'cl-link');
  if (recordId === null) return jsonResponse({ message: 'Missing inventory ID.' }, 400);
  const body = await readJson(request);
  if (!body) return jsonResponse({ message: 'Invalid JSON payload.' }, 400);
  const clListingId = await resolveClListingId(body.clListingId);
  if (!clListingId) return jsonResponse({ message: 'Missing or invalid clListingId.' }, 400);
  const clPostType = normalizeClPostType(body.clPostType);
  if (!clPostType) return jsonResponse({ message: "clPostType must be 'owner' or 'dealer'." }, 400);

  const current = await dbGetInventoryItem(String(recordId), env);
  if (!current) return jsonResponse({ message: 'Inventory item not found.' }, 404);
  if ((current as { clListingId?: unknown }).clListingId) {
    return jsonResponse({ message: 'Item is already linked to a Craigslist post.' }, 400);
  }
  const clPostedAt = normalizeText(body.clPostedAt, '').trim() || new Date().toISOString();
  const ok = await dbSetInventoryClListing(recordId, { clListingId, clPostType, clPostedAt }, env);
  if (!ok) return jsonResponse({ message: 'Failed to save the Craigslist link.' }, 500);
  return jsonResponse({ ok: true, clListingId, clPostType, clPostedAt });
}

// POST /api/inventory/:id/cl-remove — clears the link (post deleted / expired).
export async function handleInventoryClRemove(_request: Request, path: string, env: Env): Promise<Response> {
  const recordId = recordIdFromPath(path, 'cl-remove');
  if (recordId === null) return jsonResponse({ message: 'Missing inventory ID.' }, 400);
  const current = await dbGetInventoryItem(String(recordId), env);
  if (!current) return jsonResponse({ message: 'Inventory item not found.' }, 404);
  if (!(current as { clListingId?: unknown }).clListingId) {
    return jsonResponse({ message: 'Item is not currently linked to a Craigslist post.' }, 400);
  }
  const ok = await dbClearInventoryClListing(recordId, env);
  if (!ok) return jsonResponse({ message: 'Failed to clear the Craigslist link.' }, 500);
  return jsonResponse({ ok: true, clListingId: null });
}

// POST /api/inventory/:id/cl-mark-sold  { soldDate?, sellNotes? } — sold on Craigslist. Like
// fb-mark-sold: no external API to call first; ends a GX listing best-effort.
export async function handleInventoryClMarkSold(request: Request, path: string, env: Env): Promise<Response> {
  const recordId = recordIdFromPath(path, 'cl-mark-sold');
  if (recordId === null) return jsonResponse({ message: 'Missing inventory ID.' }, 400);
  const body = (await readJson(request)) ?? {};
  const current = await dbGetInventoryItem(String(recordId), env);
  if (!current) return jsonResponse({ message: 'Inventory item not found.' }, 404);

  const ok = await dbMarkInventorySoldFromCl(recordId, {
    soldDate: normalizeInventoryDate(body.soldDate) || currentDateYmd(),
    sellNotes: normalizeText(body.sellNotes, 'Marked sold via ccg-cl-sync tool.').slice(0, 4000),
  }, env);
  if (!ok) return jsonResponse({ message: 'Failed to mark the item sold.' }, 500);
  const gxEnded = await endGxListingForItem(String(recordId), env);
  return jsonResponse({ ok: true, gxWarning: gxEnded.status === 'failed' ? gxEnded.message : null });
}

// POST /api/inventory/:id/cl-exclude — "never offer this item for Craigslist".
// POST /api/inventory/:id/cl-include — undo that.
export async function handleInventoryClExclude(_request: Request, path: string, env: Env): Promise<Response> {
  return setClSyncState(path, 'cl-exclude', 'excluded', env);
}

export async function handleInventoryClInclude(_request: Request, path: string, env: Env): Promise<Response> {
  return setClSyncState(path, 'cl-include', null, env);
}

async function setClSyncState(path: string, action: string, state: string | null, env: Env): Promise<Response> {
  const recordId = recordIdFromPath(path, action);
  if (recordId === null) return jsonResponse({ message: 'Missing inventory ID.' }, 400);
  if (!(await dbGetInventoryItem(String(recordId), env))) return jsonResponse({ message: 'Inventory item not found.' }, 404);
  const ok = await dbSetInventoryClSyncState(recordId, state, env);
  if (!ok) return jsonResponse({ message: 'Failed to update the item’s Craigslist sync state.' }, 500);
  return jsonResponse({ ok: true, clSyncState: state });
}

// ---- cl_ignore_list: Craigslist posts that are not CCG inventory (personal items) ----------

export async function handleClIgnoreListGet(_request: Request, env: Env): Promise<Response> {
  const result = await env.DB.prepare(
    'SELECT cl_listing_id, note, created_at FROM cl_ignore_list ORDER BY created_at DESC'
  ).all<{ cl_listing_id: string; note: string | null; created_at: string | null }>();
  return jsonResponse({
    records: (result.results || []).map((row: { cl_listing_id: string; note: string | null; created_at: string | null }) => ({
      clListingId: row.cl_listing_id,
      note: row.note,
      createdAt: row.created_at,
    })),
  });
}

export async function handleClIgnoreListPost(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  if (!body) return jsonResponse({ message: 'Invalid JSON payload.' }, 400);
  const clListingId = await resolveClListingId(body.clListingId);
  if (!clListingId) return jsonResponse({ message: 'Missing or invalid clListingId.' }, 400);
  const note = normalizeText(body.note, '').slice(0, 500) || null;
  try {
    await env.DB.prepare(
      'INSERT INTO cl_ignore_list (cl_listing_id, note) VALUES (?, ?) ON CONFLICT(cl_listing_id) DO UPDATE SET note = excluded.note'
    ).bind(clListingId, note).run();
  } catch (error) {
    console.error('cl_ignore_list insert failed', { error });
    return jsonResponse({ message: 'Failed to add to the ignore list.' }, 500);
  }
  return jsonResponse({ ok: true, clListingId });
}
