import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Autocomplete,
  Button,
  Checkbox,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';

type EbayAspect = { name: string; required: boolean; mode: string; multi: boolean; values: string[] };

type EbayPrepare = {
  ready: boolean;
  missing: string[];
  title: string;
  price: number;
  ccgPrice: number;
  markupPercent: number;
  shipping: { ships: boolean; cost: number };
  photos: number;
  ccgCategoryPath: string;
  category: { id: string; source: string };
  suggestions: Array<{ id: string; path: string }>;
  aspects: EbayAspect[];
  conditions: Array<{ id: string; name: string }>;
  conditionId: string;
  prefill: Record<string, string[]>;
  apiError: string | null;
};

type EbayListingWizardProps = {
  open: boolean;
  itemId: string;
  onClose: () => void;
  onListed: (message: string) => void;
};

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

// Add to eBay: category (eBay's suggestions from the title, or this CCG category's saved
// default), condition, and the item specifics eBay asks for in that category. Brand / Model /
// Year / Color come from the item; other answers are remembered for the CCG category.
const EbayListingWizard = ({ open, itemId, onClose, onListed }: EbayListingWizardProps) => {
  const [data, setData] = useState<EbayPrepare | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [categoryId, setCategoryId] = useState('');
  const [conditionId, setConditionId] = useState('');
  const [aspects, setAspects] = useState<Record<string, string>>({});
  const [saveDefault, setSaveDefault] = useState(true);

  const load = useCallback(async (category?: string) => {
    setIsLoading(true);
    setError(null);
    try {
      const query = category ? `?categoryId=${encodeURIComponent(category)}` : '';
      const response = await fetch(`/api/inventory/${encodeURIComponent(itemId)}/ebay-prepare${query}`, { credentials: 'same-origin' });
      const body = (await response.json().catch(() => ({}))) as EbayPrepare & { message?: string };
      if (!response.ok) throw new Error(body.message || 'Unable to load eBay listing details.');
      setData(body);
      setCategoryId(body.category.id);
      setConditionId(body.conditionId);
      setAspects((current) => {
        const next: Record<string, string> = {};
        for (const aspect of body.aspects) {
          next[aspect.name] = current[aspect.name] ?? (body.prefill[aspect.name] || []).join(', ');
        }
        return next;
      });
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load eBay listing details.');
    } finally {
      setIsLoading(false);
    }
  }, [itemId]);

  useEffect(() => {
    if (open) {
      setAspects({});
      void load();
    }
  }, [open, load]);

  const missingRequired = (data?.aspects || []).filter((a) => a.required && !(aspects[a.name] || '').trim()).map((a) => a.name);

  const submit = async () => {
    if (!data) return;
    setIsSubmitting(true);
    setError(null);
    try {
      const payloadAspects: Record<string, string[]> = {};
      for (const aspect of data.aspects) {
        const raw = (aspects[aspect.name] || '').trim();
        if (!raw) continue;
        payloadAspects[aspect.name] = aspect.multi ? raw.split(',').map((v) => v.trim()).filter(Boolean) : [raw];
      }
      const response = await fetch(`/api/inventory/${encodeURIComponent(itemId)}/ebay-add`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ categoryId, conditionId, aspects: payloadAspects, saveCategoryDefault: saveDefault }),
      });
      const body = (await response.json().catch(() => ({}))) as { message?: string; ebayListingId?: string };
      if (!response.ok) throw new Error(body.message || 'eBay did not accept the listing.');
      onListed(`Listed on eBay (item ${body.ebayListingId}).`);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'eBay did not accept the listing.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const categoryOptions = data
    ? [
        ...data.suggestions,
        ...(data.suggestions.some((s) => s.id === categoryId) || !categoryId ? [] : [{ id: categoryId, path: `Category ${categoryId}` }]),
      ]
    : [];

  return (
    <Dialog open={open} onClose={isSubmitting ? undefined : onClose} fullWidth maxWidth="md">
      <DialogTitle>Add to eBay</DialogTitle>
      <DialogContent dividers>
        {isLoading && !data ? <CircularProgress size={24} /> : null}
        {error ? <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert> : null}
        {data ? (
          <Stack direction="column" spacing={2}>
            {data.missing.length ? (
              <Alert severity="warning">Before listing: {data.missing.join(' · ')}</Alert>
            ) : null}
            {data.apiError ? <Alert severity="warning">eBay: {data.apiError}</Alert> : null}
            <Typography variant="body2">
              <strong>{data.title}</strong>
              <br />
              eBay price {money.format(data.price)} (CCG {money.format(data.ccgPrice)} + {data.markupPercent}%, nearest $10) ·{' '}
              {data.shipping.ships ? `ships for ${money.format(data.shipping.cost)}` : 'local pickup only'} · {data.photos} photo(s) ·
              Best Offer off
            </Typography>
            <TextField
              select
              size="small"
              label="eBay category"
              value={categoryId}
              onChange={(event) => {
                setCategoryId(event.target.value);
                void load(event.target.value);
              }}
              helperText={`${data.category.source}${data.ccgCategoryPath ? ` · CCG: ${data.ccgCategoryPath}` : ''}`}
            >
              {categoryOptions.map((option) => (
                <MenuItem key={option.id} value={option.id}>
                  {option.path}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              size="small"
              label="Or type an eBay category number"
              placeholder="e.g. 33034"
              onKeyDown={(event) => {
                const value = (event.target as HTMLInputElement).value.trim();
                if (event.key === 'Enter' && /^\d+$/.test(value)) {
                  setCategoryId(value);
                  void load(value);
                }
              }}
              helperText="Press Enter to load it"
            />
            <TextField select size="small" label="Condition" value={conditionId} onChange={(event) => setConditionId(event.target.value)}>
              {data.conditions.map((c) => (
                <MenuItem key={c.id} value={c.id}>
                  {c.name}
                </MenuItem>
              ))}
            </TextField>
            {data.aspects.length ? (
              <>
                <Typography variant="subtitle2">Item specifics (required ones marked *)</Typography>
                <Stack direction="row" sx={{ gap: 1.5, flexWrap: 'wrap' }}>
                  {[...data.aspects].sort((a, b) => Number(b.required) - Number(a.required)).map((aspect) => (
                    <Autocomplete
                      key={aspect.name}
                      freeSolo={aspect.mode !== 'SELECTION_ONLY'}
                      options={aspect.values}
                      value={aspects[aspect.name] || ''}
                      onInputChange={(_, value) => setAspects((current) => ({ ...current, [aspect.name]: value }))}
                      onChange={(_, value) => setAspects((current) => ({ ...current, [aspect.name]: String(value || '') }))}
                      sx={{ width: 260 }}
                      renderInput={(params) => (
                        <TextField
                          {...params}
                          size="small"
                          label={`${aspect.name}${aspect.required ? ' *' : ''}`}
                          error={aspect.required && !(aspects[aspect.name] || '').trim()}
                          helperText={aspect.multi ? 'comma-separate several' : undefined}
                        />
                      )}
                    />
                  ))}
                </Stack>
              </>
            ) : null}
            <FormControlLabel
              control={<Checkbox checked={saveDefault} onChange={(event) => setSaveDefault(event.target.checked)} />}
              label="Remember this category and these answers for this CCG category"
            />
          </Stack>
        ) : null}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button
          variant="contained"
          disabled={!data?.ready || !categoryId || !conditionId || missingRequired.length > 0 || isSubmitting || isLoading}
          onClick={() => void submit()}
          title={missingRequired.length ? `Fill in: ${missingRequired.join(', ')}` : undefined}
        >
          {isSubmitting ? 'Listing…' : `List on eBay for ${data ? money.format(data.price) : ''}`}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default EbayListingWizard;
