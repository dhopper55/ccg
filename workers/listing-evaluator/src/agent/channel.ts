// Channel queue: listing work for the offline channels (OfferUp, Facebook Marketplace, Craigslist),
// worked through by the CCG Agent oldest first, one event at a time. Table: d1-add-channel-queue.sql.
// Design and status: ccg-agent/ARCHITECTURE.md §3.10.
//
// Phase 1 (2026-12-05): the queue, the agent loop and Admin. Events are added by hand in Admin;
// the agent's handlers are stubs. Phase 2 queues events automatically (enqueueChannelEvent) when
// items are listed, saved or sold.

import type { Env } from '../env.js';
import { dbSetSetting } from './store.js';

export const CHANNEL_TYPES = [
  'offerup_item_add',
  'offerup_item_update',
  'offerup_item_delete',
  'fbm_item_add',
  'fbm_item_update',
  'fbm_item_delete',
  'cl_item_add',
  'cl_item_update',
  'cl_item_delete',
] as const;
export type ChannelEventType = (typeof CHANNEL_TYPES)[number];
export const CHANNELS = ['offerup', 'fbm', 'cl'] as const;
export const CHANNEL_STATUSES = ['queued', 'processing', 'success', 'failed', 'cancelled'] as const;
type ChannelStatus = (typeof CHANNEL_STATUSES)[number];

export const DEFAULT_CHANNEL_POLL_SECONDS = 60;
export const MIN_CHANNEL_POLL_SECONDS = 10;
export const MAX_CHANNEL_POLL_SECONDS = 3600;

export type ChannelEventRow = {
  id: string;
  type: string;
  channel: string;
  inventory_item_id: number;
  ccg_number: string;
  status: ChannelStatus;
  result_message: string | null;
  created_at: number;
  created_by: string | null;
  claimed_by: string | null;
  claimed_at: number | null;
  finished_at: number | null;
  requeued_from: string | null;
};

export function isChannelEventType(value: unknown): value is ChannelEventType {
  return typeof value === 'string' && (CHANNEL_TYPES as readonly string[]).includes(value);
}

export function channelOf(type: ChannelEventType): string {
  return type.slice(0, type.indexOf('_'));
}

export function serializeChannelEvent(row: ChannelEventRow, instanceLabels?: Map<string, string>) {
  const processed = row.status === 'success' || row.status === 'failed' || row.status === 'cancelled';
  return {
    id: row.id,
    type: row.type,
    channel: row.channel,
    inventoryItemId: row.inventory_item_id,
    ccgNumber: row.ccg_number,
    status: row.status,
    processed,
    result: processed ? row.status === 'success' : null,
    message: row.result_message,
    createdAt: row.created_at,
    createdBy: row.created_by,
    claimedBy: row.claimed_by,
    claimedByLabel: row.claimed_by ? instanceLabels?.get(row.claimed_by) ?? null : null,
    claimedAt: row.claimed_at,
    finishedAt: row.finished_at,
    requeuedFrom: row.requeued_from,
  };
}

/** "CCG-703533", "ccg-703533" or "703533" -> the inventory row, or null. */
export async function dbFindItemByCcgNumber(
  env: Env,
  raw: string,
): Promise<{ id: number; ccgNumber: string } | null> {
  const digits = raw.trim().toUpperCase().replace(/^CCG-?/, '');
  if (!/^[A-Z0-9]{3,20}$/.test(digits)) return null;
  const row = await env.DB.prepare('SELECT id, ccg_number FROM ccg_inventory_items WHERE UPPER(ccg_number) = ? LIMIT 1')
    .bind(`CCG-${digits}`)
    .first<{ id: number; ccg_number: string }>();
  return row ? { id: row.id, ccgNumber: row.ccg_number } : null;
}

/**
 * Queue a channel event. An identical event (same type and item) that's still queued is returned
 * instead of adding a second one. Phase 2's automatic queuing calls this.
 */
export async function enqueueChannelEvent(
  env: Env,
  input: { type: ChannelEventType; inventoryItemId: number; ccgNumber: string; createdBy?: string | null; requeuedFrom?: string | null },
): Promise<{ event: ChannelEventRow; created: boolean }> {
  const existing = await env.DB.prepare(
    `SELECT * FROM channel_queue WHERE type = ? AND inventory_item_id = ? AND status = 'queued' LIMIT 1`,
  ).bind(input.type, input.inventoryItemId).first<ChannelEventRow>();
  if (existing) return { event: existing, created: false };
  const id = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO channel_queue (id, type, channel, inventory_item_id, ccg_number, status, created_at, created_by, requeued_from)
     VALUES (?, ?, ?, ?, ?, 'queued', ?, ?, ?)`,
  ).bind(
    id,
    input.type,
    channelOf(input.type),
    input.inventoryItemId,
    input.ccgNumber,
    Date.now(),
    input.createdBy ?? null,
    input.requeuedFrom ?? null,
  ).run();
  const event = await dbGetChannelEvent(env, id);
  return { event: event!, created: true };
}

export async function dbGetChannelEvent(env: Env, id: string): Promise<ChannelEventRow | null> {
  return env.DB.prepare('SELECT * FROM channel_queue WHERE id = ?').bind(id).first<ChannelEventRow>();
}

/** Atomically hands the oldest queued event to `instanceId` (status -> processing). */
export async function dbClaimChannelEvent(env: Env, instanceId: string): Promise<ChannelEventRow | null> {
  return env.DB.prepare(
    `UPDATE channel_queue
       SET status = 'processing', claimed_by = ?, claimed_at = ?
     WHERE id = (SELECT id FROM channel_queue WHERE status = 'queued' ORDER BY created_at ASC, rowid ASC LIMIT 1)
       AND status = 'queued'
     RETURNING *`,
  ).bind(instanceId, Date.now()).first<ChannelEventRow>();
}

/** Records the result. Only the instance processing the event may (false otherwise). */
export async function dbCompleteChannelEvent(
  env: Env,
  instanceId: string,
  id: string,
  outcome: { success: boolean; message: string },
): Promise<boolean> {
  const res = await env.DB.prepare(
    `UPDATE channel_queue SET status = ?, result_message = ?, finished_at = ?
     WHERE id = ? AND status = 'processing' AND claimed_by = ?`,
  ).bind(outcome.success ? 'success' : 'failed', outcome.message.slice(0, 4000), Date.now(), id, instanceId).run();
  return Number(res.meta?.changes ?? 0) > 0;
}

export async function dbListChannelEvents(
  env: Env,
  opts: { status?: string; channel?: string; inventoryItemId?: number; limit: number },
): Promise<ChannelEventRow[]> {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (opts.status) {
    where.push('status = ?');
    binds.push(opts.status);
  }
  if (opts.channel) {
    where.push('channel = ?');
    binds.push(opts.channel);
  }
  if (opts.inventoryItemId != null) {
    where.push('inventory_item_id = ?');
    binds.push(opts.inventoryItemId);
  }
  const sql = `SELECT * FROM channel_queue ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
               ORDER BY created_at DESC LIMIT ?`;
  const { results } = await env.DB.prepare(sql).bind(...binds, opts.limit).all<ChannelEventRow>();
  return results ?? [];
}

export async function dbChannelCounts(env: Env): Promise<Record<string, number>> {
  const { results } = await env.DB.prepare('SELECT status, COUNT(*) AS n FROM channel_queue GROUP BY status')
    .all<{ status: string; n: number }>();
  const counts: Record<string, number> = Object.fromEntries(CHANNEL_STATUSES.map((s) => [s, 0]));
  for (const row of results ?? []) counts[row.status] = row.n;
  return counts;
}

/** Admin: cancel a queued event. */
export async function dbCancelChannelEvent(env: Env, id: string): Promise<boolean> {
  const res = await env.DB.prepare(
    `UPDATE channel_queue SET status = 'cancelled', result_message = 'Cancelled in Admin.', finished_at = ?
     WHERE id = ? AND status = 'queued'`,
  ).bind(Date.now(), id).run();
  return Number(res.meta?.changes ?? 0) > 0;
}

/**
 * Admin: give up on an event stuck in processing (the agent stopped mid-event). Nothing is re-run
 * automatically, because a half-done listing must not be posted twice; Requeue it after checking.
 */
export async function dbFailStuckChannelEvent(env: Env, id: string): Promise<boolean> {
  const res = await env.DB.prepare(
    `UPDATE channel_queue SET status = 'failed', finished_at = ?,
       result_message = 'Marked failed in Admin: the agent stopped while processing it. Check the channel before requeueing.'
     WHERE id = ? AND status = 'processing'`,
  ).bind(Date.now(), id).run();
  return Number(res.meta?.changes ?? 0) > 0;
}

/** Admin: Requeue = a new queued copy of a failed or cancelled event; the original is kept. */
export async function dbRequeueChannelEvent(env: Env, id: string, createdBy: string): Promise<ChannelEventRow | null> {
  const original = await dbGetChannelEvent(env, id);
  if (!original || (original.status !== 'failed' && original.status !== 'cancelled')) return null;
  if (!isChannelEventType(original.type)) return null;
  const { event } = await enqueueChannelEvent(env, {
    type: original.type,
    inventoryItemId: original.inventory_item_id,
    ccgNumber: original.ccg_number,
    createdBy,
    requeuedFrom: original.id,
  });
  return event;
}

// ---------- poll interval (agent_settings) ----------

export async function dbGetChannelPollSeconds(env: Env): Promise<number> {
  const row = await env.DB.prepare("SELECT value FROM agent_settings WHERE key = 'channel_poll_seconds'")
    .first<{ value: string }>();
  const n = Number.parseInt(row?.value ?? '', 10);
  return Number.isFinite(n)
    ? Math.min(MAX_CHANNEL_POLL_SECONDS, Math.max(MIN_CHANNEL_POLL_SECONDS, n))
    : DEFAULT_CHANNEL_POLL_SECONDS;
}

export async function dbSetChannelPollSeconds(env: Env, value: unknown): Promise<string | null> {
  const n = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10);
  if (!Number.isInteger(n) || n < MIN_CHANNEL_POLL_SECONDS || n > MAX_CHANNEL_POLL_SECONDS) {
    return `Poll interval must be a whole number of seconds from ${MIN_CHANNEL_POLL_SECONDS} to ${MAX_CHANNEL_POLL_SECONDS}.`;
  }
  await dbSetSetting(env, 'channel_poll_seconds', String(n));
  return null;
}
