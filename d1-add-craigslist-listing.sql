-- Craigslist listing link, mirroring fb_listing_id / fb_sync_state / fb_ignore_list for FBM.
-- A Craigslist post id on the item is the source of truth for "listed on Craigslist"; the old
-- manual sales_channel_cl checkbox is retired (column left in place, no longer read or set by the
-- admin). Used by the admin item page and, later, the ccg-cl-sync tool.
--
-- On the addtl table: ccg_inventory_items is at D1's 100-column limit.
--   cl_listing_id  Craigslist's numeric "post id" (shown at the bottom of every post). A bare id
--                  resolves via https://denver.craigslist.org/msg/d/x/<id>.html (301 to the post).
--   cl_post_type   'owner' (free) or 'dealer' ($5). Chosen per item when listing; no default.
--   cl_posted_at   when the current post went up (ISO timestamp); for renew/repost tracking.
--   cl_sync_state  'excluded' = never offer this item for Craigslist (like fb_sync_state).
--
-- Apply before deploying the Worker that reads these columns:
--   cd workers/listing-evaluator && npx wrangler d1 execute listing_evaluator --remote --file=../../d1-add-craigslist-listing.sql
ALTER TABLE ccg_inventory_items_addtl ADD COLUMN cl_listing_id TEXT;
ALTER TABLE ccg_inventory_items_addtl ADD COLUMN cl_post_type TEXT CHECK (cl_post_type IN ('owner', 'dealer'));
ALTER TABLE ccg_inventory_items_addtl ADD COLUMN cl_posted_at TEXT;
ALTER TABLE ccg_inventory_items_addtl ADD COLUMN cl_sync_state TEXT;
CREATE INDEX IF NOT EXISTS idx_inventory_addtl_cl_listing_id ON ccg_inventory_items_addtl (cl_listing_id);

-- Craigslist post ids that are NOT CCG inventory (personal items listed on CL only).
CREATE TABLE IF NOT EXISTS cl_ignore_list (
  cl_listing_id TEXT PRIMARY KEY,
  note TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
