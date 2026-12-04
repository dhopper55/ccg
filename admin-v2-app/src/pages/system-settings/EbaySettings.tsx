import { useCallback, useEffect, useState } from 'react';
import { Alert, Box, Button, Chip, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useSnackbar } from 'notistack';
import IconifyIcon from 'components/base/IconifyIcon';

type PolicyOption = { id: string; name: string; detail?: string };

type EbayStatus = {
  keysConfigured: boolean;
  verificationTokenSet: boolean;
  accountDeletionUrl: string;
  callbackUrl: string;
  connected: boolean;
  connectedAt: string | null;
  refreshTokenExpiresAt: string | null;
  listedCount: number;
  settings: {
    ruName: string;
    markupPercent: number;
    paymentPolicyId: string;
    returnPolicyId: string;
    shippingPolicyId: string;
    pickupPolicyId: string;
    merchantLocationKey: string;
  };
  policies: { payment: PolicyOption[]; return: PolicyOption[]; fulfillment: PolicyOption[] } | null;
  locations: Array<{ key: string; name: string; address: string }>;
  apiError: string | null;
};

const EMPTY_LOCATION = { addressLine1: '', city: 'Englewood', stateOrProvince: 'CO', postalCode: '80113' };

// eBay: keys/connection status, Connect eBay (OAuth), RuName, markup, business policies, location.
const EbaySettings = () => {
  const { enqueueSnackbar } = useSnackbar();
  const [status, setStatus] = useState<EbayStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [form, setForm] = useState<EbayStatus['settings'] | null>(null);
  const [location, setLocation] = useState(EMPTY_LOCATION);
  const [isCreatingLocation, setIsCreatingLocation] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const response = await fetch('/api/admin-v2/ebay/status', { credentials: 'same-origin' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error((data as { message?: string }).message || 'Unable to load eBay status.');
      setStatus(data as EbayStatus);
      setForm((data as EbayStatus).settings);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load eBay status.');
    }
  }, []);

  useEffect(() => {
    void load();
    // Result of the Connect eBay round trip (?ebay=connected|error|declined).
    const params = new URLSearchParams(window.location.search);
    const result = params.get('ebay');
    if (result) {
      if (result === 'connected') enqueueSnackbar('eBay connected.', { variant: 'success' });
      else if (result === 'declined') enqueueSnackbar('eBay connection was declined.', { variant: 'warning' });
      else enqueueSnackbar(params.get('ebayMessage') || 'eBay connection failed.', { variant: 'error', autoHideDuration: 12000 });
      params.delete('ebay');
      params.delete('ebayMessage');
      const query = params.toString();
      window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}`);
    }
  }, [load, enqueueSnackbar]);

  const save = async (patch?: Partial<EbayStatus['settings']>) => {
    if (!form) return;
    setIsSaving(true);
    try {
      const response = await fetch('/api/admin-v2/ebay/settings', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(patch ?? form),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error((data as { message?: string }).message || 'Unable to save eBay settings.');
      enqueueSnackbar('eBay settings saved.', { variant: 'success' });
      await load();
    } catch (saveError) {
      enqueueSnackbar(saveError instanceof Error ? saveError.message : 'Unable to save eBay settings.', { variant: 'error' });
    } finally {
      setIsSaving(false);
    }
  };

  const disconnect = async () => {
    if (!window.confirm('Disconnect eBay? Listings stay up; CCG just stops talking to eBay until you reconnect.')) return;
    await fetch('/api/admin-v2/ebay/disconnect', { method: 'POST', credentials: 'same-origin' });
    await load();
  };

  const createLocation = async () => {
    setIsCreatingLocation(true);
    try {
      const response = await fetch('/api/admin-v2/ebay/location', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Coal Creek Guitars', ...location }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error((data as { message?: string }).message || 'Unable to create the eBay location.');
      enqueueSnackbar('Shop location created on eBay.', { variant: 'success' });
      await load();
    } catch (createError) {
      enqueueSnackbar(createError instanceof Error ? createError.message : 'Unable to create the eBay location.', { variant: 'error' });
    } finally {
      setIsCreatingLocation(false);
    }
  };

  const setField = (key: keyof EbayStatus['settings'], value: string | number) =>
    setForm((current) => (current ? { ...current, [key]: value } : current));

  const policySelect = (label: string, key: keyof EbayStatus['settings'], options: PolicyOption[]) => (
    <TextField
      select
      size="small"
      label={label}
      value={form?.[key] ?? ''}
      onChange={(event) => setField(key, event.target.value)}
      sx={{ minWidth: 260 }}
    >
      <MenuItem value="">—</MenuItem>
      {options.map((option) => (
        <MenuItem key={option.id} value={option.id}>
          {option.name}
          {option.detail ? ` (${option.detail})` : ''}
        </MenuItem>
      ))}
    </TextField>
  );

  return (
    <Stack direction="column" sx={{ gap: 1.5 }}>
      <Stack direction="row" sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
        <Box component="img" src="/images/ebay-icon.svg" alt="" sx={{ width: 22, height: 22 }} />
        <Typography variant="subtitle1">eBay</Typography>
        {status ? (
          <>
            <Chip size="small" variant="outlined" color={status.keysConfigured ? 'success' : 'error'} label={status.keysConfigured ? 'API keys set' : 'No API keys'} />
            <Chip size="small" variant="outlined" color={status.verificationTokenSet ? 'success' : 'error'} label={status.verificationTokenSet ? 'Deletion token set' : 'No deletion token'} />
            <Chip size="small" variant="outlined" color={status.connected ? 'success' : 'default'} label={status.connected ? 'Connected' : 'Not connected'} />
            <Chip size="small" variant="outlined" label={`${status.listedCount} listed`} />
          </>
        ) : null}
      </Stack>
      {error ? <Alert severity="error">{error}</Alert> : null}
      {status?.apiError ? <Alert severity="warning">eBay: {status.apiError}</Alert> : null}
      {status && form ? (
        <>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            Account deletion endpoint: {status.accountDeletionUrl}
            <br />
            Auth accepted URL (for the RuName): {status.callbackUrl}
            {status.connectedAt ? (
              <>
                <br />
                Connected {status.connectedAt} UTC
                {status.refreshTokenExpiresAt ? ` · reconnect before ${status.refreshTokenExpiresAt.slice(0, 10)}` : ''}
              </>
            ) : null}
          </Typography>
          <Stack direction="row" sx={{ gap: 1.5, alignItems: 'center', flexWrap: 'wrap' }}>
            <TextField
              size="small"
              label="eBay RuName"
              value={form.ruName}
              onChange={(event) => setField('ruName', event.target.value)}
              sx={{ minWidth: 320 }}
            />
            <Button variant="outlined" disabled={isSaving} onClick={() => void save({ ruName: form.ruName })}>
              Save RuName
            </Button>
            {status.connected ? (
              <Button variant="outlined" color="error" onClick={() => void disconnect()}>
                Disconnect
              </Button>
            ) : (
              <Button
                variant="contained"
                // A real page load: the admin theme routes `href` through the in-app router, which
                // never reaches the Worker (got the admin 404 on 2026-12-03).
                onClick={() => window.location.assign('/api/admin-v2/ebay/connect')}
                disabled={!status.keysConfigured || !status.settings.ruName}
                startIcon={<IconifyIcon icon="material-symbols:link-rounded" />}
              >
                Connect eBay
              </Button>
            )}
          </Stack>
          {status.connected && status.policies ? (
            <>
              <Stack direction="row" sx={{ gap: 1.5, flexWrap: 'wrap' }}>
                <TextField
                  size="small"
                  type="number"
                  label="Price markup %"
                  value={form.markupPercent}
                  onChange={(event) => setField('markupPercent', Number(event.target.value))}
                  helperText="CCG price + this %, rounded to the nearest $10"
                  sx={{ width: 220 }}
                  inputProps={{ min: 0, max: 100, step: 0.5 }}
                />
              </Stack>
              <Stack direction="row" sx={{ gap: 1.5, flexWrap: 'wrap' }}>
                {policySelect('Payment policy', 'paymentPolicyId', status.policies.payment)}
                {policySelect('Return policy', 'returnPolicyId', status.policies.return)}
                {policySelect('Shipping policy (flat rate)', 'shippingPolicyId', status.policies.fulfillment)}
                {policySelect('Local pickup only policy', 'pickupPolicyId', status.policies.fulfillment)}
              </Stack>
              <Stack direction="row" sx={{ gap: 1.5, alignItems: 'center', flexWrap: 'wrap' }}>
                <TextField
                  select
                  size="small"
                  label="Shop location"
                  value={form.merchantLocationKey}
                  onChange={(event) => setField('merchantLocationKey', event.target.value)}
                  sx={{ minWidth: 320 }}
                >
                  <MenuItem value="">—</MenuItem>
                  {status.locations.map((loc) => (
                    <MenuItem key={loc.key} value={loc.key}>
                      {loc.name} {loc.address ? `· ${loc.address}` : ''}
                    </MenuItem>
                  ))}
                </TextField>
                <Button variant="contained" disabled={isSaving} onClick={() => void save()}>
                  Save eBay settings
                </Button>
              </Stack>
              {status.locations.length === 0 ? (
                <Stack direction="row" sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
                  <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    No eBay location yet — create the shop&apos;s:
                  </Typography>
                  <TextField size="small" label="Street" value={location.addressLine1} onChange={(e) => setLocation({ ...location, addressLine1: e.target.value })} />
                  <TextField size="small" label="City" value={location.city} onChange={(e) => setLocation({ ...location, city: e.target.value })} sx={{ width: 140 }} />
                  <TextField size="small" label="State" value={location.stateOrProvince} onChange={(e) => setLocation({ ...location, stateOrProvince: e.target.value })} sx={{ width: 80 }} />
                  <TextField size="small" label="ZIP" value={location.postalCode} onChange={(e) => setLocation({ ...location, postalCode: e.target.value })} sx={{ width: 100 }} />
                  <Button variant="outlined" loading={isCreatingLocation} onClick={() => void createLocation()}>
                    Create location
                  </Button>
                </Stack>
              ) : null}
            </>
          ) : null}
        </>
      ) : null}
    </Stack>
  );
};

export default EbaySettings;
