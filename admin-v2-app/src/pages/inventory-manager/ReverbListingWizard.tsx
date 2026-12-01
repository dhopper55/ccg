import { useEffect, useState } from 'react';
import {
  Alert,
  Autocomplete,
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
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';

type ShippingMethod = 'calculated' | 'free' | 'flat';
type FinalSaleScope = 'none' | 'international' | 'all';

type ReverbCategoryOption = { uuid: string; name: string };

const CATEGORY_SOURCE_LABEL: Record<string, string> = {
  ccg_default: 'Saved default for this CCG subcategory.',
  guess: 'Best guess from the CCG subcategory — check it.',
};

type ReverbListingWizardProps = {
  open: boolean;
  itemId: string;
  ccgCondition: string;
  // From the item: when it ships with a fixed amount set, the dialog starts on that flat rate.
  allowShipping: boolean;
  fixedShippingAmount: number;
  onClose: () => void;
  onListed: (warning: string | null, published: boolean) => void;
};

function toPositiveAmount(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number.parseFloat(trimmed);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : null;
}

// Verbatim from Reverb's /docs/create-listings documentation table (account-independent).
const REVERB_CONDITION_OPTIONS = [
  { uuid: 'fbf35668-96a0-4baa-bcde-ab18d6b1b329', name: 'Non functioning' },
  { uuid: '6a9dfcad-600b-46c8-9e08-ce6e5057921e', name: 'Poor' },
  { uuid: '98777886-76d0-44c8-865e-bb40e669e934', name: 'Fair' },
  { uuid: 'f7a3f48c-972a-44c6-b01a-0cd27488d3f6', name: 'Good' },
  { uuid: 'ae4d9114-1bd7-4ec5-a4ba-6653af5ac84d', name: 'Very Good' },
  { uuid: 'df268ad1-c462-4ba6-b6db-e007e23922ea', name: 'Excellent' },
  { uuid: 'ac5b9c1e-dc78-466d-b0b3-7cf712967a48', name: 'Mint' },
  { uuid: '6db7df88-293b-4017-a1c1-cdb5e599fa1a', name: 'Mint (with inventory)' },
  { uuid: '9225283f-60c2-4413-ad18-1f5eba7a856f', name: 'B-Stock' },
  { uuid: '7c3f45de-2ae0-4c81-8400-fdb6b1d74890', name: 'Brand New' },
];

// Best-guess starting point only — just picks a sensible default; the dropdown always lets the
// user override since CCG's 5 condition values don't line up cleanly with Reverb's 10.
const CCG_CONDITION_TO_REVERB_UUID: Record<string, string> = {
  'New': '7c3f45de-2ae0-4c81-8400-fdb6b1d74890',
  'Used - Like New': 'df268ad1-c462-4ba6-b6db-e007e23922ea',
  'Used - Good': 'f7a3f48c-972a-44c6-b01a-0cd27488d3f6',
  'Used - Fair': '98777886-76d0-44c8-865e-bb40e669e934',
};

const ReverbListingWizard = ({ open, itemId, ccgCondition, allowShipping, fixedShippingAmount, onClose, onListed }: ReverbListingWizardProps) => {
  const [conditionUuid, setConditionUuid] = useState('');
  const [soldAsDescribed, setSoldAsDescribed] = useState(true);
  const [dropPriceIn2Weeks, setDropPriceIn2Weeks] = useState<boolean | null>(false);
  const [allowOffers, setAllowOffers] = useState(false);
  const [shippingMethod, setShippingMethod] = useState<ShippingMethod>('calculated');
  const [flatRateAmount, setFlatRateAmount] = useState('');
  const [safeShipping, setSafeShipping] = useState(false);
  const [publish, setPublish] = useState(true);
  const [finalSale, setFinalSale] = useState<FinalSaleScope>('none');
  const [shipsToCanada, setShipsToCanada] = useState(false);
  const [canadaAmount, setCanadaAmount] = useState('');
  const [categories, setCategories] = useState<ReverbCategoryOption[]>([]);
  const [category, setCategory] = useState<ReverbCategoryOption | null>(null);
  const [categorySource, setCategorySource] = useState<string | null>(null);
  const [ccgCategoryPath, setCcgCategoryPath] = useState('');
  const [isLoadingCategories, setIsLoadingCategories] = useState(false);
  const [shippingProfileId, setShippingProfileId] = useState('');
  const [shippingProfiles, setShippingProfiles] = useState<Array<{ id: string; name: string }>>([]);
  const [isLoadingProfiles, setIsLoadingProfiles] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setConditionUuid(CCG_CONDITION_TO_REVERB_UUID[ccgCondition.trim()] || '');
    setSoldAsDescribed(true);
    setDropPriceIn2Weeks(false);
    setAllowOffers(false);
    const hasFlatRate = allowShipping && fixedShippingAmount > 0;
    setShippingMethod(hasFlatRate ? 'flat' : 'calculated');
    setFlatRateAmount(hasFlatRate ? String(fixedShippingAmount) : '');
    setSafeShipping(false);
    setPublish(true);
    setFinalSale('none');
    setShipsToCanada(false);
    setCanadaAmount('');
    setShippingProfileId('');
    setIsSubmitting(false);
    setErrorMessage(null);

    setCategory(null);
    setCategorySource(null);
    setIsLoadingCategories(true);
    fetch(`/api/inventory/${encodeURIComponent(itemId)}/reverb-preview`, { credentials: 'same-origin' })
      .then((response) => response.json())
      .then((data: {
        ccgCategory?: string;
        suggested?: { uuid: string; name: string; source: string } | null;
        categories?: ReverbCategoryOption[];
      }) => {
        const options = Array.isArray(data.categories) ? data.categories : [];
        setCategories(options);
        setCcgCategoryPath(data.ccgCategory || '');
        if (data.suggested) {
          setCategory(options.find((option) => option.uuid === data.suggested?.uuid) ?? { uuid: data.suggested.uuid, name: data.suggested.name });
          setCategorySource(data.suggested.source);
        }
      })
      .catch(() => setCategories([]))
      .finally(() => setIsLoadingCategories(false));

    setIsLoadingProfiles(true);
    fetch('/api/reverb/shipping-profiles', { credentials: 'same-origin' })
      .then((response) => response.json())
      .then((data: { profiles?: Array<{ id: string; name: string }> }) => {
        const profiles = Array.isArray(data.profiles) ? data.profiles : [];
        setShippingProfiles(profiles);
        if (profiles.length === 1) setShippingProfileId(profiles[0].id);
      })
      .catch(() => setShippingProfiles([]))
      .finally(() => setIsLoadingProfiles(false));
  }, [open, itemId, ccgCondition, allowShipping, fixedShippingAmount]);

  const flatAmount = shippingMethod === 'flat' ? toPositiveAmount(flatRateAmount) : null;
  // Flat/free listings carry their own Canada rate ($0 allowed); calculated ones use the profile's.
  const canadaNeedsAmount = shipsToCanada && shippingMethod !== 'calculated';
  const parsedCanada = Number.parseFloat(canadaAmount);
  const canadaShippingAmount = canadaNeedsAmount && canadaAmount.trim() !== '' && Number.isFinite(parsedCanada) && parsedCanada >= 0
    ? Math.round(parsedCanada * 100) / 100
    : null;

  const isValid = Boolean(conditionUuid)
    && Boolean(category)
    && dropPriceIn2Weeks !== null
    && (shippingMethod !== 'flat' || flatAmount != null)
    && (shippingMethod !== 'calculated' || Boolean(shippingProfileId))
    && (!canadaNeedsAmount || canadaShippingAmount != null);

  const handleList = async () => {
    if (!isValid || isSubmitting) return;
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const response = await fetch(`/api/inventory/${encodeURIComponent(itemId)}/reverb-add`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          conditionUuid,
          soldAsDescribed,
          dropPriceIn2Weeks,
          allowOffers,
          shippingMethod,
          flatRateAmount: flatAmount,
          shippingProfileId: shippingMethod === 'calculated' ? shippingProfileId : null,
          safeShipping,
          publish,
          finalSale,
          shipsToCanada,
          canadaShippingAmount,
          categoryUuid: category?.uuid ?? null,
          saveCategoryDefault: true,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as { message?: string; warning?: string | null };
      if (!response.ok) {
        throw new Error(data.message || 'Unable to list on Reverb.');
      }
      onListed(data.warning || null, publish);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Unable to list on Reverb.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onClose={isSubmitting ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>List on Reverb</DialogTitle>
      <DialogContent dividers>
        <Stack direction="column" spacing={2.5}>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            Title, description, video link, price, and photos are pulled from this item automatically.
            Just answer what's below.
          </Typography>

          {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}

          <Autocomplete
            options={categories}
            value={category}
            loading={isLoadingCategories}
            onChange={(_event, value) => {
              setCategory(value);
              setCategorySource(null);
            }}
            getOptionLabel={(option) => option.name}
            isOptionEqualToValue={(option, value) => option.uuid === value.uuid}
            renderInput={(params) => (
              <TextField
                {...params}
                label="Reverb Category"
                helperText={[
                  categorySource ? CATEGORY_SOURCE_LABEL[categorySource] : null,
                  ccgCategoryPath ? `CCG: ${ccgCategoryPath}. Your pick is saved as its default.` : null,
                ].filter(Boolean).join(' ')}
              />
            )}
          />

          <TextField
            select
            fullWidth
            label="Reverb Condition"
            value={conditionUuid}
            onChange={(event) => setConditionUuid(event.target.value)}
          >
            {REVERB_CONDITION_OPTIONS.map((option) => (
              <MenuItem key={option.uuid} value={option.uuid}>{option.name}</MenuItem>
            ))}
          </TextField>

          <FormControlLabel
            control={<Checkbox checked={soldAsDescribed} onChange={(event) => setSoldAsDescribed(event.target.checked)} />}
            label="Sold As Described"
          />

          <Box>
            <Typography variant="subtitle2" sx={{ mb: 0.5 }}>Drop price in 2 weeks?</Typography>
            <ToggleButtonGroup
              exclusive
              size="small"
              value={dropPriceIn2Weeks === null ? null : String(dropPriceIn2Weeks)}
              onChange={(_event, value) => {
                if (value === null) return;
                setDropPriceIn2Weeks(value === 'true');
              }}
            >
              <ToggleButton value="true">Yes</ToggleButton>
              <ToggleButton value="false">No</ToggleButton>
            </ToggleButtonGroup>
          </Box>

          <FormControlLabel
            control={<Checkbox checked={allowOffers} onChange={(event) => setAllowOffers(event.target.checked)} />}
            label="Allow offers"
          />

          <Box>
            <Typography variant="subtitle2" sx={{ mb: 0.5 }}>Shipping</Typography>
            <RadioGroup
              row
              value={shippingMethod}
              onChange={(event) => setShippingMethod(event.target.value as ShippingMethod)}
            >
              <FormControlLabel value="calculated" control={<Radio size="small" />} label="Reverb calc" />
              <FormControlLabel value="free" control={<Radio size="small" />} label="Free" />
              <FormControlLabel value="flat" control={<Radio size="small" />} label="Flat rate" />
            </RadioGroup>
            {shippingMethod === 'flat' ? (
              <TextField
                label="Flat rate amount ($)"
                type="number"
                size="small"
                value={flatRateAmount}
                onChange={(event) => setFlatRateAmount(event.target.value)}
                inputProps={{ min: 0.01, step: 0.01 }}
                sx={{ mt: 1, width: 200 }}
              />
            ) : null}
            {shippingMethod === 'calculated' ? (
              <TextField
                select
                label="Shipping Profile"
                size="small"
                value={shippingProfileId}
                onChange={(event) => setShippingProfileId(event.target.value)}
                sx={{ mt: 1, minWidth: 260 }}
                disabled={isLoadingProfiles}
                helperText={
                  isLoadingProfiles
                    ? 'Loading profiles from Reverb...'
                    : (!isLoadingProfiles && shippingProfiles.length === 0
                      ? 'No shipping profiles found on your Reverb account — set one up on reverb.com first.'
                      : undefined)
                }
              >
                {shippingProfiles.map((profile) => (
                  <MenuItem key={profile.id} value={profile.id}>{profile.name}</MenuItem>
                ))}
              </TextField>
            ) : null}
          </Box>

          <Box>
            <FormControlLabel
              control={<Checkbox checked={shipsToCanada} onChange={(event) => setShipsToCanada(event.target.checked)} />}
              label="Ship to Canada"
            />
            {shipsToCanada && shippingMethod !== 'calculated' ? (
              <TextField
                label="Canada shipping ($)"
                type="number"
                size="small"
                value={canadaAmount}
                onChange={(event) => setCanadaAmount(event.target.value)}
                inputProps={{ min: 0, step: 0.01 }}
                helperText="Quote a guitar box to Canada in EasyPost first"
                sx={{ display: 'block', mt: 0.5, width: 260 }}
              />
            ) : null}
            {shipsToCanada && shippingMethod === 'calculated' ? (
              <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary' }}>
                Canada's rate comes from the shipping profile: make sure it includes Canada on reverb.com.
              </Typography>
            ) : null}
            {shipsToCanada ? (
              <Typography variant="caption" sx={{ display: 'block', color: 'text.secondary' }}>
                Adds a note that Canadian buyers pay duties, GST/HST and brokerage on delivery.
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

          <FormControlLabel
            control={<Checkbox checked={safeShipping} onChange={(event) => setSafeShipping(event.target.checked)} />}
            label="Reverb Safe Shipping"
          />

          <Box>
            <Typography variant="subtitle2" sx={{ mb: 0.5 }}>When it's created</Typography>
            <RadioGroup row value={publish ? 'publish' : 'draft'} onChange={(event) => setPublish(event.target.value === 'publish')}>
              <FormControlLabel value="publish" control={<Radio size="small" />} label="Publish now" />
              <FormControlLabel value="draft" control={<Radio size="small" />} label="Save as draft" />
            </RadioGroup>
          </Box>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={isSubmitting}>Cancel</Button>
        <Button
          variant="contained"
          onClick={handleList}
          disabled={!isValid || isSubmitting}
          startIcon={isSubmitting ? <CircularProgress color="inherit" size={16} /> : null}
        >
          {isSubmitting ? 'Listing...' : 'List'}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default ReverbListingWizard;
