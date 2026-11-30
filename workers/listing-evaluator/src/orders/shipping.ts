// Order shipping, phase 1: EasyPost rate quotes, manual tracking entry, package templates,
// and the EasyPost test/prod + ship-from settings. Buying labels comes next.
//
// EasyPost API keys are Worker secrets (EASYPOST_API_KEY_TEST / EASYPOST_API_KEY_PROD);
// sys_info.use_easypost_test picks which one is used.
import type { Env } from '../env.js';
import { normalizeText } from '../utils/text.js';
import { jsonResponse, numberOrZero, parseOptionalPositiveInt } from '../utils/misc.js';
import { dbRecordOrderEvent } from './db.js';
import { logOrderError, describeError } from './manual.js';
import { markReverbOrderShipped } from '../inventory/reverb-listing.js';
import { addGxOrderTracking } from '../gx/api.js';

const EASYPOST_API = 'https://api.easypost.com/v2';
// Statuses that mean a label exists (bought here or elsewhere).
const SHIPPED_STATUSES = ['purchased', 'manual'];
const KNOWN_CARRIERS = ['USPS', 'UPS', 'FedEx'];

// EasyPost carrier account names vary ("FedExDefault", "UPSDAP", "USPS"); group them into
// the three carriers we ship with. Anything else (DHL eCommerce, Canada Post, export
// accounts) returns null and is left out of quotes.
export function carrierFamily(carrier: string): 'USPS' | 'UPS' | 'FedEx' | null {
  const value = carrier.trim().toLowerCase();
  if (value.startsWith('usps')) return 'USPS';
  if (value.startsWith('fedex')) return 'FedEx';
  if (value.startsWith('ups')) return 'UPS';
  return null;
}

// ---- International ----------------------------------------------------------------------
// Only Reverb orders can be international (CCG checkout and Gear Exchange are US-only), but
// the shipping code goes by the destination country, not the channel.

// US states and territories ship without customs.
const DOMESTIC_COUNTRIES = new Set(['US', 'PR', 'VI', 'GU', 'AS', 'MP', 'UM']);

export function isInternationalCountry(country: string): boolean {
  return !DOMESTIC_COUNTRIES.has((country || 'US').trim().toUpperCase());
}

// US export filing (EEI in AESDirect) is required when one Schedule B / HS number on a shipment
// is over $2,500 — except to Canada, which is exempt at any value (15 CFR 30.36).
const EEI_THRESHOLD_CENTS = 250_000;
const ITN_PATTERN = /^X\d{14}$/;

const CANADA_PROVINCES: Record<string, string> = {
  alberta: 'AB', 'british columbia': 'BC', manitoba: 'MB', 'new brunswick': 'NB',
  'newfoundland and labrador': 'NL', newfoundland: 'NL', 'nova scotia': 'NS', ontario: 'ON',
  'prince edward island': 'PE', quebec: 'QC', 'québec': 'QC', saskatchewan: 'SK',
  'northwest territories': 'NT', nunavut: 'NU', yukon: 'YT',
};

// Carriers want Canadian provinces as two-letter codes and postal codes as "K1A 0B1".
function normalizeRegionForCountry(country: string, state: string, postalCode: string): { state: string; zip: string } {
  if (country !== 'CA') return { state, zip: postalCode };
  const code = CANADA_PROVINCES[state.trim().toLowerCase()] || state.trim().toUpperCase();
  const compact = postalCode.replace(/\s+/g, '').toUpperCase();
  return { state: code, zip: /^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(compact) ? `${compact.slice(0, 3)} ${compact.slice(3)}` : postalCode.trim() };
}

export type CustomsItem = {
  description: string;
  quantity: number;
  valueCents: number;
  weightOz: number;
  hsTariffNumber: string;
  originCountry: string;
};

// Best guess at a customs description + 6-digit HS code from the CCG category; the panel
// shows it for confirmation before anything is sent.
function guessCustomsFromCategory(categoryPath: string, title: string, condition: string): { description: string; hsTariffNumber: string } {
  const text = `${categoryPath} ${title}`.toLowerCase();
  const used = /^new\b/i.test(condition.trim()) ? '' : 'Used ';
  const pick = (description: string, hsTariffNumber: string) => ({ description: `${used}${description}`, hsTariffNumber });
  if (/\b(case|gig ?bag)\b/.test(text)) return pick('instrument case', '420299');
  if (/\b(pedal|effects?|stompbox)\b/.test(text)) return pick('guitar effects pedal', '854370');
  if (/\b(cab|cabinet)\b/.test(text)) return pick('guitar speaker cabinet', '851822');
  if (/\b(amp|amps|amplifier|combo|head)\b/.test(text)) return pick('guitar amplifier', '851840');
  if (/\b(acoustic|classical|dreadnought|ukulele|mandolin|banjo|violin)\b/.test(text)) {
    return pick(/\bbass\b/.test(text) ? 'acoustic bass guitar' : /\b(ukulele|mandolin|banjo|violin)\b/.test(text) ? 'string instrument' : 'acoustic guitar', '920290');
  }
  if (/\bbass\b/.test(text)) return pick('electric bass guitar', '920790');
  if (/\bguitars?\b/.test(text)) return pick('electric guitar', '920790');
  return { description: '', hsTariffNumber: '' };
}

// Customs lines prefilled from the order: what the buyer paid for each item (from its payment
// row, less shipping and tax), plus a description / HS code guessed from the category.
export async function dbGetCustomsDefaults(
  orderId: string,
  env: Env,
): Promise<Array<CustomsItem & { title: string; inventoryItemId: number | null }>> {
  const result = await env.DB.prepare(
    `SELECT oi.*, i.ccg_number,
            CASE
              WHEN gp.id IS NOT NULL THEN gp.name || ' > ' || p.name || ' > ' || c.name
              WHEN p.id IS NOT NULL THEN p.name || ' > ' || c.name
              ELSE c.name
            END AS category_path,
            (SELECT SUM(op.gross_cents - op.shipping_charged_cents - op.tax_cents)
               FROM order_payments op
              WHERE op.order_id = oi.order_id AND op.inventory_item_id = oi.inventory_item_id
                AND op.status <> 'refunded') AS paid_item_cents
     FROM order_items oi
     LEFT JOIN ccg_inventory_items i ON i.id = oi.inventory_item_id
     LEFT JOIN ccg_inventory_categories c ON c.id = i.category_id
     LEFT JOIN ccg_inventory_categories p ON p.id = c.parent_id
     LEFT JOIN ccg_inventory_categories gp ON gp.id = p.parent_id
     WHERE oi.order_id = ?
     ORDER BY oi.rowid`
  ).bind(orderId).all<Record<string, unknown>>();
  return (result.results ?? []).map((row: Record<string, unknown>) => {
    const title = normalizeText(row.item_title_snapshot ?? row.title_snapshot, 'Item');
    const quantity = Math.max(1, Number(row.quantity || 1) || 1);
    const paid = Number(row.paid_item_cents);
    const lineCents = Number(row.subtotal_cents ?? 0) || Number(row.unit_price_cents ?? row.unit_amount_cents ?? 0) * quantity;
    const guess = guessCustomsFromCategory(
      normalizeText(row.category_path, ''),
      title,
      normalizeText(row.item_condition_snapshot ?? row.condition_snapshot, ''),
    );
    return {
      inventoryItemId: row.inventory_item_id == null ? null : Number(row.inventory_item_id),
      title,
      description: guess.description,
      quantity,
      valueCents: Number.isFinite(paid) && paid > 0 ? Math.round(paid) : Math.max(0, Math.round(lineCents)),
      weightOz: 0,
      hsTariffNumber: guess.hsTariffNumber,
      originCountry: '',
    };
  });
}

// Validates the customs lines sent with an international quote and works out the export
// filing line (eel_pfc). Returns an error message string on bad input.
function parseCustoms(
  raw: unknown,
  country: string,
  parcelWeightOz: number,
): { items: CustomsItem[]; eelPfc: string } | string {
  const customs = raw && typeof raw === 'object' ? raw as Record<string, unknown> : null;
  const rawItems = Array.isArray(customs?.items) ? customs!.items as Array<Record<string, unknown>> : [];
  if (rawItems.length === 0) return 'Fill in the customs details for each item.';
  if (rawItems.length > 20) return 'At most 20 customs lines.';
  const items: CustomsItem[] = [];
  for (const [index, entry] of rawItems.entries()) {
    const line = `Customs line ${index + 1}`;
    const description = normalizeText(entry?.description, '').slice(0, 45);
    const quantity = Math.round(Number(entry?.quantity));
    const valueCents = Math.round(Number(entry?.valueCents));
    const weightOz = Math.round(Number(entry?.weightOz) * 10) / 10;
    const hsTariffNumber = normalizeText(entry?.hsTariffNumber, '').replace(/[.\s-]/g, '');
    const originCountry = normalizeText(entry?.originCountry, '').toUpperCase();
    if (!description) return `${line}: enter a description (e.g. "Used electric guitar").`;
    if (!Number.isFinite(quantity) || quantity < 1) return `${line}: quantity must be at least 1.`;
    if (!Number.isFinite(valueCents) || valueCents < 100 || valueCents > 100_000_000) return `${line}: enter the value the buyer paid.`;
    if (!Number.isFinite(weightOz) || weightOz <= 0) return `${line}: enter a weight.`;
    if (!/^\d{6,10}$/.test(hsTariffNumber)) return `${line}: the HS code must be 6 to 10 digits.`;
    if (!/^[A-Z]{2}$/.test(originCountry)) return `${line}: origin must be a 2-letter country code (US, MX, JP, KR, CN, ID…).`;
    items.push({ description, quantity, valueCents, weightOz, hsTariffNumber, originCountry });
  }
  const totalItemOz = items.reduce((sum, item) => sum + item.weightOz, 0);
  if (totalItemOz > parcelWeightOz + 0.5) return 'The customs item weights add up to more than the package weight.';

  if (country === 'CA') return { items, eelPfc: 'NOEEI 30.36' };
  const perCode = new Map<string, number>();
  for (const item of items) perCode.set(item.hsTariffNumber, (perCode.get(item.hsTariffNumber) ?? 0) + item.valueCents);
  const needsFiling = [...perCode.values()].some((cents) => cents > EEI_THRESHOLD_CENTS);
  if (!needsFiling) return { items, eelPfc: 'NOEEI 30.37(a)' };
  const itn = normalizeText(customs?.itn, '').toUpperCase().replace(/^AES\s*/, '').replace(/\s+/g, '');
  if (!ITN_PATTERN.test(itn)) {
    return 'Over $2,500 under one HS code: file the export in AESDirect first, then enter its ITN (X followed by 14 digits).';
  }
  return { items, eelPfc: `AES ${itn}` };
}

async function getCustomsSigner(env: Env, fallback: string): Promise<string> {
  const row = await env.DB.prepare('SELECT customs_signer FROM sys_info ORDER BY id LIMIT 1')
    .first<{ customs_signer: string | null }>().catch(() => null);
  return normalizeText(row?.customs_signer, '') || fallback;
}

type ShipFrom = {
  name: string;
  company: string;
  street1: string;
  street2: string;
  city: string;
  state: string;
  zip: string;
  phone: string;
};

type EasyPostConfig = {
  useTest: boolean;
  apiKey: string;
  testKeyConfigured: boolean;
  prodKeyConfigured: boolean;
  shipFrom: ShipFrom;
};

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await request.json();
    return body && typeof body === 'object' ? body as Record<string, unknown> : {};
  } catch {
    return null;
  }
}

// Validation exit: the event name documents which check rejected the request.
function reject(_event: string, message: string, status: number, _data: Record<string, unknown> = {}): Response {
  return jsonResponse({ message }, status);
}

export async function getEasyPostConfig(env: Env): Promise<EasyPostConfig> {
  const row = await env.DB.prepare(
    `SELECT use_easypost_test, ship_from_name, ship_from_company, ship_from_street1, ship_from_street2,
            ship_from_city, ship_from_state, ship_from_zip, ship_from_phone
     FROM sys_info ORDER BY id LIMIT 1`
  ).first<Record<string, unknown>>().catch(() => null);
  const useTest = row ? Number(row.use_easypost_test ?? 1) !== 0 : true;
  const testKey = normalizeText(env.EASYPOST_API_KEY_TEST, '');
  const prodKey = normalizeText(env.EASYPOST_API_KEY_PROD, '');
  return {
    useTest,
    apiKey: useTest ? testKey : prodKey,
    testKeyConfigured: Boolean(testKey),
    prodKeyConfigured: Boolean(prodKey),
    shipFrom: {
      name: normalizeText(row?.ship_from_name, ''),
      company: normalizeText(row?.ship_from_company, ''),
      street1: normalizeText(row?.ship_from_street1, ''),
      street2: normalizeText(row?.ship_from_street2, ''),
      city: normalizeText(row?.ship_from_city, ''),
      state: normalizeText(row?.ship_from_state, ''),
      zip: normalizeText(row?.ship_from_zip, ''),
      phone: normalizeText(row?.ship_from_phone, ''),
    },
  };
}

async function easyPostRequest(
  config: EasyPostConfig,
  path: string,
  body: Record<string, unknown>,
): Promise<{ ok: true; data: Record<string, any> } | { ok: false; status: number; message: string }> {
  const response = await fetch(`${EASYPOST_API}${path}`, {
    method: 'POST',
    headers: {
      authorization: `Basic ${btoa(`${config.apiKey}:`)}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, any>;
  if (!response.ok) {
    const fieldErrors = Array.isArray(data?.error?.errors)
      ? data.error.errors.map((e: any) => normalizeText(e?.message ?? e?.field, '')).filter(Boolean).join('; ')
      : '';
    const message = [normalizeText(data?.error?.message, `EasyPost request failed (${response.status})`), fieldErrors]
      .filter(Boolean).join(' — ');
    logOrderError('easypost.error', { path, status: response.status, code: data?.error?.code ?? null, message });
    return { ok: false, status: response.status, message };
  }
  return { ok: true, data };
}

// ---- Order shipping state --------------------------------------------------------------

export function orderNeedsShipping(order: Record<string, unknown>): boolean {
  return normalizeText(order.fulfillment_type, '') === 'ship' || Number(order.shipping_address_required || 0) === 1;
}

export function carrierTrackingUrl(carrier: string, trackingCode: string): string | null {
  const code = encodeURIComponent(trackingCode.trim());
  if (!code) return null;
  switch (carrier.toLowerCase()) {
    case 'usps':
      return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${code}`;
    case 'ups':
      return `https://www.ups.com/track?tracknum=${code}`;
    case 'fedex':
      return `https://www.fedex.com/fedextrack/?trknbr=${code}`;
    default:
      return null;
  }
}

function mapShipment(row: Record<string, unknown>): Record<string, unknown> {
  const carrier = normalizeText(row.carrier, '');
  const trackingCode = normalizeText(row.tracking_code, '');
  return {
    id: Number(row.id),
    status: normalizeText(row.status, ''),
    isTest: Number(row.is_test || 0) === 1,
    carrier,
    service: normalizeText(row.service, ''),
    trackingCode,
    trackingUrl: carrierTrackingUrl(carrier, trackingCode),
    labelCostCents: row.label_cost_cents == null ? null : numberOrZero(row.label_cost_cents),
    insuredValueCents: row.insured_value_cents == null ? null : numberOrZero(row.insured_value_cents),
    insuranceCostCents: row.insurance_cost_cents == null ? null : numberOrZero(row.insurance_cost_cents),
    hasLabel: Boolean(normalizeText(row.label_url, '')),
    lengthIn: row.length_in == null ? null : Number(row.length_in),
    widthIn: row.width_in == null ? null : Number(row.width_in),
    heightIn: row.height_in == null ? null : Number(row.height_in),
    weightOz: row.weight_oz == null ? null : Number(row.weight_oz),
    signatureConfirmation: Number(row.signature_confirmation || 0) === 1,
    shipDate: normalizeText(row.ship_date, ''),
    shippedAt: normalizeText(row.shipped_at, ''),
    createdAt: normalizeText(row.created_at, ''),
    channelPushStatus: normalizeText(row.channel_push_status, '') || null,
    channelPushMessage: normalizeText(row.channel_push_message, ''),
    channelPushedAt: normalizeText(row.channel_pushed_at, ''),
    isInternational: Number(row.is_international || 0) === 1,
    eelPfc: normalizeText(row.eel_pfc, ''),
    hasCommercialInvoice: Boolean(commercialInvoiceUrl(row)),
  };
}

// The commercial invoice EasyPost returned at purchase (UPS / FedEx international), if any.
function commercialInvoiceUrl(row: Record<string, unknown>): string {
  try {
    const forms = JSON.parse(normalizeText(row.forms_json, '[]')) as Array<{ type?: string; url?: string }>;
    return normalizeText(forms.find((form) => form?.type === 'commercial_invoice')?.url, '');
  } catch {
    return '';
  }
}

export async function dbGetOrderShippingSummary(
  order: Record<string, unknown>,
  env: Env,
): Promise<Record<string, unknown>> {
  const orderId = normalizeText(order.id, '');
  const needsShipping = orderNeedsShipping(order);
  if (!needsShipping) return { needsShipping: false, shipped: false, shipment: null, labelCostCents: 0 };
  const shipped = await env.DB.prepare(
    `SELECT * FROM order_shipments
     WHERE order_id = ? AND status IN ('purchased', 'manual') AND COALESCE(tracking_code, '') <> ''
     ORDER BY id DESC LIMIT 1`
  ).bind(orderId).first<Record<string, unknown>>().catch(() => null);
  const labelCosts = await dbGetOrderLabelCostTotals([orderId], env);
  const isReverb = normalizeText(order.channel, '') === 'reverb';
  const isGx = normalizeText(order.channel, '') === 'gear_exchange';
  const country = (normalizeText(order.shipping_address_country, '') || 'US').toUpperCase();
  const international = !shipped && isInternationalCountry(country)
    ? {
      country,
      recipientPhone: normalizeText(order.shipping_phone, '') || normalizeText(order.customer_phone, ''),
      // Canada is exempt from US export filing; elsewhere it's needed over $2,500 per HS code.
      exportFilingThresholdCents: country === 'CA' ? null : EEI_THRESHOLD_CENTS,
      customsItems: await dbGetCustomsDefaults(orderId, env).catch((error) => {
        logOrderError('shipping.customs_defaults_failed', { orderId, ...describeError(error) });
        return [];
      }),
    }
    : null;
  // What the buyer paid for the goods (payments less shipping and tax). The order subtotal is
  // 0 on marketplace orders, so this is what insurance and the shipping help text go by.
  const itemValue = await env.DB.prepare(
    `SELECT COALESCE(SUM(gross_cents - shipping_charged_cents - tax_cents), 0) AS cents
     FROM order_payments WHERE order_id = ? AND status <> 'refunded'`
  ).bind(orderId).first<{ cents: number }>().catch(() => null);
  return {
    needsShipping: true,
    itemValueCents: Math.max(0, Number(itemValue?.cents || 0)),
    international,
    shipped: Boolean(shipped),
    shipment: shipped ? mapShipment(shipped) : null,
    labelCostCents: labelCosts.get(orderId) ?? 0,
    // Reverb orders get marked shipped on Reverb when a label is bought / tracking entered.
    reverb: isReverb
      ? {
        orderNumber: normalizeText(order.channel_order_ref, ''),
        // Labels bought on Reverb are already known to Reverb.
        applies: !(shipped && normalizeText(shipped.notes, '').startsWith('Label bought on Reverb')),
      }
      : null,
    // Gear Exchange orders get tracking sent to GX when a label is bought / tracking entered.
    gearExchange: isGx
      ? {
        orderNumber: normalizeText(order.channel_order_ref, ''),
        // Tracking that came from GX is already known to GX.
        applies: !(shipped && normalizeText(shipped.notes, '').startsWith('Tracking from Gear Exchange')),
      }
      : null,
  };
}

// Order ids (of those given) that have a shipment with a tracking number: i.e. shipped.
export async function dbGetShippedOrderIds(orderIds: string[], env: Env): Promise<Set<string>> {
  const shipped = new Set<string>();
  if (orderIds.length === 0) return shipped;
  try {
    const result = await env.DB.prepare(
      `SELECT DISTINCT order_id
       FROM order_shipments
       WHERE order_id IN (${orderIds.map(() => '?').join(', ')})
         AND status IN (${SHIPPED_STATUSES.map(() => '?').join(', ')})
         AND COALESCE(tracking_code, '') <> ''`
    ).bind(...orderIds, ...SHIPPED_STATUSES).all<Record<string, unknown>>();
    for (const row of result.results ?? []) shipped.add(normalizeText(row.order_id, ''));
  } catch (error) {
    logOrderError('shipping.shipped_ids_failed', { orderCount: orderIds.length, ...describeError(error) });
  }
  return shipped;
}

// Label costs (bought here or entered manually) come off each order's net payout.
export async function dbGetOrderLabelCostTotals(orderIds: string[], env: Env): Promise<Map<string, number>> {
  const totals = new Map<string, number>();
  if (orderIds.length === 0) return totals;
  try {
    const result = await env.DB.prepare(
      `SELECT order_id, COALESCE(SUM(label_cost_cents), 0) AS cost
       FROM order_shipments
       WHERE order_id IN (${orderIds.map(() => '?').join(', ')})
         AND status IN (${SHIPPED_STATUSES.map(() => '?').join(', ')})
       GROUP BY order_id`
    ).bind(...orderIds, ...SHIPPED_STATUSES).all<Record<string, unknown>>();
    for (const row of result.results ?? []) {
      totals.set(normalizeText(row.order_id, ''), numberOrZero(row.cost));
    }
  } catch (error) {
    logOrderError('shipping.label_cost_totals_failed', { orderCount: orderIds.length, ...describeError(error) });
  }
  return totals;
}

async function loadShippableOrder(orderId: string, env: Env): Promise<Record<string, unknown> | Response> {
  const order = await env.DB.prepare('SELECT * FROM orders WHERE id = ? LIMIT 1')
    .bind(normalizeText(orderId, '').slice(0, 100)).first<Record<string, unknown>>();
  if (!order) return reject('shipping.order', 'Order not found.', 404, { orderId });
  if (!orderNeedsShipping(order)) return reject('shipping.order', 'This order is not marked for shipping.', 400, { orderId });
  const already = await env.DB.prepare(
    `SELECT id FROM order_shipments
     WHERE order_id = ? AND status IN ('purchased', 'manual') AND COALESCE(tracking_code, '') <> '' LIMIT 1`
  ).bind(normalizeText(order.id, '')).first<{ id: number }>();
  if (already) return reject('shipping.order', 'This order is already shipped.', 409, { orderId, shipmentId: already.id });
  return order;
}

// ---- Quote -----------------------------------------------------------------------------

function parsePackage(body: Record<string, unknown>): { lengthIn: number; widthIn: number; heightIn: number; weightOz: number } | string {
  const lengthIn = Number(body.lengthIn);
  const widthIn = Number(body.widthIn);
  const heightIn = Number(body.heightIn);
  const weightOz = Number(body.weightOz);
  const dims = [lengthIn, widthIn, heightIn];
  if (dims.some((value) => !Number.isFinite(value) || value <= 0 || value > 150)) {
    return 'Length, width and height must each be between 0 and 150 inches.';
  }
  if (!Number.isFinite(weightOz) || weightOz <= 0 || weightOz > 150 * 16) {
    return 'Weight must be more than 0 and at most 150 lb.';
  }
  return {
    lengthIn: Math.round(lengthIn * 10) / 10,
    widthIn: Math.round(widthIn * 10) / 10,
    heightIn: Math.round(heightIn * 10) / 10,
    weightOz: Math.round(weightOz * 10) / 10,
  };
}

// EasyPost customs_info. Values and weights are line totals; undeliverable parcels come back.
async function buildCustomsInfo(customs: { items: CustomsItem[]; eelPfc: string }, env: Env, shipFromName: string): Promise<Record<string, unknown>> {
  return {
    contents_type: 'merchandise',
    customs_certify: true,
    customs_signer: await getCustomsSigner(env, shipFromName),
    eel_pfc: customs.eelPfc,
    non_delivery_option: 'return',
    restriction_type: 'none',
    customs_items: customs.items.map((item) => ({
      description: item.description,
      quantity: item.quantity,
      value: (item.valueCents / 100).toFixed(2),
      currency: 'USD',
      weight: item.weightOz,
      hs_tariff_number: item.hsTariffNumber,
      origin_country: item.originCountry,
    })),
  };
}

// POST /api/admin-v2/orders/:id/shipping/quote
export async function handleAdminV2OrderShippingQuote(request: Request, orderId: string, env: Env): Promise<Response> {
  try {
    const order = await loadShippableOrder(orderId, env);
    if (order instanceof Response) return order;
    const body = await readJson(request);
    if (!body) return reject('shipping.quote', 'Invalid JSON payload.', 400, { orderId });

    const pkg = parsePackage(body);
    if (typeof pkg === 'string') return reject('shipping.quote', pkg, 400, { orderId, body });
    const signature = body.signatureConfirmation === true;
    const shipDate = normalizeText(body.shipDate, '');
    if (shipDate && !/^\d{4}-\d{2}-\d{2}$/.test(shipDate)) return reject('shipping.quote', 'Ship date must be YYYY-MM-DD.', 400, { orderId, shipDate });
    const templateId = parseOptionalPositiveInt(body.templateId);

    const config = await getEasyPostConfig(env);
    if (!config.apiKey) {
      return reject('shipping.quote', `The EasyPost ${config.useTest ? 'test' : 'production'} API key is not set up yet.`, 503, { orderId });
    }
    const from = config.shipFrom;
    if (!from.street1 || !from.city || !from.state || !from.zip || !from.phone) {
      return reject('shipping.quote', 'Set the ship-from address and phone in System Settings first.', 503, { orderId });
    }

    const toName = normalizeText(order.shipping_name, '') || normalizeText(order.customer_name, '');
    const country = (normalizeText(order.shipping_address_country, '') || 'US').toUpperCase();
    const international = isInternationalCountry(country);
    const region = normalizeRegionForCountry(
      country,
      normalizeText(order.shipping_address_state, ''),
      normalizeText(order.shipping_address_postal_code, ''),
    );
    // Customs needs the buyer's own phone, so international orders never fall back to the
    // shop's; one typed into the quote dialog is saved onto the order.
    const typedPhone = normalizeText(body.recipientPhone, '').slice(0, 30);
    const buyerPhone = typedPhone || normalizeText(order.shipping_phone, '') || normalizeText(order.customer_phone, '');
    if (international && !buyerPhone) {
      return reject('shipping.quote', 'International shipments need the buyer\'s phone number for customs. Ask the buyer through Reverb and enter it.', 400, { orderId });
    }
    if (typedPhone && typedPhone !== normalizeText(order.shipping_phone, '')) {
      await env.DB.prepare('UPDATE orders SET shipping_phone = ?, updated_at = ? WHERE id = ?')
        .bind(typedPhone, new Date().toISOString(), normalizeText(order.id, '')).run();
    }
    const to = {
      name: toName,
      street1: normalizeText(order.shipping_address_line1, ''),
      street2: normalizeText(order.shipping_address_line2, ''),
      city: normalizeText(order.shipping_address_city, ''),
      state: region.state,
      zip: region.zip,
      country,
      // Some UPS/FedEx services require a recipient phone; domestic falls back to the shop's.
      phone: buyerPhone || from.phone,
      ...(international && normalizeText(order.customer_email, '') ? { email: normalizeText(order.customer_email, '') } : {}),
    };
    if (!to.name || !to.street1 || !to.city || !to.state || !to.zip) {
      return reject('shipping.quote', 'The order is missing part of its ship-to name or address.', 400, {
        orderId,
        missing: Object.entries(to).filter(([key, value]) => !value && key !== 'street2').map(([key]) => key),
      });
    }

    let customs: { items: CustomsItem[]; eelPfc: string } | null = null;
    if (international) {
      const parsed = parseCustoms(body.customs, country, pkg.weightOz);
      if (typeof parsed === 'string') return reject('shipping.quote', parsed, 400, { orderId });
      customs = parsed;
    }

    // Verify the destination first: catches typos and tells us residential vs commercial.
    const verified = await easyPostRequest(config, '/addresses', { address: to, verify: ['delivery'] });
    if (!verified.ok) return jsonResponse({ message: `Address check failed: ${verified.message}` }, 502);
    const delivery = verified.data?.verifications?.delivery ?? {};
    const addressVerified = delivery.success === true;
    const verificationMessage = addressVerified
      ? ''
      : (Array.isArray(delivery.errors) ? delivery.errors.map((e: any) => normalizeText(e?.message, '')).filter(Boolean).join('; ') : '')
        || 'EasyPost could not confirm this address.';
    const residential = verified.data?.residential == null ? null : Boolean(verified.data.residential);

    const options: Record<string, unknown> = { label_format: 'PDF', label_size: '4x6' };
    if (signature) options.delivery_confirmation = 'SIGNATURE';
    if (shipDate) options.label_date = `${shipDate}T18:00:00Z`;
    // Print the CCG order number (e.g. CCG-20261130123456-ABC123) on the label itself;
    // `reference` below is only stored on the shipment, not printed.
    const orderNumber = normalizeText(order.order_number, '');
    if (orderNumber) options.print_custom_1 = orderNumber.slice(0, 35);
    const created = await easyPostRequest(config, '/shipments', {
      shipment: {
        to_address: { id: verified.data.id },
        from_address: {
          name: from.name,
          company: from.company,
          street1: from.street1,
          street2: from.street2,
          city: from.city,
          state: from.state,
          zip: from.zip,
          country: 'US',
          phone: from.phone,
        },
        parcel: { length: pkg.lengthIn, width: pkg.widthIn, height: pkg.heightIn, weight: pkg.weightOz },
        options,
        reference: normalizeText(order.order_number, ''),
        ...(customs ? { customs_info: await buildCustomsInfo(customs, env, from.name) } : {}),
      },
    });
    if (!created.ok) return jsonResponse({ message: `Getting rates failed: ${created.message}` }, 502);

    const rates = (Array.isArray(created.data.rates) ? created.data.rates : [])
      .filter((rate: any) => carrierFamily(normalizeText(rate.carrier, '')) != null)
      .map((rate: any) => ({
        id: normalizeText(rate.id, ''),
        carrier: carrierFamily(normalizeText(rate.carrier, '')) as string,
        carrierAccount: normalizeText(rate.carrier, ''),
        service: normalizeText(rate.service, ''),
        rateCents: Math.round(Number(rate.rate) * 100),
        deliveryDays: rate.delivery_days == null ? null : Number(rate.delivery_days),
        deliveryDate: normalizeText(rate.delivery_date, ''),
      }))
      .filter((rate: { rateCents: number }) => Number.isFinite(rate.rateCents))
      .sort((a: { rateCents: number }, b: { rateCents: number }) => a.rateCents - b.rateCents);
    // Carrier-level problems come back as messages; only USPS / UPS / FedEx ones matter here.
    const carrierMessages = (Array.isArray(created.data.messages) ? created.data.messages : [])
      .filter((m: any) => carrierFamily(normalizeText(m?.carrier, '')) != null)
      .map((m: any) => `${carrierFamily(normalizeText(m?.carrier, ''))}: ${normalizeText(m?.message, '')}`)
      .filter(Boolean);

    // The customs columns are only written for international shipments, so domestic quotes
    // keep working on a database without the international migration.
    const customsColumns = customs ? ', is_international, customs_json, eel_pfc' : '';
    const customsValues = customs ? ', 1, ?, ?' : '';
    const customsBinds = customs ? [JSON.stringify({ country, items: customs.items }), customs.eelPfc] : [];
    const insert = await env.DB.prepare(
      `INSERT INTO order_shipments (
         order_id, status, is_test, template_id, length_in, width_in, height_in, weight_oz,
         signature_confirmation, ship_date, easypost_shipment_id, to_address_verified,
         to_address_residential, verification_message, rates_json${customsColumns}
       ) VALUES (?, 'quoted', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${customsValues})`
    ).bind(
      normalizeText(order.id, ''),
      config.useTest ? 1 : 0,
      templateId,
      pkg.lengthIn,
      pkg.widthIn,
      pkg.heightIn,
      pkg.weightOz,
      signature ? 1 : 0,
      shipDate || null,
      normalizeText(created.data.id, ''),
      addressVerified ? 1 : 0,
      residential == null ? null : residential ? 1 : 0,
      verificationMessage || null,
      JSON.stringify({ rates, carrierMessages }),
      ...customsBinds,
    ).run();

    return jsonResponse({
      ok: true,
      shipmentId: Number(insert.meta?.last_row_id || 0) || null,
      mode: config.useTest ? 'test' : 'prod',
      address: { verified: addressVerified, residential, message: verificationMessage },
      rates,
      carrierMessages,
      international: customs ? { country, eelPfc: customs.eelPfc } : null,
    });
  } catch (error) {
    logOrderError('shipping.quote.failed', { orderId, ...describeError(error) });
    return jsonResponse({ message: `Getting rates failed: ${error instanceof Error ? error.message : String(error)}` }, 500);
  }
}

// ---- Buy label -------------------------------------------------------------------------

// POST /api/admin-v2/orders/:id/shipping/buy  { shipmentId, rateId, insuredValueCents? }
// Buys one of the rates from a saved quote and marks the order shipped. With insuredValueCents,
// EasyPost insurance for that declared value is bought in the same call (1% of value).
export async function handleAdminV2OrderShippingBuy(request: Request, orderId: string, env: Env): Promise<Response> {
  try {
    const order = await loadShippableOrder(orderId, env);
    if (order instanceof Response) return order;
    const body = await readJson(request);
    if (!body) return reject('shipping.buy', 'Invalid JSON payload.', 400, { orderId });
    const shipmentId = parseOptionalPositiveInt(body.shipmentId);
    const rateId = normalizeText(body.rateId, '');
    if (!shipmentId || !rateId) return reject('shipping.buy', 'Pick a rate first.', 400, { orderId });
    let insuredValueCents: number | null = null;
    if (body.insuredValueCents != null) {
      const value = Number(body.insuredValueCents);
      if (!Number.isFinite(value) || value < 1 || value > 100_000_000) {
        return reject('shipping.buy', 'Enter a declared value to insure.', 400, { orderId, insuredValueCents: body.insuredValueCents });
      }
      insuredValueCents = Math.round(value);
    }

    const quote = await env.DB.prepare('SELECT * FROM order_shipments WHERE id = ? AND order_id = ? LIMIT 1')
      .bind(shipmentId, normalizeText(order.id, '')).first<Record<string, unknown>>();
    if (!quote) return reject('shipping.buy', 'That quote was not found. Get rates again.', 404, { orderId, shipmentId });
    if (normalizeText(quote.status, '') !== 'quoted') {
      return reject('shipping.buy', 'That quote has already been used. Get rates again.', 409, { orderId, shipmentId });
    }
    const easypostShipmentId = normalizeText(quote.easypost_shipment_id, '');
    let quotedRates: Array<{ id: string; carrier: string; service: string; rateCents: number }> = [];
    try {
      quotedRates = (JSON.parse(normalizeText(quote.rates_json, '{}')) as { rates?: typeof quotedRates }).rates ?? [];
    } catch {
      quotedRates = [];
    }
    const quotedRate = quotedRates.find((rate) => rate.id === rateId);
    if (!easypostShipmentId || !quotedRate) {
      return reject('shipping.buy', 'That rate is not part of this quote. Get rates again.', 400, { orderId, shipmentId, rateId });
    }

    const config = await getEasyPostConfig(env);
    const quoteIsTest = Number(quote.is_test || 0) === 1;
    if (quoteIsTest !== config.useTest) {
      return reject('shipping.buy', `This quote was made in ${quoteIsTest ? 'test' : 'production'} mode, but EasyPost is now set to ${config.useTest ? 'test' : 'production'}. Get rates again.`, 409, { orderId, shipmentId });
    }
    if (!config.apiKey) {
      return reject('shipping.buy', `The EasyPost ${config.useTest ? 'test' : 'production'} API key is not set up yet.`, 503, { orderId });
    }

    // Insurance goes on the buy call itself, so we never end up with a paid label whose
    // insurance failed separately.
    const buyBody: Record<string, unknown> = { rate: { id: rateId } };
    if (insuredValueCents != null) buyBody.insurance = (insuredValueCents / 100).toFixed(2);
    const bought = await easyPostRequest(config, `/shipments/${encodeURIComponent(easypostShipmentId)}/buy`, buyBody);
    if (!bought.ok) return jsonResponse({ message: `Buying the label failed: ${bought.message}` }, 502);

    const selected = bought.data.selected_rate ?? {};
    const trackingCode = normalizeText(bought.data.tracking_code, '');
    const carrier = carrierFamily(normalizeText(selected.carrier, '')) || normalizeText(selected.carrier, '') || quotedRate.carrier;
    const service = normalizeText(selected.service, '') || quotedRate.service;
    // What EasyPost actually billed is in `fees` (postage + label + insurance). selected_rate.rate
    // can be re-rated by the carrier after purchase (seen with FedEx) and isn't the charge.
    const chargedFees = (Array.isArray(bought.data.fees) ? bought.data.fees : [])
      .filter((fee: any) => fee?.charged === true && fee?.refunded !== true);
    const feesCents = chargedFees.reduce((sum: number, fee: any) => sum + Math.round(Number(fee?.amount || 0) * 100), 0);
    const selectedRateCents = Number.isFinite(Number(selected.rate)) ? Math.round(Number(selected.rate) * 100) : null;
    const insuranceFees = chargedFees.filter((fee: any) => normalizeText(fee?.type, '') === 'InsuranceFee');
    const insuranceCostCents = insuranceFees.length > 0
      ? insuranceFees.reduce((sum: number, fee: any) => sum + Math.round(Number(fee?.amount || 0) * 100), 0)
      : null;
    // EasyPost echoes the insured amount back on the shipment; fall back to what we asked for.
    const insuredEcho = Number.parseFloat(normalizeText(bought.data.insurance, ''));
    const insuredCents = insuredValueCents == null
      ? null
      : Number.isFinite(insuredEcho) && insuredEcho > 0 ? Math.round(insuredEcho * 100) : insuredValueCents;
    if (insuredValueCents != null && insuranceCostCents == null) {
      logOrderError('shipping.buy.insurance_fee_missing', { orderId, shipmentId, easypostShipmentId, insuredValueCents });
    }
    // label_cost_cents is the full charge (postage + label + insurance): it all comes off net payout.
    const paidCents = chargedFees.length > 0 ? feesCents : selectedRateCents ?? quotedRate.rateCents;
    const postageCents = paidCents - (insuranceCostCents ?? 0);
    // Keep the carrier's post-purchase rate on record when it differs from the postage charged.
    const reratedNote = selectedRateCents != null && selectedRateCents !== postageCents
      ? `Quoted $${(quotedRate.rateCents / 100).toFixed(2)}, charged $${(postageCents / 100).toFixed(2)}; carrier rate after purchase $${(selectedRateCents / 100).toFixed(2)}.`
      : '';
    const insuranceText = insuredCents != null
      ? ` incl. $${((insuranceCostCents ?? 0) / 100).toFixed(2)} insurance on $${(insuredCents / 100).toFixed(2)}`
      : '';
    const labelUrl = normalizeText(bought.data.postage_label?.label_url, '');
    const now = new Date().toISOString();
    // International labels come with forms: UPS / FedEx return a commercial invoice to print
    // and pouch on the box (USPS puts its customs form on the label itself).
    const isInternational = Number(quote.is_international || 0) === 1;
    const forms = (Array.isArray(bought.data.forms) ? bought.data.forms : [])
      .map((form: any) => ({ type: normalizeText(form?.form_type, ''), url: normalizeText(form?.form_url, '') }))
      .filter((form: { type: string; url: string }) => form.type && form.url);

    await env.DB.prepare(
      `UPDATE order_shipments
       SET status = 'purchased', carrier = ?, service = ?, tracking_code = ?, label_cost_cents = ?,
           insured_value_cents = ?, insurance_cost_cents = ?,
           label_url = ?, notes = ?, shipped_at = ?, updated_at = ?
       WHERE id = ?`
    ).bind(
      carrier, service, trackingCode || null, paidCents,
      insuredCents, insuredCents != null ? insuranceCostCents : null,
      labelUrl || null, reratedNote || null, now, now, shipmentId,
    ).run();
    if (isInternational) {
      await env.DB.prepare('UPDATE order_shipments SET forms_json = ? WHERE id = ?')
        .bind(JSON.stringify(forms), shipmentId).run();
    }
    await dbRecordOrderEvent(normalizeText(order.id, ''), {
      eventType: 'shipment_purchased',
      fromStatus: normalizeText(order.status, ''),
      toStatus: normalizeText(order.status, ''),
      source: 'admin_v2',
      sourceId: easypostShipmentId,
      message: `${config.useTest ? '[TEST] ' : ''}Bought ${carrier} ${service} label for $${(paidCents / 100).toFixed(2)}${insuranceText}, tracking ${trackingCode || '(none)'}.`,
      payloadJson: JSON.stringify({
        shipmentId,
        easypostShipmentId,
        rateId,
        carrier,
        service,
        quotedCents: quotedRate.rateCents,
        paidCents,
        selectedRateCents,
        insuredValueCents: insuredCents,
        insuranceCostCents,
        fees: chargedFees.map((fee: any) => ({ type: fee?.type, amount: fee?.amount })),
        trackingCode,
        isTest: config.useTest,
        ...(isInternational ? { eelPfc: normalizeText(quote.eel_pfc, ''), forms: forms.map((form: { type: string }) => form.type) } : {}),
      }),
    }, env);

    if (!trackingCode) {
      // Paid for, but no tracking number came back: keep it visible rather than silently "shipped".
      logOrderError('shipping.buy.no_tracking', { orderId, shipmentId, easypostShipmentId });
      return jsonResponse({ message: 'The label was bought, but EasyPost returned no tracking number. Check the EasyPost dashboard.' }, 502);
    }
    const reverb = config.useTest ? null : await pushShipmentToReverb(normalizeText(order.id, ''), shipmentId, env);
    const gearExchange = config.useTest ? null : await pushShipmentToGx(normalizeText(order.id, ''), shipmentId, env);
    return jsonResponse({
      ok: true,
      carrier,
      service,
      trackingCode,
      labelCostCents: paidCents,
      insuredValueCents: insuredCents,
      insuranceCostCents,
      isTest: config.useTest,
      isInternational,
      hasCommercialInvoice: forms.some((form: { type: string }) => form.type === 'commercial_invoice'),
      reverb: reverb && reverb.status !== 'skipped' ? reverb : null,
      gearExchange: gearExchange && gearExchange.status !== 'skipped' ? gearExchange : null,
    });
  } catch (error) {
    logOrderError('shipping.buy.failed', { orderId, ...describeError(error) });
    return jsonResponse({ message: `Buying the label failed: ${error instanceof Error ? error.message : String(error)}` }, 500);
  }
}

// ---- Mark shipped on Reverb ------------------------------------------------------------

// Tells Reverb the order shipped (carrier + tracking, buyer notified). Never throws: the label
// is already paid for, so a failure is recorded on the shipment for a Retry instead.
export async function pushShipmentToReverb(
  orderId: string,
  shipmentId: number,
  env: Env,
): Promise<{ status: 'pushed' | 'failed' | 'skipped'; message: string }> {
  try {
    const order = await env.DB.prepare('SELECT id, channel, channel_order_ref, status FROM orders WHERE id = ? LIMIT 1')
      .bind(orderId).first<Record<string, unknown>>();
    if (!order || normalizeText(order.channel, '') !== 'reverb') return { status: 'skipped', message: 'Not a Reverb order.' };
    const shipment = await env.DB.prepare('SELECT * FROM order_shipments WHERE id = ? AND order_id = ? LIMIT 1')
      .bind(shipmentId, orderId).first<Record<string, unknown>>();
    if (!shipment) return { status: 'skipped', message: 'Shipment not found.' };
    if (Number(shipment.is_test || 0) === 1) return { status: 'skipped', message: 'Test labels are never sent to Reverb.' };
    if (normalizeText(shipment.notes, '').startsWith('Label bought on Reverb')) {
      return { status: 'skipped', message: 'Label was bought on Reverb.' };
    }

    const record = async (status: 'pushed' | 'failed', message: string) => {
      const now = new Date().toISOString();
      await env.DB.prepare(
        `UPDATE order_shipments SET channel_push_status = ?, channel_push_message = ?, channel_pushed_at = ?, updated_at = ?
         WHERE id = ?`
      ).bind(status, message || null, status === 'pushed' ? now : null, now, shipmentId).run();
      await dbRecordOrderEvent(orderId, {
        eventType: status === 'pushed' ? 'reverb_marked_shipped' : 'reverb_mark_shipped_failed',
        fromStatus: normalizeText(order.status, ''),
        toStatus: normalizeText(order.status, ''),
        source: 'admin_v2',
        sourceId: normalizeText(order.channel_order_ref, ''),
        message: status === 'pushed' ? 'Marked shipped on Reverb; buyer notified.' : `Reverb not updated: ${message}`,
        payloadJson: JSON.stringify({ shipmentId, status, message }),
      }, env);
      return { status, message };
    };

    const orderNumber = normalizeText(order.channel_order_ref, '');
    if (!orderNumber) return record('failed', 'This order has no Reverb order number.');
    const trackingNumber = normalizeText(shipment.tracking_code, '');
    if (!trackingNumber) return record('failed', 'The shipment has no tracking number.');
    const provider = carrierFamily(normalizeText(shipment.carrier, '')) || normalizeText(shipment.carrier, '');

    const result = await markReverbOrderShipped(orderNumber, { provider, trackingNumber, sendNotification: true }, env);
    return result.ok ? record('pushed', '') : record('failed', result.message);
  } catch (error) {
    logOrderError('shipping.reverb_push_failed', { orderId, shipmentId, ...describeError(error) });
    return { status: 'failed', message: error instanceof Error ? error.message : String(error) };
  }
}

// ---- Tracking to Gear Exchange ---------------------------------------------------------

// GX carrier codes (GET /shipping/providers): fedex | usps | ups | pickup | other.
function gxShippingProvider(carrier: string): string {
  const family = carrierFamily(carrier);
  return family === 'USPS' ? 'usps' : family === 'UPS' ? 'ups' : family === 'FedEx' ? 'fedex' : 'other';
}

// Sends the shipment's tracking to the GX order (204 on success). Never throws, same as the
// Reverb push: the result is recorded on the shipment so it can be retried.
export async function pushShipmentToGx(
  orderId: string,
  shipmentId: number,
  env: Env,
): Promise<{ status: 'pushed' | 'failed' | 'skipped'; message: string }> {
  try {
    const order = await env.DB.prepare('SELECT id, channel, channel_order_ref, status FROM orders WHERE id = ? LIMIT 1')
      .bind(orderId).first<Record<string, unknown>>();
    if (!order || normalizeText(order.channel, '') !== 'gear_exchange') return { status: 'skipped', message: 'Not a Gear Exchange order.' };
    const shipment = await env.DB.prepare('SELECT * FROM order_shipments WHERE id = ? AND order_id = ? LIMIT 1')
      .bind(shipmentId, orderId).first<Record<string, unknown>>();
    if (!shipment) return { status: 'skipped', message: 'Shipment not found.' };
    if (Number(shipment.is_test || 0) === 1) return { status: 'skipped', message: 'Test labels are never sent to Gear Exchange.' };
    if (normalizeText(shipment.notes, '').startsWith('Tracking from Gear Exchange')) {
      return { status: 'skipped', message: 'Tracking came from Gear Exchange.' };
    }

    const record = async (status: 'pushed' | 'failed', message: string) => {
      const now = new Date().toISOString();
      await env.DB.prepare(
        `UPDATE order_shipments SET channel_push_status = ?, channel_push_message = ?, channel_pushed_at = ?, updated_at = ?
         WHERE id = ?`
      ).bind(status, message || null, status === 'pushed' ? now : null, now, shipmentId).run();
      await dbRecordOrderEvent(orderId, {
        eventType: status === 'pushed' ? 'gx_tracking_added' : 'gx_tracking_failed',
        fromStatus: normalizeText(order.status, ''),
        toStatus: normalizeText(order.status, ''),
        source: 'admin_v2',
        sourceId: normalizeText(order.channel_order_ref, ''),
        message: status === 'pushed' ? 'Tracking sent to Gear Exchange.' : `Gear Exchange not updated: ${message}`,
        payloadJson: JSON.stringify({ shipmentId, status, message }),
      }, env);
      return { status, message };
    };

    const gxOrderId = normalizeText(order.channel_order_ref, '');
    if (!gxOrderId) return record('failed', 'This order has no Gear Exchange order number.');
    const trackingNumber = normalizeText(shipment.tracking_code, '');
    if (!trackingNumber) return record('failed', 'The shipment has no tracking number.');

    const result = await addGxOrderTracking(env, gxOrderId, gxShippingProvider(normalizeText(shipment.carrier, '')), [trackingNumber]);
    return result.ok ? record('pushed', '') : record('failed', result.message);
  } catch (error) {
    logOrderError('shipping.gx_push_failed', { orderId, shipmentId, ...describeError(error) });
    return { status: 'failed', message: error instanceof Error ? error.message : String(error) };
  }
}

// POST /api/admin-v2/orders/:id/shipping/gx — retry sending the latest shipment's tracking.
export async function handleAdminV2OrderShippingGxPush(_request: Request, orderId: string, env: Env): Promise<Response> {
  const order = await env.DB.prepare('SELECT id, channel FROM orders WHERE id = ? LIMIT 1')
    .bind(normalizeText(orderId, '').slice(0, 100)).first<Record<string, unknown>>();
  if (!order) return reject('shipping.gx_push', 'Order not found.', 404, { orderId });
  if (normalizeText(order.channel, '') !== 'gear_exchange') return reject('shipping.gx_push', 'This is not a Gear Exchange order.', 400, { orderId });
  const shipment = await env.DB.prepare(
    `SELECT id FROM order_shipments
     WHERE order_id = ? AND status IN ('purchased', 'manual') AND COALESCE(tracking_code, '') <> '' AND COALESCE(is_test, 0) = 0
     ORDER BY id DESC LIMIT 1`
  ).bind(normalizeText(order.id, '')).first<{ id: number }>();
  if (!shipment) return reject('shipping.gx_push', 'The order is not shipped yet.', 400, { orderId });
  const result = await pushShipmentToGx(normalizeText(order.id, ''), shipment.id, env);
  if (result.status === 'failed') return jsonResponse({ message: result.message, gearExchange: result }, 502);
  return jsonResponse({ ok: true, gearExchange: result });
}

// POST /api/admin-v2/orders/:id/shipping/reverb  { channelOrderRef? }
// Retry (or first attempt) of marking the shipped order shipped on Reverb. A Reverb order #
// can be supplied for orders entered by hand without one.
export async function handleAdminV2OrderShippingReverbPush(request: Request, orderId: string, env: Env): Promise<Response> {
  const body = (await readJson(request)) ?? {};
  const order = await env.DB.prepare('SELECT id, channel, channel_order_ref FROM orders WHERE id = ? LIMIT 1')
    .bind(normalizeText(orderId, '').slice(0, 100)).first<Record<string, unknown>>();
  if (!order) return reject('shipping.reverb_push', 'Order not found.', 404, { orderId });
  if (normalizeText(order.channel, '') !== 'reverb') return reject('shipping.reverb_push', 'This is not a Reverb order.', 400, { orderId });
  const ref = normalizeText(body.channelOrderRef, '').replace(/^#/, '').slice(0, 40);
  if (ref && ref !== normalizeText(order.channel_order_ref, '')) {
    await env.DB.prepare('UPDATE orders SET channel_order_ref = ?, updated_at = ? WHERE id = ?')
      .bind(ref, new Date().toISOString(), normalizeText(order.id, '')).run();
  }
  const shipment = await env.DB.prepare(
    `SELECT id FROM order_shipments
     WHERE order_id = ? AND status IN ('purchased', 'manual') AND COALESCE(tracking_code, '') <> ''
     ORDER BY id DESC LIMIT 1`
  ).bind(normalizeText(order.id, '')).first<{ id: number }>();
  if (!shipment) return reject('shipping.reverb_push', 'The order is not shipped yet.', 400, { orderId });
  const result = await pushShipmentToReverb(normalizeText(order.id, ''), shipment.id, env);
  if (result.status === 'pushed') return jsonResponse({ ok: true });
  return jsonResponse({ message: result.status === 'skipped' ? result.message : `Reverb not updated: ${result.message}` }, result.status === 'skipped' ? 400 : 502);
}

// ---- Label download --------------------------------------------------------------------

// GET /api/admin-v2/orders/:id/shipping/label
// Streams the shipped label's PDF back as a download. EasyPost hosts label files on S3, which
// a browser won't download (with a filename) straight from a cross-origin link.
export async function handleAdminV2OrderShippingLabel(orderId: string, env: Env): Promise<Response> {
  try {
    const shipment = await env.DB.prepare(
      `SELECT id, carrier, tracking_code, label_url FROM order_shipments
       WHERE order_id = ? AND status = 'purchased' AND COALESCE(label_url, '') <> ''
       ORDER BY id DESC LIMIT 1`
    ).bind(normalizeText(orderId, '').slice(0, 100)).first<Record<string, unknown>>();
    if (!shipment) return jsonResponse({ message: 'This order has no label to download.' }, 404);

    const labelUrl = normalizeText(shipment.label_url, '');
    const file = await fetch(labelUrl);
    if (!file.ok) {
      logOrderError('shipping.label_download_failed', { orderId, shipmentId: shipment.id, status: file.status });
      return jsonResponse({ message: `Could not fetch the label file (HTTP ${file.status}).` }, 502);
    }
    const tracking = normalizeText(shipment.tracking_code, '').replace(/[^A-Za-z0-9]/g, '') || String(shipment.id);
    const extension = (labelUrl.split('?')[0].match(/\.(pdf|png|zpl)$/i)?.[1] || 'pdf').toLowerCase();
    return new Response(file.body, {
      status: 200,
      headers: {
        'content-type': file.headers.get('content-type') || (extension === 'pdf' ? 'application/pdf' : 'application/octet-stream'),
        'content-disposition': `attachment; filename="label-${normalizeText(shipment.carrier, 'carrier')}-${tracking}.${extension}"`,
        'cache-control': 'no-store',
      },
    });
  } catch (error) {
    logOrderError('shipping.label_download_failed', { orderId, ...describeError(error) });
    return jsonResponse({ message: `Downloading the label failed: ${error instanceof Error ? error.message : String(error)}` }, 500);
  }
}

// GET /api/admin-v2/orders/:id/shipping/invoice
// Streams the commercial invoice EasyPost made for an international UPS / FedEx label.
export async function handleAdminV2OrderShippingInvoice(orderId: string, env: Env): Promise<Response> {
  try {
    const shipment = await env.DB.prepare(
      `SELECT * FROM order_shipments
       WHERE order_id = ? AND status = 'purchased' AND COALESCE(is_international, 0) = 1
       ORDER BY id DESC LIMIT 1`
    ).bind(normalizeText(orderId, '').slice(0, 100)).first<Record<string, unknown>>();
    const invoiceUrl = shipment ? commercialInvoiceUrl(shipment) : '';
    if (!shipment || !invoiceUrl) return jsonResponse({ message: 'This order has no commercial invoice to download.' }, 404);

    const file = await fetch(invoiceUrl);
    if (!file.ok) {
      logOrderError('shipping.invoice_download_failed', { orderId, shipmentId: shipment.id, status: file.status });
      return jsonResponse({ message: `Could not fetch the commercial invoice (HTTP ${file.status}).` }, 502);
    }
    const tracking = normalizeText(shipment.tracking_code, '').replace(/[^A-Za-z0-9]/g, '') || String(shipment.id);
    return new Response(file.body, {
      status: 200,
      headers: {
        'content-type': file.headers.get('content-type') || 'application/pdf',
        'content-disposition': `attachment; filename="commercial-invoice-${tracking}.pdf"`,
        'cache-control': 'no-store',
      },
    });
  } catch (error) {
    logOrderError('shipping.invoice_download_failed', { orderId, ...describeError(error) });
    return jsonResponse({ message: `Downloading the commercial invoice failed: ${error instanceof Error ? error.message : String(error)}` }, 500);
  }
}

// ---- Manual tracking -------------------------------------------------------------------

// POST /api/admin-v2/orders/:id/shipping/manual
export async function handleAdminV2OrderShippingManual(request: Request, orderId: string, env: Env): Promise<Response> {
  try {
    const order = await loadShippableOrder(orderId, env);
    if (order instanceof Response) return order;
    const body = await readJson(request);
    if (!body) return reject('shipping.manual', 'Invalid JSON payload.', 400, { orderId });

    const carrierInput = normalizeText(body.carrier, '');
    const carrier = KNOWN_CARRIERS.find((known) => known.toLowerCase() === carrierInput.toLowerCase()) || carrierInput.slice(0, 40);
    const trackingCode = normalizeText(body.trackingCode, '').replace(/\s+/g, '').toUpperCase().slice(0, 60);
    if (!carrier) return reject('shipping.manual', 'Choose the carrier.', 400, { orderId });
    if (!trackingCode) return reject('shipping.manual', 'Enter the tracking number.', 400, { orderId });
    const labelCostCents = body.labelCostCents == null || body.labelCostCents === '' ? null : numberOrZero(body.labelCostCents);
    const now = new Date().toISOString();

    const manualInsert = await env.DB.prepare(
      `INSERT INTO order_shipments (order_id, status, is_test, carrier, tracking_code, label_cost_cents, notes, shipped_at)
       VALUES (?, 'manual', 0, ?, ?, ?, ?, ?)`
    ).bind(
      normalizeText(order.id, ''),
      carrier,
      trackingCode,
      labelCostCents,
      normalizeText(body.notes, '').slice(0, 1000) || null,
      now,
    ).run();
    await dbRecordOrderEvent(normalizeText(order.id, ''), {
      eventType: 'shipment_manual',
      fromStatus: normalizeText(order.status, ''),
      toStatus: normalizeText(order.status, ''),
      source: 'admin_v2',
      sourceId: trackingCode,
      message: `Marked shipped via ${carrier}, tracking ${trackingCode}${labelCostCents != null ? ` (label $${(labelCostCents / 100).toFixed(2)})` : ''}.`,
      payloadJson: JSON.stringify({ carrier, trackingCode, labelCostCents }),
    }, env);
    const manualShipmentId = Number(manualInsert.meta?.last_row_id || 0);
    const reverb = manualShipmentId ? await pushShipmentToReverb(normalizeText(order.id, ''), manualShipmentId, env) : null;
    const gearExchange = manualShipmentId ? await pushShipmentToGx(normalizeText(order.id, ''), manualShipmentId, env) : null;
    return jsonResponse({
      ok: true,
      reverb: reverb && reverb.status !== 'skipped' ? reverb : null,
      gearExchange: gearExchange && gearExchange.status !== 'skipped' ? gearExchange : null,
    });
  } catch (error) {
    logOrderError('shipping.manual.failed', { orderId, ...describeError(error) });
    return jsonResponse({ message: `Saving tracking failed: ${error instanceof Error ? error.message : String(error)}` }, 500);
  }
}

// ---- Package templates -----------------------------------------------------------------

// GET /api/admin-v2/shipping/templates
export async function handleAdminV2ShippingTemplates(env: Env): Promise<Response> {
  const result = await env.DB.prepare(
    'SELECT id, name, length_in, width_in, height_in, weight_oz FROM shipping_package_templates ORDER BY name COLLATE NOCASE'
  ).all<Record<string, unknown>>();
  return jsonResponse({
    records: (result.results ?? []).map((row: Record<string, unknown>) => ({
      id: Number(row.id),
      name: normalizeText(row.name, ''),
      lengthIn: Number(row.length_in),
      widthIn: Number(row.width_in),
      heightIn: Number(row.height_in),
      weightOz: Number(row.weight_oz),
    })),
  });
}

// POST /api/admin-v2/shipping/templates
export async function handleAdminV2ShippingTemplateCreate(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  if (!body) return reject('shipping.template', 'Invalid JSON payload.', 400);
  const name = normalizeText(body.name, '').slice(0, 80);
  if (!name) return reject('shipping.template', 'Give the template a name.', 400);
  const pkg = parsePackage(body);
  if (typeof pkg === 'string') return reject('shipping.template', pkg, 400, { name });
  const existing = await env.DB.prepare('SELECT id FROM shipping_package_templates WHERE LOWER(name) = LOWER(?) LIMIT 1')
    .bind(name).first<{ id: number }>();
  if (existing) return reject('shipping.template', 'A template with that name already exists.', 409, { name });
  const insert = await env.DB.prepare(
    'INSERT INTO shipping_package_templates (name, length_in, width_in, height_in, weight_oz) VALUES (?, ?, ?, ?, ?)'
  ).bind(name, pkg.lengthIn, pkg.widthIn, pkg.heightIn, pkg.weightOz).run();
  const id = Number(insert.meta?.last_row_id || 0);
  return jsonResponse({ ok: true, record: { id, name, ...pkg } });
}

// ---- Settings --------------------------------------------------------------------------

// GET /api/admin-v2/easypost-config
export async function handleAdminV2EasyPostConfig(env: Env): Promise<Response> {
  const config = await getEasyPostConfig(env);
  return jsonResponse({
    useTest: config.useTest,
    testKeyConfigured: config.testKeyConfigured,
    prodKeyConfigured: config.prodKeyConfigured,
    shipFrom: config.shipFrom,
    customsSigner: await getCustomsSigner(env, ''),
  });
}

// POST /api/admin-v2/easypost-config  { useTest?, shipFrom? }
export async function handleAdminV2EasyPostConfigUpdate(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  if (!body) return reject('easypost.config', 'Invalid JSON payload.', 400);
  const sets: string[] = [];
  const binds: unknown[] = [];
  if (typeof body.useTest === 'boolean') {
    sets.push('use_easypost_test = ?');
    binds.push(body.useTest ? 1 : 0);
  }
  if (body.shipFrom && typeof body.shipFrom === 'object') {
    const from = body.shipFrom as Record<string, unknown>;
    const fields: Array<[keyof ShipFrom, string, number]> = [
      ['name', 'ship_from_name', 100],
      ['company', 'ship_from_company', 100],
      ['street1', 'ship_from_street1', 120],
      ['street2', 'ship_from_street2', 120],
      ['city', 'ship_from_city', 80],
      ['state', 'ship_from_state', 2],
      ['zip', 'ship_from_zip', 10],
      ['phone', 'ship_from_phone', 20],
    ];
    for (const [key, column, max] of fields) {
      let value = normalizeText(from[key], '').slice(0, max);
      if (key === 'state') value = value.toUpperCase();
      if (key === 'phone') value = value.replace(/\D/g, '');
      sets.push(`${column} = ?`);
      binds.push(value || null);
    }
  }
  if (typeof body.customsSigner === 'string') {
    sets.push('customs_signer = ?');
    binds.push(normalizeText(body.customsSigner, '').slice(0, 100) || null);
  }
  if (sets.length === 0) return reject('easypost.config', 'Nothing to update.', 400);
  await env.DB.prepare(
    `UPDATE sys_info SET ${sets.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = (SELECT id FROM sys_info ORDER BY id LIMIT 1)`
  ).bind(...binds).run();
  return handleAdminV2EasyPostConfig(env);
}
