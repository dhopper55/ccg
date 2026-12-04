-- For the ccg-offerup-sync tool, mirroring cl_sync_state / cl_ignore_list.
--   offerup_sync_state  'excluded' = never offer this item for OfferUp (a NO in add_all.py).
--   offerup_ignore_list OfferUp listing ids that are NOT CCG inventory (personal items).
--
-- Apply before deploying the Worker that reads these:
--   cd workers/listing-evaluator && npx wrangler d1 execute listing_evaluator --remote --file=../../d1-add-offerup-sync.sql
ALTER TABLE ccg_inventory_items_addtl ADD COLUMN offerup_sync_state TEXT;

CREATE TABLE IF NOT EXISTS offerup_ignore_list (
  offerup_listing_id TEXT PRIMARY KEY,
  note TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
