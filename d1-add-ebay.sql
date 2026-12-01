-- eBay channel (built like Reverb, via eBay's official Sell APIs). Phase A: connection + settings,
-- the per-item listing table, and per-CCG-category eBay defaults.
--
-- Apply before deploying the Worker that reads these tables:
--   cd workers/listing-evaluator && npx wrangler d1 execute listing_evaluator --remote --file=../../d1-add-ebay.sql

-- Single row (id = 1): the OAuth connection to the shop's eBay account plus eBay settings.
-- Tokens are AES-GCM encrypted with a key derived from the EBAY_CLIENT_SECRET Worker secret.
CREATE TABLE IF NOT EXISTS ebay_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  ru_name TEXT,                   -- the key set's redirect URL name (RuName), entered in Settings
  refresh_token_enc TEXT,
  refresh_token_expires_at TEXT,
  access_token_enc TEXT,
  access_token_expires_at TEXT,
  connected_at TEXT,
  oauth_state TEXT,               -- CSRF state for the in-flight Connect eBay redirect
  oauth_state_created_at TEXT,
  markup_percent REAL NOT NULL DEFAULT 5,   -- eBay price = CCG sale price + this %, rounded to the nearest $10 (min $10)
  payment_policy_id TEXT,
  return_policy_id TEXT,
  shipping_policy_id TEXT,        -- flat-rate shipping policy; per-item cost from CCG via shippingCostOverrides
  pickup_policy_id TEXT,          -- local-pickup-only policy, for items that don't allow shipping
  merchant_location_key TEXT,     -- eBay inventory location for the shop
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
INSERT OR IGNORE INTO ebay_settings (id) VALUES (1);

-- One row per CCG item listed on eBay (1:1, like ccg_inventory_gx_listings — the main inventory
-- table is at D1's 100-column limit). Deleted when the item comes off eBay;
-- sales_channel_ebay on the item mirrors whether a row exists.
CREATE TABLE IF NOT EXISTS ccg_inventory_ebay_listings (
  inventory_item_id INTEGER PRIMARY KEY REFERENCES ccg_inventory_items(id) ON DELETE CASCADE,
  sku TEXT NOT NULL UNIQUE,       -- eBay inventory item SKU (CCG number)
  offer_id TEXT,
  ebay_listing_id TEXT UNIQUE,    -- the live listing id (ebay.com/itm/<id>)
  ebay_status TEXT,               -- published | ended | sold
  ebay_category_id TEXT,
  aspects_json TEXT,              -- item specifics sent on create
  ebay_price REAL,                -- last price sent (CCG price + markup, rounded)
  last_error TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Default eBay category + item specifics for every item in a CCG category (set when listing,
-- reused next time).
ALTER TABLE ccg_inventory_categories ADD COLUMN ebay_category_id TEXT;
ALTER TABLE ccg_inventory_categories ADD COLUMN ebay_aspects_json TEXT;

-- eBay Marketplace Account Deletion notifications (required by eBay for production API keys).
CREATE TABLE IF NOT EXISTS ebay_account_deletion_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  payload_json TEXT NOT NULL,
  received_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
