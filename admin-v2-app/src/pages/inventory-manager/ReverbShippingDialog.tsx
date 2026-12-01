import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useSnackbar } from 'notistack';

// Edits the shipping on a live Reverb listing in place (keeps its watchers and history):
// switch to a shipping profile or flat rates, offer Canada, and add the final-sale note.
// Flat rates take the US price from the item's saved Shipping Price, so that stays set in one place.

type FinalSaleScope = 'none' | 'international' | 'all';

type ShippingState = {
  listingId: string;
  mode: 'profile' | 'flat' | 'local';
  profileId: string | null;
  usRateCents: number | null;
  canadaRateCents: number | null;
  otherRegions: string[];
  profiles: Array<{ id: string; name: string }>;
  options: { finalSale: FinalSaleScope; shipsToCanada: boolean; canadaShippingCents: number | null };
  ccg: { allowShipping: boolean; shippingPrice: number };
  message?: string;
};

const money = (cents: number) => (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

type Props = {
  open: boolean;
  itemId: string;
  onClose: () => void;
};

export default function ReverbShippingDialog({ open, itemId, onClose }: Props) {
  const { enqueueSnackbar } = useSnackbar();
  const [state, setState] = useState<ShippingState | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<'profile' | 'flat'>('profile');
  const [profileId, setProfileId] = useState('');
  const [shipsToCanada, setShipsToCanada] = useState(false);
  const [canadaAmount, setCanadaAmount] = useState('');
  const [finalSale, setFinalSale] = useState<FinalSaleScope>('none');

  useEffect(() => {
    if (!open) return;
    setState(null);
    setError('');
    setIsLoading(true);
    fetch(`/api/inventory/${encodeURIComponent(itemId)}/reverb-shipping`, { credentials: 'same-origin' })
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as ShippingState;
        if (!response.ok) throw new Error(data.message || 'Unable to read the listing from Reverb.');
        setState(data);
        setMode(data.mode === 'profile' ? 'profile' : 'flat');
        setProfileId(data.profileId && data.profiles.some((p) => p.id === data.profileId) ? data.profileId : '');
        setShipsToCanada(data.options.shipsToCanada || data.canadaRateCents != null);
        const canadaCents = data.options.canadaShippingCents ?? data.canadaRateCents;
        setCanadaAmount(canadaCents != null ? (canadaCents / 100).toFixed(2) : '');
        setFinalSale(data.options.finalSale);
      })
      .catch((loadError) => setError(loadError instanceof Error ? loadError.message : 'Unable to read the listing from Reverb.'))
      .finally(() => setIsLoading(false));
  }, [open, itemId]);

  const parsedCanada = Number.parseFloat(canadaAmount);
  const canadaValid = canadaAmount.trim() !== '' && Number.isFinite(parsedCanada) && parsedCanada >= 0;
  const flatBlocked = mode === 'flat' && state != null && !state.ccg.allowShipping;
  const isValid = state != null
    && (mode === 'profile' ? Boolean(profileId) : !flatBlocked && (!shipsToCanada || canadaValid));

  const currentText = (() => {
    if (!state) return '';
    if (state.mode === 'profile') {
      const name = state.profiles.find((p) => p.id === state.profileId)?.name;
      return `Shipping profile${name ? `: ${name}` : state.profileId ? ` #${state.profileId}` : ''}`;
    }
    if (state.mode === 'local') return 'Local pickup only (no shipping rates)';
    return [
      state.usRateCents != null ? `US ${state.usRateCents === 0 ? 'free' : money(state.usRateCents)}` : null,
      state.canadaRateCents != null ? `Canada ${money(state.canadaRateCents)}` : null,
      ...state.otherRegions,
    ].filter(Boolean).join(' · ') || 'Flat rates';
  })();

  const save = async () => {
    if (!isValid || isSaving) return;
    setIsSaving(true);
    setError('');
    try {
      const response = await fetch(`/api/inventory/${encodeURIComponent(itemId)}/reverb-shipping`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          mode,
          profileId: mode === 'profile' ? profileId : undefined,
          shipsToCanada,
          canadaShippingAmount: mode === 'flat' && shipsToCanada ? parsedCanada : undefined,
          finalSale,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as { message?: string; warning?: string | null };
      if (!response.ok) throw new Error(data.message || 'Unable to update the Reverb listing.');
      enqueueSnackbar('Reverb listing shipping updated.', { variant: 'success' });
      if (data.warning) enqueueSnackbar(data.warning, { variant: 'warning', autoHideDuration: 12000 });
      onClose();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to update the Reverb listing.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={isSaving ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Edit Reverb shipping</DialogTitle>
      <DialogContent dividers>
        {isLoading ? (
          <Stack direction="row" sx={{ gap: 1.5, alignItems: 'center', py: 2 }}>
            <CircularProgress size={20} />
            <Typography variant="body2">Reading the listing from Reverb…</Typography>
          </Stack>
        ) : null}
        {state ? (
          <Stack direction="column" spacing={2.5}>
            <Box>
              <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                On Reverb now
              </Typography>
              <Typography variant="body2">{currentText}</Typography>
            </Box>

            <Box>
              <Typography variant="subtitle2" sx={{ mb: 0.5 }}>Shipping</Typography>
              <RadioGroup row value={mode} onChange={(event) => setMode(event.target.value as 'profile' | 'flat')}>
                <FormControlLabel value="profile" control={<Radio size="small" />} label="Shipping profile" />
                <FormControlLabel value="flat" control={<Radio size="small" />} label="Flat rate" />
              </RadioGroup>
              {mode === 'profile' ? (
                <TextField
                  select
                  size="small"
                  label="Shipping profile"
                  value={profileId}
                  onChange={(event) => setProfileId(event.target.value)}
                  sx={{ mt: 1, minWidth: 280 }}
                  helperText={state.profiles.length === 0 ? 'No shipping profiles found on your Reverb account.' : 'US and Canada rates come from the profile on reverb.com.'}
                >
                  {state.profiles.map((profile) => (
                    <MenuItem key={profile.id} value={profile.id}>{profile.name}</MenuItem>
                  ))}
                </TextField>
              ) : state.ccg.allowShipping ? (
                <Typography variant="body2" sx={{ mt: 1 }}>
                  US rate: {state.ccg.shippingPrice > 0 ? money(Math.round(state.ccg.shippingPrice * 100)) : 'free'}{' '}
                  <Typography component="span" variant="caption" sx={{ color: 'text.secondary' }}>
                    (the item's saved Shipping Price; change it there)
                  </Typography>
                </Typography>
              ) : (
                <Alert severity="warning" sx={{ mt: 1 }}>
                  Allow Shipping is off on this item. Turn it on and set the Shipping Price (then save the item) to use a flat rate.
                </Alert>
              )}
            </Box>

            <Box>
              <FormControlLabel
                control={<Checkbox checked={shipsToCanada} onChange={(event) => setShipsToCanada(event.target.checked)} />}
                label="Ship to Canada"
              />
              {shipsToCanada && mode === 'flat' ? (
                <TextField
                  label="Canada shipping ($)"
                  type="number"
                  size="small"
                  value={canadaAmount}
                  onChange={(event) => setCanadaAmount(event.target.value)}
                  inputProps={{ min: 0, step: 0.01 }}
                  error={canadaAmount.trim() !== '' && !canadaValid}
                  helperText="Base it on the USPS Priority Mail International price for this box"
                  sx={{ display: 'block', mt: 0.5, width: 300 }}
                />
              ) : null}
              {shipsToCanada && mode === 'profile' ? (
                <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary' }}>
                  Canada's rate comes from the profile: make sure the one you pick includes Canada.
                </Typography>
              ) : null}
              {shipsToCanada ? (
                <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary' }}>
                  Adds a note to the description that Canadian buyers pay duties, GST/HST and brokerage on delivery.
                </Typography>
              ) : null}
              {!shipsToCanada && mode === 'flat' && state.canadaRateCents != null ? (
                <Typography variant="caption" sx={{ display: 'block', color: 'warning.main' }}>
                  Saving removes the listing's current Canada rate.
                </Typography>
              ) : null}
            </Box>

            <Box>
              <TextField
                    select
                    size="small"
                    label="Final sale"
                    value={finalSale}
                    onChange={(event) => setFinalSale(event.target.value as FinalSaleScope)}
                    sx={{ minWidth: 280 }}
                  >
                    <MenuItem value="none">No final-sale note</MenuItem>
                    <MenuItem value="international">International sales final (US buyers excluded)</MenuItem>
                    <MenuItem value="all">All sales final</MenuItem>
                  </TextField>
                  {finalSale !== 'none' ? (
                    <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary', mt: 0.5 }}>
                      {finalSale === 'international'
                        ? 'Adds "Sales to buyers outside the US are final" to the description. US buyers get your normal Reverb return policy.'
                        : 'Adds "All sales are final" to the description.'}{' '}
                      Reverb's buyer protection still covers items not as described.
                    </Typography>
                  ) : null}
            </Box>

            {mode === 'flat' && state.otherRegions.length > 0 ? (
              <Alert severity="info">
                Saving flat rates replaces the listing's other region rates ({state.otherRegions.join(', ')}) with US and Canada only.
              </Alert>
            ) : null}
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              Updates the live listing in place: it keeps its watchers, likes and history. The description is resent from the item's
              saved Sale Description, so save any description edits first.
            </Typography>
          </Stack>
        ) : null}
        {error ? <Alert severity="error" sx={{ mt: state ? 2 : 0 }}>{error}</Alert> : null}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={isSaving}>Cancel</Button>
        <Button
          variant="contained"
          onClick={() => void save()}
          disabled={!isValid || isSaving || isLoading}
          startIcon={isSaving ? <CircularProgress color="inherit" size={16} /> : null}
        >
          {isSaving ? 'Updating Reverb…' : 'Update Reverb'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
