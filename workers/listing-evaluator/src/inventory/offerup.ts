// OfferUp listing link for inventory items, the OfferUp counterpart of fb_listing_id /
// cl_listing_id (d1-add-offerup-listing.sql). An OfferUp listing id on the item is the source of
// truth for "listed on OfferUp"; the old manual sales_channel_offerup checkbox is retired. The
// column lives on ccg_inventory_items_addtl (the main table is at D1's 100-column limit).
import type { Env } from '../env.js';
import { normalizeText } from '../utils/text.js';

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
