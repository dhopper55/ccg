import { useEffect, useState, type ReactNode } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  IconButton,
  Link,
  MenuItem,
  Radio,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import Grid from '@mui/material/Grid';
import { useSnackbar } from 'notistack';
import IconifyIcon from 'components/base/IconifyIcon';
import CarrierLogo from 'components/common/CarrierLogo';

// Order page "Shipping" section: shipped / unshipped status with tracking, an EasyPost rate
// quote dialog (package templates, signature, ship date), and manual tracking entry for
// labels bought elsewhere. Buying labels through EasyPost comes in the next phase.

export type OrderShippingShipment = {
  id: number;
  status: string;
  carrier: string;
  service: string;
  trackingCode: string;
  trackingUrl: string | null;
  labelCostCents: number | null;
  insuredValueCents?: number | null;
  insuranceCostCents?: number | null;
  hasLabel?: boolean;
  isTest?: boolean;
  shippedAt: string;
  channelPushStatus?: 'pushed' | 'failed' | null;
  channelPushMessage?: string;
  isInternational?: boolean;
  eelPfc?: string;
  hasCommercialInvoice?: boolean;
};

// One customs line (per item) for an international shipment, as prefilled by the worker.
export type CustomsLine = {
  title?: string;
  description: string;
  quantity: number;
  valueCents: number;
  weightOz: number;
  hsTariffNumber: string;
  originCountry: string;
};

export type OrderShippingInternational = {
  country: string;
  recipientPhone: string;
  // Null when the destination is exempt from US export filing (Canada).
  exportFilingThresholdCents: number | null;
  customsItems: CustomsLine[];
};

export type OrderShippingSummary = {
  needsShipping: boolean;
  shipped: boolean;
  shipment: OrderShippingShipment | null;
  labelCostCents: number;
  reverb?: { orderNumber: string; applies: boolean } | null;
  gearExchange?: { orderNumber: string; applies: boolean } | null;
  international?: OrderShippingInternational | null;
  // What the buyer paid for the goods (less shipping and tax).
  itemValueCents?: number;
};

type ChannelPushResult = { status: string; message: string } | null;

export type OrderShipTo = {
  name: string;
  line1?: string;
  line2?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
};

function shipToCityLine(shipTo: OrderShipTo): string {
  if (!shipTo.city) return '';
  const country = shipTo.country && shipTo.country.toUpperCase() !== 'US' ? ` · ${countryName(shipTo.country)}` : '';
  return ` · ${shipTo.city}, ${shipTo.state} ${shipTo.postalCode}${country}`;
}

function countryName(code: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code.toUpperCase()) || code;
  } catch {
    return code;
  }
}

// Editable copy of a customs line (strings while typing).
type CustomsDraft = { title: string; description: string; quantity: string; value: string; weightLb: string; hsTariffNumber: string; originCountry: string };

const ITN_PATTERN = /^X\d{14}$/;
const EXPORT_FILING_THRESHOLD_CENTS = 250_000;
// Above these, the dialog suggests signature confirmation / insurance.
const SIGNATURE_SUGGEST_CENTS = 75_000;
const INSURE_SUGGEST_CENTS = 50_000;

// Small "?" bubble that explains a field or step on hover / tap.
function HelpTip({ title }: { title: ReactNode }) {
  return (
    <Tooltip title={<Box sx={{ fontSize: 13, lineHeight: 1.45 }}>{title}</Box>} arrow placement="top" enterTouchDelay={0} leaveTouchDelay={6000}>
      <IconButton size="small" sx={{ p: 0.25, color: 'text.secondary' }} aria-label="Help" tabIndex={-1}>
        <IconifyIcon icon="material-symbols:help-outline-rounded" fontSize={18} />
      </IconButton>
    </Tooltip>
  );
}

const lbToKg = (oz: number) => Math.round((oz / 35.274) * 10) / 10;

type PackageTemplate = { id: number; name: string; lengthIn: number; widthIn: number; heightIn: number; weightOz: number };

type QuoteRate = {
  id: string;
  carrier: string;
  service: string;
  rateCents: number;
  deliveryDays: number | null;
  deliveryDate: string;
};

type QuoteResponse = {
  ok?: boolean;
  shipmentId?: number | null;
  message?: string;
  mode?: 'test' | 'prod';
  address?: { verified: boolean; residential: boolean | null; message: string };
  rates?: QuoteRate[];
  carrierMessages?: string[];
  international?: { country: string; eelPfc: string } | null;
};

const formatCents = (cents: number) => (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

// EasyPost shipment insurance: 1% of declared value. EasyPost's docs and help pages disagree
// on the minimum ($0.50 vs $1); this is only an estimate, and the real charge comes back in fees.
const estimateInsuranceCents = (valueCents: number) => Math.max(100, Math.round(valueCents * 0.01));

// "GroundAdvantage" -> "Ground Advantage", "FEDEX_GROUND" -> "Fedex Ground"
function prettyService(service: string): string {
  if (service.includes('_')) {
    return service.toLowerCase().split('_').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
  }
  return service.replace(/([a-z])([A-Z])/g, '$1 $2');
}

function todayLocal(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

async function postJson<T>(url: string, body: unknown): Promise<T & { message?: string }> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as T & { message?: string };
  if (!response.ok) throw new Error(data.message || `Request failed (${response.status})`);
  return data;
}

export default function OrderShippingPanel({
  orderId,
  shipping,
  shipTo,
  declaredValueCents,
  onChanged,
}: {
  orderId: string;
  shipping: OrderShippingSummary;
  shipTo: OrderShipTo;
  declaredValueCents?: number;
  onChanged: () => void;
}) {
  const { enqueueSnackbar } = useSnackbar();
  const [quoteOpen, setQuoteOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isPushing, setIsPushing] = useState(false);
  const [reverbOrderNumber, setReverbOrderNumber] = useState('');
  const shipment = shipping.shipment;

  // Retry of sending the shipment's tracking to the Gear Exchange order.
  const pushToGx = async () => {
    if (isPushing) return;
    setIsPushing(true);
    try {
      await postJson(`/api/admin-v2/orders/${encodeURIComponent(orderId)}/shipping/gx`, {});
      enqueueSnackbar('Tracking sent to Gear Exchange.', { variant: 'success' });
      onChanged();
    } catch (pushError) {
      enqueueSnackbar(pushError instanceof Error ? pushError.message : 'Gear Exchange not updated.', { variant: 'error' });
      onChanged();
    } finally {
      setIsPushing(false);
    }
  };

  // Retry (or first try) of marking a Reverb order shipped on Reverb.
  const pushToReverb = async () => {
    if (isPushing) return;
    setIsPushing(true);
    try {
      await postJson(`/api/admin-v2/orders/${encodeURIComponent(orderId)}/shipping/reverb`, {
        channelOrderRef: reverbOrderNumber.trim() || undefined,
      });
      enqueueSnackbar('Marked shipped on Reverb.', { variant: 'success' });
      onChanged();
    } catch (pushError) {
      enqueueSnackbar(pushError instanceof Error ? pushError.message : 'Reverb not updated.', { variant: 'error' });
      onChanged();
    } finally {
      setIsPushing(false);
    }
  };

  // Downloads the label or commercial invoice PDF (served through CCG, named after the tracking number).
  const downloadLabel = async (kind: 'label' | 'invoice' = 'label') => {
    if (isDownloading) return;
    setIsDownloading(true);
    const what = kind === 'label' ? 'the label' : 'the commercial invoice';
    try {
      const response = await fetch(`/api/admin-v2/orders/${encodeURIComponent(orderId)}/shipping/${kind}`, { credentials: 'same-origin' });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { message?: string };
        throw new Error(data.message || `Unable to download ${what}.`);
      }
      const blob = await response.blob();
      const filename = response.headers.get('content-disposition')?.match(/filename="([^"]+)"/)?.[1]
        || `${kind}-${shipment?.trackingCode || orderId}.pdf`;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (downloadError) {
      enqueueSnackbar(downloadError instanceof Error ? downloadError.message : `Unable to download ${what}.`, { variant: 'error' });
    } finally {
      setIsDownloading(false);
    }
  };

  const copyTracking = () => {
    if (!shipment?.trackingCode) return;
    void navigator.clipboard.writeText(shipment.trackingCode).then(() => {
      enqueueSnackbar('Tracking number copied.', { variant: 'success' });
    });
  };

  return (
    <Box sx={{ p: { xs: 3, md: 4, lg: 5 } }}>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 2 }}>
        <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
          Shipping
        </Typography>
        <Chip
          size="small"
          variant="soft"
          color={shipping.shipped ? 'success' : 'warning'}
          label={shipping.shipped ? 'Shipped' : 'UnShipped'}
        />
      </Stack>

      {shipping.shipped && shipment ? (
        <Stack direction="column" sx={{ gap: 1 }}>
          <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
            <CarrierLogo carrier={shipment.carrier} size={26} />
            {shipment.trackingUrl ? (
              <Link href={shipment.trackingUrl} target="_blank" rel="noopener noreferrer" variant="body2" sx={{ fontWeight: 600, wordBreak: 'break-all' }}>
                {shipment.trackingCode}
              </Link>
            ) : (
              <Typography variant="body2" sx={{ fontWeight: 600, wordBreak: 'break-all' }}>
                {shipment.trackingCode}
              </Typography>
            )}
            <Tooltip title="Copy tracking number">
              <IconButton size="small" onClick={copyTracking} aria-label="Copy tracking number">
                <IconifyIcon icon="material-symbols:content-copy-outline-rounded" fontSize={18} />
              </IconButton>
            </Tooltip>
          </Stack>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {[shipment.carrier, shipment.service ? prettyService(shipment.service) : '', shipment.status === 'manual' ? 'label bought elsewhere' : '']
              .filter(Boolean)
              .join(' · ')}
          </Typography>
          {shipment.labelCostCents != null ? (
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              Label cost {formatCents(shipment.labelCostCents)}
              {shipment.insuredValueCents != null && shipment.insuranceCostCents != null
                ? ` (incl. ${formatCents(shipment.insuranceCostCents)} insurance)`
                : ''}
            </Typography>
          ) : null}
          {shipment.insuredValueCents != null ? (
            <Stack direction="row" sx={{ gap: 0.75, alignItems: 'center', color: 'text.secondary' }}>
              <IconifyIcon icon="material-symbols:verified-user-outline-rounded" fontSize={18} />
              <Typography variant="body2">Insured for {formatCents(shipment.insuredValueCents)}</Typography>
            </Stack>
          ) : null}
          {shipping.reverb?.applies ? (
            shipment.channelPushStatus === 'pushed' ? (
              <Stack direction="row" sx={{ gap: 0.75, alignItems: 'center', color: 'success.main' }}>
                <IconifyIcon icon="material-symbols:check-circle-outline-rounded" fontSize={18} />
                <Typography variant="body2">Marked shipped on Reverb</Typography>
              </Stack>
            ) : shipment.isTest ? (
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                Test label: not sent to Reverb
              </Typography>
            ) : (
              <Stack direction="column" sx={{ gap: 1 }}>
                {shipment.channelPushStatus === 'failed' ? (
                  <Alert severity="warning" sx={{ py: 0 }}>
                    Reverb not updated: {shipment.channelPushMessage || 'unknown error'}
                  </Alert>
                ) : null}
                {!shipping.reverb.orderNumber ? (
                  <TextField
                    size="small"
                    label="Reverb order #"
                    value={reverbOrderNumber}
                    onChange={(event) => setReverbOrderNumber(event.target.value)}
                  />
                ) : null}
                <Button
                  variant="outlined"
                  size="small"
                  sx={{ alignSelf: 'flex-start' }}
                  disabled={isPushing || (!shipping.reverb.orderNumber && !reverbOrderNumber.trim())}
                  onClick={() => void pushToReverb()}
                  startIcon={isPushing ? <CircularProgress size={16} color="inherit" /> : undefined}
                >
                  {shipment.channelPushStatus === 'failed' ? 'Retry Reverb' : 'Mark shipped on Reverb'}
                </Button>
              </Stack>
            )
          ) : null}
          {shipping.gearExchange?.applies ? (
            shipment.channelPushStatus === 'pushed' ? (
              <Stack direction="row" sx={{ gap: 0.75, alignItems: 'center', color: 'success.main' }}>
                <IconifyIcon icon="material-symbols:check-circle-outline-rounded" fontSize={18} />
                <Typography variant="body2">Tracking sent to Gear Exchange</Typography>
              </Stack>
            ) : shipment.isTest ? (
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                Test label: not sent to Gear Exchange
              </Typography>
            ) : (
              <Stack direction="column" sx={{ gap: 1 }}>
                {shipment.channelPushStatus === 'failed' ? (
                  <Alert severity="warning" sx={{ py: 0 }}>
                    Gear Exchange not updated: {shipment.channelPushMessage || 'unknown error'}
                  </Alert>
                ) : null}
                <Button
                  variant="outlined"
                  size="small"
                  sx={{ alignSelf: 'flex-start' }}
                  disabled={isPushing}
                  onClick={() => void pushToGx()}
                  startIcon={isPushing ? <CircularProgress size={16} color="inherit" /> : undefined}
                >
                  {shipment.channelPushStatus === 'failed' ? 'Retry Gear Exchange' : 'Send tracking to Gear Exchange'}
                </Button>
              </Stack>
            )
          ) : null}
          {shipment.isInternational ? (
            <Stack direction="row" sx={{ gap: 0.75, alignItems: 'center', color: 'text.secondary' }}>
              <IconifyIcon icon="material-symbols:public" fontSize={18} />
              <Typography variant="body2">International{shipment.eelPfc ? ` · ${shipment.eelPfc}` : ''}</Typography>
            </Stack>
          ) : null}
          {shipment.hasLabel || shipment.hasCommercialInvoice ? (
            <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', mt: 0.5 }}>
              {shipment.hasLabel ? (
                <Button
                  variant="outlined"
                  size="small"
                  disabled={isDownloading}
                  onClick={() => void downloadLabel('label')}
                  startIcon={isDownloading ? <CircularProgress size={16} color="inherit" /> : <IconifyIcon icon="material-symbols:print-outline-rounded" />}
                >
                  Print Label
                </Button>
              ) : null}
              {shipment.hasCommercialInvoice ? (
                <Button
                  variant="outlined"
                  size="small"
                  disabled={isDownloading}
                  onClick={() => void downloadLabel('invoice')}
                  startIcon={<IconifyIcon icon="material-symbols:description-outline-rounded" />}
                >
                  Print Commercial Invoice
                </Button>
              ) : null}
            </Stack>
          ) : null}
          {shipment.hasCommercialInvoice ? (
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              Print 3 copies of the invoice: 2 in a pouch on the box, 1 inside.
            </Typography>
          ) : null}
          {shipment.isInternational && !shipment.isTest ? (
            <Alert severity="info" sx={{ py: 0.5 }}>
              Next: drop it off as usual. Customs usually holds an international box 1–5 days, which shows in tracking.
              The buyer pays any duties, taxes and brokerage fee on delivery; if they refuse it, it comes back to you.
            </Alert>
          ) : null}
        </Stack>
      ) : (
        <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
          <Button
            variant="contained"
            size="small"
            startIcon={<IconifyIcon icon="material-symbols:local-shipping-outline-rounded" />}
            onClick={() => setQuoteOpen(true)}
          >
            Get Quote
          </Button>
          <Button variant="outlined" size="small" onClick={() => setManualOpen(true)}>
            Enter tracking
          </Button>
          {shipping.international ? (
            <Chip
              size="small"
              variant="soft"
              color="info"
              icon={<IconifyIcon icon="material-symbols:public" />}
              label={`Ships to ${countryName(shipping.international.country)} · customs needed`}
              sx={{ alignSelf: 'center' }}
            />
          ) : null}
        </Stack>
      )}

      <QuoteDialog
        open={quoteOpen}
        orderId={orderId}
        shipTo={shipTo}
        declaredValueCents={declaredValueCents || shipping.itemValueCents}
        international={shipping.international ?? null}
        onClose={() => setQuoteOpen(false)}
        onBought={() => {
          setQuoteOpen(false);
          onChanged();
        }}
      />
      <ManualTrackingDialog
        open={manualOpen}
        orderId={orderId}
        onClose={() => setManualOpen(false)}
        onSaved={() => {
          setManualOpen(false);
          onChanged();
        }}
      />
    </Box>
  );
}

// ---- Get Quote -------------------------------------------------------------------------

function QuoteDialog({
  open,
  orderId,
  shipTo,
  declaredValueCents,
  international,
  onClose,
  onBought,
}: {
  open: boolean;
  orderId: string;
  shipTo: OrderShipTo;
  declaredValueCents?: number;
  international: OrderShippingInternational | null;
  onClose: () => void;
  onBought: () => void;
}) {
  const { enqueueSnackbar } = useSnackbar();
  const [templates, setTemplates] = useState<PackageTemplate[]>([]);
  const [templateId, setTemplateId] = useState('');
  const [lengthIn, setLengthIn] = useState('');
  const [widthIn, setWidthIn] = useState('');
  const [heightIn, setHeightIn] = useState('');
  const [weightLb, setWeightLb] = useState('');
  const [weightOz, setWeightOz] = useState('');
  const [signature, setSignature] = useState(false);
  const [shipDate, setShipDate] = useState(todayLocal());
  const [templateName, setTemplateName] = useState('');
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [showTemplateName, setShowTemplateName] = useState(false);

  const [isQuoting, setIsQuoting] = useState(false);
  const [quote, setQuote] = useState<QuoteResponse | null>(null);
  const [selectedRateId, setSelectedRateId] = useState('');
  const [error, setError] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isBuying, setIsBuying] = useState(false);
  const [buyError, setBuyError] = useState('');
  const [insure, setInsure] = useState(false);
  const [insuredValue, setInsuredValue] = useState('');
  const [customs, setCustoms] = useState<CustomsDraft[]>([]);
  const [recipientPhone, setRecipientPhone] = useState('');
  const [itn, setItn] = useState('');

  const customsDrafts = (lines: CustomsLine[]): CustomsDraft[] => lines.map((line) => ({
    title: line.title || '',
    description: line.description,
    quantity: String(line.quantity || 1),
    value: line.valueCents > 0 ? (line.valueCents / 100).toFixed(2) : '',
    weightLb: '',
    hsTariffNumber: line.hsTariffNumber,
    originCountry: line.originCountry,
  }));
  const customsValueCents = customs.reduce((sum, line) => sum + Math.round((Number.parseFloat(line.value) || 0) * 100), 0);
  const insuredValueCents = Math.round((Number.parseFloat(insuredValue) || 0) * 100);
  const insuranceReady = !insure || insuredValueCents >= 1;
  const insuranceEstimateCents = insure && insuredValueCents > 0 ? estimateInsuranceCents(insuredValueCents) : 0;

  useEffect(() => {
    if (!open) return;
    setTemplateId('');
    setLengthIn('');
    setWidthIn('');
    setHeightIn('');
    setWeightLb('');
    setWeightOz('');
    setSignature(false);
    setShipDate(todayLocal());
    setTemplateName('');
    setShowTemplateName(false);
    setQuote(null);
    setSelectedRateId('');
    setError('');
    setConfirmOpen(false);
    setBuyError('');
    setInsure(false);
    const drafts = customsDrafts(international?.customsItems ?? []);
    setCustoms(drafts);
    setRecipientPhone(international?.recipientPhone ?? '');
    setItn('');
    const draftCents = drafts.reduce((sum, line) => sum + Math.round((Number.parseFloat(line.value) || 0) * 100), 0);
    const openCents = international ? draftCents : declaredValueCents ?? 0;
    setInsuredValue(openCents > 0 ? (openCents / 100).toFixed(2) : '');
    fetch('/api/admin-v2/shipping/templates', { credentials: 'same-origin' })
      .then((response) => response.json())
      .then((data: { records?: PackageTemplate[] }) => setTemplates(Array.isArray(data.records) ? data.records : []))
      .catch(() => setTemplates([]));
  }, [open]);

  const totalOz = (Number.parseFloat(weightLb) || 0) * 16 + (Number.parseFloat(weightOz) || 0);
  const dims = [lengthIn, widthIn, heightIn].map((value) => Number.parseFloat(value));
  const packageReady = dims.every((value) => Number.isFinite(value) && value > 0) && totalOz > 0;

  // Customs lines as sent to the worker. A blank line weight shares out what's left of the
  // package weight.
  const typedOz = customs.reduce((sum, line) => sum + (Number.parseFloat(line.weightLb) || 0) * 16, 0);
  const blankWeightLines = customs.filter((line) => !(Number.parseFloat(line.weightLb) > 0)).length;
  const sharedOz = blankWeightLines > 0 ? Math.max(0, totalOz - typedOz) / blankWeightLines : 0;
  const customsItems = customs.map((line) => ({
    description: line.description.trim(),
    quantity: Math.max(1, Math.round(Number(line.quantity) || 1)),
    valueCents: Math.round((Number.parseFloat(line.value) || 0) * 100),
    weightOz: Math.round((Number.parseFloat(line.weightLb) > 0 ? Number.parseFloat(line.weightLb) * 16 : sharedOz) * 10) / 10,
    hsTariffNumber: line.hsTariffNumber.replace(/[.\s-]/g, ''),
    originCountry: line.originCountry.trim().toUpperCase(),
  }));
  const perCodeCents = new Map<string, number>();
  customsItems.forEach((item) => perCodeCents.set(item.hsTariffNumber, (perCodeCents.get(item.hsTariffNumber) ?? 0) + item.valueCents));
  const isCanada = international?.country === 'CA';
  const overFilingThreshold = [...perCodeCents.values()].some((cents) => cents > EXPORT_FILING_THRESHOLD_CENTS);
  const orderValueCents = international ? customsValueCents : declaredValueCents ?? 0;
  const needsItn = international?.exportFilingThresholdCents != null
    && [...perCodeCents.values()].some((cents) => cents > (international.exportFilingThresholdCents ?? Infinity));
  const itnClean = itn.trim().toUpperCase().replace(/^AES\s*/, '').replace(/\s+/g, '');
  const customsReady = !international || (
    recipientPhone.trim().length >= 7
    && customsItems.length > 0
    && customsItems.every((item) => item.description && item.valueCents >= 100 && item.weightOz > 0
      && /^\d{6,10}$/.test(item.hsTariffNumber) && /^[A-Z]{2}$/.test(item.originCountry))
    && (!needsItn || ITN_PATTERN.test(itnClean))
  );

  const updateCustoms = (index: number, key: keyof CustomsDraft, value: string) => {
    setCustoms((current) => current.map((line, lineIndex) => (lineIndex === index ? { ...line, [key]: value } : line)));
    setQuote(null);
    setSelectedRateId('');
  };

  // Any change to the package means old rates no longer apply.
  const changed = <T,>(setter: (value: T) => void) => (value: T) => {
    setter(value);
    setQuote(null);
    setSelectedRateId('');
  };

  const applyTemplate = (id: string) => {
    setTemplateId(id);
    setQuote(null);
    setSelectedRateId('');
    const template = templates.find((item) => String(item.id) === id);
    if (!template) return;
    setLengthIn(String(template.lengthIn));
    setWidthIn(String(template.widthIn));
    setHeightIn(String(template.heightIn));
    setWeightLb(String(Math.floor(template.weightOz / 16)));
    setWeightOz(String(Math.round((template.weightOz % 16) * 10) / 10));
  };

  const saveTemplate = async () => {
    if (!templateName.trim() || !packageReady || savingTemplate) return;
    setSavingTemplate(true);
    setError('');
    try {
      const data = await postJson<{ record?: PackageTemplate }>('/api/admin-v2/shipping/templates', {
        name: templateName.trim(),
        lengthIn: dims[0],
        widthIn: dims[1],
        heightIn: dims[2],
        weightOz: totalOz,
      });
      if (data.record) {
        const record = data.record;
        setTemplates((current) => [...current, record].sort((a, b) => a.name.localeCompare(b.name)));
        setTemplateId(String(record.id));
      }
      setShowTemplateName(false);
      setTemplateName('');
      enqueueSnackbar('Template saved.', { variant: 'success' });
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save the template.');
    } finally {
      setSavingTemplate(false);
    }
  };

  const getRates = async () => {
    if (!packageReady || !customsReady || isQuoting) return;
    setIsQuoting(true);
    setError('');
    setQuote(null);
    setSelectedRateId('');
    try {
      const data = await postJson<QuoteResponse>(`/api/admin-v2/orders/${encodeURIComponent(orderId)}/shipping/quote`, {
        lengthIn: dims[0],
        widthIn: dims[1],
        heightIn: dims[2],
        weightOz: totalOz,
        signatureConfirmation: signature,
        shipDate,
        templateId: templateId ? Number(templateId) : null,
        ...(international
          ? { recipientPhone: recipientPhone.trim(), customs: { items: customsItems, itn: needsItn ? itnClean : undefined } }
          : {}),
      });
      setQuote(data);
      if (data.rates?.[0]) setSelectedRateId(data.rates[0].id);
    } catch (quoteError) {
      setError(quoteError instanceof Error ? quoteError.message : 'Unable to get rates.');
    } finally {
      setIsQuoting(false);
    }
  };

  const selectedRate = quote?.rates?.find((rate) => rate.id === selectedRateId) ?? null;

  const buyLabel = async () => {
    if (!selectedRate || !quote?.shipmentId || isBuying || !insuranceReady) return;
    setIsBuying(true);
    setBuyError('');
    try {
      const data = await postJson<{ trackingCode?: string; isTest?: boolean; reverb?: ChannelPushResult; gearExchange?: ChannelPushResult }>(
        `/api/admin-v2/orders/${encodeURIComponent(orderId)}/shipping/buy`,
        { shipmentId: quote.shipmentId, rateId: selectedRate.id, insuredValueCents: insure ? insuredValueCents : undefined },
      );
      enqueueSnackbar(`${data.isTest ? 'Test label' : 'Label'} bought. Tracking ${data.trackingCode || ''}`, { variant: 'success' });
      if (data.reverb?.status === 'failed') {
        enqueueSnackbar(`Reverb not updated: ${data.reverb.message}`, { variant: 'warning', autoHideDuration: 10000 });
      } else if (data.reverb?.status === 'pushed') {
        enqueueSnackbar('Marked shipped on Reverb; buyer notified.', { variant: 'success' });
      }
      if (data.gearExchange?.status === 'failed') {
        enqueueSnackbar(`Gear Exchange not updated: ${data.gearExchange.message}`, { variant: 'warning', autoHideDuration: 10000 });
      } else if (data.gearExchange?.status === 'pushed') {
        enqueueSnackbar('Tracking sent to Gear Exchange.', { variant: 'success' });
      }
      setConfirmOpen(false);
      onBought();
    } catch (buyFailure) {
      setBuyError(buyFailure instanceof Error ? buyFailure.message : 'Buying the label failed.');
    } finally {
      setIsBuying(false);
    }
  };

  const numberField = (label: string, value: string, setter: (value: string) => void, adornment: string) => (
    <TextField
      fullWidth
      size="small"
      type="number"
      label={label}
      value={value}
      onChange={(event) => changed(setter)(event.target.value)}
      inputProps={{ min: 0, step: 0.1 }}
      InputProps={{ endAdornment: <Typography variant="caption" sx={{ color: 'text.secondary', ml: 0.5 }}>{adornment}</Typography> }}
    />
  );

  return (
    <Dialog open={open} onClose={() => !isQuoting && onClose()} fullWidth maxWidth="sm">
      <DialogTitle>Get shipping quote</DialogTitle>
      <DialogContent dividers>
        <Stack direction="column" spacing={2.5}>
          <Box>
            <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5 }}>
              Ship to
            </Typography>
            <Typography variant="body2">{shipTo.name}</Typography>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              {[shipTo.line1, shipTo.line2].filter(Boolean).join(', ')}
              {shipToCityLine(shipTo)}
            </Typography>
          </Box>

          {international ? (
            <Alert severity="info" icon={<IconifyIcon icon="material-symbols:public" />}>
              This is an international shipment to {countryName(international.country)}. Pick the package as usual, then confirm the
              customs details for each item below; the carrier uses them to clear the box and charge the buyer. The buyer pays any
              duties, {isCanada ? 'GST/HST' : 'import taxes'} and brokerage fees on delivery.
            </Alert>
          ) : null}

          <TextField
            select
            fullWidth
            size="small"
            label="Package template"
            value={templateId}
            onChange={(event) => applyTemplate(event.target.value)}
          >
            <MenuItem value=""><em>No template</em></MenuItem>
            {templates.map((template) => (
              <MenuItem key={template.id} value={String(template.id)}>
                {template.name}
              </MenuItem>
            ))}
          </TextField>

          <Grid container spacing={2}>
            <Grid size={{ xs: 4 }}>{numberField('Length', lengthIn, setLengthIn, 'in')}</Grid>
            <Grid size={{ xs: 4 }}>{numberField('Width', widthIn, setWidthIn, 'in')}</Grid>
            <Grid size={{ xs: 4 }}>{numberField('Height', heightIn, setHeightIn, 'in')}</Grid>
            <Grid size={{ xs: 6 }}>{numberField('Pounds', weightLb, setWeightLb, 'lb')}</Grid>
            <Grid size={{ xs: 6 }}>{numberField('Ounces', weightOz, setWeightOz, 'oz')}</Grid>
          </Grid>

          {showTemplateName ? (
            <Stack direction="row" sx={{ gap: 1, alignItems: 'center' }}>
              <TextField
                size="small"
                fullWidth
                autoFocus
                label="Template name"
                placeholder="Guitar box 45×18×6"
                value={templateName}
                onChange={(event) => setTemplateName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') void saveTemplate();
                }}
              />
              <Button size="small" variant="contained" onClick={() => void saveTemplate()} disabled={!templateName.trim() || savingTemplate}>
                Save
              </Button>
              <Button size="small" onClick={() => setShowTemplateName(false)} disabled={savingTemplate}>
                Cancel
              </Button>
            </Stack>
          ) : (
            <Button
              size="small"
              sx={{ alignSelf: 'flex-start' }}
              disabled={!packageReady}
              onClick={() => setShowTemplateName(true)}
              startIcon={<IconifyIcon icon="material-symbols:bookmark-add-outline-rounded" />}
            >
              Save as template
            </Button>
          )}

          <Stack direction="row" sx={{ gap: 2, alignItems: 'center', flexWrap: 'wrap' }}>
            <Stack direction="row" sx={{ alignItems: 'center' }}>
              <FormControlLabel
                control={<Checkbox checked={signature} onChange={(event) => changed(setSignature)(event.target.checked)} />}
                label="Signature confirmation"
                sx={{ mr: 0.5 }}
              />
              <HelpTip
                title={
                  <>
                    The carrier gets a signature at delivery: your proof it arrived if a buyer says it never did. Worth it on expensive items.
                    {international ? ' USPS international doesn\'t offer it, so checking this leaves USPS out of the rates.' : ''}
                  </>
                }
              />
            </Stack>
            <TextField
              size="small"
              type="date"
              label="Ship date"
              value={shipDate}
              onChange={(event) => changed(setShipDate)(event.target.value)}
              inputProps={{ min: todayLocal() }}
              InputLabelProps={{ shrink: true }}
            />
          </Stack>
          {!signature && !international && orderValueCents >= SIGNATURE_SUGGEST_CENTS ? (
            <Typography variant="caption" sx={{ color: 'text.secondary', mt: -1.5 }}>
              This order is worth {formatCents(orderValueCents)}: consider signature confirmation.
            </Typography>
          ) : null}

          {international ? (
            <>
              <Divider />
              <Stack direction="column" spacing={2}>
                <Stack direction="row" sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
                  <IconifyIcon icon="material-symbols:public" fontSize={20} />
                  <Typography variant="subtitle2">Customs · {countryName(international.country)}</Typography>
                  <Chip
                    size="small"
                    variant="soft"
                    color="neutral"
                    label={international.exportFilingThresholdCents == null ? 'No US export filing needed' : 'Export filing over $2,500 per HS code'}
                  />
                </Stack>
                <TextField
                  size="small"
                  label="Buyer phone (required for customs)"
                  value={recipientPhone}
                  onChange={(event) => changed(setRecipientPhone)(event.target.value)}
                  error={recipientPhone.trim().length > 0 && recipientPhone.trim().length < 7}
                  helperText={recipientPhone.trim() ? 'Saved to the order when you get rates.' : 'Not on the order: ask the buyer through Reverb messages.'}
                />
                {customs.length === 0 ? (
                  <Alert severity="warning">This order has no items to declare. Add the item to the order first.</Alert>
                ) : null}
                {customs.map((line, index) => (
                  <Box key={index} sx={{ p: 1.5, border: 1, borderColor: 'divider', borderRadius: 2 }}>
                    {line.title ? (
                      <Typography variant="body2" sx={{ fontWeight: 600, mb: 1.5 }}>{line.title}</Typography>
                    ) : null}
                    <Grid container spacing={1.5}>
                      <Grid size={{ xs: 12 }}>
                        <TextField
                          fullWidth
                          size="small"
                          label="Customs description"
                          placeholder="Used electric guitar"
                          value={line.description}
                          onChange={(event) => updateCustoms(index, 'description', event.target.value)}
                          inputProps={{ maxLength: 45 }}
                          helperText="Plain words, not the listing title"
                        />
                      </Grid>
                      <Grid size={{ xs: 6, sm: 4 }}>
                        <TextField
                          fullWidth
                          size="small"
                          label="HS code"
                          value={line.hsTariffNumber}
                          onChange={(event) => updateCustoms(index, 'hsTariffNumber', event.target.value)}
                          helperText="920790 electric · 920290 acoustic · 851840 amp · 854370 pedal"
                          InputProps={{
                            endAdornment: (
                              <HelpTip
                                title="The international tariff code for the item; it sets the duty rate. 920790 electric guitars and basses, 920290 acoustic and other string instruments, 851840 amplifiers, 851822 speaker cabinets, 854370 effects pedals, 420299 cases. Prefilled from the CCG category."
                              />
                            ),
                          }}
                        />
                      </Grid>
                      <Grid size={{ xs: 6, sm: 2 }}>
                        <TextField
                          fullWidth
                          size="small"
                          label="Made in"
                          placeholder="US"
                          value={line.originCountry}
                          onChange={(event) => updateCustoms(index, 'originCountry', event.target.value.toUpperCase().slice(0, 2))}
                          helperText="US, MX, JP…"
                          InputProps={{
                            endAdornment: (
                              <HelpTip
                                title={`Where it was built (neck plate, serial decode, "Made in" label), not where it ships from. It decides the duty rate.${isCanada ? ' US- and Mexican-made gear enters Canada duty-free.' : ''}`}
                              />
                            ),
                          }}
                        />
                      </Grid>
                      <Grid size={{ xs: 6, sm: 3 }}>
                        <TextField
                          fullWidth
                          size="small"
                          type="number"
                          label="Value paid"
                          value={line.value}
                          onChange={(event) => updateCustoms(index, 'value', event.target.value)}
                          inputProps={{ min: 1, step: 0.01 }}
                          InputProps={{
                            startAdornment: <Typography variant="body2" sx={{ color: 'text.secondary', mr: 0.5 }}>$</Typography>,
                            endAdornment: (
                              <HelpTip title="Declare what the buyer actually paid for the item (not shipping). Declaring less is customs fraud, and an insurance claim never pays more than the declared value." />
                            ),
                          }}
                          helperText="Real sale price"
                        />
                      </Grid>
                      <Grid size={{ xs: 6, sm: 3 }}>
                        <TextField
                          fullWidth
                          size="small"
                          type="number"
                          label="Weight"
                          value={line.weightLb}
                          onChange={(event) => updateCustoms(index, 'weightLb', event.target.value)}
                          inputProps={{ min: 0, step: 0.1 }}
                          InputProps={{ endAdornment: <Typography variant="caption" sx={{ color: 'text.secondary', ml: 0.5 }}>lb</Typography> }}
                          helperText={line.weightLb ? ' ' : 'Blank = package weight'}
                        />
                      </Grid>
                    </Grid>
                  </Box>
                ))}
                {isCanada && overFilingThreshold ? (
                  <Alert severity="success">
                    Over $2,500, but no export filing needed. The US requires an export filing (EEI) when one HS code on a shipment is
                    over $2,500, except for shipments to Canada (15 CFR 30.36). The customs form will say NOEEI 30.36; nothing else to do.
                  </Alert>
                ) : null}
                {needsItn ? (
                  <Alert severity="warning">
                    <Typography variant="body2" sx={{ fontWeight: 700, mb: 0.5 }}>
                      This shipment needs a US export filing before you can get rates.
                    </Typography>
                    <Typography variant="body2" sx={{ mb: 1 }}>
                      One HS code on it is over $2,500, so you must file Electronic Export Information (EEI) in AESDirect and enter the
                      ITN it gives you below. It takes about 10 minutes:
                    </Typography>
                    <Box component="ol" sx={{ m: 0, pl: 2.5, '& li': { mb: 0.5 } }}>
                      <li>
                        Sign in at{' '}
                        <Link href="https://ace.cbp.dhs.gov" target="_blank" rel="noopener noreferrer">ace.cbp.dhs.gov</Link>{' '}
                        and open AESDirect, then start a new shipment filing.
                      </li>
                      <li>You're the USPPI (Coal Creek Guitars, with your EIN). Ultimate consignee: {shipTo.name}, {[shipTo.line1, shipTo.city, shipTo.state, shipTo.postalCode].filter(Boolean).join(', ')}, {countryName(international.country)}. Consignee type: Direct Consumer (an individual buyer).</li>
                      <li>
                        One commodity line per item:
                        <Box component="ul" sx={{ m: 0, pl: 2 }}>
                          {customsItems.map((item, index) => (
                            <li key={index}>
                              {item.description || 'Item'}: 10-digit Schedule B starting {item.hsTariffNumber.slice(0, 6) || '…'}, value{' '}
                              {formatCents(item.valueCents)}, {lbToKg(item.weightOz)} kg, {item.originCountry === 'US' ? 'D (domestic)' : 'F (foreign)'}, export
                              information code OS, license code C33 (no license required).
                            </li>
                          ))}
                        </Box>
                      </li>
                      <li>Mode of transport: Mail for USPS, Air for UPS / FedEx air services. Filing must be before the box leaves.</li>
                      <li>Submit. AESDirect returns an ITN (X followed by 14 digits). Enter it below and keep the filing for 5 years.</li>
                    </Box>
                    <Link href="https://www.census.gov/foreign-trade/schedules/b/index.html" target="_blank" rel="noopener noreferrer" variant="body2">
                      Look up Schedule B numbers
                    </Link>
                  </Alert>
                ) : null}
                {needsItn ? (
                  <TextField
                    size="small"
                    label="AES ITN"
                    placeholder="X20261130123456"
                    value={itn}
                    onChange={(event) => changed(setItn)(event.target.value)}
                    error={itn.trim().length > 0 && !ITN_PATTERN.test(itnClean)}
                    helperText="Over $2,500 under one HS code: file the export in AESDirect first, then enter the ITN it gives you."
                  />
                ) : null}
              </Stack>
            </>
          ) : null}

          {quote ? (
            <>
              <Divider />
              <Stack direction="row" sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
                <Typography variant="subtitle2">Rates</Typography>
                {quote.mode === 'test' ? <Chip size="small" variant="soft" color="warning" label="EasyPost test mode" /> : null}
                {quote.address?.residential != null ? (
                  <Chip size="small" variant="soft" color="neutral" label={quote.address.residential ? 'Residential' : 'Commercial'} />
                ) : null}
              </Stack>
              {quote.address && !quote.address.verified ? (
                <Alert severity="warning">
                  Address not confirmed: {quote.address.message}
                  {international
                    ? ' International addresses often can\'t be confirmed. Check it against the Reverb order before buying.'
                    : ' Check it against the order (or ask the buyer) before buying; a wrong address can mean a return or a lost box.'}
                </Alert>
              ) : null}
              {(quote.rates ?? []).length === 0 ? (
                <Alert severity="info">No rates came back for this package.</Alert>
              ) : (
                <Stack direction="column" sx={{ gap: 1 }}>
                  {(quote.rates ?? []).map((rate) => (
                    <Box
                      key={rate.id}
                      onClick={() => setSelectedRateId(rate.id)}
                      sx={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 1.5,
                        p: 1.25,
                        borderRadius: 2,
                        cursor: 'pointer',
                        border: 1,
                        borderColor: selectedRateId === rate.id ? 'primary.main' : 'divider',
                        bgcolor: selectedRateId === rate.id ? 'background.elevation2' : 'transparent',
                      }}
                    >
                      <Radio size="small" checked={selectedRateId === rate.id} sx={{ p: 0 }} />
                      <CarrierLogo carrier={rate.carrier} size={28} />
                      <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>
                          {prettyService(rate.service)}
                        </Typography>
                        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                          {rate.carrier}
                          {rate.deliveryDays != null ? ` · ${rate.deliveryDays} day${rate.deliveryDays === 1 ? '' : 's'}` : ''}
                        </Typography>
                      </Box>
                      <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                        {formatCents(rate.rateCents)}
                      </Typography>
                    </Box>
                  ))}
                </Stack>
              )}
              {international && (quote.rates ?? []).length > 0 ? (
                <Alert severity="info" icon={<IconifyIcon icon="material-symbols:payments-outline-rounded" />}>
                  {isCanada
                    ? 'USPS hands the box to Canada Post, which charges the buyer a small flat handling fee plus taxes. UPS and FedEx add a brokerage fee on top of duties and taxes, often $50–100+ on expensive gear, and buyers sometimes refuse delivery over it.'
                    : 'USPS hands the box to the local postal service, which charges the buyer a small handling fee plus taxes. UPS and FedEx add a brokerage fee on top of duties and taxes, and buyers sometimes refuse delivery over it.'}
                </Alert>
              ) : null}
              {(quote.carrierMessages ?? []).length > 0 ? (
                <Alert severity="info">
                  Some carriers didn't quote: {(quote.carrierMessages ?? []).join(' · ')}
                </Alert>
              ) : null}
            </>
          ) : null}

          {error ? <Alert severity="error">{error}</Alert> : null}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={isQuoting}>Close</Button>
        {quote && (quote.rates ?? []).length > 0 ? (
          <Button
            variant="contained"
            disabled={!selectedRate}
            onClick={() => {
              setBuyError('');
              setConfirmOpen(true);
            }}
          >
            Buy label
          </Button>
        ) : (
          <Button
            variant="contained"
            onClick={() => void getRates()}
            disabled={!packageReady || !customsReady || isQuoting}
            startIcon={isQuoting ? <CircularProgress size={16} color="inherit" /> : undefined}
          >
            {isQuoting ? 'Getting rates…' : 'Get rates'}
          </Button>
        )}
      </DialogActions>

      <Dialog open={confirmOpen} onClose={() => !isBuying && setConfirmOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>Buy this label?</DialogTitle>
        <DialogContent dividers>
          {selectedRate ? (
            <Stack direction="column" spacing={2}>
              {quote?.mode === 'test' ? (
                <Alert severity="info">EasyPost test mode: no charge, and the tracking number is not real.</Alert>
              ) : (
                <Alert severity="warning">
                  Production: your EasyPost account will be charged {formatCents(selectedRate.rateCents)}
                  {insuranceEstimateCents > 0 ? ` plus about ${formatCents(insuranceEstimateCents)} for insurance` : ''}.
                </Alert>
              )}
              <Stack direction="row" sx={{ gap: 1.5, alignItems: 'center' }}>
                <CarrierLogo carrier={selectedRate.carrier} size={36} />
                <Box sx={{ flex: 1 }}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                    {selectedRate.carrier} {prettyService(selectedRate.service)}
                  </Typography>
                  <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    {selectedRate.deliveryDays != null ? `${selectedRate.deliveryDays} day${selectedRate.deliveryDays === 1 ? '' : 's'} · ` : ''}
                    Ship date {shipDate}
                  </Typography>
                </Box>
                <Typography variant="h6">{formatCents(selectedRate.rateCents)}</Typography>
              </Stack>
              <Divider />
              <Box>
                <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                  Package
                </Typography>
                <Typography variant="body2">
                  {lengthIn} × {widthIn} × {heightIn} in · {Math.floor(totalOz / 16)} lb {Math.round((totalOz % 16) * 10) / 10} oz
                  {signature ? ' · Signature required' : ''}
                </Typography>
              </Box>
              <Box>
                <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                  Ship to
                </Typography>
                <Typography variant="body2">{shipTo.name}</Typography>
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                  {[shipTo.line1, shipTo.line2].filter(Boolean).join(', ')}
                  {shipToCityLine(shipTo)}
                </Typography>
              </Box>
              {quote?.international ? (
                <Alert severity="info">
                  Before you buy: no Brazilian rosewood or ivory parts (they need CITES permits to export), remove any lithium batteries,
                  and check the customs values match the sale.
                </Alert>
              ) : null}
              {quote?.international ? (
                <Box>
                  <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                    Customs
                  </Typography>
                  <Typography variant="body2">
                    {customsItems.length} item{customsItems.length === 1 ? '' : 's'} declared at {formatCents(customsValueCents)} · {quote.international.eelPfc}
                  </Typography>
                  {selectedRate.carrier !== 'USPS' ? (
                    <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                      {selectedRate.carrier} needs a printed commercial invoice; it appears next to the label after buying.
                    </Typography>
                  ) : null}
                </Box>
              ) : null}
              <Divider />
              <Box>
                <Stack direction="row" sx={{ alignItems: 'center' }}>
                  <FormControlLabel
                    control={<Checkbox checked={insure} onChange={(event) => setInsure(event.target.checked)} disabled={isBuying} />}
                    label="Insure this shipment"
                    sx={{ mr: 0.5 }}
                  />
                  <HelpTip title="EasyPost insurance covers loss and damage up to the insured value, for about 1% of it. Insure the full sale price. Without it, carriers usually cover only $100. If a box arrives damaged, the buyer should keep the item and packaging and take photos for the claim." />
                </Stack>
                {!insure && orderValueCents >= INSURE_SUGGEST_CENTS ? (
                  <Typography variant="caption" sx={{ display: 'block', color: 'warning.main' }}>
                    This order is worth {formatCents(orderValueCents)} and isn't insured.
                  </Typography>
                ) : null}
                {insure ? (
                  <Stack direction="row" sx={{ gap: 1.5, alignItems: 'center', mt: 1 }}>
                    <TextField
                      size="small"
                      type="number"
                      label="Declared value"
                      value={insuredValue}
                      onChange={(event) => setInsuredValue(event.target.value)}
                      disabled={isBuying}
                      inputProps={{ min: 1, step: 0.01 }}
                      InputProps={{ startAdornment: <Typography variant="body2" sx={{ color: 'text.secondary', mr: 0.5 }}>$</Typography> }}
                      error={!insuranceReady}
                      helperText={!insuranceReady ? 'Enter the value to insure' : 'EasyPost insurance, 1% of value'}
                      sx={{ flex: 1 }}
                    />
                    <Typography variant="body2" sx={{ color: 'text.secondary', whiteSpace: 'nowrap' }}>
                      {insuranceEstimateCents > 0 ? `≈ ${formatCents(insuranceEstimateCents)}` : ''}
                    </Typography>
                  </Stack>
                ) : null}
              </Box>
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                The order will be marked shipped with the new tracking number.
              </Typography>
              {buyError ? <Alert severity="error">{buyError}</Alert> : null}
            </Stack>
          ) : null}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmOpen(false)} disabled={isBuying}>Cancel</Button>
          <Button
            variant="contained"
            color={quote?.mode === 'test' ? 'primary' : 'warning'}
            onClick={() => void buyLabel()}
            disabled={isBuying || !selectedRate || !insuranceReady}
            startIcon={isBuying ? <CircularProgress size={16} color="inherit" /> : undefined}
          >
            {isBuying
              ? 'Buying…'
              : `Buy for ${selectedRate ? formatCents(selectedRate.rateCents + insuranceEstimateCents) : ''}${insuranceEstimateCents > 0 ? ' with insurance' : ''}`}
          </Button>
        </DialogActions>
      </Dialog>
    </Dialog>
  );
}

// ---- Manual tracking -------------------------------------------------------------------

function ManualTrackingDialog({
  open,
  orderId,
  onClose,
  onSaved,
}: {
  open: boolean;
  orderId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { enqueueSnackbar } = useSnackbar();
  const [carrier, setCarrier] = useState('USPS');
  const [otherCarrier, setOtherCarrier] = useState('');
  const [trackingCode, setTrackingCode] = useState('');
  const [labelCost, setLabelCost] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setCarrier('USPS');
    setOtherCarrier('');
    setTrackingCode('');
    setLabelCost('');
    setError('');
  }, [open]);

  const save = async () => {
    if (isSaving) return;
    setError('');
    const carrierName = carrier === 'Other' ? otherCarrier.trim() : carrier;
    if (!carrierName) {
      setError('Enter the carrier name.');
      return;
    }
    if (!trackingCode.trim()) {
      setError('Enter the tracking number.');
      return;
    }
    const cost = Number.parseFloat(labelCost);
    setIsSaving(true);
    try {
      const data = await postJson<{ reverb?: ChannelPushResult; gearExchange?: ChannelPushResult }>(`/api/admin-v2/orders/${encodeURIComponent(orderId)}/shipping/manual`, {
        carrier: carrierName,
        trackingCode: trackingCode.trim(),
        labelCostCents: Number.isFinite(cost) && cost >= 0 ? Math.round(cost * 100) : null,
      });
      enqueueSnackbar('Marked shipped.', { variant: 'success' });
      if (data.reverb?.status === 'failed') {
        enqueueSnackbar(`Reverb not updated: ${data.reverb.message}`, { variant: 'warning', autoHideDuration: 10000 });
      } else if (data.reverb?.status === 'pushed') {
        enqueueSnackbar('Marked shipped on Reverb; buyer notified.', { variant: 'success' });
      }
      if (data.gearExchange?.status === 'failed') {
        enqueueSnackbar(`Gear Exchange not updated: ${data.gearExchange.message}`, { variant: 'warning', autoHideDuration: 10000 });
      } else if (data.gearExchange?.status === 'pushed') {
        enqueueSnackbar('Tracking sent to Gear Exchange.', { variant: 'success' });
      }
      onSaved();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Unable to save tracking.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={() => !isSaving && onClose()} fullWidth maxWidth="xs">
      <DialogTitle>Enter tracking</DialogTitle>
      <DialogContent dividers>
        <Stack direction="column" spacing={2}>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            For a label bought outside CCG. Saving marks the order shipped.
          </Typography>
          <TextField select fullWidth size="small" label="Carrier" value={carrier} onChange={(event) => setCarrier(event.target.value)}>
            <MenuItem value="USPS">USPS</MenuItem>
            <MenuItem value="UPS">UPS</MenuItem>
            <MenuItem value="FedEx">FedEx</MenuItem>
            <MenuItem value="Other">Other</MenuItem>
          </TextField>
          {carrier === 'Other' ? (
            <TextField fullWidth size="small" label="Carrier name" value={otherCarrier} onChange={(event) => setOtherCarrier(event.target.value)} />
          ) : null}
          <TextField
            fullWidth
            size="small"
            label="Tracking number"
            value={trackingCode}
            onChange={(event) => setTrackingCode(event.target.value)}
          />
          <TextField
            fullWidth
            size="small"
            type="number"
            label="Label cost (optional)"
            value={labelCost}
            onChange={(event) => setLabelCost(event.target.value)}
            inputProps={{ min: 0, step: 0.01 }}
            helperText="Comes off the order's net payout"
          />
          {error ? <Alert severity="error">{error}</Alert> : null}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={isSaving}>Cancel</Button>
        <Button variant="contained" onClick={() => void save()} disabled={isSaving}>
          {isSaving ? 'Saving…' : 'Mark shipped'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
