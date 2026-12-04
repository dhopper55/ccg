import type { Env } from '../env.js';

// ccg_inventory_items sits at D1's 100-column hard limit, so any new per-item
// setting goes in this 1:1 extension table instead of a new column on the
// main table. Keyed by inventory_item_id; upsert on every inventory save.
export type InventoryItemAddtlRow = {
  inventory_item_id: number;
  fixed_shipping_amount: number;
  meta_store: number;
  fb_groups?: number | null;
  cl_listing_id?: string | null;
  cl_post_type?: string | null;
  cl_posted_at?: string | null;
  cl_sync_state?: string | null;
  offerup_listing_id?: string | null;
  offerup_sync_state?: string | null;
};

export async function dbUpsertInventoryAddtl(
  inventoryItemId: number,
  fields: { fixed_shipping_amount: number; meta_store: boolean },
  env: Env,
): Promise<boolean> {
  if (!Number.isFinite(inventoryItemId)) return false;
  try {
    await env.DB.prepare(
      `INSERT INTO ccg_inventory_items_addtl (inventory_item_id, fixed_shipping_amount, meta_store, updated_at)
       VALUES (?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(inventory_item_id) DO UPDATE SET
         fixed_shipping_amount = excluded.fixed_shipping_amount,
         meta_store = excluded.meta_store,
         updated_at = CURRENT_TIMESTAMP`
    ).bind(inventoryItemId, fields.fixed_shipping_amount, fields.meta_store ? 1 : 0).run();
    return true;
  } catch (error) {
    console.error('Inventory addtl upsert failed', { error, inventoryItemId });
    return false;
  }
}

// fb_groups: 1 music, 2 general, 3 all, 4 none (d1-add-fb-groups.sql). Only touches fb_groups.
export async function dbSetInventoryFbGroups(inventoryItemId: number, fbGroups: number, env: Env): Promise<boolean> {
  if (!Number.isFinite(inventoryItemId)) return false;
  try {
    await env.DB.prepare(
      `INSERT INTO ccg_inventory_items_addtl (inventory_item_id, fb_groups, updated_at)
       VALUES (?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(inventory_item_id) DO UPDATE SET
         fb_groups = excluded.fb_groups,
         updated_at = CURRENT_TIMESTAMP`
    ).bind(inventoryItemId, fbGroups).run();
    return true;
  } catch (error) {
    console.error('Inventory fb_groups update failed', { error, inventoryItemId });
    return false;
  }
}

export async function dbGetInventoryAddtl(inventoryItemId: number, env: Env): Promise<InventoryItemAddtlRow | null> {
  if (!Number.isFinite(inventoryItemId)) return null;
  const row = await env.DB.prepare(
    `SELECT inventory_item_id, fixed_shipping_amount, meta_store, fb_groups,
            cl_listing_id, cl_post_type, cl_posted_at, cl_sync_state, offerup_listing_id, offerup_sync_state
     FROM ccg_inventory_items_addtl
     WHERE inventory_item_id = ?`
  ).bind(inventoryItemId).first<InventoryItemAddtlRow>();
  return row ?? null;
}

// Batched lookup for list queries — avoids N+1 and, more importantly, avoids
// joining this table into the main inventory queries, several of which are
// already at D1's 100-column-per-result-set limit.
//
// D1/SQLite also caps bound parameters per query at ~100, so a caller with a
// large id list (e.g. the full active-inventory feed) is chunked into
// multiple queries here rather than pushing that constraint onto every caller.
const SQL_VARIABLE_CHUNK_SIZE = 100;

export async function dbGetInventoryAddtlForIds(
  inventoryItemIds: number[],
  env: Env,
): Promise<Map<number, InventoryItemAddtlRow>> {
  const ids = inventoryItemIds.filter((id) => Number.isFinite(id));
  const map = new Map<number, InventoryItemAddtlRow>();
  if (ids.length === 0) return map;

  for (let offset = 0; offset < ids.length; offset += SQL_VARIABLE_CHUNK_SIZE) {
    const chunk = ids.slice(offset, offset + SQL_VARIABLE_CHUNK_SIZE);
    const placeholders = chunk.map(() => '?').join(', ');
    const result = await env.DB.prepare(
      `SELECT inventory_item_id, fixed_shipping_amount, meta_store, fb_groups,
            cl_listing_id, cl_post_type, cl_posted_at, cl_sync_state, offerup_listing_id, offerup_sync_state
       FROM ccg_inventory_items_addtl
       WHERE inventory_item_id IN (${placeholders})`
    ).bind(...chunk).all<InventoryItemAddtlRow>();
    for (const row of result.results ?? []) {
      map.set(row.inventory_item_id, row);
    }
  }
  return map;
}
