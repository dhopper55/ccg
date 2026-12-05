-- Channel queue: listing work for the "offline" sales channels (no API we can call on save):
-- OfferUp, Facebook Marketplace, Craigslist. The CCG Agent works through it oldest first, one
-- event at a time. See ccg-agent/ARCHITECTURE.md §3.10.
--
-- Separate from agent_jobs on purpose: it's a per-item history of channel work, and later phases
-- add channel rules (per-channel pacing, merging repeated updates, a delete cancelling a pending
-- add) that don't belong in the generic job queue.
--
--   type          offerup_item_add|update|delete, fbm_item_add|update|delete, cl_item_add|update|delete
--   channel       offerup | fbm | cl (the type's prefix; for filtering)
--   status        queued -> processing -> success | failed;  queued -> cancelled (in Admin)
--                 "processed" = success, failed or cancelled; the result is success or not.
--   result_message  'success', or the error
--   claimed_by    agent_instances.id that took it; claimed_at / finished_at in epoch ms
--   requeued_from the failed event this one was copied from by Requeue (the original is kept)
--
-- The poll interval is agent_settings key 'channel_poll_seconds' (default 60; set in Admin).
--
-- Apply before deploying the Worker that reads it:
--   cd workers/listing-evaluator && npx wrangler d1 execute listing_evaluator --remote --file=../../d1-add-channel-queue.sql
CREATE TABLE IF NOT EXISTS channel_queue (
  id                 TEXT PRIMARY KEY,
  type               TEXT NOT NULL,
  channel            TEXT NOT NULL,
  inventory_item_id  INTEGER NOT NULL,
  ccg_number         TEXT NOT NULL,
  status             TEXT NOT NULL DEFAULT 'queued'
                       CHECK (status IN ('queued', 'processing', 'success', 'failed', 'cancelled')),
  result_message     TEXT,
  created_at         INTEGER NOT NULL,
  created_by         TEXT,
  claimed_by         TEXT,
  claimed_at         INTEGER,
  finished_at        INTEGER,
  requeued_from      TEXT
);
CREATE INDEX IF NOT EXISTS idx_channel_queue_status ON channel_queue (status, created_at);
CREATE INDEX IF NOT EXISTS idx_channel_queue_item ON channel_queue (inventory_item_id, created_at);
CREATE INDEX IF NOT EXISTS idx_channel_queue_created ON channel_queue (created_at DESC);
