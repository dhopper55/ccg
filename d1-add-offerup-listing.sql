-- OfferUp listing link, the OfferUp counterpart of fb_listing_id / cl_listing_id.
-- An OfferUp listing id on the item is the source of truth for "listed on OfferUp"; the old
-- manual sales_channel_offerup checkbox is retired (column left in place, no longer read or set
-- by the admin). Used by the admin item page and, later, an OfferUp sync tool.
--
-- On the addtl table: ccg_inventory_items is at D1's 100-column limit.
--   offerup_listing_id  the id at the end of the listing's link,
--                       https://offerup.com/item/detail/<id> (a UUID for listings posted in 2026).
--
-- Apply before deploying the Worker that reads this column:
--   cd workers/listing-evaluator && npx wrangler d1 execute listing_evaluator --remote --file=../../d1-add-offerup-listing.sql
ALTER TABLE ccg_inventory_items_addtl ADD COLUMN offerup_listing_id TEXT;
CREATE INDEX IF NOT EXISTS idx_inventory_addtl_offerup_listing_id ON ccg_inventory_items_addtl (offerup_listing_id);
