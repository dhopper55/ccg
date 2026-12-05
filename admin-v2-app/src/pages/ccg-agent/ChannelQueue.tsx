import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Link,
  MenuItem,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import { useSnackbar } from 'notistack';
import paths from 'routes/paths';

// Channel queue: listing work for the offline channels (OfferUp, FBM, Craigslist), worked through
// by the CCG Agent oldest first, one event at a time. Phase 1: events are added by hand here and
// the agent's handlers are stubs (cl_item_update fails on purpose). See ccg-agent/ARCHITECTURE.md
// §3.10. Endpoints: workers/listing-evaluator/src/agent/handlers.ts (+ channel.ts).

type ChannelEvent = {
  id: string;
  type: string;
  channel: string;
  inventoryItemId: number;
  ccgNumber: string;
  status: 'queued' | 'processing' | 'success' | 'failed' | 'cancelled';
  processed: boolean;
  result: boolean | null;
  message: string | null;
  createdAt: number;
  createdBy: string | null;
  claimedByLabel: string | null;
  claimedAt: number | null;
  finishedAt: number | null;
  requeuedFrom: string | null;
};

type ChannelData = {
  events: ChannelEvent[];
  counts: Record<string, number>;
  types: string[];
  pollSeconds: number;
  pollLimits: { min: number; max: number };
  serverTime: number;
  notFound?: boolean;
};

type LogLine = { id: number; ts: number; level: string; message: string };

const POLL_MS = 10_000;
const STATUSES: ChannelEvent['status'][] = ['queued', 'processing', 'success', 'failed', 'cancelled'];
const CHANNEL_LABELS: Record<string, string> = { offerup: 'OfferUp', fbm: 'FBM', cl: 'Craigslist' };
const STATUS_COLOR: Record<ChannelEvent['status'], 'default' | 'info' | 'warning' | 'success' | 'error'> = {
  queued: 'info',
  processing: 'warning',
  success: 'success',
  failed: 'error',
  cancelled: 'default',
};
// An event still "processing" after this long probably lost its agent (restart, crash).
const STUCK_MS = 10 * 60 * 1000;

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: init?.body ? { 'content-type': 'application/json' } : undefined,
  });
  const data = (await response.json().catch(() => ({}))) as T & { message?: string; error?: string };
  if (!response.ok) throw new Error(data.message || data.error || `Request failed (${response.status}).`);
  return data;
}

const post = <T,>(url: string, body?: unknown) =>
  api<T>(url, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });

function ago(ms: number | null, now: number): string {
  if (!ms) return '-';
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

// The item page in a new tab: a full admin URL (the app's base path + the route).
const ADMIN_BASE = (import.meta.env.VITE_BASENAME || '/').replace(/\/+$/, '');
function itemHref(inventoryItemId: number): string {
  return `${ADMIN_BASE}${paths.inventoryItemWithId(String(inventoryItemId))}`;
}

function took(event: ChannelEvent, now: number): string {
  if (!event.claimedAt) return '-';
  const s = Math.round(((event.finishedAt ?? now) - event.claimedAt) / 1000);
  return s < 120 ? `${s}s` : `${Math.round(s / 60)}m`;
}

export default function ChannelQueue() {
  const { enqueueSnackbar } = useSnackbar();
  const [data, setData] = useState<ChannelData | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusFilter, setStatusFilter] = useState('');
  const [channelFilter, setChannelFilter] = useState('');
  const [ccgFilter, setCcgFilter] = useState('');
  const [newType, setNewType] = useState('');
  const [newCcg, setNewCcg] = useState('');
  const [poll, setPoll] = useState('');
  const [pollDirty, setPollDirty] = useState(false);
  const [detail, setDetail] = useState<ChannelEvent | null>(null);
  const [detailLogs, setDetailLogs] = useState<LogLine[]>([]);

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ limit: '100' });
      if (statusFilter) params.set('status', statusFilter);
      if (channelFilter) params.set('channel', channelFilter);
      if (ccgFilter.trim()) params.set('ccg', ccgFilter.trim());
      const d = await api<ChannelData>(`/api/admin-v2/agent/channel?${params}`);
      setData(d);
      setError('');
      if (!pollDirty) setPoll(String(d.pollSeconds));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load the channel queue.');
    }
  }, [statusFilter, channelFilter, ccgFilter, pollDirty]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  const run = async (action: () => Promise<unknown>, success?: string) => {
    setBusy(true);
    try {
      await action();
      if (success) enqueueSnackbar(success, { variant: 'success' });
      await load();
    } catch (actionError) {
      enqueueSnackbar(actionError instanceof Error ? actionError.message : 'Action failed.', { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  const openDetail = async (event: ChannelEvent) => {
    setDetail(event);
    setDetailLogs([]);
    try {
      const d = await api<{ logs: LogLine[] }>(`/api/admin-v2/agent/logs?jobId=${event.id}&limit=200`);
      setDetailLogs(d.logs.slice().reverse());
    } catch {
      // logs are optional in the dialog
    }
  };

  const addEvent = () =>
    run(async () => {
      const result = await post<{ created: boolean }>('/api/admin-v2/agent/channel', {
        type: newType,
        ccgNumber: newCcg.trim(),
      });
      if (!result.created) enqueueSnackbar('That event was already queued for this item.', { variant: 'info' });
      setNewCcg('');
    }, 'Event queued.');

  const savePoll = () =>
    run(async () => {
      await post('/api/admin-v2/agent/channel-settings', { pollSeconds: Number.parseInt(poll, 10) });
      setPollDirty(false);
    }, 'Poll interval saved. The agent picks it up on its next heartbeat.');

  const now = data?.serverTime ?? Date.now();
  const events = data?.events ?? [];

  const actions = (event: ChannelEvent) => {
    if (event.status === 'queued') {
      return (
        <Button
          size="small"
          color="error"
          disabled={busy}
          onClick={() => void run(() => post(`/api/admin-v2/agent/channel/${event.id}/cancel`), 'Event cancelled.')}
        >
          Cancel
        </Button>
      );
    }
    if (event.status === 'failed' || event.status === 'cancelled') {
      return (
        <Button
          size="small"
          disabled={busy}
          onClick={() => void run(() => post(`/api/admin-v2/agent/channel/${event.id}/requeue`), 'Event requeued.')}
        >
          Requeue
        </Button>
      );
    }
    if (event.status === 'processing' && event.claimedAt && now - event.claimedAt > STUCK_MS) {
      return (
        <Button
          size="small"
          color="warning"
          disabled={busy}
          onClick={() => void run(() => post(`/api/admin-v2/agent/channel/${event.id}/fail`), 'Marked failed.')}
        >
          Mark failed
        </Button>
      );
    }
    return null;
  };

  return (
    <Paper sx={{ p: { xs: 3, md: 4 }, width: 1, display: 'block' }}>
      <Stack
        direction={{ xs: 'column', md: 'row' }}
        justifyContent="space-between"
        alignItems={{ md: 'flex-start' }}
        spacing={2}
        mb={2}
      >
        <Box>
          <Typography variant="h5">Channel queue</Typography>
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            OfferUp, FBM and Craigslist listing work, processed oldest first, one at a time ·{' '}
            {STATUSES.map((s) => `${s}: ${data?.counts[s] ?? 0}`).join(' · ')}
          </Typography>
        </Box>
        <Stack direction="row" spacing={1} alignItems="center">
          <TextField
            size="small"
            type="number"
            label="Poll every (seconds)"
            value={poll}
            onChange={(e) => {
              setPoll(e.target.value);
              setPollDirty(true);
            }}
            slotProps={{ htmlInput: { min: data?.pollLimits.min ?? 10, max: data?.pollLimits.max ?? 3600 } }}
            sx={{ width: 170 }}
          />
          <Button variant="outlined" disabled={busy || !pollDirty || !poll.trim()} onClick={() => void savePoll()}>
            Save
          </Button>
        </Stack>
      </Stack>

      {error ? (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      ) : null}

      {/* Add an event by hand (phase 1) */}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems={{ sm: 'center' }} mb={2}>
        <TextField
          select
          size="small"
          label="Event type"
          value={newType}
          onChange={(e) => setNewType(e.target.value)}
          sx={{ minWidth: 220 }}
        >
          {(data?.types ?? []).map((t) => (
            <MenuItem key={t} value={t} sx={{ fontFamily: 'monospace' }}>
              {t}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          size="small"
          label="CCG number"
          placeholder="CCG-123456"
          value={newCcg}
          onChange={(e) => setNewCcg(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && newType && newCcg.trim()) void addEvent();
          }}
          sx={{ width: 170 }}
        />
        <Button variant="contained" disabled={busy || !newType || !newCcg.trim()} onClick={() => void addEvent()}>
          Add event
        </Button>
        <Box sx={{ flex: 1 }} />
        <TextField
          select
          size="small"
          label="Status"
          value={statusFilter}
          slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
          onChange={(e) => setStatusFilter(e.target.value)}
          sx={{ minWidth: 130 }}
        >
          <MenuItem value="">All</MenuItem>
          {STATUSES.map((s) => (
            <MenuItem key={s} value={s}>
              {s}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          select
          size="small"
          label="Channel"
          value={channelFilter}
          slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
          onChange={(e) => setChannelFilter(e.target.value)}
          sx={{ minWidth: 130 }}
        >
          <MenuItem value="">All</MenuItem>
          {Object.entries(CHANNEL_LABELS).map(([value, label]) => (
            <MenuItem key={value} value={value}>
              {label}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          size="small"
          label="Show only CCG #"
          value={ccgFilter}
          onChange={(e) => setCcgFilter(e.target.value)}
          sx={{ width: 140 }}
        />
      </Stack>
      {data?.notFound ? (
        <Typography variant="caption" sx={{ color: 'warning.main', display: 'block', mb: 1 }}>
          No inventory item has that CCG number.
        </Typography>
      ) : null}

      <TableContainer>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell sx={{ fontWeight: 700 }}>Queued</TableCell>
              <TableCell sx={{ fontWeight: 700 }}>Event</TableCell>
              <TableCell sx={{ fontWeight: 700 }}>Item</TableCell>
              <TableCell sx={{ fontWeight: 700 }}>Status</TableCell>
              <TableCell sx={{ fontWeight: 700 }}>Instance</TableCell>
              <TableCell sx={{ fontWeight: 700 }}>Took</TableCell>
              <TableCell sx={{ fontWeight: 700 }}>Result</TableCell>
              <TableCell sx={{ fontWeight: 700, textAlign: 'right' }}>Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {events.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8}>No channel events.</TableCell>
              </TableRow>
            ) : null}
            {events.map((event) => (
              <TableRow key={event.id} hover sx={{ cursor: 'pointer' }} onClick={() => void openDetail(event)}>
                <TableCell sx={{ whiteSpace: 'nowrap' }}>{ago(event.createdAt, now)}</TableCell>
                <TableCell sx={{ fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
                  {event.type}
                  {event.requeuedFrom ? (
                    <Typography variant="caption" sx={{ ml: 1, color: 'text.secondary' }}>
                      requeued
                    </Typography>
                  ) : null}
                </TableCell>
                <TableCell onClick={(e) => e.stopPropagation()} sx={{ whiteSpace: 'nowrap' }}>
                  <Link
                    underline="hover"
                    href={itemHref(event.inventoryItemId)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {event.ccgNumber}
                  </Link>
                </TableCell>
                <TableCell>
                  <Chip size="small" variant="soft" color={STATUS_COLOR[event.status]} label={event.status} />
                </TableCell>
                <TableCell>{event.claimedByLabel ?? '-'}</TableCell>
                <TableCell>{took(event, now)}</TableCell>
                <TableCell
                  sx={{
                    maxWidth: 340,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    color: event.status === 'failed' ? 'error.main' : 'text.secondary',
                  }}
                >
                  {event.message ?? ''}
                </TableCell>
                <TableCell sx={{ textAlign: 'right', whiteSpace: 'nowrap' }} onClick={(e) => e.stopPropagation()}>
                  {actions(event)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>

      <Dialog open={!!detail} onClose={() => setDetail(null)} fullWidth maxWidth="md">
        <DialogTitle sx={{ fontFamily: 'monospace' }}>
          {detail?.type} · {detail?.ccgNumber}
        </DialogTitle>
        <DialogContent>
          {detail ? (
            <Stack spacing={0.5} sx={{ mb: 2 }}>
              <Typography variant="body2">
                Status: <b>{detail.status}</b>
                {detail.processed ? ` · result: ${detail.result ? 'success' : 'not successful'}` : ''}
              </Typography>
              <Typography variant="body2">Queued: {new Date(detail.createdAt).toLocaleString()}{detail.createdBy ? ` by ${detail.createdBy}` : ''}</Typography>
              {detail.claimedAt ? (
                <Typography variant="body2">
                  Started: {new Date(detail.claimedAt).toLocaleString()} on {detail.claimedByLabel ?? 'unknown instance'}
                </Typography>
              ) : null}
              {detail.finishedAt ? (
                <Typography variant="body2">Finished: {new Date(detail.finishedAt).toLocaleString()}</Typography>
              ) : null}
              {detail.requeuedFrom ? (
                <Typography variant="body2">Requeued from event {detail.requeuedFrom.slice(0, 8)}</Typography>
              ) : null}
              {detail.message ? (
                <Alert severity={detail.status === 'failed' ? 'error' : 'info'} sx={{ mt: 1 }}>
                  {detail.message}
                </Alert>
              ) : null}
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                Event id {detail.id}
              </Typography>
            </Stack>
          ) : null}
          <Typography variant="subtitle2" sx={{ mb: 1 }}>
            Agent log for this event
          </Typography>
          <Box
            sx={{
              fontFamily: 'monospace',
              fontSize: 12,
              maxHeight: 320,
              overflow: 'auto',
              bgcolor: 'background.elevation1',
              borderRadius: 1,
              p: 1.5,
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
            }}
          >
            {detailLogs.length === 0 ? 'No log lines for this event.' : null}
            {detailLogs.map((line) => (
              <Box key={line.id} sx={{ color: line.level === 'ERROR' ? 'error.main' : 'text.primary' }}>
                {new Date(line.ts).toLocaleString()} {line.level.padEnd(7)} {line.message}
              </Box>
            ))}
          </Box>
        </DialogContent>
        <DialogActions>
          {detail ? actions(detail) : null}
          <Button onClick={() => setDetail(null)}>Close</Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
}
