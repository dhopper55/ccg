import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Avatar,
  Box,
  Button,
  Checkbox,
  Chip,
  Container,
  Divider,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Link,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import Grid from '@mui/material/Grid';
import dayjs from 'dayjs';
import { useSnackbar } from 'notistack';
import useNumberFormat from 'hooks/useNumberFormat';
import { formatOrderNumber } from 'lib/utils';
import { ensureStarWebPrntGlobals } from 'lib/starWebPrntShim';
import { useNavigate, useSearchParams } from 'react-router';
import paths from 'routes/paths';
import { orderChannelLabel, paymentMethodLabel } from 'lib/orderLabels';
import OrderShippingPanel, { type OrderShippingSummary } from './OrderShippingPanel';
import IconifyIcon from 'components/base/IconifyIcon';
import PageBreadcrumb from 'components/sections/common/PageBreadcrumb';

type AdminOrderItem = {
  inventoryItemId: number;
  ccgNumber: string;
  title: string;
  imageUrl: string;
  quantity: number;
  unitAmountCents: number;
  subtotalCents: number;
};

type AdminOrderPayment = {
  id: number;
  inventoryItemId: number | null;
  ccgNumber: string;
  method: string;
  status: string;
  grossCents: number;
  shippingChargedCents: number;
  taxCents: number;
  feeCents: number;
  feeIsEstimate: boolean;
  netCents: number;
  externalRef: string;
  paidAt: string;
  payoutStatus: string;
  payoutReceivedAt: string;
  notes: string;
};

type AdminOrderDetail = {
  orderId: string;
  orderNumber: string;
  status: string;
  checkoutProvider: string;
  checkoutMode: string;
  subtotalCents: number;
  shippingLabel?: string;
  shippingCents?: number;
  taxCents: number;
  financeSurchargeCents?: number;
  discountCents: number;
  totalCents: number;
  cardAmountCents?: number;
  cashAmountCents?: number;
  listingsUpdated: boolean;
  settled: boolean;
  isSandbox: boolean;
  moneyAccounted: boolean;
  costBasisAdjusted: string;
  accountingFunds?: {
    usedLocalFunds: number;
    mfrWholesaleFunds: number;
  };
  createdAt: string;
  paidAt: string;
  paymentMethodLabel: string;
  customer: {
    name: string;
    email: string;
    phone: string;
    shippingAddressLine1?: string;
    shippingAddressLine2?: string;
    shippingAddressCity?: string;
    shippingAddressState?: string;
    shippingAddressPostalCode?: string;
    shippingAddressCountry?: string;
  };
  items: AdminOrderItem[];
  checkoutType?: string;
  channel?: string;
  channelOrderRef?: string;
  fulfillmentType?: string;
  notes?: string;
  payments?: AdminOrderPayment[];
  paymentTotals?: { grossCents: number; feeCents: number; taxCents: number; labelCostCents?: number; netCents: number } | null;
  shipping?: OrderShippingSummary | null;
  events: Array<{
    id: string | number;
    message: string;
    createdAt: string;
  }>;
  // Latest Gear Exchange order status (GX orders only); needsReview when GX reports a cancel,
  // refund, problem, or return — CCG logs those but doesn't act on them.
  gearExchangeStatus?: { message: string; at: string; needsReview: boolean } | null;
};

type OrderDetailResponse = {
  record?: AdminOrderDetail;
};

type RefundResponse = {
  message?: string;
  provider?: string;
  stripeRefundAmountCents?: number;
  stripeRetainedFeeCents?: number;
};

type RollbackResponse = {
  ok?: boolean;
  message?: string;
};

type OrderStatusFlagKey = 'listingsUpdated' | 'settled';

const orderStatusFlags: Array<{ key: OrderStatusFlagKey; label: string }> = [
  { key: 'listingsUpdated', label: 'Listings Updated' },
  { key: 'settled', label: 'Settled' },
];

const paymentIcon = (provider: string) =>
  provider === 'cash'
    ? 'material-symbols:payments-outline-rounded'
    : provider === 'manual'
      ? 'material-symbols:edit-note-outline-rounded'
      : 'material-symbols:credit-card-outline';

const printerUrlStorageKey = 'ccg-star-webprnt-url';
const receiptLogoUrl = 'https://www.coalcreekguitars.com/images/ccg_bnw.bmp';
const refundReceiptTemplateCode = 'base_refund_receipt';
const maxLogoWidth = 384;
const receiptLineWidth = 32;
const fallbackRefundReceiptTemplate = `{{logo}}
{{center}}{{text bold="true" size="2"}}REFUND RECEIPT{{/text}}{{/center}}
{{center}}Coal Creek Guitars{{/center}}
{{center}}Order {{orderNumber}}{{/center}}
{{dateLine}}
{{hr}}
{{itemHeader}}
{{#items}}{{line}}
{{/items}}{{hr}}
Subtotal Refund {{subtotal}}
Sales Tax ({{salesTaxRate}}) {{salesTax}}
{{text bold="true"}}Total Refund {{total}}{{/text}}
{{paymentMethodLabel}}
{{hr}}
Inventory restored to Coal Creek Guitars.
Customer copy.`;
const defaultStarEndpoints = [
  'https://localhost:8001/StarWebPRNT/SendMessage',
  'http://localhost:8001/StarWebPRNT/SendMessage',
];

const moneyFormat = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

const parseAccountingAmount = (value: string) => {
  const normalized = value.replace(/[$,]/g, '').trim();
  if (!normalized) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) && parsed >= 0 ? Number(parsed.toFixed(2)) : null;
};

const buildCashDrawerKickElement = (builder: NonNullable<typeof window.StarWebPrintBuilder> extends new () => infer T ? T : never) =>
  builder.createPeripheralElement({ channel: 0, on: 200, off: 200 });

const orderHasCashComponent = (record: Pick<AdminOrderDetail, 'checkoutProvider' | 'cashAmountCents'>) =>
  record.checkoutProvider === 'cash' ||
  record.checkoutProvider.includes('cash') ||
  Math.max(0, Number(record.cashAmountCents || 0)) > 0;

const padReceiptColumns = (left: string, right: string, width = receiptLineWidth) => {
  const cleanLeft = left.replace(/\s+/g, ' ').trim();
  const cleanRight = right.trim();
  const maxLeftLength = Math.max(1, width - cleanRight.length - 1);
  const visibleLeft = cleanLeft.length > maxLeftLength ? cleanLeft.slice(0, maxLeftLength) : cleanLeft;
  return `${visibleLeft}${' '.repeat(Math.max(1, width - visibleLeft.length - cleanRight.length))}${cleanRight}`;
};

const replaceTemplateVariables = (template: string, values: Record<string, string>) =>
  template.replace(/{{\s*([a-zA-Z0-9_]+)\s*}}/g, (match, key: string) => values[key] ?? match);

const parseTextDirectiveAttributes = (value: string) => {
  const attrs: Record<string, string> = {};
  value.replace(/([a-zA-Z0-9_-]+)="([^"]*)"/g, (_, key: string, attrValue: string) => {
    attrs[key] = attrValue;
    return '';
  });
  return attrs;
};

const loadReceiptLogo = async () => {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const nextImage = new Image();
    nextImage.onload = () => resolve(nextImage);
    nextImage.onerror = () => reject(new Error('Unable to load receipt logo image.'));
    nextImage.src = receiptLogoUrl;
  });
  const targetWidth = Math.min(maxLogoWidth, image.naturalWidth || maxLogoWidth);
  const scale = targetWidth / (image.naturalWidth || targetWidth);
  const targetHeight = Math.max(1, Math.round((image.naturalHeight || 1) * scale));
  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Unable to create receipt logo canvas.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, targetWidth, targetHeight);
  context.drawImage(image, 0, 0, targetWidth, targetHeight);
  return { context, width: targetWidth, height: targetHeight };
};

const OrderManagerItem = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { currencyFormat } = useNumberFormat();
  const { enqueueSnackbar } = useSnackbar();
  const [order, setOrder] = useState<AdminOrderDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [resultOpen, setResultOpen] = useState(false);
  const [result, setResult] = useState<{ severity: 'success' | 'error'; message: string } | null>(null);
  const [isRefunding, setIsRefunding] = useState(false);
  const [rollbackConfirmOpen, setRollbackConfirmOpen] = useState(false);
  const [rollbackTypedOrderNumber, setRollbackTypedOrderNumber] = useState('');
  const [isRollingBack, setIsRollingBack] = useState(false);
  const [updatingFlag, setUpdatingFlag] = useState<OrderStatusFlagKey | null>(null);
  const [accountFundsOpen, setAccountFundsOpen] = useState(false);
  const [accountFundsForm, setAccountFundsForm] = useState({
    adjustedCostBasis: '0.00',
    usedLocalFunds: '0.00',
    mfrWholesaleFunds: '0.00',
  });
  const [accountFundsError, setAccountFundsError] = useState('');
  const [isAccountingFunds, setIsAccountingFunds] = useState(false);
  const orderId = searchParams.get('id') || '';

  const loadOrder = useCallback(async (options: { silent?: boolean } = {}) => {
    if (!orderId) {
      setIsLoading(false);
      return null;
    }
    if (!options.silent) setIsLoading(true);
    try {
      const response = await fetch(`/api/admin-v2/orders/${encodeURIComponent(orderId)}`, {
        credentials: 'same-origin',
      });
      const payload = (await response.json()) as OrderDetailResponse;
      if (!response.ok || !payload.record) throw new Error('Unable to load order.');
      setOrder(payload.record);
      return payload.record;
    } catch {
      setOrder(null);
      return null;
    } finally {
      if (!options.silent) setIsLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    void loadOrder();
  }, [loadOrder]);

  useEffect(() => {
    ensureStarWebPrntGlobals();
  }, []);

  const resolvePrinterUrl = () => {
    const runtimeUrl = window.__STAR_WEBPRNT_URL__;
    const storedUrl = window.localStorage.getItem(printerUrlStorageKey) || '';
    return runtimeUrl || storedUrl || defaultStarEndpoints[0];
  };

  const sendToPrinter = async (request: string) => {
    ensureStarWebPrntGlobals();
    if (!window.StarWebPrintTrader) throw new Error('Star webPRNT is not available in this browser context.');
    const initialUrl = resolvePrinterUrl();
    const candidateUrls = [initialUrl, ...defaultStarEndpoints].filter(
      (url, index, all) => url && all.indexOf(url) === index,
    );
    let lastError: Error | null = null;
    for (const url of candidateUrls) {
      try {
        await new Promise<void>((resolve, reject) => {
          const trader = new window.StarWebPrintTrader!({ url, timeout: 90000 });
          trader.onReceive = () => resolve();
          trader.onError = (response) => reject(new Error(response.responseText || 'Star webPRNT request failed.'));
          trader.sendMessage({ request });
        });
        window.localStorage.setItem(printerUrlStorageKey, url);
        return;
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
      }
    }
    throw lastError || new Error('Unable to reach the Star webPRNT endpoint.');
  };

  const fetchRefundTemplate = async () => {
    const response = await fetch(`/api/shop/receipt-templates/${refundReceiptTemplateCode}`, {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return fallbackRefundReceiptTemplate;
    const payload = (await response.json()) as { record?: { templateText?: string } };
    return payload.record?.templateText || fallbackRefundReceiptTemplate;
  };

  const renderRefundReceiptTemplate = (template: string, record: AdminOrderDetail, refund?: RefundResponse) => {
    const now = new Date();
    const receiptDate = now.toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' });
    const receiptTime = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
    const retainedFeeCents = Number(refund?.stripeRetainedFeeCents || 0);
    const refundTotalCents = Number(refund?.stripeRefundAmountCents || 0) > 0
      ? Number(refund?.stripeRefundAmountCents || 0)
      : record.totalCents;
    const itemRows = record.items.map((item) => ({
      line: padReceiptColumns(
        `${item.quantity > 1 ? `${item.quantity}x ` : ''}${item.ccgNumber || `CCG-${item.inventoryItemId}`} ${item.title}`,
        `-${moneyFormat.format(item.subtotalCents / 100)}`,
      ),
    }));
    const withItems = template.replace(
      /{{#items}}([\s\S]*?){{\/items}}/g,
      (_, itemTemplate: string) => itemRows.map((item) => replaceTemplateVariables(itemTemplate, item)).join(''),
    );
    return replaceTemplateVariables(withItems, {
      dateLine: padReceiptColumns(`Date:${receiptDate}`, `Time:${receiptTime}`),
      receiptDate,
      receiptTime,
      orderNumber: record.orderNumber,
      itemHeader: padReceiptColumns('SKU / DESC', 'REFUND'),
      subtotal: `-${moneyFormat.format(record.subtotalCents / 100)}`,
      salesTax: `-${moneyFormat.format(record.taxCents / 100)}`,
      total: `-${moneyFormat.format(refundTotalCents / 100)}`,
      salesTaxRate: '8.05%',
      paymentMethodLabel: orderHasCashComponent(record)
        ? 'Refund includes cash return'
        : retainedFeeCents > 0
          ? `Refund to ${record.paymentMethodLabel}\nFinancing fee retained ${moneyFormat.format(retainedFeeCents / 100)}`
          : `Refund to ${record.paymentMethodLabel}`,
    });
  };

  const buildRefundReceiptRequest = async (record: AdminOrderDetail, shouldKickCashDrawer: boolean, refund?: RefundResponse) => {
    ensureStarWebPrntGlobals();
    if (!window.StarWebPrintBuilder) throw new Error('Star webPRNT is not available in this browser context.');
    const builder = new window.StarWebPrintBuilder();
    const logo = await loadReceiptLogo();
    const renderedTemplate = renderRefundReceiptTemplate(await fetchRefundTemplate(), record, refund);
    const parts: string[] = [builder.createInitializationElement({ reset: false, print: false })];
    if (shouldKickCashDrawer) {
      parts.push(buildCashDrawerKickElement(builder));
    }
    const appendText = (data: string, options: Record<string, unknown> = {}) => {
      if (!data) return;
      parts.push(
        builder.createTextElement({
          codepage: 'utf8',
          international: 'usa',
          characterspace: 0,
          emphasis: false,
          invert: false,
          linespace: 32,
          width: 1,
          height: 1,
          font: 'font_a',
          underline: false,
          data,
          ...options,
        }),
      );
    };
    const tokenPattern = /{{logo}}|{{hr}}|{{center}}([\s\S]*?){{\/center}}|{{text\s+([^}]*)}}([\s\S]*?){{\/text}}/g;
    let cursor = 0;
    for (const match of renderedTemplate.matchAll(tokenPattern)) {
      appendText(renderedTemplate.slice(cursor, match.index));
      const token = match[0];
      if (token === '{{logo}}') {
        parts.push(
          builder.createAlignmentElement({ position: 'center' }),
          builder.createBitImageElement({ context: logo.context, x: 0, y: 0, width: logo.width, height: logo.height }),
          builder.createAlignmentElement({ position: 'left' }),
        );
      } else if (token === '{{hr}}') {
        appendText(`${'-'.repeat(receiptLineWidth)}\n`);
      } else if (token.startsWith('{{center}}')) {
        parts.push(builder.createAlignmentElement({ position: 'center' }));
        appendText(match[1] || '');
        parts.push(builder.createAlignmentElement({ position: 'left' }));
      } else {
        const attrs = parseTextDirectiveAttributes(match[2] || '');
        const size = Math.max(1, Math.min(4, Number(attrs.size || 1)));
        appendText(match[3] || '', { emphasis: attrs.bold === 'true', width: size, height: size });
      }
      cursor = (match.index || 0) + token.length;
    }
    appendText(renderedTemplate.slice(cursor));
    parts.push(builder.createFeedElement({ line: 3, unit: 0 }), builder.createCutPaperElement({ feed: true, type: 'partial' }));
    return parts.join('');
  };

  const handleConfirmRefund = async () => {
    if (!order) return;
    setIsRefunding(true);
    setConfirmOpen(false);
    try {
      const response = await fetch(`/api/admin-v2/orders/${encodeURIComponent(order.orderId)}/refund`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      const payload = (await response.json()) as RefundResponse;
      if (!response.ok) throw new Error(payload.message || 'Refund failed.');
      const refreshedOrder = await loadOrder({ silent: true });
      if (order.checkoutType === 'manual') {
        setResult({ severity: 'success', message: payload.message || 'Order marked refunded.' });
        return;
      }
      const recordForReceipt = refreshedOrder || { ...order, status: 'refunded' };
      const shouldKickCashDrawer = orderHasCashComponent(recordForReceipt);
      const localResults = await Promise.allSettled([
        buildRefundReceiptRequest(recordForReceipt, shouldKickCashDrawer, payload).then((request) => sendToPrinter(request)),
      ]);
      const localErrors = localResults
        .filter((nextResult): nextResult is PromiseRejectedResult => nextResult.status === 'rejected')
        .map((nextResult) => nextResult.reason instanceof Error ? nextResult.reason.message : String(nextResult.reason));
      const retainedFeeMessage = payload.stripeRetainedFeeCents
        ? ` Retained financing fee: ${currencyFormat(payload.stripeRetainedFeeCents / 100)}.`
        : '';
      setResult({
        severity: 'success',
        message: localErrors.length > 0
          ? `${payload.message || 'Order refunded.'}${retainedFeeMessage} Local mPOP command failed: ${localErrors.join(' ')}`
          : `${payload.message || 'Order refunded.'}${retainedFeeMessage}`,
      });
    } catch (error) {
      await loadOrder({ silent: true });
      setResult({ severity: 'error', message: error instanceof Error ? error.message : 'Refund failed.' });
    } finally {
      setIsRefunding(false);
      setResultOpen(true);
    }
  };

  const handleConfirmRollback = async () => {
    if (!order) return;
    setIsRollingBack(true);
    try {
      const response = await fetch(`/api/admin-v2/orders/${encodeURIComponent(order.orderId)}/rollback`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      const payload = (await response.json()) as RollbackResponse;
      if (!response.ok) throw new Error(payload.message || 'Rollback failed.');
      enqueueSnackbar(payload.message || 'Order rolled back.', { variant: 'success' });
      setRollbackConfirmOpen(false);
      setRollbackTypedOrderNumber('');
      navigate(paths.orderManager);
    } catch (error) {
      enqueueSnackbar(error instanceof Error ? error.message : 'Rollback failed.', { variant: 'error' });
    } finally {
      setIsRollingBack(false);
    }
  };

  const handleStatusFlagChange = async (field: OrderStatusFlagKey, checked: boolean) => {
    if (!order || updatingFlag) return;

    const previousOrder = order;
    setUpdatingFlag(field);
    setOrder({ ...order, [field]: checked });

    try {
      const response = await fetch(`/api/admin-v2/orders/${encodeURIComponent(order.orderId)}/status-flags`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ [field]: checked }),
      });
      const payload = (await response.json()) as {
        message?: string;
        record?: Pick<AdminOrderDetail, 'listingsUpdated' | 'settled' | 'moneyAccounted'>;
        listingsUpdated?: boolean;
        settled?: boolean;
        moneyAccounted?: boolean;
      };
      const updatedFlags = payload.record || (
        typeof payload.listingsUpdated === 'boolean' &&
        typeof payload.settled === 'boolean' &&
        typeof payload.moneyAccounted === 'boolean'
          ? {
              listingsUpdated: payload.listingsUpdated,
              settled: payload.settled,
              moneyAccounted: payload.moneyAccounted,
            }
          : null
      );
      if (!response.ok || !updatedFlags) throw new Error(payload.message || 'Unable to update order status.');

      setOrder((currentOrder) => (currentOrder ? { ...currentOrder, ...updatedFlags } : currentOrder));
      enqueueSnackbar('Order status updated.', { variant: 'success', autoHideDuration: 2500 });
    } catch (error) {
      setOrder(previousOrder);
      enqueueSnackbar(error instanceof Error ? error.message : 'Unable to update order status.', {
        variant: 'error',
        autoHideDuration: 3500,
      });
    } finally {
      setUpdatingFlag(null);
    }
  };

  const openAccountFundsDialog = () => {
    setAccountFundsForm({
      adjustedCostBasis: order?.costBasisAdjusted || '0.00',
      usedLocalFunds: order?.accountingFunds?.usedLocalFunds != null ? String(order.accountingFunds.usedLocalFunds.toFixed(2)) : '0.00',
      mfrWholesaleFunds: order?.accountingFunds?.mfrWholesaleFunds != null ? String(order.accountingFunds.mfrWholesaleFunds.toFixed(2)) : '0.00',
    });
    setAccountFundsError('');
    setAccountFundsOpen(true);
  };

  const closeAccountFundsDialog = () => {
    if (isAccountingFunds) return;
    setAccountFundsOpen(false);
  };

  const handleAccountFundsSave = async () => {
    if (!order || isAccountingFunds) return;

    const usedLocalFunds = parseAccountingAmount(accountFundsForm.usedLocalFunds);
    const mfrWholesaleFunds = parseAccountingAmount(accountFundsForm.mfrWholesaleFunds);
    const adjustedCostBasis = parseAccountingAmount(accountFundsForm.adjustedCostBasis);
    if (adjustedCostBasis == null || usedLocalFunds == null || mfrWholesaleFunds == null) {
      setAccountFundsError('Enter $0 or greater in each currency box.');
      return;
    }

    setIsAccountingFunds(true);
    setAccountFundsError('');
    try {
      const response = await fetch(`/api/admin-v2/orders/${encodeURIComponent(order.orderId)}/account-funds`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ adjustedCostBasis, usedLocalFunds, mfrWholesaleFunds }),
      });
      const payload = (await response.json()) as { message?: string };
      if (!response.ok) throw new Error(payload.message || 'Unable to account funds.');

      setAccountFundsOpen(false);
      enqueueSnackbar('Funds accounted.', { variant: 'success', autoHideDuration: 2500 });
      await loadOrder({ silent: true });
    } catch (error) {
      setAccountFundsError(error instanceof Error ? error.message : 'Unable to account funds.');
    } finally {
      setIsAccountingFunds(false);
    }
  };

  const itemCount = useMemo(
    () => order?.items.reduce((sum, item) => sum + item.quantity, 0) || 0,
    [order?.items],
  );
  const canRefund = order?.status === 'paid';

  if (isLoading) {
    return (
      <Box sx={{ p: { xs: 4, md: 6 } }}>
        <Typography sx={{ color: 'text.secondary' }}>Loading order...</Typography>
      </Box>
    );
  }

  if (!order) {
    return (
      <Box sx={{ p: { xs: 4, md: 6 } }}>
        <Typography variant="h5">Order not found</Typography>
      </Box>
    );
  }

  const displayOrderNumber = formatOrderNumber(order.orderNumber);
  const adjustedCostBasisAmount = parseAccountingAmount(order.costBasisAdjusted || '0.00') || 0;
  const isRefundedOrder = order.status === 'refunded';
  const isFinancingOrder = /affirm|klarna/i.test(order.paymentMethodLabel || '');
  // Manual orders (Reverb/GX sync, or marked sold in admin) were paid off-platform, so they get
  // Mark Refunded (records the refund and puts the item back for sale) instead of Refund/Rollback.
  const isManualOrder = order.checkoutType === 'manual';
  const payments = order.payments || [];

  return (
    <>
    <Grid container>
      <Grid size={{ xs: 12, md: 8, xl: 9 }}>
        <Stack direction="column">
          <Box sx={{ p: { xs: 3, md: 5 } }}>
            <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ gap: 2, justifyContent: 'space-between' }}>
              <Box sx={{ width: 'fit-content' }}>
                <PageBreadcrumb
                  items={[
                    { label: 'Order Manager', url: paths.orderManager },
                    { label: 'Order', active: true },
                  ]}
                  sx={{ mb: 1, flexWrap: 'nowrap' }}
                />
                <Typography variant="h4" sx={{ mb: 2 }}>
                  Order <Box component="span">{displayOrderNumber}</Box>
                </Typography>
                {order.gearExchangeStatus?.needsReview ? (
                  <Alert severity="warning" sx={{ mb: 2 }}>
                    {order.gearExchangeStatus.message} Update the item and this order by hand; CCG doesn't
                    reverse Gear Exchange cancellations, refunds, or returns on its own.
                  </Alert>
                ) : null}
                <Stack
                  direction="row"
                  sx={{
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: { xs: 0.5, sm: 2 },
                    mb: 2,
                  }}
                >
                  {orderStatusFlags.map((flag) => (
                    <FormControlLabel
                      key={flag.key}
                      control={
                        <Checkbox
                          checked={order[flag.key]}
                          disabled={updatingFlag !== null}
                          size="small"
                          onChange={(event) => void handleStatusFlagChange(flag.key, event.target.checked)}
                        />
                      }
                      label={flag.label}
                      sx={{
                        m: 0,
                        '& .MuiFormControlLabel-label': {
                          color: 'text.secondary',
                          fontSize: '0.8125rem',
                          fontWeight: 600,
                        },
                      }}
                    />
                  ))}
                  {!isRefundedOrder && order.moneyAccounted ? (
                    <FormControlLabel
                      control={
                        <Checkbox
                          checked
                          size="small"
                          onChange={openAccountFundsDialog}
                          icon={<IconifyIcon icon="material-symbols:check-circle-rounded" sx={{ fontSize: 24, color: 'success.main' }} />}
                          checkedIcon={<IconifyIcon icon="material-symbols:check-circle-rounded" sx={{ fontSize: 24, color: 'success.main' }} />}
                        />
                      }
                      label="Money Accounted"
                      sx={{
                        m: 0,
                        '& .MuiFormControlLabel-label': {
                          color: 'text.secondary',
                          fontSize: '0.8125rem',
                          fontWeight: 600,
                        },
                      }}
                    />
                  ) : !isRefundedOrder ? (
                    <Button
                      variant="contained"
                      color="warning"
                      size="small"
                      onClick={openAccountFundsDialog}
                      startIcon={<IconifyIcon icon="material-symbols:attach-money-rounded" />}
                      sx={{ minHeight: 34 }}
                    >
                      Account
                    </Button>
                  ) : null}
                </Stack>
                <Stack sx={{ gap: 1, alignItems: 'center' }}>
                  <IconifyIcon icon={paymentIcon(order.checkoutProvider)} sx={{ fontSize: 22 }} />
                  <Chip
                    variant="soft"
                    color={order.status === 'paid' ? 'success' : 'warning'}
                    label={order.status.replace(/_/g, ' ')}
                    sx={{ textTransform: 'capitalize' }}
                  />
                  {order.isSandbox && (
                    <Chip variant="soft" color="neutral" label="Sandbox" size="small" />
                  )}
                </Stack>
              </Box>
              <Stack direction="column" sx={{ alignItems: { sm: 'flex-end' }, gap: 3 }}>
                {isManualOrder && canRefund ? (
                  <Button
                    variant="soft"
                    color="error"
                    disabled={isRefunding}
                    onClick={() => setConfirmOpen(true)}
                    startIcon={<IconifyIcon icon="material-symbols:currency-exchange-rounded" />}
                  >
                    Mark Refunded
                  </Button>
                ) : null}
                {!isManualOrder ? (
                <Stack sx={{ gap: 1 }}>
                  <Button
                    variant="soft"
                    color="error"
                    disabled={!canRefund || isRefunding}
                    onClick={() => setConfirmOpen(true)}
                    startIcon={<IconifyIcon icon="material-symbols:currency-exchange-rounded" />}
                  >
                    Cancel/Refund
                  </Button>
                  <Button
                    variant="outlined"
                    color="error"
                    disabled={isRollingBack}
                    onClick={() => setRollbackConfirmOpen(true)}
                    startIcon={<IconifyIcon icon="material-symbols:delete-forever-rounded" />}
                  >
                    Rollback
                  </Button>
                </Stack>
                ) : null}
                <Typography variant="body2" sx={{ color: 'text.secondary', textAlign: { sm: 'end' }, mt: 'auto' }}>
                  <Box component="span" whiteSpace="nowrap">
                    Placed on <strong>{dayjs(order.createdAt || order.paidAt).format('MMM D, YYYY')}</strong>
                  </Box>
                  <br />
                  <Box component="span" whiteSpace="nowrap">
                    at <strong>{dayjs(order.createdAt || order.paidAt).format('h:mm A')},</strong>{' '}
                    <strong>
                      {itemCount} item{itemCount === 1 ? '' : 's'}
                    </strong>{' '}
                    in total
                  </Box>
                </Typography>
              </Stack>
            </Stack>
          </Box>

          <Box sx={{ p: { xs: 3, md: 5 } }}>
            <Container maxWidth={false} sx={{ maxWidth: 694, px: { xs: 0 } }}>
              <Box sx={{ bgcolor: 'background.elevation1', borderRadius: 2, p: 2, mb: 4 }}>
                <Stack sx={{ gap: 2, justifyContent: 'space-between', textTransform: 'capitalize' }}>
                  <Chip variant="filled" color="success" label={`${itemCount} item${itemCount === 1 ? '' : 's'}`} />
                  <Divider flexItem orientation="vertical" sx={{ ml: 'auto' }} />
                  <Chip variant="filled" color={order.status === 'paid' ? 'success' : 'warning'} label={order.status.replace(/_/g, ' ')} />
                </Stack>
              </Box>

              <Stack direction="column" sx={{ gap: 5 }}>
                {order.items.map((item) => (
                  <Stack key={`${item.inventoryItemId}-${item.ccgNumber}`} sx={{ gap: 2, alignItems: 'center' }}>
                    <Link
                      href={paths.inventoryItemWithId(String(item.inventoryItemId))}
                      underline="none"
                      sx={{ flexShrink: 0 }}
                    >
                      <Avatar
                        variant="rounded"
                        src={item.imageUrl || undefined}
                        alt={item.title}
                        sx={{
                          width: 56,
                          height: 56,
                          bgcolor: 'background.elevation2',
                          borderRadius: 2,
                        }}
                      >
                        <IconifyIcon icon="material-symbols:inventory-2-outline-rounded" sx={{ fontSize: 24 }} />
                      </Avatar>
                    </Link>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography
                        component={Link}
                        href={paths.inventoryItemWithId(String(item.inventoryItemId))}
                        underline="hover"
                        variant="subtitle1"
                        sx={{ fontWeight: 700, lineClamp: 1, color: 'text.primary' }}
                      >
                        {item.title}
                      </Typography>
                      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                        {item.ccgNumber}
                      </Typography>
                    </Box>
                    <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                      {item.quantity} x {currencyFormat(item.unitAmountCents / 100)}
                    </Typography>
                    <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                      {currencyFormat(item.subtotalCents / 100)}
                    </Typography>
                  </Stack>
                ))}
              </Stack>
            </Container>
          </Box>

          <Box sx={{ p: { xs: 3, md: 5 } }}>
            <Container maxWidth={false} sx={{ maxWidth: 694, px: { xs: 0 } }}>
              <Stack sx={{ alignItems: 'center', gap: 2, mb: 4 }}>
                <Avatar variant="rounded" sx={{ width: 36, height: 36, bgcolor: 'success.lighter', borderRadius: 2 }}>
                  <IconifyIcon icon="material-symbols:check-rounded" color="success.main" fontSize={20} />
                </Avatar>
                <Typography variant="h6">{order.status}</Typography>
              </Stack>
              <Stack direction="column" divider={<Divider flexItem />} sx={{ gap: 2, bgcolor: 'background.elevation1', borderRadius: 6, p: 3 }}>
                <PriceSummaryRow label="Subtotal" value={order.subtotalCents / 100} />
                <PriceSummaryRow
                  label="Shipping cost"
                  value={order.shippingLabel || currencyFormat((order.shippingCents || 0) / 100)}
                />
                <PriceSummaryRow label="Discount" value={order.discountCents / 100} />
                <PriceSummaryRow label="Sales tax" value={order.taxCents / 100} />
                {!!order.financeSurchargeCents && (
                  <PriceSummaryRow label="Finance Surcharge" value={order.financeSurchargeCents / 100} />
                )}
                <Stack sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 'bold' }}>
                    Total
                  </Typography>
                  <Typography variant="subtitle2" sx={{ fontWeight: 'bold' }}>
                    {currencyFormat(order.totalCents / 100)}
                  </Typography>
                </Stack>
                {order.paymentTotals ? (
                  <PriceSummaryRow label="Fees" value={-order.paymentTotals.feeCents / 100} />
                ) : null}
                {order.paymentTotals && order.paymentTotals.labelCostCents ? (
                  <PriceSummaryRow label="Shipping label" value={-order.paymentTotals.labelCostCents / 100} />
                ) : null}
                {order.paymentTotals ? (
                  <Stack sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
                    <Typography variant="subtitle2" sx={{ fontWeight: 'bold' }}>
                      Net payout
                    </Typography>
                    <Typography variant="subtitle2" sx={{ fontWeight: 'bold' }}>
                      {currencyFormat(order.paymentTotals.netCents / 100)}
                    </Typography>
                  </Stack>
                ) : null}
              </Stack>
            </Container>
          </Box>

          {payments.length > 0 ? (
            <Box sx={{ p: { xs: 3, md: 5 } }}>
              <Container maxWidth={false} sx={{ maxWidth: 694, px: { xs: 0 } }}>
                <Typography variant="h6" sx={{ mb: 2 }}>Payments</Typography>
                <Stack direction="column" divider={<Divider flexItem />} sx={{ gap: 2, bgcolor: 'background.elevation1', borderRadius: 6, p: 3 }}>
                  {payments.map((payment) => (
                    <Stack key={payment.id} direction="column" sx={{ gap: 0.75 }}>
                      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
                        <Box>
                          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                            {paymentMethodLabel(payment.method)}
                            {payment.ccgNumber ? ` · ${payment.ccgNumber}` : ''}
                          </Typography>
                          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                            {payment.paidAt ? dayjs(payment.paidAt).format('MMM D, YYYY') : ''}
                            {payment.externalRef ? ` · Ref ${payment.externalRef}` : ''}
                          </Typography>
                        </Box>
                        <Stack direction="row" sx={{ gap: 1 }}>
                          {payment.status !== 'received' ? (
                            <Chip
                              size="small"
                              variant="soft"
                              color="error"
                              label={payment.status.replace(/_/g, ' ')}
                              sx={{ textTransform: 'capitalize' }}
                            />
                          ) : null}
                          <Chip
                            size="small"
                            variant="soft"
                            color={payment.payoutStatus === 'received' ? 'success' : 'warning'}
                            label={`Payout ${payment.payoutStatus}`}
                          />
                        </Stack>
                      </Stack>
                      <Stack direction="row" sx={{ gap: 3, flexWrap: 'wrap' }}>
                        <Typography variant="body2">Paid {currencyFormat(payment.grossCents / 100)}</Typography>
                        {payment.shippingChargedCents > 0 ? (
                          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                            incl. shipping {currencyFormat(payment.shippingChargedCents / 100)}
                          </Typography>
                        ) : null}
                        {payment.taxCents > 0 ? (
                          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                            Tax {currencyFormat(payment.taxCents / 100)}
                          </Typography>
                        ) : null}
                        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                          Fees {currencyFormat(payment.feeCents / 100)}{payment.feeIsEstimate ? ' (est.)' : ''}
                        </Typography>
                        <Typography variant="body2" sx={{ fontWeight: 700 }}>
                          Net {currencyFormat(payment.netCents / 100)}
                        </Typography>
                      </Stack>
                      {payment.notes ? (
                        <Typography variant="caption" sx={{ color: 'text.secondary' }}>{payment.notes}</Typography>
                      ) : null}
                    </Stack>
                  ))}
                </Stack>
              </Container>
            </Box>
          ) : null}
        </Stack>
      </Grid>

      <Grid size={{ xs: 12, md: 4, xl: 3 }}>
        <Box sx={{ height: 1 }}>
          <Stack direction="column" divider={<Divider flexItem orientation="horizontal" />}>
            <Box sx={{ p: { xs: 3, md: 4, lg: 5 } }}>
              <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}>
                Customer
              </Typography>
              <Avatar sx={{ width: 54, height: 54, mb: 1 }}>{order.customer.name.charAt(0)}</Avatar>
              <Typography variant="body2" sx={{ fontWeight: 700 }}>
                {order.customer.name}
              </Typography>
              {order.customer.email && (
                <Link href={`mailto:${order.customer.email}`} variant="body2">
                  {order.customer.email}
                </Link>
              )}
              {order.customer.phone && (
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                  {order.customer.phone}
                </Typography>
              )}
              {order.customer.shippingAddressLine1 && (
                <Stack direction="column" sx={{ mt: 1, gap: 0.25 }}>
                  <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                    Ship to
                  </Typography>
                  <Typography variant="body2">{order.customer.shippingAddressLine1}</Typography>
                  {order.customer.shippingAddressLine2 && (
                    <Typography variant="body2">{order.customer.shippingAddressLine2}</Typography>
                  )}
                  <Typography variant="body2">
                    {[order.customer.shippingAddressCity, order.customer.shippingAddressState, order.customer.shippingAddressPostalCode].filter(Boolean).join(', ')}
                  </Typography>
                  {order.customer.shippingAddressCountry && order.customer.shippingAddressCountry !== 'US' && (
                    <Typography variant="body2">{order.customer.shippingAddressCountry}</Typography>
                  )}
                </Stack>
              )}
            </Box>
            {order.shipping?.needsShipping ? (
              <OrderShippingPanel
                orderId={order.orderId}
                shipping={order.shipping}
                declaredValueCents={order.subtotalCents}
                shipTo={{
                  name: order.customer.name,
                  line1: order.customer.shippingAddressLine1,
                  line2: order.customer.shippingAddressLine2,
                  city: order.customer.shippingAddressCity,
                  state: order.customer.shippingAddressState,
                  postalCode: order.customer.shippingAddressPostalCode,
                  country: order.customer.shippingAddressCountry,
                }}
                onChanged={() => void loadOrder({ silent: true })}
              />
            ) : null}
            <Box sx={{ p: { xs: 3, md: 4, lg: 5 } }}>
              <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}>
                Payment
              </Typography>
              <Stack sx={{ gap: 1, alignItems: 'center', mb: 1 }}>
                <IconifyIcon icon={paymentIcon(order.checkoutProvider)} sx={{ fontSize: 22 }} />
                <Typography variant="body2">{order.paymentMethodLabel}</Typography>
              </Stack>
              {isManualOrder ? (
                <Stack direction="column" sx={{ gap: 0.5 }}>
                  <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    Manual order · {orderChannelLabel(order.channel || '')}
                    {order.fulfillmentType === 'ship' ? ' · Ship' : ' · Pickup'}
                  </Typography>
                  {order.channelOrderRef ? (
                    <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                      Marketplace order #{order.channelOrderRef}
                    </Typography>
                  ) : null}
                  {order.notes ? (
                    <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', mt: 1 }}>{order.notes}</Typography>
                  ) : null}
                </Stack>
              ) : (
                <Typography variant="body2" sx={{ color: 'text.secondary', textTransform: 'capitalize' }}>
                  {order.checkoutProvider} / {order.checkoutMode || 'checkout'}
                </Typography>
              )}
            </Box>
            <Box sx={{ p: { xs: 3, md: 4, lg: 5 } }}>
              <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}>
                Timeline
              </Typography>
              <Stack direction="column" sx={{ gap: 2 }}>
                {order.events.length > 0 ? (
                  order.events.map((event) => (
                    <Box key={event.id}>
                      <Typography variant="body2">{event.message}</Typography>
                      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                        {event.createdAt ? dayjs(event.createdAt).format('MMM D, YYYY h:mm A') : ''}
                      </Typography>
                    </Box>
                  ))
                ) : (
                  <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    No timeline events.
                  </Typography>
                )}
              </Stack>
            </Box>
          </Stack>
        </Box>
      </Grid>
    </Grid>
    <Dialog open={confirmOpen} onClose={() => !isRefunding && setConfirmOpen(false)}>
      <DialogTitle>{isManualOrder ? 'Mark order refunded' : 'Cancel/refund order'}</DialogTitle>
      <DialogContent>
        <Stack direction="column" sx={{ gap: 1 }}>
          {isManualOrder ? (
            <>
              <Typography>
                Mark this {orderChannelLabel(order.channel || '')} order refunded and put its item back up for sale?
              </Typography>
              <Alert severity="info">
                No money moves here: issue the refund on {orderChannelLabel(order.channel || '')} itself. The item
                returns to the CCG site only; its marketplace listing ended when it sold, so re-add it to Reverb,
                Gear Exchange or eBay from the item page.
              </Alert>
            </>
          ) : (
            <Typography>Are you sure you want to cancel/refund this order?</Typography>
          )}
          {isFinancingOrder && (
            <Alert severity="warning">
              Financing processing fees will be retained. The customer refund will be the Stripe payment amount minus the Affirm/Klarna fee.
            </Alert>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={() => setConfirmOpen(false)} disabled={isRefunding}>
          Cancel
        </Button>
        <Button variant="contained" color="error" onClick={() => void handleConfirmRefund()} disabled={isRefunding}>
          {isManualOrder ? 'Yes, mark refunded' : 'Yes, refund'}
        </Button>
      </DialogActions>
    </Dialog>
    <Dialog
      open={rollbackConfirmOpen}
      onClose={() => {
        if (isRollingBack) return;
        setRollbackConfirmOpen(false);
        setRollbackTypedOrderNumber('');
      }}
    >
      <DialogTitle>Roll back order</DialogTitle>
      <DialogContent>
        <Stack direction="column" sx={{ gap: 1.5, pt: 0.5 }}>
          <Alert severity="error">
            This permanently deletes the order{order.status === 'paid' ? ' — it issues a Stripe refund and restores inventory first' : ''}. This cannot be undone.
          </Alert>
          {!order.isSandbox && (
            <>
              <Typography>
                This is a <strong>LIVE</strong> order, not a sandbox test order. Type the order number{' '}
                <strong>{displayOrderNumber}</strong> below to confirm.
              </Typography>
              <TextField
                size="small"
                fullWidth
                value={rollbackTypedOrderNumber}
                onChange={(event) => setRollbackTypedOrderNumber(event.target.value)}
                placeholder={displayOrderNumber}
                autoFocus
              />
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button
          onClick={() => {
            setRollbackConfirmOpen(false);
            setRollbackTypedOrderNumber('');
          }}
          disabled={isRollingBack}
        >
          Cancel
        </Button>
        <Button
          variant="contained"
          color="error"
          onClick={() => void handleConfirmRollback()}
          disabled={
            isRollingBack
            || (!order.isSandbox && rollbackTypedOrderNumber.trim().toUpperCase() !== displayOrderNumber.toUpperCase())
          }
        >
          Yes, roll back
        </Button>
      </DialogActions>
    </Dialog>
    <Dialog open={accountFundsOpen} onClose={closeAccountFundsDialog} fullWidth maxWidth="sm">
      <DialogTitle>Add funds to buckets</DialogTitle>
      <DialogContent>
        <Stack direction="column" sx={{ gap: 2, pt: 1 }}>
          {accountFundsError && <Alert severity="error">{accountFundsError}</Alert>}
          <Stack sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <Typography variant="subtitle2" sx={{ color: 'text.secondary' }}>
              Order Total
            </Typography>
            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
              {currencyFormat(order.totalCents / 100)}
            </Typography>
          </Stack>
          <Stack sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <Typography variant="subtitle2" sx={{ color: 'text.secondary' }}>
              Cost Basis
            </Typography>
            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
              {currencyFormat(adjustedCostBasisAmount)}
            </Typography>
          </Stack>
          <TextField
            fullWidth
            required
            type="number"
            label="Adjusted Cost Basis:"
            value={accountFundsForm.adjustedCostBasis}
            disabled={isAccountingFunds}
            onChange={(event) => setAccountFundsForm((current) => ({ ...current, adjustedCostBasis: event.target.value }))}
            inputProps={{ min: 0, step: 0.01 }}
          />
          <TextField
            fullWidth
            required
            type="number"
            label="Used/Local Funds:"
            value={accountFundsForm.usedLocalFunds}
            disabled={isAccountingFunds}
            onChange={(event) => setAccountFundsForm((current) => ({ ...current, usedLocalFunds: event.target.value }))}
            inputProps={{ min: 0, step: 0.01 }}
          />
          <TextField
            fullWidth
            required
            type="number"
            label="Mfr/Wholesale Funds:"
            value={accountFundsForm.mfrWholesaleFunds}
            disabled={isAccountingFunds}
            onChange={(event) => setAccountFundsForm((current) => ({ ...current, mfrWholesaleFunds: event.target.value }))}
            inputProps={{ min: 0, step: 0.01 }}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={closeAccountFundsDialog} disabled={isAccountingFunds}>
          Cancel
        </Button>
        <Button variant="contained" onClick={() => void handleAccountFundsSave()} disabled={isAccountingFunds}>
          {isAccountingFunds ? 'Saving...' : 'Save'}
        </Button>
      </DialogActions>
    </Dialog>
    <Dialog open={resultOpen} onClose={() => setResultOpen(false)}>
      <DialogTitle>{result?.severity === 'success' ? 'Refund complete' : 'Refund failed'}</DialogTitle>
      <DialogContent>
        {result && <Alert severity={result.severity}>{result.message}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button variant="contained" onClick={() => setResultOpen(false)}>
          OK
        </Button>
      </DialogActions>
    </Dialog>
    </>
  );
};

const PriceSummaryRow = ({ label, value }: { label: string; value: number | string }) => {
  const { currencyFormat } = useNumberFormat();

  return (
    <Stack sx={{ justifyContent: 'space-between', alignItems: 'center', color: 'text.secondary' }}>
      <Typography variant="subtitle2" sx={{ fontWeight: 'bold' }}>
        {label}
      </Typography>
      <Typography variant="subtitle2">{typeof value === 'number' ? currencyFormat(value) : value}</Typography>
    </Stack>
  );
};

export default OrderManagerItem;
