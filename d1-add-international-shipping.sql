-- International shipping (Canada first, via Reverb only; CCG checkout and Gear Exchange stay US-only).

-- Customs details on each EasyPost shipment, kept as declared for audits, claims and refusals.
--   is_international: 1 when the destination needed customs
--   customs_json:     the customs items sent to EasyPost (description, HS code, origin, value, weight)
--   eel_pfc:          'NOEEI 30.37(a)' (export filing exemption) or 'AES X########' (filed in AESDirect)
--   forms_json:       EasyPost forms returned at purchase (commercial invoice), [{type, url}]
ALTER TABLE order_shipments ADD COLUMN is_international INTEGER NOT NULL DEFAULT 0;
ALTER TABLE order_shipments ADD COLUMN customs_json TEXT;
ALTER TABLE order_shipments ADD COLUMN eel_pfc TEXT;
ALTER TABLE order_shipments ADD COLUMN forms_json TEXT;

-- Name the customs declaration is certified under (falls back to ship_from_name).
ALTER TABLE sys_info ADD COLUMN customs_signer TEXT;

-- Reverb listing choices that must survive CCG "Save Changes" syncs, which rebuild the Reverb
-- description and flat/free shipping rates from CCG data. ccg_inventory_items is at D1's
-- 100-column limit, so these live in their own table.
--   final_sale:        final-sale note in the Reverb description: 0 none, 1 all sales, 2 international (non-US) only
--   ships_to_canada:   listing is offered to Canada (adds the duties note to the description)
--   ca_shipping_cents: Canada rate on flat/free listings; calculated listings take Canada's
--                      rate from the Reverb shipping profile, so this stays NULL for them
CREATE TABLE IF NOT EXISTS reverb_listing_options (
  inventory_item_id INTEGER PRIMARY KEY REFERENCES ccg_inventory_items(id) ON DELETE CASCADE,
  final_sale INTEGER NOT NULL DEFAULT 0,
  ships_to_canada INTEGER NOT NULL DEFAULT 0,
  ca_shipping_cents INTEGER,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
