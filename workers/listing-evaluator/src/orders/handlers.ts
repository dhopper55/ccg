import type { Env } from '../env.js';
import { normalizeText } from '../utils/text.js';
import { jsonResponse } from '../utils/misc.js';
import { formatSystemCurrency } from '../utils/money.js';

import {
  dbListOrderItemPreviews,
  dbGetOrderReceipt,
  dbListOrderEvents,
  dbCalculateOrderCostBasis,
  dbGetOrderFundsAccountingTotals,
  dbUpdateTableById,
  dbRecordOrderEvent,
  dbUnwindRefundedOrderInventory,
  dbReverseOrderFundsAccounting,
  dbListOpenStripeCheckoutOrders,
  dbMarkStripeCheckoutOrderPaid,
  dbReleaseStripeCheckoutOrder,
  dbListOrderInventoryQuantities,
} from './db.js';
import { toBooleanInput } from '../utils/misc.js';
import { parseCurrencyAmount } from '../utils/money.js';
import { createStripeFeeAdjustedRefund } from './refund.js';
import { dbGetOrderPaymentTotals, dbListOrderPayments, logOrderError, describeError } from './manual.js';
import { dbGetOrderLabelCostTotals, dbGetOrderShippingSummary, dbGetShippedOrderIds, orderNeedsShipping } from './shipping.js';
import { resolveOrderStripeCustomer, resolveStripePaymentMethodLabel, fetchStripeCheckoutSession } from './stripe.js';
import { getStripeRuntimeConfig, getStripeRuntimeConfigForLivemode } from '../system/runtime.js';

export async function handleAdminV2ReconcileStripeCheckoutOrders(env: Env): Promise<Response> {
  const { secretKey: stripeSecretKey } = await getStripeRuntimeConfig(env);
  if (!stripeSecretKey) {
    return jsonResponse({ message: 'Stripe is not configured.' }, 503);
  }

  const openOrders = await dbListOpenStripeCheckoutOrders(env);
  const markedPaid: Array<{ orderId: string; orderNumber: string }> = [];
  const released: Array<{ orderId: string; orderNumber: string; status: string }> = [];
  const stillOpen: Array<{ orderId: string; orderNumber: string }> = [];
  const errors: Array<{ orderId: string; orderNumber: string; error: string }> = [];

  for (const order of openOrders) {
    try {
      const rawSession = await fetchStripeCheckoutSession(
        order.stripeCheckoutSessionId,
        stripeSecretKey,
        ['payment_intent.latest_charge'],
      );
      if (!rawSession) {
        errors.push({ orderId: order.id, orderNumber: order.orderNumber, error: 'Stripe session lookup failed.' });
        continue;
      }

      // Normalize payment_intent back to a plain id string so it matches the shape
      // dbMarkStripeCheckoutOrderPaid/dbUpdateStripeOrderStatus expect from the webhook payload.
      const latestCharge = rawSession?.payment_intent?.latest_charge;
      const isRefunded = Boolean(latestCharge?.refunded) || Number(latestCharge?.amount_refunded || 0) > 0;
      const paymentIntentId = typeof rawSession?.payment_intent === 'object'
        ? normalizeText(rawSession.payment_intent?.id, '')
        : normalizeText(rawSession?.payment_intent, '');
      const session = { ...rawSession, payment_intent: paymentIntentId };

      if (normalizeText(session?.payment_status, '') === 'paid' && isRefunded) {
        // Already refunded before we ever recorded it as paid (e.g. a duplicate charge
        // refunded directly in Stripe) — record the real outcome without decrementing
        // inventory or sending a paid confirmation email for a sale that didn't happen.
        await dbReleaseStripeCheckoutOrder(order.id, 'refunded', session, env);
        released.push({ orderId: order.id, orderNumber: order.orderNumber, status: 'refunded' });
      } else if (normalizeText(session?.payment_status, '') === 'paid') {
        await dbMarkStripeCheckoutOrderPaid(order.id, session, env);
        markedPaid.push({ orderId: order.id, orderNumber: order.orderNumber });
      } else if (normalizeText(session?.status, '') === 'expired') {
        await dbReleaseStripeCheckoutOrder(order.id, 'expired', session, env);
        released.push({ orderId: order.id, orderNumber: order.orderNumber, status: 'expired' });
      } else {
        stillOpen.push({ orderId: order.id, orderNumber: order.orderNumber });
      }
    } catch (error) {
      errors.push({
        orderId: order.id,
        orderNumber: order.orderNumber,
        error: error instanceof Error ? error.message : 'Reconciliation failed.',
      });
    }
  }

  return jsonResponse({
    ok: true,
    checked: openOrders.length,
    markedPaid,
    released,
    stillOpen,
    errors,
  });
}

export async function handleAdminV2Orders(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') || '50', 10) || 50, 1), 100);
  const result = await env.DB.prepare(
    `SELECT *
     FROM orders
     ORDER BY COALESCE(paid_at, checkout_started_at, created_at) DESC
     LIMIT ?`
  ).bind(limit).all<Record<string, unknown>>();

  const records = result.results ?? [];
  const orderIds = records.map((row) => normalizeText(row.id, '')).filter(Boolean);
  const itemPreviews = await dbListOrderItemPreviews(orderIds, env);
  const shippedIds = await dbGetShippedOrderIds(orderIds, env);
  const paymentTotals = await dbGetOrderPaymentTotals(orderIds, env);
  const labelCosts = await dbGetOrderLabelCostTotals(orderIds, env);
  const enriched = await Promise.all(records.map(async (row) => {
    const stripeCustomer = await resolveOrderStripeCustomer(row, env);
    const orderId = normalizeText(row.id, '');
    const payments = paymentTotals.get(orderId);
    return {
      ...mapAdminOrderSummary(row, itemPreviews.get(orderId)?.count || 0, stripeCustomer),
      channel: normalizeText(row.channel, ''),
      items: itemPreviews.get(orderId)?.items ?? [],
      // pickup = in-store / local pickup; needs_shipment = no label yet; shipped = has tracking.
      shipStatus: !orderNeedsShipping(row) ? 'pickup' : shippedIds.has(orderId) ? 'shipped' : 'needs_shipment',
      // Orders from before payments were tracked have no payment rows: net/fees unknown.
      grossCents: payments ? payments.grossCents : null,
      feeCents: payments ? payments.feeCents : null,
      // Net payout = payment nets minus shipping label costs.
      netCents: payments ? payments.netCents - (labelCosts.get(orderId) ?? 0) : null,
      payoutStatus: payments ? (payments.payoutPending ? 'pending' : 'received') : null,
    };
  }));

  return jsonResponse({ records: enriched });
}

export async function handleAdminV2OrderDetail(orderId: string, env: Env): Promise<Response> {
  const normalizedOrderId = normalizeText(orderId, '').slice(0, 100);
  if (!normalizedOrderId) return jsonResponse({ message: 'Order not found.' }, 404);

  const order = await dbGetOrderReceipt(normalizedOrderId, env);
  if (!order) return jsonResponse({ message: 'Order not found.' }, 404);

  const rawOrder = await env.DB.prepare('SELECT * FROM orders WHERE id = ? LIMIT 1')
    .bind(normalizedOrderId)
    .first<Record<string, unknown>>();
  const stripeCustomer = rawOrder ? await resolveOrderStripeCustomer(rawOrder, env) : null;
  const events = await dbListOrderEvents(normalizedOrderId, env);
  // Latest Gear Exchange status on this order, flagged when GX reports something a person has to
  // handle (cancel, refund, problem, return) — the webhook only logs these, it doesn't act on them.
  const gxStatusEvent = normalizeText(rawOrder?.channel, '') === 'gear_exchange'
    ? await env.DB.prepare(
      `SELECT message, created_at FROM order_events
       WHERE order_id = ? AND event_type = 'gx_order_status'
       ORDER BY id DESC LIMIT 1`
    ).bind(normalizedOrderId).first<{ message: string; created_at: string }>().catch(() => null)
    : null;
  const provider = normalizeText(order.checkoutProvider, '') || (normalizeText(rawOrder?.stripe_checkout_session_id, '') ? 'stripe' : 'cash');
  const paymentMethodLabel = provider === 'cash'
    ? 'Cash'
    : provider === 'manual'
      ? 'See payments'
      : await resolveStripePaymentMethodLabel(normalizeText(order.stripePaymentIntentId, ''), env);
  const payments = await dbListOrderPayments(normalizedOrderId, env);
  const shipping = rawOrder ? await dbGetOrderShippingSummary(rawOrder, env) : null;
  const labelCostCents = Number(shipping?.labelCostCents ?? 0);
  const storedCostBasis = parseCurrencyAmount(rawOrder?.cost_basis_adjusted) ?? 0;
  const moneyAccounted = parseOrderBoolean(rawOrder?.money_accounted);
  const costBasisAdjusted = moneyAccounted || storedCostBasis > 0
    ? storedCostBasis
    : await dbCalculateOrderCostBasis(normalizedOrderId, env);

  return jsonResponse({
    record: {
      ...order,
      listingsUpdated: parseOrderBoolean(rawOrder?.listings_updated),
      settled: parseOrderBoolean(rawOrder?.settled),
      isSandbox: Number(rawOrder?.is_sandbox) === 1,
      moneyAccounted,
      costBasisAdjusted: formatSystemCurrency(costBasisAdjusted),
      accountingFunds: await dbGetOrderFundsAccountingTotals(normalizedOrderId, env),
      paymentMethodLabel,
      checkoutType: normalizeText(rawOrder?.checkout_type, ''),
      channel: normalizeText(rawOrder?.channel, ''),
      channelOrderRef: normalizeText(rawOrder?.channel_order_ref, ''),
      fulfillmentType: normalizeText(rawOrder?.fulfillment_type, ''),
      notes: normalizeText(rawOrder?.notes, ''),
      payments,
      paymentTotals: payments.length > 0 ? {
        grossCents: payments.filter((p) => p.status !== 'refunded').reduce((sum, p) => sum + Number(p.grossCents), 0),
        feeCents: payments.filter((p) => p.status !== 'refunded').reduce((sum, p) => sum + Number(p.feeCents), 0),
        taxCents: payments.filter((p) => p.status !== 'refunded').reduce((sum, p) => sum + Number(p.taxCents), 0),
        labelCostCents,
        netCents: payments.filter((p) => p.status !== 'refunded').reduce((sum, p) => sum + Number(p.netCents), 0) - labelCostCents,
      } : null,
      shipping,
      customer: {
        ...buildAdminOrderCustomer(rawOrder || {}, stripeCustomer),
        shippingAddressLine1: normalizeText(rawOrder?.shipping_address_line1, ''),
        shippingAddressLine2: normalizeText(rawOrder?.shipping_address_line2, ''),
        shippingAddressCity: normalizeText(rawOrder?.shipping_address_city, ''),
        shippingAddressState: normalizeText(rawOrder?.shipping_address_state, ''),
        shippingAddressPostalCode: normalizeText(rawOrder?.shipping_address_postal_code, ''),
        shippingAddressCountry: normalizeText(rawOrder?.shipping_address_country, ''),
      },
      events,
      gearExchangeStatus: gxStatusEvent
        ? {
          message: normalizeText(gxStatusEvent.message, ''),
          at: normalizeText(gxStatusEvent.created_at, ''),
          needsReview: normalizeText(gxStatusEvent.message, '').includes('Needs review'),
        }
        : null,
    },
  });
}

export async function handleAdminV2OrderStatusFlagsUpdate(request: Request, orderId: string, env: Env): Promise<Response> {
  const normalizedOrderId = normalizeText(orderId, '').slice(0, 100);
  if (!normalizedOrderId) return jsonResponse({ message: 'Order not found.' }, 404);

  let body: Record<string, unknown> = {};
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ message: 'Invalid JSON payload.' }, 400);
  }

  const existing = await env.DB.prepare(
    'SELECT id, listings_updated, settled, money_accounted FROM orders WHERE id = ? LIMIT 1'
  ).bind(normalizedOrderId).first<Record<string, unknown>>();
  if (!existing) return jsonResponse({ message: 'Order not found.' }, 404);

  const updates: Record<string, unknown> = {};
  const eventPayload: Record<string, { from: boolean; to: boolean }> = {};
  const fieldMap = [
    ['listingsUpdated', 'listings_updated'],
    ['settled', 'settled'],
    ['moneyAccounted', 'money_accounted'],
  ] as const;

  for (const [payloadKey, columnName] of fieldMap) {
    if (!(payloadKey in body)) continue;
    const nextValue = toBooleanInput(body[payloadKey], false);
    const previousValue = parseOrderBoolean(existing[columnName]);
    updates[columnName] = nextValue ? 1 : 0;
    if (previousValue !== nextValue) {
      eventPayload[payloadKey] = { from: previousValue, to: nextValue };
    }
  }

  if (Object.keys(updates).length === 0) {
    return jsonResponse({
      ok: true,
      listingsUpdated: parseOrderBoolean(existing.listings_updated),
      settled: parseOrderBoolean(existing.settled),
      moneyAccounted: parseOrderBoolean(existing.money_accounted),
    });
  }

  await dbUpdateTableById('orders', normalizedOrderId, {
    ...updates,
    updated_at: new Date().toISOString(),
  }, env);

  if (Object.keys(eventPayload).length > 0) {
    await dbRecordOrderEvent(normalizedOrderId, {
      eventType: 'order_status_flags_updated',
      fromStatus: null,
      toStatus: normalizeText(existing.status, ''),
      source: 'admin-v2',
      sourceId: '',
      message: 'Order status flags updated.',
      payloadJson: JSON.stringify(eventPayload),
    }, env);
  }

  const refreshed = await env.DB.prepare(
    'SELECT listings_updated, settled, money_accounted FROM orders WHERE id = ? LIMIT 1'
  ).bind(normalizedOrderId).first<Record<string, unknown>>();

  return jsonResponse({
    ok: true,
    listingsUpdated: parseOrderBoolean(refreshed?.listings_updated),
    settled: parseOrderBoolean(refreshed?.settled),
    moneyAccounted: parseOrderBoolean(refreshed?.money_accounted),
  });
}

export async function handleAdminV2OrderRefund(orderId: string, env: Env): Promise<Response> {
  const normalizedOrderId = normalizeText(orderId, '').slice(0, 100);
  if (!normalizedOrderId) return jsonResponse({ message: 'Order not found.' }, 404);

  const order = await env.DB.prepare('SELECT * FROM orders WHERE id = ? LIMIT 1')
    .bind(normalizedOrderId)
    .first<Record<string, unknown>>();
  if (!order) return jsonResponse({ message: 'Order not found.' }, 404);

  const status = normalizeText(order.status, '');
  if (status !== 'paid') {
    return jsonResponse({ message: 'Only paid orders can be refunded.' }, 409);
  }
  if (normalizeText(order.checkout_type, '') === 'manual') {
    return refundManualOrder(normalizedOrderId, order, env);
  }

  const provider = normalizeText(order.checkout_provider, '') || (normalizeText(order.stripe_checkout_session_id, '') ? 'stripe' : 'cash');
  const totalCents = Number(order.total_cents ?? 0) || 0;
  const now = new Date().toISOString();
  let stripeRefundId = '';
  let stripeRefundAmountCents = 0;
  let stripeRetainedFeeCents = 0;
  let stripeRefundFeeSource = '';
  let stripeRefundPaymentMethodType = '';

  if (provider !== 'cash') {
    const paymentIntentId = normalizeText(order.stripe_payment_intent_id, '');
    if (!paymentIntentId) {
      return jsonResponse({ message: 'Stripe payment intent is missing for this order.' }, 400);
    }
    // Use the Stripe key for the environment this order was actually placed in, not
    // whatever sys_info.use_stripe_sandbox happens to be toggled to right now.
    const isSandbox = Number(order.is_sandbox) === 1;
    const { secretKey: orderSecretKey } = await getStripeRuntimeConfigForLivemode(!isSandbox, env);
    const stripeRefund = await createStripeFeeAdjustedRefund(paymentIntentId, normalizedOrderId, totalCents, env, orderSecretKey);
    if (!stripeRefund.ok) {
      await dbRecordOrderEvent(normalizedOrderId, {
        eventType: 'refund_failed',
        fromStatus: 'paid',
        toStatus: 'paid',
        source: 'admin_v2',
        sourceId: paymentIntentId,
        message: stripeRefund.message,
        payloadJson: JSON.stringify({ provider, paymentIntentId, status: stripeRefund.status }),
      }, env);
      return jsonResponse({ message: stripeRefund.message }, stripeRefund.status || 502);
    }
    stripeRefundId = stripeRefund.refundId;
    stripeRefundAmountCents = stripeRefund.refundAmountCents;
    stripeRetainedFeeCents = stripeRefund.retainedFeeCents;
    stripeRefundFeeSource = stripeRefund.feeSource;
    stripeRefundPaymentMethodType = stripeRefund.paymentMethodType;
  }

  await dbUnwindRefundedOrderInventory(normalizedOrderId, order, env);
  const fundsReversal = parseOrderBoolean(order.money_accounted)
    ? await dbReverseOrderFundsAccounting(normalizedOrderId, env)
    : null;
  const retainedStripeFee = provider !== 'cash' && stripeRetainedFeeCents > 0;
  const stripeRefundMessage = retainedStripeFee
    ? 'Stripe financing order refunded less financing processing fee'
    : 'Stripe order refunded';

  await dbUpdateTableById('orders', normalizedOrderId, {
    status: 'refunded',
    refunded_at: now,
    cancelled_at: now,
    stripe_payment_status: provider === 'cash' ? 'not_applicable' : 'refunded',
    stripe_refund_id: stripeRefundId,
    money_accounted: fundsReversal ? 0 : order.money_accounted,
    updated_at: now,
  }, env);
  await env.DB.prepare(
    "UPDATE order_payments SET status = 'refunded', updated_at = CURRENT_TIMESTAMP WHERE order_id = ?"
  ).bind(normalizedOrderId).run()
    .catch((error: unknown) => logOrderError('order.refund.payments_mark_failed', { orderId: normalizedOrderId, ...describeError(error) }));

  await dbRecordOrderEvent(normalizedOrderId, {
    eventType: 'refund_succeeded',
    fromStatus: 'paid',
    toStatus: 'refunded',
    source: 'admin_v2',
    sourceId: stripeRefundId || provider,
    message: fundsReversal
      ? `${provider === 'cash' ? 'Cash order refunded' : stripeRefundMessage}. Inventory was restored. Accounted funds were removed.`
      : provider === 'cash'
        ? 'Cash order refunded. Inventory was restored.'
        : `${stripeRefundMessage}. Inventory was restored.`,
    payloadJson: JSON.stringify({
      provider,
      totalCents,
      stripeRefundId,
      stripeRefundAmountCents,
      stripeRetainedFeeCents,
      stripeRefundFeeSource,
      stripeRefundPaymentMethodType,
      fundsReversal,
    }),
  }, env);

  return jsonResponse({
    message: provider === 'cash' ? 'Cash order refunded.' : `${stripeRefundMessage}.`,
    provider,
    stripeRefundId,
    stripeRefundAmountCents,
    stripeRetainedFeeCents,
  });
}

// Refund of a manual order (Reverb sync, Gear Exchange, or marked sold in admin). The money
// was already returned on the marketplace, so nothing is charged back here: this records the
// refund and puts the item back up for sale. Marking it sold cleared its sales channels and its
// Reverb/GX links (those listings were ended), so it comes back on the CCG site only and is
// re-added to Reverb, GX or eBay by hand.
async function refundManualOrder(orderId: string, order: Record<string, unknown>, env: Env): Promise<Response> {
  const now = new Date().toISOString();
  const channel = normalizeText(order.channel, '') || 'manual';
  const marketplaceRef = normalizeText(order.channel_order_ref, '');

  await dbUnwindRefundedOrderInventory(orderId, order, env);

  const restored: Array<{ id: number; ccgNumber: string; title: string }> = [];
  const warnings: string[] = [];
  for (const { inventoryItemId } of await dbListOrderInventoryQuantities(orderId, env)) {
    const row = await env.DB.prepare(
      'SELECT id, ccg_number, title, COALESCE(only_in_store, 0) AS only_in_store FROM ccg_inventory_items WHERE id = ? LIMIT 1'
    ).bind(inventoryItemId).first<{ id: number; ccg_number: string | null; title: string | null; only_in_store: number }>();
    if (!row) continue;
    await env.DB.prepare(
      `UPDATE ccg_inventory_items
       SET queue = 'For Sale',
           sales_channel_ccg = ?,
           sold_ship_cost_accounted = 0,
           for_sale_date = COALESCE(for_sale_date, ?),
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`
    ).bind(Number(row.only_in_store) === 1 ? 0 : 1, now.slice(0, 10), row.id).run();
    const title = normalizeText(row.title, '');
    restored.push({ id: row.id, ccgNumber: normalizeText(row.ccg_number, ''), title });

    // A partial sale of a multi-unit item sold a split-off copy; that copy is what comes back,
    // so flag it rather than guess which row to merge it into.
    const sibling = title
      ? await env.DB.prepare(
        `SELECT ccg_number FROM ccg_inventory_items
         WHERE id <> ? AND title = ? AND COALESCE(is_sold, 0) = 0 AND COALESCE(for_sale, 0) = 1
         ORDER BY id DESC LIMIT 1`
      ).bind(row.id, title).first<{ ccg_number: string | null }>()
      : null;
    if (sibling) {
      warnings.push(`${normalizeText(row.ccg_number, `Item ${row.id}`)} has the same title as ${normalizeText(sibling.ccg_number, 'another for-sale item')}. If it was split off a multi-unit sale, merge the quantities by hand.`);
    }
  }

  const fundsReversal = parseOrderBoolean(order.money_accounted)
    ? await dbReverseOrderFundsAccounting(orderId, env)
    : null;

  await dbUpdateTableById('orders', orderId, {
    status: 'refunded',
    refunded_at: now,
    cancelled_at: now,
    stripe_payment_status: 'not_applicable',
    money_accounted: fundsReversal ? 0 : order.money_accounted,
    updated_at: now,
  }, env);
  await env.DB.prepare(
    "UPDATE order_payments SET status = 'refunded', updated_at = CURRENT_TIMESTAMP WHERE order_id = ?"
  ).bind(orderId).run()
    .catch((error: unknown) => logOrderError('order.refund.payments_mark_failed', { orderId, ...describeError(error) }));

  const itemList = restored.map((item) => item.ccgNumber || `item ${item.id}`).join(', ') || 'no items';
  const message = `${channel === 'reverb' ? 'Reverb' : 'Manual'} order${marketplaceRef ? ` #${marketplaceRef}` : ''} marked refunded. `
    + `Back for sale on the CCG site: ${itemList}.`
    + `${fundsReversal ? ' Accounted funds were removed.' : ''}`
    + `${channel === 'reverb' || channel === 'gear_exchange' ? ' Its marketplace listing was ended when it sold, so re-add it to Reverb, Gear Exchange or eBay from the item page.' : ''}`;
  await dbRecordOrderEvent(orderId, {
    eventType: 'refund_succeeded',
    fromStatus: 'paid',
    toStatus: 'refunded',
    source: 'admin_v2',
    sourceId: marketplaceRef || channel,
    message,
    payloadJson: JSON.stringify({ provider: 'manual', channel, marketplaceRef, restored, fundsReversal, warnings }),
  }, env);

  return jsonResponse({
    message: warnings.length > 0 ? `${message} ${warnings.join(' ')}` : message,
    provider: 'manual',
    restored,
    warnings,
  });
}

// Fully reverses an order and then deletes it — unlike Refund (which keeps a 'refunded'
// record), Rollback erases the order as if it never happened. Used for test/mistaken
// orders. For paid orders it refunds via Stripe using the key for whichever environment
// (sandbox/live) the order was actually placed in — not the current global toggle — then
// restores inventory and reverses funds accounting exactly like a refund would, before
// deleting the order, its items, and its events.
export async function handleAdminV2OrderRollback(orderId: string, env: Env): Promise<Response> {
  const normalizedOrderId = normalizeText(orderId, '').slice(0, 100);
  if (!normalizedOrderId) return jsonResponse({ message: 'Order not found.' }, 404);

  const order = await env.DB.prepare('SELECT * FROM orders WHERE id = ? LIMIT 1')
    .bind(normalizedOrderId)
    .first<Record<string, unknown>>();
  if (!order) return jsonResponse({ message: 'Order not found.' }, 404);

  const status = normalizeText(order.status, '');
  if (normalizeText(order.checkout_type, '') === 'manual') {
    return jsonResponse({ message: 'Manual orders cannot be rolled back yet. Mark the item unsold in inventory instead.' }, 409);
  }
  const provider = normalizeText(order.checkout_provider, '') || (normalizeText(order.stripe_checkout_session_id, '') ? 'stripe' : 'cash');
  const totalCents = Number(order.total_cents ?? 0) || 0;
  const isSandbox = Number(order.is_sandbox) === 1;

  let stripeRefundId = '';
  let stripeRefundAmountCents = 0;

  if (status === 'paid') {
    if (provider !== 'cash') {
      const paymentIntentId = normalizeText(order.stripe_payment_intent_id, '');
      if (!paymentIntentId) {
        return jsonResponse({ message: 'Stripe payment intent is missing for this order — rollback aborted.' }, 400);
      }
      const { secretKey: orderSecretKey } = await getStripeRuntimeConfigForLivemode(!isSandbox, env);
      const stripeRefund = await createStripeFeeAdjustedRefund(paymentIntentId, normalizedOrderId, totalCents, env, orderSecretKey);
      if (!stripeRefund.ok) {
        return jsonResponse({ message: `Rollback aborted: ${stripeRefund.message}` }, stripeRefund.status || 502);
      }
      stripeRefundId = stripeRefund.refundId;
      stripeRefundAmountCents = stripeRefund.refundAmountCents;
    }

    await dbUnwindRefundedOrderInventory(normalizedOrderId, order, env);
    if (parseOrderBoolean(order.money_accounted)) {
      await dbReverseOrderFundsAccounting(normalizedOrderId, env);
    }
  }

  await env.DB.prepare('DELETE FROM order_payments WHERE order_id = ?').bind(normalizedOrderId).run()
    .catch((error: unknown) => logOrderError('order.rollback.payments_delete_failed', { orderId: normalizedOrderId, ...describeError(error) }));
  await env.DB.prepare('DELETE FROM order_items WHERE order_id = ?').bind(normalizedOrderId).run();
  await env.DB.prepare('DELETE FROM order_events WHERE order_id = ?').bind(normalizedOrderId).run();
  await env.DB.prepare('DELETE FROM orders WHERE id = ?').bind(normalizedOrderId).run();

  return jsonResponse({
    ok: true,
    message: status === 'paid'
      ? `Order rolled back.${stripeRefundId ? ` Stripe refund issued (${formatSystemCurrency(stripeRefundAmountCents / 100)}).` : ''} Inventory restored and order deleted.`
      : 'Order rolled back and deleted.',
    isSandbox,
    stripeRefundId,
    stripeRefundAmountCents,
  });
}

export function mapAdminOrderSummary(
  row: Record<string, unknown>,
  itemCount: number,
  stripeCustomer: { name: string; email: string; phone: string } | null,
): Record<string, unknown> {
  const id = normalizeText(row.id, '');
  const orderNumber = normalizeText(row.order_number, id);
  const provider = normalizeText(row.checkout_provider, '') || (normalizeText(row.stripe_checkout_session_id, '') ? 'stripe' : 'cash');
  const status = normalizeText(row.status, 'checkout_open');
  const totalCents = Number(row.total_cents ?? 0) || 0;
  const customer = buildAdminOrderCustomer(row, stripeCustomer);
  return {
    id,
    orderNumber,
    date: normalizeText(row.paid_at ?? row.checkout_started_at ?? row.created_at, ''),
    customerName: customer.name,
    customerEmail: customer.email,
    itemTitle: normalizeText(row.item_title_snapshot, ''),
    itemCount,
    totalCents,
    paymentStatus: status,
    fulfillmentStatus: normalizeText(row.fulfillment_status ?? row.fulfillment_type, 'pickup'),
    checkoutProvider: provider,
    checkoutType: normalizeText(row.checkout_type, provider),
    checkoutMode: normalizeText(row.checkout_mode, ''),
    paymentMethodLabel: provider === 'cash' ? 'Cash' : provider === 'manual' ? 'Manual' : 'Stripe',
    listingsUpdated: parseOrderBoolean(row.listings_updated),
    settled: parseOrderBoolean(row.settled),
    moneyAccounted: parseOrderBoolean(row.money_accounted),
  };
}

export function parseOrderBoolean(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  const normalized = normalizeText(value, '').toLowerCase();
  return ['1', 'true', 'yes', 'y'].includes(normalized);
}

export function buildAdminOrderCustomer(
  row: Record<string, unknown>,
  stripeCustomer: { name: string; email: string; phone: string } | null,
): { name: string; email: string; phone: string } {
  const name = normalizeText(
    row.customer_name ?? row.stripe_customer_name ?? row.billing_name ?? row.shipping_name,
    '',
  ) || stripeCustomer?.name || 'Customer';
  const email = normalizeText(
    row.customer_email ?? row.stripe_customer_email ?? row.billing_email ?? row.email,
    '',
  ) || stripeCustomer?.email || '';
  const phone = normalizeText(
    row.customer_phone ?? row.stripe_customer_phone ?? row.billing_phone ?? row.phone,
    '',
  ) || stripeCustomer?.phone || '';
  return { name, email, phone };
}
