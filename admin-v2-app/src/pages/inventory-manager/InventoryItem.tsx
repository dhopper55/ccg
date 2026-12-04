import { ChangeEvent, MouseEvent, ReactNode, Ref, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  Alert,
  Autocomplete,
  Avatar,
  Box,
  Button,
  ButtonBase,
  Checkbox,
  Chip,
  CircularProgress,
  Collapse,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  FormControlLabel,
  IconButton,
  InputAdornment,
  MenuItem,
  Paper,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import Grid from '@mui/material/Grid';
import { useSnackbar } from 'notistack';
import QRCode from 'qrcode';
import type { PDFDocument as PdfLibDocument, PDFForm, PDFFont } from 'pdf-lib';
import liberationSansBoldUrl from 'pdfjs-dist/standard_fonts/LiberationSans-Bold.ttf?url';
import liberationSansRegularUrl from 'pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf?url';
import IconifyIcon from 'components/base/IconifyIcon';
import paths from 'routes/paths';
import { downloadImagesAsZip } from 'lib/imageZip';
import {
  analysisHtmlToText,
  buildClaudeItemPrompt,
  claudePasteBoxSx,
  copyTextToClipboard,
  MERCHANT_CENTER_CATEGORY_OPTIONS,
  parseClaudeItemPaste,
  type ClaudeDesktopFields,
  type ClaudeListing,
} from 'lib/claudeDesktopAnalysis';
import ClaudeQueueBar from 'components/common/ClaudeQueueBar';
import { useEvalFocusPing } from 'lib/evalConnector';
import { formatOrderNumber } from 'lib/utils';
import ReverbListingWizard from './ReverbListingWizard';
import ReverbShippingDialog from './ReverbShippingDialog';
import GxListingWizard from './GxListingWizard';
import EbayListingWizard from './EbayListingWizard';
import { getGxListingUrl, gxStatusLabel } from 'lib/gearExchange';
import SoldOrderDialog, { type SoldOrderDialogItem } from './SoldOrderDialog';

type InventoryItemRecord = {
  id: string;
  sourceListingId?: string | null;
  ccgNumber: string;
  imageUrl: string;
  imageUrls?: string[];
  images?: InventoryImageRecord[];
  tags?: string[];
  videoUrl?: string;
  saleTitle?: string;
  regularPrice?: number | null;
  salePrice?: number | null;
  condition?: string;
  allowShipping?: boolean;
  fixedShippingAmount?: number;
  salesTaxIncluded?: boolean;
  saleDescription?: string;
  clearance?: boolean;
  bullet1Text?: string;
  bullet1Danger?: boolean;
  bullet1Highlight?: boolean;
  bullet2Text?: string;
  bullet2Danger?: boolean;
  bullet2Highlight?: boolean;
  bullet3Text?: string;
  bullet3Danger?: boolean;
  bullet3Highlight?: boolean;
  bullet4Text?: string;
  bullet4Danger?: boolean;
  bullet4Highlight?: boolean;
  bullet5Text?: string;
  bullet5Danger?: boolean;
  bullet5Highlight?: boolean;
  bullet6Text?: string;
  bullet6Danger?: boolean;
  bullet6Highlight?: boolean;
  barcode?: string;
  merchantCenterCatCode?: string | null;
  title: string;
  categoryId?: number | null;
  categoryName?: string;
  categoryPath?: string;
  secondaryCategoryId?: number | null;
  secondaryCategoryName?: string;
  secondaryCategoryPath?: string;
  purchaseLotId?: number | null;
  brand?: string;
  queue?: string;
  yearRange?: string;
  model?: string;
  finish?: string;
  repairNotes?: string;
  originalListingDesc?: string;
  purchasedDate?: string;
  quantity?: number | null;
  unitPurchasePrice?: number | null;
  mapPrice?: number | null;
  privatePartyValue?: number | null;
  miles?: number | null;
  minutesSpent?: number | null;
  shipCost?: number | null;
  purchaseNotes?: string;
  aiAnalysisText?: string;
  serialNumber?: string;
  weightLbs?: string;
  neckProfile?: string;
  neckThickness?: string;
  nutWidth?: string;
  width12Fret?: string;
  fretboardRadius?: string;
  twelveFretAction?: string;
  isActive?: boolean;
  isMarked?: boolean;
  isPersonal?: boolean;
  isConsignment?: boolean;
  isRented?: boolean;
  isCustom?: boolean;
  forSale?: boolean;
  onlyInStore?: boolean;
  metaStore?: boolean;
  salesChannelCcg?: boolean;
  salesChannelReverb?: boolean;
  reverbListingId?: string | null;
  fbListingId?: string | null;
  clListingId?: string | null;
  clPostType?: 'owner' | 'dealer' | null;
  clPostedAt?: string | null;
  salesChannelGearExchange?: boolean;
  gxListing?: GxListingInfo | null;
  ebayListing?: EbayListingInfo | null;
  offerUpListingId?: string | null;
  salesChannelEbay?: boolean;
  salesChannelNextdoor?: boolean;
  salesChannelOther?: boolean;
  forSaleDate?: string | null;
  isSold?: boolean;
  qtySold?: number | null;
  soldDate?: string | null;
  soldAmount?: number | null;
  sellNotes?: string;
  soldShipCostAccounted?: boolean;
  tagReprint?: boolean;
  storageLocationId?: number | null;
  storageLocation?: string;
};

type InventoryRecordResponse = {
  record?: InventoryItemRecord;
  message?: string;
};

type ListingRecordResponse = {
  id: string;
  fields?: {
    title?: string;
    category?: string;
    brand?: string;
    year?: string;
    model?: string;
    finish?: string;
    description?: string;
    ai_analysis_text?: string;
    image_url?: string;
    photos?: string;
  };
  message?: string;
};

type SaveResponse = {
  ok?: boolean;
  id?: string | number;
  ccgNumber?: string;
  message?: string;
  duplicateSuppressed?: boolean;
  becameSold?: boolean;
  splitSale?: boolean;
  soldId?: string | number | null;
  soldCcgNumber?: string;
};

type UpcLookupResponse = {
  found?: boolean;
  barcode?: string;
  source?: string;
  title?: string;
  description?: string;
  features?: string[];
  attributes?: Record<string, string>;
  images?: string[];
  item_no?: string | null;
  brand_desc?: string | null;
  brand?: string | null;
  map?: string | null;
  msrp?: string | null;
  dealer_cost?: string | null;
  mfr_price_list?: unknown;
  clean_title?: string;
  clean_description?: string;
  clean_bullets?: string[];
  message?: string;
  raw?: unknown;
};

type NextCcgNumberResponse = {
  ccgNumber?: string;
  message?: string;
};

type FormState = {
  ccgNumber: string;
  quantity: number;
  videoUrl: string;
  saleTitle: string;
  regularPrice: string;
  salePrice: string;
  condition: string;
  allowShipping: boolean;
  fixedShippingAmount: string;
  salesTaxIncluded: boolean;
  saleDescription: string;
  clearance: boolean;
  bullet1Text: string;
  bullet1Danger: boolean;
  bullet1Highlight: boolean;
  bullet2Text: string;
  bullet2Danger: boolean;
  bullet2Highlight: boolean;
  bullet3Text: string;
  bullet3Danger: boolean;
  bullet3Highlight: boolean;
  bullet4Text: string;
  bullet4Danger: boolean;
  bullet4Highlight: boolean;
  bullet5Text: string;
  bullet5Danger: boolean;
  bullet5Highlight: boolean;
  bullet6Text: string;
  bullet6Danger: boolean;
  bullet6Highlight: boolean;
  barcode: string;
  title: string;
  merchantCenterCatCode: string;
  categoryId: string;
  secondaryCategoryId: string;
  purchaseLotId: string;
  brand: string;
  queue: string;
  yearRange: string;
  model: string;
  finish: string;
  repairNotes: string;
  originalListingDesc: string;
  purchasedDate: string;
  unitPurchasePrice: string;
  mapPrice: string;
  privatePartyValue: string;
  miles: string;
  minutesSpent: string;
  shipCost: string;
  purchaseNotes: string;
  aiAnalysisText: string;
  serialNumber: string;
  weightLbs: string;
  neckProfile: string;
  neckThickness: string;
  nutWidth: string;
  width12Fret: string;
  fretboardRadius: string;
  twelveFretAction: string;
  isActive: boolean;
  isMarked: boolean;
  isPersonal: boolean;
  isConsignment: boolean;
  isRented: boolean;
  isCustom: boolean;
  forSale: boolean;
  onlyInStore: boolean;
  metaStore: boolean;
  salesChannelCcg: boolean;
  salesChannelReverb: boolean;
  reverbListingId: string | null;
  fbListingId: string;
  clListingId: string;
  clPostType: '' | 'owner' | 'dealer';
  clPostedAt: string;
  salesChannelGearExchange: boolean;
  offerUpListingId: string;
  salesChannelEbay: boolean;
  salesChannelNextdoor: boolean;
  salesChannelOther: boolean;
  isSold: boolean;
  qtySold: number;
  soldAmount: string;
  sellNotes: string;
  soldShipCostAccounted: boolean;
  subscriptionId: string;
  saleUrl: string;
  saleZip: string;
  storageLocationId: string;
  soldChannel: string;
  tagReprint: boolean;
};

const INVENTORY_MAX_IMAGES = 20;

const SALE_CONDITION_OPTIONS = [
  '',
  'New',
  'Used - Like New',
  'Used - Good',
  'Used - Fair',
];

const INVENTORY_QUEUE_OPTIONS = [
  'Triage',
  'Repair',
  'To Sell',
  'For Sale',
  'Sold',
  'Rented',
  'Parking Lot',
] as const;

// MERCHANT_CENTER_CATEGORY_OPTIONS lives in shared/claude-eval-rules.ts (via lib/claudeDesktopAnalysis)
// so the CCG Eval connector offers Claude the same codes.

type InventoryCategoryNode = {
  id: number;
  name: string;
  parentId: number | null;
  order: number;
  depth: number;
  path: string;
  children: InventoryCategoryNode[];
};

type InventoryCategoriesResponse = {
  tree?: InventoryCategoryNode[];
  message?: string;
};

type BarcodeFocusWindow = Window & {
  __ccgAdminBarcodeInputFocused?: boolean;
};

type InventoryCategoryOption = {
  id: string;
  name: string;
  parentId: number | null;
  label: string;
};

type InventoryImageRecord = {
  id?: string;
  url: string;
  isPrivate: boolean;
};

function todayYmd(): string {
  return new Date().toISOString().slice(0, 10);
}

function buildInventoryImageApiUrl(key: string): string {
  const params = new URLSearchParams();
  params.set('key', key);
  return `/api/inventory-image?${params.toString()}`;
}

function buildListingImageApiUrl(key: string): string {
  const params = new URLSearchParams();
  params.set('key', key);
  return `/api/listing-image?${params.toString()}`;
}

function buildCustomImageApiUrl(key: string): string {
  const params = new URLSearchParams();
  params.set('key', key);
  return `/api/listings/custom-image?${params.toString()}`;
}

function normalizeInventoryImageDisplayUrl(value: string): string {
  const raw = value.trim();
  if (!raw || raw.startsWith('/api/') || raw.startsWith('/cdn-cgi/image/') || /^https?:\/\//i.test(raw)) {
    return raw;
  }
  if (raw.startsWith('inventory-items/')) return buildInventoryImageApiUrl(raw);
  if (raw.startsWith('listing-images/')) return buildListingImageApiUrl(raw);
  if (raw.startsWith('custom-items/')) return buildCustomImageApiUrl(raw);
  return raw;
}

function normalizeImages(images: InventoryImageRecord[]): InventoryImageRecord[] {
  const seen = new Set<string>();
  const normalized = images
    .map((image) => ({
      id: image.id,
      url: typeof image.url === 'string' ? normalizeInventoryImageDisplayUrl(image.url) : '',
      isPrivate: Boolean(image.isPrivate),
    }))
    .filter((image) => image.url)
    .filter((image) => {
      if (seen.has(image.url)) return false;
      seen.add(image.url);
      return true;
    })
    .slice(0, INVENTORY_MAX_IMAGES);

  if (normalized.length > 0) {
    normalized[0] = { ...normalized[0], isPrivate: false };
  }

  return normalized;
}

function getSavableCcgNumber(value: string): string {
  const normalized = value.trim().toUpperCase();
  return /^CCG-\d{6}$/.test(normalized) ? normalized : '';
}

function createDuplicateSaleUrlSlug(value: string): string {
  const slug = sanitizeSaleUrlSlug(value);
  if (!slug) return '';
  const match = slug.match(/^(.*?)-(\d+)$/);
  if (match) {
    return `${match[1]}-${Number(match[2]) + 1}`;
  }
  return `${slug}-2`;
}

const DEFAULT_FORM: FormState = {
  ccgNumber: 'Auto-generated on save',
  quantity: 1,
  videoUrl: '',
  saleTitle: '',
  regularPrice: '',
  salePrice: '0',
  condition: '',
  allowShipping: true,
  fixedShippingAmount: '0',
  salesTaxIncluded: false,
  saleDescription: '',
  clearance: false,
  bullet1Text: '',
  bullet1Danger: false,
  bullet1Highlight: false,
  bullet2Text: '',
  bullet2Danger: false,
  bullet2Highlight: false,
  bullet3Text: '',
  bullet3Danger: false,
  bullet3Highlight: false,
  bullet4Text: '',
  bullet4Danger: false,
  bullet4Highlight: false,
  bullet5Text: '',
  bullet5Danger: false,
  bullet5Highlight: false,
  bullet6Text: '',
  bullet6Danger: false,
  bullet6Highlight: false,
  barcode: '',
  merchantCenterCatCode: '',
  title: '',
  categoryId: '',
  secondaryCategoryId: '',
  purchaseLotId: '',
  brand: '',
  queue: 'Triage',
  yearRange: '',
  model: '',
  finish: '',
  repairNotes: '',
  originalListingDesc: '',
  purchasedDate: todayYmd(),
  unitPurchasePrice: '',
  mapPrice: '',
  privatePartyValue: '0',
  miles: '0',
  minutesSpent: '0',
  shipCost: '0',
  purchaseNotes: '',
  aiAnalysisText: '',
  serialNumber: '',
  weightLbs: '',
  neckProfile: '',
  neckThickness: '',
  nutWidth: '',
  width12Fret: '',
  fretboardRadius: '',
  twelveFretAction: '',
  isActive: true,
  isMarked: false,
  isPersonal: false,
  isConsignment: false,
  isRented: false,
  isCustom: false,
  forSale: false,
  onlyInStore: false,
  metaStore: false,
  salesChannelCcg: false,
  salesChannelReverb: false,
  reverbListingId: null,
  fbListingId: '',
  clListingId: '',
  clPostType: '',
  clPostedAt: '',
  salesChannelGearExchange: false,
  offerUpListingId: '',
  salesChannelEbay: false,
  salesChannelNextdoor: false,
  salesChannelOther: false,
  isSold: false,
  qtySold: 1,
  soldAmount: '',
  sellNotes: '',
  soldShipCostAccounted: false,
  subscriptionId: '',
  saleUrl: '',
  saleZip: '80113',
  storageLocationId: '',
  soldChannel: '',
  tagReprint: false,
};

type SaleFieldsSnapshot = {
  forSale: boolean;
  salePrice: string;
  regularPrice: string;
  saleTitle: string;
  bullet1Text: string;
  bullet2Text: string;
  bullet3Text: string;
  bullet4Text: string;
  bullet5Text: string;
  bullet6Text: string;
  clearance: boolean;
};

function isSaleFieldsDirty(form: FormState, saved: SaleFieldsSnapshot): boolean {
  return (
    form.forSale !== saved.forSale ||
    form.salePrice !== saved.salePrice ||
    form.regularPrice !== saved.regularPrice ||
    form.saleTitle !== saved.saleTitle ||
    form.bullet1Text !== saved.bullet1Text ||
    form.bullet2Text !== saved.bullet2Text ||
    form.bullet3Text !== saved.bullet3Text ||
    form.bullet4Text !== saved.bullet4Text ||
    form.bullet5Text !== saved.bullet5Text ||
    form.bullet6Text !== saved.bullet6Text ||
    form.clearance !== saved.clearance
  );
}

function buildFullFormSnapshot(
  formState: FormState,
  imagesState: InventoryImageRecord[],
  tagsState: string[],
): string {
  return JSON.stringify({ form: formState, images: imagesState, tags: tagsState });
}

function buildSaleSnapshot(record: {
  forSale?: boolean;
  salePrice?: number | null;
  regularPrice?: number | null;
  saleTitle?: string;
  bullet1Text?: string;
  bullet2Text?: string;
  bullet3Text?: string;
  bullet4Text?: string;
  bullet5Text?: string;
  bullet6Text?: string;
  clearance?: boolean;
}): SaleFieldsSnapshot {
  return {
    forSale: Boolean(record.forSale),
    salePrice: record.salePrice != null ? String(record.salePrice) : '0',
    regularPrice: record.regularPrice != null ? String(record.regularPrice) : '',
    saleTitle: record.saleTitle || '',
    bullet1Text: record.bullet1Text || '',
    bullet2Text: record.bullet2Text || '',
    bullet3Text: record.bullet3Text || '',
    bullet4Text: record.bullet4Text || '',
    bullet5Text: record.bullet5Text || '',
    bullet6Text: record.bullet6Text || '',
    clearance: Boolean(record.clearance),
  };
}

const notesFieldSx = {
  '& .MuiInputBase-root.MuiInputBase-multiline': {
    pt: 2.25,
    pb: 1.25,
  },
  '& .MuiInputBase-inputMultiline': {
    lineHeight: 1.5,
  },
};

// Collapsible page sections. Open state resets per item (see initial rules in the component).
type SectionKey = 'otherCosts' | 'extDesc' | 'aiAnalysis' | 'selling' | 'specs' | 'sold';

const SPEC_FIELD_KEYS = [
  'weightLbs',
  'neckProfile',
  'neckThickness',
  'nutWidth',
  'width12Fret',
  'fretboardRadius',
  'twelveFretAction',
] as const;

function formatSummaryMoney(value: string): string | null {
  const amount = Number.parseFloat(value);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return `$${Number.isInteger(amount) ? amount : amount.toFixed(2)}`;
}

const CLOSED_SECTIONS: Record<SectionKey, boolean> = {
  otherCosts: false,
  extDesc: false,
  aiAnalysis: false,
  selling: false,
  specs: false,
  sold: false,
};

function SectionSummaryText({ children }: { children: ReactNode }) {
  return (
    <Typography variant="body2" noWrap sx={{ color: 'text.secondary', minWidth: 0 }}>
      {children}
    </Typography>
  );
}

// A one-line header (chevron, title, short summary) that expands to show its content.
// `action` sits on the right of the header, outside the toggle.
function CollapsibleSection({
  title,
  summary,
  open,
  onToggle,
  action,
  sectionRef,
  children,
}: {
  title: string;
  summary?: ReactNode;
  open: boolean;
  onToggle: () => void;
  action?: ReactNode;
  sectionRef?: Ref<HTMLDivElement>;
  children: ReactNode;
}) {
  return (
    <Paper
      ref={sectionRef}
      variant="outlined"
      sx={{ borderRadius: 3, bgcolor: 'background.default', scrollMarginTop: 96 }}
    >
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1, pr: action ? 1.5 : 0 }}>
        <ButtonBase
          onClick={onToggle}
          aria-expanded={open}
          sx={{
            flex: 1,
            minWidth: 0,
            justifyContent: 'flex-start',
            gap: 1,
            px: 2,
            py: 1.25,
            minHeight: 48,
            textAlign: 'left',
            borderRadius: 3,
          }}
        >
          <IconifyIcon
            icon={open ? 'material-symbols:expand-less-rounded' : 'material-symbols:expand-more-rounded'}
            fontSize={20}
            style={{ flexShrink: 0 }}
          />
          <Typography
            variant="overline"
            sx={{ color: 'text.secondary', letterSpacing: 0.6, lineHeight: 1.5, flexShrink: 0 }}
          >
            {title}
          </Typography>
          {summary ? (
            <Box sx={{ minWidth: 0, flex: 1, display: 'flex', alignItems: 'center', gap: 1, overflow: 'hidden' }}>
              {summary}
            </Box>
          ) : null}
        </ButtonBase>
        {action}
      </Stack>
      <Collapse in={open} timeout="auto">
        <Box sx={{ px: { xs: 2, md: 2.5 }, pt: 1, pb: 2.5 }}>{children}</Box>
      </Collapse>
    </Paper>
  );
}

// An on/off flag shown as a pill: filled when on. Without onChange it is read-only.
function FlagChip({
  label,
  checked,
  onChange,
  tooltip,
}: {
  label: string;
  checked: boolean;
  onChange?: (next: boolean) => void;
  tooltip?: string;
}) {
  const chip = (
    <Chip
      label={label}
      size="small"
      role="checkbox"
      aria-checked={checked}
      aria-readonly={onChange ? undefined : true}
      onClick={onChange ? () => onChange(!checked) : undefined}
      color={checked ? 'primary' : 'default'}
      variant={checked ? 'filled' : 'outlined'}
      icon={
        <IconifyIcon
          icon={
            onChange
              ? checked
                ? 'material-symbols:check-rounded'
                : 'material-symbols:add-rounded'
              : 'material-symbols:lock-outline'
          }
          fontSize={15}
        />
      }
      sx={{ fontWeight: 600, height: 30, px: 0.5, cursor: onChange ? 'pointer' : 'default' }}
    />
  );
  return tooltip ? (
    <Tooltip title={tooltip}>
      <span>{chip}</span>
    </Tooltip>
  ) : (
    chip
  );
}

type PhotoAnalysisFields = {
  title: string;
  brand: string;
  model: string;
  finish: string;
  yearRange: string;
  serialNumber: string;
  categoryId: string;
  secondaryCategoryId: string;
  merchantCenterCatCode: string;
  privatePartyValue: number | null;
};

// Fill the form from a photo analysis. AI Analysis is replaced when the reply has one; other fields are
// only filled when blank unless overwrite is on (see the title rule below). Queue and Unit Cost are set the way new
// items are entered (To Sell, $1) but never replace a value that was already chosen.
function applyPhotoAnalysis(
  current: FormState,
  analysisHtml: string,
  fields: PhotoAnalysisFields,
  dialogTitle: string,
  overwrite: boolean,
  replaceTitle: boolean,
): { next: FormState; filled: string[] } {
  // An empty analysis (only the JSON block was pasted) leaves AI Analysis as it was.
  const next = analysisHtml.trim() ? { ...current, aiAnalysisText: analysisHtml } : { ...current };
  const filled = analysisHtml.trim() ? ['AI Analysis'] : [];
  const canFill = (value: string) => overwrite || !value.trim() || Number(value) === 0;

  // Title becomes "{Brand} {Model}" on the first analysis (AI Analysis still empty), when the
  // title is blank, or on a re-run with overwrite + replaceTitle. A blank title with no
  // brand/model falls back to the dialog title or Claude's suggested title.
  const brandModelTitle = fields.brand && fields.model ? `${fields.brand} ${fields.model}` : '';
  const isFirstAnalysis = !current.aiAnalysisText.trim();
  const titleIsBlank = !current.title.trim();
  if (brandModelTitle && (isFirstAnalysis || titleIsBlank || (overwrite && replaceTitle))) {
    if (brandModelTitle !== current.title) {
      next.title = brandModelTitle;
      filled.push('Title');
    }
  } else if (titleIsBlank && (dialogTitle || fields.title)) {
    next.title = dialogTitle || fields.title;
    filled.push('Title');
  }

  const textFields: Array<[keyof FormState & ('brand' | 'model' | 'finish' | 'yearRange' | 'serialNumber'), string, string]> = [
    ['brand', fields.brand, 'Brand'],
    ['yearRange', fields.yearRange, 'Year'],
    ['model', fields.model, 'Model'],
    ['finish', fields.finish, 'Finish'],
    ['serialNumber', fields.serialNumber, 'Serial Number'],
  ];
  textFields.forEach(([key, value, label]) => {
    if (value && value !== current[key] && (overwrite || !current[key].trim())) {
      next[key] = value;
      filled.push(label);
    }
  });

  if (fields.categoryId && fields.categoryId !== current.categoryId && (overwrite || !current.categoryId)) {
    next.categoryId = fields.categoryId;
    next.secondaryCategoryId = fields.secondaryCategoryId;
    filled.push('Category');
  } else if (
    fields.secondaryCategoryId
    && fields.categoryId === current.categoryId
    && (overwrite || !current.secondaryCategoryId)
  ) {
    next.secondaryCategoryId = fields.secondaryCategoryId;
  }
  if (
    fields.merchantCenterCatCode
    && fields.merchantCenterCatCode !== current.merchantCenterCatCode
    && (overwrite || !current.merchantCenterCatCode)
  ) {
    next.merchantCenterCatCode = fields.merchantCenterCatCode;
    filled.push('Merchant Center Category');
  }
  if (fields.privatePartyValue != null && canFill(current.privatePartyValue)) {
    next.privatePartyValue = String(fields.privatePartyValue);
    filled.push('Private Party Value');
  }
  if (current.queue === 'Triage') {
    next.queue = 'To Sell';
    filled.push('Queue');
  }
  if (!current.unitPurchasePrice.trim() || Number(current.unitPurchasePrice) === 0) {
    next.unitPurchasePrice = '1';
    filled.push('Unit Cost');
  }
  return { next, filled };
}

function buildHtmlPreviewNode(html: string, emptyLabel: string, onClick: () => void) {
  const trimmed = html.trim();
  return (
    <Box
      role="button"
      tabIndex={0}
      aria-label="Open AI Analysis editor"
      onClick={onClick}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onClick();
        }
      }}
      sx={{
        width: 1,
        minHeight: 120,
        maxHeight: 120,
        overflow: 'hidden',
        borderRadius: 3,
        p: 2.5,
        border: '1px solid',
        borderColor: 'divider',
        bgcolor: 'background.default',
        color: trimmed ? 'text.primary' : 'text.disabled',
        cursor: 'pointer',
        '&:hover': {
          borderColor: 'primary.main',
        },
        '&:focus-visible': {
          outline: 'none',
          borderColor: 'primary.main',
          boxShadow: (theme) => `0 0 0 2px ${theme.palette.primary.main}`,
        },
        '& p, & ul, & ol, & blockquote, & h3, & h4': {
          mt: 0,
          mb: 1,
        },
        '& ul, & ol': {
          pl: 2.5,
        },
      }}
    >
      <Typography variant="body2" sx={{ color: 'text.secondary', mb: 1 }}>
        AI Analysis (click to view/edit)
      </Typography>
      {trimmed ? (
        <Box
          sx={{
            color: 'text.primary',
            fontSize: '0.95rem',
            lineHeight: 1.6,
            overflowWrap: 'anywhere',
            wordBreak: 'break-word',
          }}
          dangerouslySetInnerHTML={{ __html: trimmed }}
        />
      ) : (
        <Typography variant="body2" sx={{ color: 'text.disabled', lineHeight: 1.6 }}>
          {emptyLabel}
        </Typography>
      )}
    </Box>
  );
}

type TagTextColor = 'black' | 'red' | 'blue';

const TAG_TEMPLATE_NO_SALE = '/templates/ccg_label_large_no_sale.pdf';
const TAG_TEMPLATE_ON_SALE = '/templates/ccg_label_large_on_sale.pdf';
const GUITAR_LISTING_TEMPLATE_URL = '/templates/guitar-listing-template.txt';
const GUITAR_PACKAGE_TEMPLATE_URL = '/templates/guitar-package-template.txt';
const TAG_TITLE_MAX_WIDTH = 292;
const TAG_TITLE_FONT_SIZE = 14;
const SHOP_ORIGIN = 'https://www.coalcreekguitars.com';
const SHOP_BASE_PATH = '/guitars-and-gear-for-sale';
const CODE_128_PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

function getBarcodeValidationError(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return 'Barcode is required.';
  if (!/^\d+$/.test(trimmed)) return 'Barcode must be numeric only.';
  if (trimmed.length < 8 || trimmed.length > 20) return 'Barcode must be 8 to 20 digits.';
  return null;
}

function parseTagPrice(value: string): number | null {
  const normalized = value.replace(/[^0-9.]/g, '');
  if (!normalized) return null;
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatMoney(value: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2,
  }).format(value);
}

function slugifyShopCategory(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function buildShopProductUrl(categoryName: string, saleUrlSlug: string): string | null {
  const categorySlug = slugifyShopCategory(categoryName);
  const productSlug = saleUrlSlug.trim();
  if (!categorySlug || !productSlug) return null;
  return `${SHOP_ORIGIN}${SHOP_BASE_PATH}/${categorySlug}/${productSlug}`;
}

function sanitizeSaleUrlSlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// Listing text pasted from AI output often starts with a "Title:" label, which ended up in sale
// titles and product URLs (e.g. /guitar/title-ibanez-...). Drop it.
function stripTitleLabel(value: string): string {
  return value.replace(/^\s*title\s*[:\-–—]\s*/i, '');
}

function generateSaleUrlSlugFromTitle(value: string): string {
  return sanitizeSaleUrlSlug(stripTitleLabel(value));
}

// Add to FBM: false = the original ccg-fbm-sync flow (copy a terminal command, run it locally,
// saves a Facebook draft). true = queue an fbm.add job for the CCG Agent, which publishes.
// The CCG Agent's FBM module is paused (2026-11-25) — see ccg-agent/ARCHITECTURE.md §0.
const FBM_VIA_AGENT = false;

// CCG Agent Facebook jobs for this item (GET /api/admin-v2/agent/fbm/items/:id/status).
type FbmJobSummary = {
  id: string;
  type: string;
  status: 'queued' | 'claimed' | 'done' | 'failed' | 'cancelled';
  error: string | null;
  createdAt: number;
  finishedAt: number | null;
};

type FbmItemStatus = {
  add: FbmJobSummary | null;
  update: FbmJobSummary | null;
  addPending: boolean;
  outOfSync: { since: number; error: string | null } | null;
};

function getFbmListingUrl(fbListingId: string): string | null {
  const value = fbListingId.trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  return `https://www.facebook.com/marketplace/item/${encodeURIComponent(value)}/`;
}

// Craigslist post ids are numeric; a bare id resolves through this classic-format link
// (Craigslist 301s it to the post) — but only with the right category code: msg for
// musical instruments by owner, msd by dealer (the other one 404s). A pasted link is opened
// as-is until the save turns it into the id.
function getClListingUrl(clListingId: string, clPostType: string): string | null {
  const value = clListingId.trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  if (!/^\d+$/.test(value)) return null;
  return `https://denver.craigslist.org/${clPostType === 'dealer' ? 'msd' : 'msg'}/d/x/${value}.html`;
}

function ClListingLink({ clListingId, clPostType }: { clListingId: string; clPostType: string }) {
  const url = getClListingUrl(clListingId, clPostType);
  if (!url) return null;
  return (
    <Tooltip title="Open Craigslist post">
      <IconButton
        size="small"
        component="a"
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Open Craigslist post"
      >
        <Box component="img" src="/images/cl.png" alt="" sx={{ width: 20, height: 20 }} />
      </IconButton>
    </Tooltip>
  );
}

// OfferUp listing ids are the last part of offerup.com/item/detail/<id>. A pasted link is opened
// as-is until the save turns it into the id.
function getOfferUpListingUrl(offerUpListingId: string): string | null {
  const value = offerUpListingId.trim();
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  if (!/^[A-Za-z0-9-]+$/.test(value)) return null;
  return `https://offerup.com/item/detail/${value}`;
}

function OfferUpListingLink({ offerUpListingId }: { offerUpListingId: string }) {
  const url = getOfferUpListingUrl(offerUpListingId);
  if (!url) return null;
  return (
    <Tooltip title="Open OfferUp listing">
      <IconButton
        size="small"
        component="a"
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Open OfferUp listing"
      >
        <Box component="img" src="/images/offerup.svg" alt="" sx={{ width: 20, height: 20 }} />
      </IconButton>
    </Tooltip>
  );
}

function FbmListingLink({ fbListingId }: { fbListingId: string }) {
  const url = getFbmListingUrl(fbListingId);
  if (!url) return null;
  return (
    <Tooltip title="Open FBM listing">
      <IconButton
        size="small"
        component="a"
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Open Facebook Marketplace listing"
      >
        <Box component="img" src="/images/fb.png" alt="" sx={{ width: 20, height: 20 }} />
      </IconButton>
    </Tooltip>
  );
}

function ReverbListingLink({ reverbListingId }: { reverbListingId: string }) {
  return (
    <Tooltip title="Open Reverb listing">
      <IconButton
        size="small"
        component="a"
        href={`https://reverb.com/item/${encodeURIComponent(reverbListingId)}`}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Open Reverb listing"
      >
        <Box component="img" src="/images/reverb-icon.svg" alt="" sx={{ width: 18, height: 18 }} />
      </IconButton>
    </Tooltip>
  );
}

// The item's eBay listing (system-managed by ebay-add / ebay-remove and Sync eBay sales).
type EbayListingInfo = {
  ebayListingId: string | null;
  ebayStatus: string | null;
  ebayPrice: number | null;
  lastError: string | null;
};

function EbayListingLink({ ebayListingId }: { ebayListingId: string }) {
  return (
    <Tooltip title="Open eBay listing">
      <IconButton
        size="small"
        component="a"
        href={`https://www.ebay.com/itm/${encodeURIComponent(ebayListingId)}`}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Open eBay listing"
      >
        <Box component="img" src="/images/ebay-icon.svg" alt="" sx={{ width: 20, height: 20 }} />
      </IconButton>
    </Tooltip>
  );
}

// The item's Gear Exchange link (system-managed by gx-add / gx-remove and GX webhooks).
type GxListingInfo = {
  gxListingId: number;
  gxStatus: string | null;
  payoutMethod: string | null;
  imagesPending: boolean;
  lastError: string | null;
  autoRelist: boolean;
};

function GxListingLink({ gxListingId, title, brand }: { gxListingId: number; title: string; brand: string }) {
  return (
    <Tooltip title="Open Gear Exchange listing">
      <IconButton
        size="small"
        component="a"
        href={getGxListingUrl(gxListingId, title, brand)}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Open Gear Exchange listing"
      >
        <Box component="img" src="/images/gx-icon.svg" alt="" sx={{ width: 18, height: 18 }} />
      </IconButton>
    </Tooltip>
  );
}

function getForSaleValidationError(formState: FormState): string | null {
  if (!formState.forSale) return null;
  if (!formState.saleTitle.trim()) return 'Sale Details Title is required when For Sale is checked.';
  if ((parseTagPrice(formState.salePrice) ?? 0) <= 0) {
    return 'Sale Details Sale Price is required when For Sale is checked.';
  }
  if ((parseTagPrice(formState.regularPrice) ?? 0) <= 0) {
    return 'Sale Details Regular Price is required when For Sale is checked.';
  }
  if (!formState.condition.trim()) return 'Sale Details Condition is required when For Sale is checked.';
  if (!formState.saleDescription.trim()) {
    return 'Sale Details Description is required when For Sale is checked.';
  }
  const hasSaleBullet = [
    formState.bullet1Text,
    formState.bullet2Text,
    formState.bullet3Text,
    formState.bullet4Text,
    formState.bullet5Text,
    formState.bullet6Text,
  ].some((bulletText) => bulletText.trim());
  if (!hasSaleBullet) return 'At least one Sale Details bullet is required when For Sale is checked.';
  if (!formState.saleUrl.trim()) return 'Sale URL Slug is required when For Sale is checked.';
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(formState.saleUrl.trim())) {
    return 'Sale URL Slug can only use lowercase letters, numbers, and hyphens.';
  }
  if (!formState.saleZip.trim()) return 'Sale Details ZIP is required when For Sale is checked.';
  return null;
}

function formatTagPrice(value: number | null): string {
  if (value == null) return '';
  const cents = Math.round(value * 100);
  const hasCents = Math.abs(cents % 100) !== 0;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0,
  }).format(cents / 100);
}

function replaceTemplatePrice(template: string, value: string): string {
  const price = parseTagPrice(value);
  if (price == null) return template.replaceAll('$<PRICE>', '').replaceAll('<PRICE>', '');

  const numberText = formatTagPrice(price);
  return template
    .replaceAll('$<PRICE>', numberText)
    .replaceAll('<PRICE>', numberText);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function removeBrandFromModel(title: string, brand: string): string {
  const normalizedTitle = title.trim();
  const normalizedBrand = brand.trim();
  if (!normalizedTitle || !normalizedBrand) return normalizedTitle;
  return normalizedTitle
    .replace(new RegExp(`\\b${escapeRegExp(normalizedBrand)}\\b`, 'ig'), '')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildUpcAttributeLines(data: UpcLookupResponse): string[] {
  const lines: string[] = [];
  const pushLine = (label: string, value: unknown) => {
    const text = typeof value === 'string' ? value.trim() : '';
    if (!text) return;
    const line = `${label}: ${text}`;
    if (!lines.includes(line)) lines.push(line);
  };

  Object.entries(data.attributes || {}).forEach(([key, value]) => {
    if (!['color', 'weight', 'size'].includes(key.toLowerCase())) return;
    const label = key
      .replace(/[_-]+/g, ' ')
      .replace(/\b\w/g, (char) => char.toUpperCase());
    pushLine(label, value);
  });

  return lines;
}

function appendAttributeLines(description: string, attributeLines: string[]): string {
  const base = description.trim();
  if (attributeLines.length === 0) return base;
  return [base, ...attributeLines.map((line) => `- ${line}`)].filter(Boolean).join('\n');
}

function truncateBulletText(value: string): string {
  const trimmed = value.trim();
  return trimmed.length <= 60 ? trimmed : `${trimmed.slice(0, 57).trimEnd()}...`;
}

function parsePopulatedPrice(value: string | null | undefined): number | null {
  const parsed = parseTagPrice(value || '');
  return parsed != null && parsed > 0 ? parsed : null;
}

function replaceLinePlaceholder(template: string, placeholder: string, value: string): string {
  if (value.trim()) return template.replaceAll(placeholder, value);

  const linePattern = new RegExp(`^.*${escapeRegExp(placeholder)}.*(?:\\r?\\n|$)`, 'gm');
  return template.replace(linePattern, '');
}

function buildListingBulletText(value: string): string {
  const trimmed = value.trim();
  return trimmed ? `• ${trimmed}` : '';
}

function truncateToPdfWidth(text: string, font: PDFFont, fontSize: number, maxWidth: number): string {
  const normalized = text.trim();
  if (font.widthOfTextAtSize(normalized, fontSize) <= maxWidth) return normalized;

  let output = '';
  for (const char of normalized) {
    const next = `${output}${char}`;
    if (font.widthOfTextAtSize(`${next}...`, fontSize) > maxWidth) break;
    output = next;
  }
  return output.trimEnd() ? `${output.trimEnd()}...` : '';
}

function splitTitleForTag(title: string, font: PDFFont): { title1: string; title2: string } {
  const words = title.trim().split(/\s+/).filter(Boolean);
  let title1 = '';
  let index = 0;

  while (index < words.length) {
    const next = [title1, words[index]].filter(Boolean).join(' ');
    if (font.widthOfTextAtSize(next, TAG_TITLE_FONT_SIZE) > TAG_TITLE_MAX_WIDTH) break;
    title1 = next;
    index += 1;
  }

  if (!title1 && words[0]) {
    title1 = truncateToPdfWidth(words[0], font, TAG_TITLE_FONT_SIZE, TAG_TITLE_MAX_WIDTH);
    index = 1;
  }

  return {
    title1,
    title2: truncateToPdfWidth(words.slice(index).join(' '), font, TAG_TITLE_FONT_SIZE, TAG_TITLE_MAX_WIDTH),
  };
}

function bulletTextColor(danger: boolean, highlight: boolean): TagTextColor {
  if (danger && !highlight) return 'red';
  if (highlight && !danger) return 'blue';
  return 'black';
}

function hasAnySaleBulletText(formState: FormState): boolean {
  return [
    formState.bullet1Text,
    formState.bullet2Text,
    formState.bullet3Text,
    formState.bullet4Text,
    formState.bullet5Text,
    formState.bullet6Text,
  ].some((value) => value.trim());
}

function colorDefaultAppearance(color: TagTextColor): string {
  if (color === 'red') return '1 0 0 rg';
  if (color === 'blue') return '0 0.001 0.998 rg';
  return '0 g';
}

function setPdfTextField(
  form: PDFForm,
  name: string,
  text: string,
  font: PDFFont,
  color: TagTextColor = 'black',
  visible = true,
): boolean {
  try {
    const field = form.getTextField(name);
    field.setText(text);
    field.acroField.getWidgets().forEach((widget) => {
      widget.setFlagTo(2, !visible);
      widget.setFlagTo(4, visible);
    });
    const defaultAppearance = field.acroField.getDefaultAppearance() || '';
    field.acroField.setDefaultAppearance(`${defaultAppearance}\n${colorDefaultAppearance(color)}`);
    field.updateAppearances(font);
    return true;
  } catch {
    // The no-sale and on-sale templates intentionally do not have identical fields.
    return false;
  }
}

async function fetchArrayBuffer(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Unable to load inventory tag font.');
  return response.arrayBuffer();
}

function getPdfFieldRectangle(
  form: PDFForm,
  name: string,
): { x: number; y: number; width: number; height: number } | null {
  try {
    const field = form.getTextField(name);
    return field.acroField.getWidgets()[0]?.getRectangle() ?? null;
  } catch {
    return null;
  }
}

async function drawProductQrCode(
  pdfDoc: PdfLibDocument,
  pdfForm: PDFForm,
  productUrl: string | null,
): Promise<void> {
  const fieldName = 'ProductQRCode';
  const rect = getPdfFieldRectangle(pdfForm, fieldName);
  if (!rect) return;
  if (!productUrl) return;

  const qrDataUrl = await QRCode.toDataURL(productUrl, {
    errorCorrectionLevel: 'Q',
    margin: 1,
    width: 512,
    color: {
      dark: '#000000',
      light: '#FFFFFF',
    },
  });
  const qrPngBytes = await fetch(qrDataUrl).then((response) => response.arrayBuffer());
  const qrImage = await pdfDoc.embedPng(qrPngBytes);
  const [{ rgb }] = await Promise.all([import('pdf-lib')]);
  const page = pdfDoc.getPages()[0];
  const size = Math.min(rect.width, rect.height);
  const x = rect.x + (rect.width - size) / 2;
  const y = rect.y + (rect.height - size) / 2;

  page.drawRectangle({
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
    color: rgb(1, 1, 1),
  });
  page.drawImage(qrImage, { x, y, width: size, height: size });
}

function normalizeBarcodeValue(value: string | undefined): string | null {
  const digits = (value || '').replace(/\D/g, '');
  return /^\d{8,20}$/.test(digits) ? digits : null;
}

function encodeCode128B(value: string): number[] {
  const codes = [104, ...value.split('').map((char) => char.charCodeAt(0) - 32)];
  let checksum = codes[0];
  for (let index = 1; index < codes.length; index += 1) checksum += codes[index] * index;
  codes.push(checksum % 103, 106);
  return codes;
}

async function drawProductBarcode(
  pdfDoc: PdfLibDocument,
  pdfForm: PDFForm,
  barcode: string,
): Promise<void> {
  const fieldName = 'ProductBarCode';
  const rect = getPdfFieldRectangle(pdfForm, fieldName);
  const normalizedBarcode = normalizeBarcodeValue(barcode);
  if (!rect || !normalizedBarcode) return;

  const [{ rgb }] = await Promise.all([import('pdf-lib')]);
  const page = pdfDoc.getPages()[0];
  const codes = encodeCode128B(normalizedBarcode);
  const quietZoneModules = 10;
  const moduleCount = codes.reduce(
    (sum, code) => sum + CODE_128_PATTERNS[code].split('').reduce((inner, width) => inner + Number(width), 0),
    0,
  );
  const moduleWidth = rect.width / (moduleCount + quietZoneModules * 2);

  page.drawRectangle({
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
    color: rgb(1, 1, 1),
  });
  let cursor = rect.x + quietZoneModules * moduleWidth;
  codes.forEach((code) => {
    CODE_128_PATTERNS[code].split('').forEach((widthText, index) => {
      const width = Number(widthText) * moduleWidth;
      if (index % 2 === 0) {
        page.drawRectangle({
          x: cursor,
          y: rect.y,
          width: Math.max(width * 1.02, width + 0.03),
          height: rect.height,
          color: rgb(0, 0, 0),
        });
      }
      cursor += width;
    });
  });
}

async function buildInventoryTagPdf(formState: FormState, categoryName: string): Promise<Blob> {
  const salePrice = parseTagPrice(formState.salePrice);
  const regularPrice = parseTagPrice(formState.regularPrice);
  const isOnSale = salePrice != null && regularPrice != null && salePrice > 0 && regularPrice > salePrice;
  const templateUrl = isOnSale ? TAG_TEMPLATE_ON_SALE : TAG_TEMPLATE_NO_SALE;
  const response = await fetch(templateUrl);
  if (!response.ok) throw new Error('Unable to load inventory tag template.');

  const [{ PDFDocument, rgb }, fontkitModule] = await Promise.all([
    import('pdf-lib'),
    import('@pdf-lib/fontkit'),
  ]);
  const pdfDoc = await PDFDocument.load(await response.arrayBuffer());
  const loadedFontkit = 'default' in fontkitModule ? fontkitModule.default : fontkitModule;
  pdfDoc.registerFontkit(loadedFontkit);
  const pdfForm = pdfDoc.getForm();
  const [boldFontBytes, regularFontBytes] = await Promise.all([
    fetchArrayBuffer(liberationSansBoldUrl),
    fetchArrayBuffer(liberationSansRegularUrl),
  ]);
  const boldFont = await pdfDoc.embedFont(boldFontBytes);
  const regularFont = await pdfDoc.embedFont(regularFontBytes);
  const title = splitTitleForTag(formState.saleTitle.trim() || formState.title.trim(), boldFont);
  const productUrl = buildShopProductUrl(categoryName, formState.saleUrl);
  const bullets = [
    [formState.bullet1Text, formState.bullet1Danger, formState.bullet1Highlight],
    [formState.bullet2Text, formState.bullet2Danger, formState.bullet2Highlight],
    [formState.bullet3Text, formState.bullet3Danger, formState.bullet3Highlight],
    [formState.bullet4Text, formState.bullet4Danger, formState.bullet4Highlight],
    [formState.bullet5Text, formState.bullet5Danger, formState.bullet5Highlight],
    [formState.bullet6Text, formState.bullet6Danger, formState.bullet6Highlight],
  ] as const;

  setPdfTextField(pdfForm, 'title_1', title.title1, boldFont);
  setPdfTextField(pdfForm, 'title_2', title.title2, boldFont);
  setPdfTextField(pdfForm, 'ccg_num', formState.ccgNumber.trim(), boldFont);
  setPdfTextField(pdfForm, 'sale_price', formatTagPrice(salePrice), boldFont);
  setPdfTextField(pdfForm, 'regular_price', formatTagPrice(regularPrice), regularFont);
  setPdfTextField(pdfForm, 'ProductQRCode', '', regularFont);
  setPdfTextField(pdfForm, 'ProductBarCode', '', regularFont);
  const clearanceFieldFilled = setPdfTextField(
    pdfForm,
    'txt_clearance',
    formState.clearance ? 'CLEARANCE' : '',
    boldFont,
    'red',
    formState.clearance,
  );
  if (formState.clearance && !clearanceFieldFilled) {
    pdfDoc.getPages()[0].drawText('CLEARANCE', {
      x: 162.692,
      y: 647.908,
      size: 14,
      font: boldFont,
      color: rgb(1, 0, 0),
    });
  }

  bullets.forEach(([text, danger, highlight], index) => {
    const trimmed = text.trim();
    setPdfTextField(
      pdfForm,
      `txt_bullet${index + 1}`,
      trimmed ? `● ${trimmed}` : '',
      boldFont,
      bulletTextColor(danger, highlight),
      Boolean(trimmed),
    );
  });

  await drawProductQrCode(pdfDoc, pdfForm, productUrl);
  await drawProductBarcode(pdfDoc, pdfForm, formState.barcode);

  const bytes = await pdfDoc.save();
  return new Blob([bytes], { type: 'application/pdf' });
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

const InventoryItem = () => {
  const navigate = useNavigate();
  const { enqueueSnackbar } = useSnackbar();
  const [searchParams] = useSearchParams();
  const inventoryManagerHref = `${paths.inventoryManager}${searchParams.toString() ? `?${searchParams.toString()}` : ''}`;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const saleUrlInputRef = useRef<HTMLInputElement | null>(null);
  const aiAnalysisEditorRef = useRef<HTMLDivElement | null>(null);
  const wasForSaleOnLoadRef = useRef(false);
  const savedSaleSnapshotRef = useRef<SaleFieldsSnapshot | null>(null);
  const lastSavedFullSnapshotRef = useRef<string | null>(null);
  const saleTitleWasEmptyOnFocusRef = useRef(false);
  const [form, setForm] = useState<FormState>(DEFAULT_FORM);
  const [saleUrlReadOnly, setSaleUrlReadOnly] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [sourceListingId, setSourceListingId] = useState<string | null>(null);
  const [sourceImageUrl, setSourceImageUrl] = useState<string | null>(null);
  const [images, setImages] = useState<InventoryImageRecord[]>([]);
  const [tags, setTags] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  // CCG Eval stale-save guard: when this page started loading the item. The update endpoint
  // refuses the save if Claude saved to the item after this (see claudeSavedSince in crud2.ts).
  const claudeGuardSinceRef = useRef(Date.now());
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isReverbActionPending, setIsReverbActionPending] = useState(false);
  const [fbmStatus, setFbmStatus] = useState<FbmItemStatus | null>(null);
  const [isFbmAddPending, setIsFbmAddPending] = useState(false);
  const [fbmCommandOpen, setFbmCommandOpen] = useState(false);
  const [clCommandOpen, setClCommandOpen] = useState(false);
  const [isFindingNextEval, setIsFindingNextEval] = useState(false);
  const [noEvalDialogOpen, setNoEvalDialogOpen] = useState(false);
  const [reverbWizardOpen, setReverbWizardOpen] = useState(false);
  const [reverbShippingOpen, setReverbShippingOpen] = useState(false);
  const [gxListing, setGxListing] = useState<GxListingInfo | null>(null);
  const [gxWizardOpen, setGxWizardOpen] = useState(false);
  const [ebayListing, setEbayListing] = useState<EbayListingInfo | null>(null);
  const [ebayWizardOpen, setEbayWizardOpen] = useState(false);
  const [isEbayActionPending, setIsEbayActionPending] = useState(false);
  const [isGxActionPending, setIsGxActionPending] = useState(false);
  const [isCheckingReverbShipping, setIsCheckingReverbShipping] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isGeneratingTag, setIsGeneratingTag] = useState(false);
  const [isReframing, setIsReframing] = useState(false);
  const [message, setMessage] = useState<{ severity: 'error' | 'success'; text: string } | null>(
    null,
  );
  const [reloadToken, setReloadToken] = useState(0);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [aiAnalysisDialogOpen, setAiAnalysisDialogOpen] = useState(false);
  const [aiAnalysisDraft, setAiAnalysisDraft] = useState('');
  const [photoAnalysisDialogOpen, setPhotoAnalysisDialogOpen] = useState(false);
  const [photoAnalysisTitle, setPhotoAnalysisTitle] = useState('');
  const [photoAnalysisNotes, setPhotoAnalysisNotes] = useState('');
  const [photoAnalysisOverwrite, setPhotoAnalysisOverwrite] = useState(false);
  const [photoAnalysisReplaceTitle, setPhotoAnalysisReplaceTitle] = useState(false);
  const [photoAnalysisDownloadImages, setPhotoAnalysisDownloadImages] = useState(true);
  const [photoAnalysisBuildListing, setPhotoAnalysisBuildListing] = useState(false);
  const [photoAnalysisReply, setPhotoAnalysisReply] = useState('');
  const photoAnalysisReplyRef = useRef<HTMLDivElement | null>(null);
  const [photoAnalysisPromptCopied, setPhotoAnalysisPromptCopied] = useState(false);
  const [photoAnalysisError, setPhotoAnalysisError] = useState('');
  const [profitTargetsOpen, setProfitTargetsOpen] = useState(false);
  const [wasSoldOnLoad, setWasSoldOnLoad] = useState(false);
  const [soldConfirmOpen, setSoldConfirmOpen] = useState(false);
  const [fbmSoldWarningOpen, setFbmSoldWarningOpen] = useState(false);
  const [soldOrderDialogItem, setSoldOrderDialogItem] = useState<SoldOrderDialogItem | null>(null);
  const [itemOrder, setItemOrder] = useState<{ id: string; orderNumber: string } | null>(null);
  const [duplicateConfirmOpen, setDuplicateConfirmOpen] = useState(false);
  const [isDuplicating, setIsDuplicating] = useState(false);
  const [upcLookupOpen, setUpcLookupOpen] = useState(false);
  const [upcLookupBrand, setUpcLookupBrand] = useState('DUNLOP');
  const [isUpcSearching, setIsUpcSearching] = useState(false);
  const [upcLookupData, setUpcLookupData] = useState<UpcLookupResponse | null>(null);
  const [categoryOptions, setCategoryOptions] = useState<InventoryCategoryOption[]>([]);
  const [subscriptionOptions, setSubscriptionOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [purchaseLotOptions, setPurchaseLotOptions] = useState<Array<{ id: string; name: string }>>([]);
  // From ccg_storage_locations (GET /api/admin-v2/storage-locations).
  const [storageLocationOptions, setStorageLocationOptions] = useState<
    Array<{ id: string; name: string; isActive: boolean; isDefault: boolean }>
  >([]);

  const mode = editId ? 'edit' : 'add';
  const pageTitle = mode === 'edit' ? 'Edit Inventory Item' : 'Add Inventory Item';
  const submitLabel = mode === 'edit' ? 'Save Changes' : 'Add Inventory Item';

  useEffect(() => {
    document.title = `CCG Admin | ${pageTitle}`;
  }, [pageTitle]);

  useEffect(() => {
    if (!aiAnalysisDialogOpen || !aiAnalysisEditorRef.current) return;
    aiAnalysisEditorRef.current.innerHTML = aiAnalysisDraft || '';
  }, [aiAnalysisDialogOpen, aiAnalysisDraft]);

  const profitTargetRows = useMemo(() => {
    const paid = parseTagPrice(form.unitPurchasePrice);
    const margins = [0.2, 0.3, 0.35, 0.4];

    return margins.map((margin) => {
      const baseTarget = paid != null && paid > 0 ? paid / (1 - margin) : null;
      return {
        label: `${Math.round(margin * 100)}% profit margin`,
        value: baseTarget != null ? baseTarget * 1.03 : null,
      };
    });
  }, [form.unitPurchasePrice]);

  const setAiAnalysisEditorNode = useCallback((node: HTMLDivElement | null) => {
    aiAnalysisEditorRef.current = node;
    if (node) {
      node.innerHTML = aiAnalysisDraft || '';
    }
  }, [aiAnalysisDraft]);

  useEffect(() => {
    let cancelled = false;

    const flattenCategoryTree = (
      nodes: InventoryCategoryNode[],
      depth = 0,
    ): InventoryCategoryOption[] =>
      nodes.flatMap((node) => [
        {
          id: String(node.id),
          name: node.name,
          parentId: node.parentId,
          label: `${depth > 0 ? `${'---'.repeat(depth)} ` : ''}${node.name}`,
        },
        ...flattenCategoryTree(Array.isArray(node.children) ? node.children : [], depth + 1),
      ]);

    const loadCategories = async () => {
      try {
        const response = await fetch('/api/admin-v2/inventory/categories', {
          method: 'GET',
          credentials: 'same-origin',
        });
        const data = (await response.json()) as InventoryCategoriesResponse;
        if (!response.ok) {
          throw new Error(data.message || 'Unable to load inventory categories.');
        }
        if (cancelled) return;
        setCategoryOptions(flattenCategoryTree(Array.isArray(data.tree) ? data.tree : []));
      } catch (error) {
        if (cancelled) return;
        setMessage({
          severity: 'error',
          text: error instanceof Error ? error.message : 'Unable to load inventory categories.',
        });
      }
    };

    const loadSubscriptions = async () => {
      try {
        const response = await fetch('/api/admin-v2/inventory/subscriptions', {
          method: 'GET',
          credentials: 'same-origin',
        });
        const data = (await response.json()) as { records?: Array<{ id: number; name: string }> };
        if (!response.ok || cancelled) return;
        setSubscriptionOptions(
          (data.records ?? []).map((r) => ({ id: String(r.id), name: r.name })),
        );
      } catch { /* best effort */ }
    };

    const loadPurchaseLots = async () => {
      try {
        const response = await fetch('/api/admin-v2/purchased-lots', {
          method: 'GET',
          credentials: 'same-origin',
        });
        const data = (await response.json()) as { records?: Array<{ id: number; name: string }> };
        if (!response.ok || cancelled) return;
        setPurchaseLotOptions(
          (data.records ?? []).map((r) => ({ id: String(r.id), name: r.name })),
        );
      } catch { /* best effort */ }
    };

    const loadStorageLocations = async () => {
      try {
        const response = await fetch('/api/admin-v2/storage-locations', {
          method: 'GET',
          credentials: 'same-origin',
        });
        const data = (await response.json()) as {
          locations?: Array<{ id: number; name: string; isActive: boolean; isDefault: boolean }>;
        };
        if (!response.ok || cancelled) return;
        setStorageLocationOptions(
          (data.locations ?? []).map((r) => ({
            id: String(r.id),
            name: r.name,
            isActive: r.isActive,
            isDefault: r.isDefault,
          })),
        );
      } catch {
        /* best effort */
      }
    };

    void loadCategories();
    void loadSubscriptions();
    void loadPurchaseLots();
    void loadStorageLocations();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const id = searchParams.get('id');
    const fromListingId = searchParams.get('fromListingId');
    const customTemplateBarcode = searchParams.get('customTemplateBarcode');

    const initialize = async () => {
      claudeGuardSinceRef.current = Date.now();
      setIsLoading(true);
      setMessage(null);
      setGxListing(null);
      wasForSaleOnLoadRef.current = false;
      savedSaleSnapshotRef.current = null;

      try {
        if (id) {
          const response = await fetch(`/api/inventory/${encodeURIComponent(id)}`, {
            method: 'GET',
            credentials: 'same-origin',
          });
          const data = (await response.json()) as InventoryRecordResponse;
          if (!response.ok || !data.record) {
            throw new Error(data.message || 'Unable to load inventory item.');
          }
          if (cancelled) return;

          const record = data.record;
          setEditId(record.id);
          setSourceListingId(record.sourceListingId || null);
          setGxListing(record.gxListing ?? null);
          setEbayListing(record.ebayListing ?? null);
          wasForSaleOnLoadRef.current = Boolean(record.forSale);
          setSaleUrlReadOnly(Boolean(record.saleUrl?.trim()));
          setForm({
            ccgNumber: record.ccgNumber || '',
            quantity: Math.max(0, Number(record.quantity ?? 1)),
            videoUrl: record.videoUrl || '',
            saleTitle: record.saleTitle || '',
            regularPrice: record.regularPrice != null ? String(record.regularPrice) : '',
            salePrice: record.salePrice != null ? String(record.salePrice) : '0',
            condition: record.condition || '',
            allowShipping: Boolean(record.allowShipping),
            fixedShippingAmount: record.fixedShippingAmount != null ? String(record.fixedShippingAmount) : '0',
            salesTaxIncluded: Boolean(record.salesTaxIncluded),
            saleDescription: record.saleDescription || '',
            clearance: Boolean(record.clearance),
            bullet1Text: record.bullet1Text || '',
            bullet1Danger: Boolean(record.bullet1Danger),
            bullet1Highlight: Boolean(record.bullet1Highlight),
            bullet2Text: record.bullet2Text || '',
            bullet2Danger: Boolean(record.bullet2Danger),
            bullet2Highlight: Boolean(record.bullet2Highlight),
            bullet3Text: record.bullet3Text || '',
            bullet3Danger: Boolean(record.bullet3Danger),
            bullet3Highlight: Boolean(record.bullet3Highlight),
            bullet4Text: record.bullet4Text || '',
            bullet4Danger: Boolean(record.bullet4Danger),
            bullet4Highlight: Boolean(record.bullet4Highlight),
            bullet5Text: record.bullet5Text || '',
            bullet5Danger: Boolean(record.bullet5Danger),
            bullet5Highlight: Boolean(record.bullet5Highlight),
            bullet6Text: record.bullet6Text || '',
            bullet6Danger: Boolean(record.bullet6Danger),
            bullet6Highlight: Boolean(record.bullet6Highlight),
            barcode: record.barcode || '',
            merchantCenterCatCode: record.merchantCenterCatCode || '',
            title: record.title || '',
            categoryId: record.categoryId != null ? String(record.categoryId) : '',
            secondaryCategoryId:
              record.secondaryCategoryId != null ? String(record.secondaryCategoryId) : '',
            purchaseLotId: record.purchaseLotId != null ? String(record.purchaseLotId) : '',
            brand: record.brand || '',
            queue: record.queue || 'Triage',
            yearRange: record.yearRange || '',
            model: record.model || '',
            finish: record.finish || '',
            repairNotes: record.repairNotes || '',
            originalListingDesc: record.originalListingDesc || '',
            purchasedDate: record.purchasedDate || todayYmd(),
            unitPurchasePrice:
              record.unitPurchasePrice != null ? String(record.unitPurchasePrice) : '',
            mapPrice: record.mapPrice != null ? String(record.mapPrice) : '',
            privatePartyValue:
              record.privatePartyValue != null ? String(record.privatePartyValue) : '0',
            miles: record.miles != null ? String(record.miles) : '0',
            minutesSpent: record.minutesSpent != null ? String(record.minutesSpent) : '0',
            shipCost: record.shipCost != null ? String(record.shipCost) : '0',
            purchaseNotes: record.purchaseNotes || '',
            aiAnalysisText: record.aiAnalysisText || '',
            serialNumber: record.serialNumber || '',
            weightLbs: record.weightLbs || '',
            neckProfile: record.neckProfile || '',
            neckThickness: record.neckThickness || '',
            nutWidth: record.nutWidth || '',
            width12Fret: record.width12Fret || '',
            fretboardRadius: record.fretboardRadius || '',
            twelveFretAction: record.twelveFretAction || '',
            isActive: Boolean(record.isActive),
            isMarked: Boolean(record.isMarked),
            isPersonal: Boolean(record.isPersonal),
            isConsignment: Boolean(record.isConsignment),
            isRented: Boolean(record.isRented),
            isCustom: Boolean(record.isCustom),
            forSale: Boolean(record.forSale),
            onlyInStore: Boolean(record.onlyInStore),
            metaStore: Boolean(record.metaStore),
            salesChannelCcg: Boolean(record.salesChannelCcg),
            salesChannelReverb: Boolean(record.reverbListingId),
            reverbListingId: record.reverbListingId || null,
            fbListingId: record.fbListingId || '',
            clListingId: record.clListingId || '',
            clPostType: record.clPostType || '',
            clPostedAt: (record.clPostedAt || '').slice(0, 10),
            salesChannelGearExchange: Boolean(record.salesChannelGearExchange),
            offerUpListingId: record.offerUpListingId || '',
            salesChannelEbay: Boolean(record.salesChannelEbay),
            salesChannelNextdoor: Boolean(record.salesChannelNextdoor),
            salesChannelOther: Boolean(record.salesChannelOther),
            isSold: Boolean(record.isSold),
            qtySold: Math.max(1, Number(record.qtySold ?? (record.isSold ? record.quantity : 1) ?? 1)),
            soldAmount: record.soldAmount != null ? String(record.soldAmount) : '',
            sellNotes: record.sellNotes || '',
            soldShipCostAccounted: Boolean(record.soldShipCostAccounted),
            subscriptionId: record.subscriptionId != null ? String(record.subscriptionId) : '',
            saleUrl: record.saleUrl || '',
            saleZip: record.saleZip || '',
            storageLocationId:
              record.storageLocationId != null ? String(record.storageLocationId) : '',
            soldChannel: record.soldChannel || '',
            tagReprint: Boolean(record.tagReprint),
          });
          const snapshot = buildSaleSnapshot(record);
          savedSaleSnapshotRef.current = snapshot;
          setWasSoldOnLoad(Boolean(record.isSold));

          const existingImages = Array.isArray(record.images) && record.images.length
            ? record.images.map((image) => ({
              id: image.id,
              url: image.url,
              isPrivate: Boolean(image.isPrivate),
            }))
            : (
              Array.isArray(record.imageUrls) && record.imageUrls.length
                ? record.imageUrls
                : record.imageUrl
                  ? [record.imageUrl]
                  : []
            ).map((url) => ({ url, isPrivate: false }));
          setImages(normalizeImages(existingImages));
          setTags(Array.isArray(record.tags) ? record.tags : []);
          return;
        }

        if (customTemplateBarcode) {
          const response = await fetch(
            `/api/admin-v2/inventory/custom-template?barcode=${encodeURIComponent(customTemplateBarcode)}`,
            {
              method: 'GET',
              credentials: 'same-origin',
            },
          );
          const data = (await response.json()) as InventoryRecordResponse;
          if (!response.ok || !data.record) {
            throw new Error(data.message || 'Unable to load custom product template.');
          }
          if (cancelled) return;

          const record = data.record;
          setEditId(null);
          setSourceListingId(null);
          wasForSaleOnLoadRef.current = false;
          setSaleUrlReadOnly(Boolean(record.saleUrl?.trim()));
          setForm({
            ccgNumber: DEFAULT_FORM.ccgNumber,
            quantity: Math.max(0, Number(record.quantity ?? 1)),
            videoUrl: record.videoUrl || '',
            saleTitle: record.saleTitle || '',
            regularPrice: record.regularPrice != null ? String(record.regularPrice) : '',
            salePrice: record.salePrice != null ? String(record.salePrice) : '0',
            condition: record.condition || '',
            allowShipping: Boolean(record.allowShipping),
            fixedShippingAmount: record.fixedShippingAmount != null ? String(record.fixedShippingAmount) : '0',
            salesTaxIncluded: Boolean(record.salesTaxIncluded),
            saleDescription: record.saleDescription || '',
            clearance: Boolean(record.clearance),
            bullet1Text: record.bullet1Text || '',
            bullet1Danger: Boolean(record.bullet1Danger),
            bullet1Highlight: Boolean(record.bullet1Highlight),
            bullet2Text: record.bullet2Text || '',
            bullet2Danger: Boolean(record.bullet2Danger),
            bullet2Highlight: Boolean(record.bullet2Highlight),
            bullet3Text: record.bullet3Text || '',
            bullet3Danger: Boolean(record.bullet3Danger),
            bullet3Highlight: Boolean(record.bullet3Highlight),
            bullet4Text: record.bullet4Text || '',
            bullet4Danger: Boolean(record.bullet4Danger),
            bullet4Highlight: Boolean(record.bullet4Highlight),
            bullet5Text: record.bullet5Text || '',
            bullet5Danger: Boolean(record.bullet5Danger),
            bullet5Highlight: Boolean(record.bullet5Highlight),
            bullet6Text: record.bullet6Text || '',
            bullet6Danger: Boolean(record.bullet6Danger),
            bullet6Highlight: Boolean(record.bullet6Highlight),
            barcode: '',
            merchantCenterCatCode: record.merchantCenterCatCode || '',
            title: record.title || '',
            categoryId: record.categoryId != null ? String(record.categoryId) : '',
            secondaryCategoryId:
              record.secondaryCategoryId != null ? String(record.secondaryCategoryId) : '',
            purchaseLotId: record.purchaseLotId != null ? String(record.purchaseLotId) : '',
            brand: record.brand || '',
            queue: record.queue || 'Triage',
            yearRange: record.yearRange || '',
            model: record.model || '',
            finish: record.finish || '',
            repairNotes: record.repairNotes || '',
            originalListingDesc: record.originalListingDesc || '',
            purchasedDate: todayYmd(),
            unitPurchasePrice:
              record.unitPurchasePrice != null ? String(record.unitPurchasePrice) : '',
            mapPrice: record.mapPrice != null ? String(record.mapPrice) : '',
            privatePartyValue:
              record.privatePartyValue != null ? String(record.privatePartyValue) : '0',
            miles: record.miles != null ? String(record.miles) : '0',
            minutesSpent: record.minutesSpent != null ? String(record.minutesSpent) : '0',
            shipCost: record.shipCost != null ? String(record.shipCost) : '0',
            purchaseNotes: record.purchaseNotes || '',
            aiAnalysisText: record.aiAnalysisText || '',
            serialNumber: '',
            weightLbs: record.weightLbs || '',
            neckProfile: record.neckProfile || '',
            neckThickness: record.neckThickness || '',
            nutWidth: record.nutWidth || '',
            width12Fret: record.width12Fret || '',
            fretboardRadius: record.fretboardRadius || '',
            twelveFretAction: record.twelveFretAction || '',
            isActive: true,
            isMarked: false,
            isPersonal: Boolean(record.isPersonal),
            isConsignment: Boolean(record.isConsignment),
            isRented: false,
            isCustom: true,
            forSale: Boolean(record.forSale),
            onlyInStore: Boolean(record.onlyInStore),
            metaStore: false,
            salesChannelCcg: Boolean(record.forSale || record.salesChannelCcg),
            salesChannelReverb: false,
            reverbListingId: null,
            fbListingId: '',
            clListingId: '',
            clPostType: '',
            clPostedAt: '',
            salesChannelGearExchange: Boolean(record.salesChannelGearExchange),
            offerUpListingId: '',
            salesChannelEbay: Boolean(record.salesChannelEbay),
            salesChannelNextdoor: Boolean(record.salesChannelNextdoor),
            salesChannelOther: Boolean(record.salesChannelOther),
            isSold: false,
            qtySold: 1,
            soldAmount: '',
            sellNotes: '',
            soldShipCostAccounted: false,
            subscriptionId: record.subscriptionId != null ? String(record.subscriptionId) : '',
            saleUrl: record.saleUrl || '',
            saleZip: record.saleZip || DEFAULT_FORM.saleZip,
            storageLocationId:
              record.storageLocationId != null ? String(record.storageLocationId) : '',
            soldChannel: '',
            tagReprint: false,
          });
          setWasSoldOnLoad(false);

          const existingImages = Array.isArray(record.images) && record.images.length
            ? record.images.map((image) => ({
              id: image.id,
              url: image.url,
              isPrivate: Boolean(image.isPrivate),
            }))
            : (
              Array.isArray(record.imageUrls) && record.imageUrls.length
                ? record.imageUrls
                : record.imageUrl
                  ? [record.imageUrl]
                  : []
            ).map((url) => ({ url, isPrivate: false }));
          setImages(normalizeImages(existingImages));
          setTags(Array.isArray(record.tags) ? record.tags : []);
          setMessage({ severity: 'success', text: 'Custom product draft opened. Review and save when ready.' });
          return;
        }

        if (fromListingId) {
          const response = await fetch(`/api/listings/${encodeURIComponent(fromListingId)}`, {
            method: 'GET',
            credentials: 'same-origin',
          });
          const data = (await response.json()) as ListingRecordResponse;
          if (!response.ok) {
            throw new Error(data.message || 'Unable to load source listing.');
          }
          if (cancelled) return;

          const fields = data.fields || {};
          setSourceListingId(fromListingId);
          wasForSaleOnLoadRef.current = false;
          setSaleUrlReadOnly(false);
          const photoCandidates = (fields.photos || '')
            .split(/\r?\n/)
            .map((u: string) => u.trim())
            .filter(Boolean);
          const singleImage = (fields.image_url || '').trim();
          const allImages = Array.from(new Set([...photoCandidates, singleImage].filter(Boolean)));
          setSourceImageUrl(singleImage || null);
          if (allImages.length > 0) {
            setImages(normalizeImages(allImages.map((url) => ({ url, isPrivate: false }))));
          }
          // Older listings hold placeholders from the retired AI step; don't carry those over.
          const known = (value: string | undefined) => {
            const text = (value || '').trim();
            return /^unknown$/i.test(text) || /NOT DEFINITIVE/i.test(text) || /^estimated range/i.test(text) ? '' : text;
          };
          const year = known(fields.year);
          const brand = known(fields.brand);
          const model = known(fields.model);
          const finish = known(fields.finish);
          const concatTitle = [year, brand, model, finish].filter(Boolean).join(' ');
          setForm((current) => ({
            ...current,
            title: concatTitle || (fields.title || '').trim(),
            categoryId: '',
            purchaseLotId: '',
            brand,
            yearRange: year,
            model,
            finish,
            originalListingDesc: (fields.description || '').trim(),
            aiAnalysisText: (fields.ai_analysis_text || '').trim(),
          }));
          if (allImages.length > 0) {
            setMessage({
              severity: 'success',
              text: `Prefilled from listing with ${allImages.length} image(s).`,
            });
          }
        }
        if (!id && !fromListingId) {
          setSaleUrlReadOnly(false);
        }
      } catch (error) {
        if (!cancelled) {
          setMessage({
            severity: 'error',
            text: error instanceof Error ? error.message : 'Unable to initialize inventory item.',
          });
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    void initialize();

    return () => {
      cancelled = true;
    };
  }, [searchParams, reloadToken]);

  useEffect(() => {
    if (isLoading) return;
    lastSavedFullSnapshotRef.current = buildFullFormSnapshot(form, images, tags);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading, editId, reloadToken]);

  // The order a sold item belongs to (manual or checkout), for the "Order #" link.
  useEffect(() => {
    setItemOrder(null);
    if (!editId || !wasSoldOnLoad) return;
    let cancelled = false;
    fetch(`/api/admin-v2/inventory/${encodeURIComponent(editId)}/order`, { credentials: 'same-origin' })
      .then((response) => response.json())
      .then((data: { order?: { id: string; orderNumber: string } | null }) => {
        if (!cancelled) setItemOrder(data.order ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [editId, wasSoldOnLoad, reloadToken]);

  // Storage location is required: a form without one (a new item, or a record saved before
  // locations were required) starts on the default location (ccg_storage_locations.is_default).
  useEffect(() => {
    if (form.storageLocationId) return;
    const fallback =
      storageLocationOptions.find((location) => location.isDefault && location.isActive) ??
      storageLocationOptions.find((location) => location.isActive);
    if (fallback) {
      setForm((current) =>
        current.storageLocationId ? current : { ...current, storageLocationId: fallback.id },
      );
    }
  }, [form.storageLocationId, storageLocationOptions]);

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => {
      if (key === 'isSold' && value === true) {
        return {
          ...current,
          isSold: true,
          forSale: false,
          qtySold: Math.min(Math.max(1, current.qtySold), Math.max(1, current.quantity)),
        };
      }
      if (key === 'quantity') {
        const nextQuantity = Number(value);
        return {
          ...current,
          quantity: value as FormState['quantity'],
          qtySold: Math.min(Math.max(1, current.qtySold), Math.max(1, nextQuantity || 1)),
        };
      }
      if (key === 'categoryId') {
        return { ...current, categoryId: value as FormState['categoryId'], secondaryCategoryId: '' };
      }
      if (key === 'barcode' && !editId) {
        const nextBarcode = String(value || '').trim();
        return {
          ...current,
          barcode: value as FormState['barcode'],
          allowShipping: Boolean(nextBarcode),
        };
      }
      if (key === 'forSale') {
        const nextForSale = Boolean(value);
        if (!current.forSale && nextForSale) {
          if (!wasForSaleOnLoadRef.current && !hasAnySaleBulletText(current)) {
            return {
              ...current,
              forSale: true,
              salesChannelCcg: true,
              queue: 'For Sale',
              bullet6Text: 'FINANCING AVAILABLE!',
              bullet6Danger: false,
              bullet6Highlight: true,
            };
          }
          return { ...current, forSale: true, salesChannelCcg: true, queue: 'For Sale' };
        }
        if (current.forSale && !nextForSale) {
          return { ...current, forSale: false, queue: 'To Sell' };
        }
      }
      return { ...current, [key]: value };
    });
    setMessage(null);
  };

  const handleConfirmDuplicate = async () => {
    if (mode !== 'edit' || isDuplicating) return;

    setIsDuplicating(true);
    setMessage(null);
    try {
      const response = await fetch('/api/inventory/next-ccg-number', {
        method: 'GET',
        credentials: 'same-origin',
      });
      const data = (await response.json().catch(() => ({}))) as NextCcgNumberResponse;
      if (!response.ok || !data.ccgNumber) {
        throw new Error(data.message || 'Unable to generate CCG Number.');
      }

      setEditId(null);
      setSourceListingId(null);
      setSourceImageUrl(null);
      setWasSoldOnLoad(false);
      wasForSaleOnLoadRef.current = false;
      savedSaleSnapshotRef.current = null;
      setSaleUrlReadOnly(Boolean(form.saleUrl.trim()));
      setForm((current) => ({
        ...current,
        ccgNumber: data.ccgNumber || DEFAULT_FORM.ccgNumber,
        saleUrl: createDuplicateSaleUrlSlug(current.saleUrl),
      }));
      setImages((current) => normalizeImages(
        current.map((image) => ({ url: image.url, isPrivate: image.isPrivate })),
      ));
      setDuplicateConfirmOpen(false);
      navigate(paths.inventoryItem, { replace: true });
      enqueueSnackbar('Duplicate draft opened. Review and save when ready.', { variant: 'success' });
    } catch (error) {
      const text = error instanceof Error ? error.message : 'Unable to duplicate inventory item.';
      setMessage({ severity: 'error', text });
      enqueueSnackbar(text, { variant: 'error' });
    } finally {
      setIsDuplicating(false);
    }
  };

  const handleSaleTitleFocus = () => {
    saleTitleWasEmptyOnFocusRef.current = !form.saleTitle.trim();
  };

  const handleSaleTitleBlur = () => {
    if (!saleTitleWasEmptyOnFocusRef.current) return;
    const generatedSlug = generateSaleUrlSlugFromTitle(form.saleTitle);
    if (!generatedSlug || form.saleUrl.trim()) return;

    setForm((current) => {
      if (current.saleUrl.trim()) return current;
      return { ...current, saleUrl: generatedSlug };
    });
    setSaleUrlReadOnly(true);
    setMessage(null);
  };

  const unlockSaleUrl = () => {
    setSaleUrlReadOnly(false);
    window.setTimeout(() => {
      saleUrlInputRef.current?.focus();
      const length = saleUrlInputRef.current?.value.length ?? 0;
      saleUrlInputRef.current?.setSelectionRange(length, length);
    }, 0);
  };

  const handleSaleUrlBlur = () => {
    if (saleUrlReadOnly) return;
    const sanitizedSlug = sanitizeSaleUrlSlug(form.saleUrl);
    if (sanitizedSlug !== form.saleUrl) {
      setField('saleUrl', sanitizedSlug);
    }
  };

  const updateImages = (nextImages: InventoryImageRecord[]) => {
    setImages(normalizeImages(nextImages));
  };

  const handleTagsChange = (_event: unknown, newValue: string[]) => {
    const seen = new Set<string>();
    const validated: string[] = [];
    let hadInvalid = false;
    for (const raw of newValue) {
      const normalized = raw.trim().toLowerCase();
      if (!/^[a-z0-9_]{1,50}$/.test(normalized)) {
        hadInvalid = true;
        continue;
      }
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      validated.push(normalized);
    }
    if (hadInvalid) {
      enqueueSnackbar('Tags can only contain letters, numbers, and underscores (up to 50 characters).', { variant: 'warning' });
    }
    setTags(validated);
  };

  const createSavePayload = (nextImages: InventoryImageRecord[]) => ({
    sourceListingId,
    ccgNumber: getSavableCcgNumber(form.ccgNumber),
    quantity: form.quantity,
    imageUrl: nextImages[0]?.url,
    imageUrls: nextImages.map((image) => image.url),
    images: nextImages.map((image) => ({ url: image.url, isPrivate: image.isPrivate })),
    tags,
    videoUrl: form.videoUrl.trim(),
    saleTitle: stripTitleLabel(form.saleTitle).trim(),
    regularPrice: form.regularPrice.trim(),
    salePrice: form.salePrice.trim(),
    condition: form.condition.trim(),
    allowShipping: form.allowShipping,
    fixedShippingAmount: form.fixedShippingAmount.trim() || '0',
    salesTaxIncluded: form.salesTaxIncluded,
    saleDescription: form.saleDescription.trim(),
    clearance: form.clearance,
    bullet1Text: form.bullet1Text.trim(),
    bullet1Danger: form.bullet1Danger,
    bullet1Highlight: form.bullet1Highlight,
    bullet2Text: form.bullet2Text.trim(),
    bullet2Danger: form.bullet2Danger,
    bullet2Highlight: form.bullet2Highlight,
    bullet3Text: form.bullet3Text.trim(),
    bullet3Danger: form.bullet3Danger,
    bullet3Highlight: form.bullet3Highlight,
    bullet4Text: form.bullet4Text.trim(),
    bullet4Danger: form.bullet4Danger,
    bullet4Highlight: form.bullet4Highlight,
    bullet5Text: form.bullet5Text.trim(),
    bullet5Danger: form.bullet5Danger,
    bullet5Highlight: form.bullet5Highlight,
    bullet6Text: form.bullet6Text.trim(),
    bullet6Danger: form.bullet6Danger,
    bullet6Highlight: form.bullet6Highlight,
    barcode: form.barcode.trim(),
    merchantCenterCatCode: form.merchantCenterCatCode || null,
    title: form.title.trim(),
    categoryId: form.categoryId,
    secondaryCategoryId: form.secondaryCategoryId || null,
    purchaseLotId: form.purchaseLotId || null,
    brand: form.brand.trim(),
    queue: form.queue,
    yearRange: form.yearRange.trim(),
    model: form.model.trim(),
    finish: form.finish.trim(),
    repairNotes: form.repairNotes.trim(),
    originalListingDesc: form.originalListingDesc.trim(),
    purchasedDate: form.purchasedDate.trim(),
    unitPurchasePrice: form.unitPurchasePrice.trim(),
    mapPrice: form.mapPrice.trim(),
    privatePartyValue: form.privatePartyValue.trim() || '0',
    miles: form.miles.trim() || '0',
    minutesSpent: form.minutesSpent.trim() || '0',
    shipCost: form.shipCost.trim() || '0',
    purchaseNotes: form.purchaseNotes.trim(),
    aiAnalysisText: form.aiAnalysisText.trim(),
    isActive: form.isActive,
    isMarked: form.isMarked,
    isPersonal: form.isPersonal,
    isConsignment: form.isConsignment,
    isRented: form.isRented,
    isCustom: form.isCustom,
    forSale: form.forSale,
    onlyInStore: form.onlyInStore,
    metaStore: form.metaStore,
    salesChannelCcg: form.salesChannelCcg,
    fbListingId: form.fbListingId.trim() || null,
    clListingId: form.clListingId.trim() || null,
    clPostType: form.clListingId.trim() ? form.clPostType || null : null,
    clPostedAt: form.clListingId.trim() ? form.clPostedAt || null : null,
    // salesChannelReverb is intentionally omitted: it's system-managed, driven by
    // reverbListingId via the Add to Reverb / Delete From Reverb action.
    salesChannelGearExchange: form.salesChannelGearExchange,
    offerUpListingId: form.offerUpListingId.trim() || null,
    salesChannelEbay: form.salesChannelEbay,
    salesChannelNextdoor: form.salesChannelNextdoor,
    salesChannelOther: form.salesChannelOther,
    isSold: form.isSold,
    qtySold: form.qtySold,
    serialNumber: form.serialNumber.trim(),
    weightLbs: form.weightLbs.trim(),
    neckProfile: form.neckProfile.trim(),
    neckThickness: form.neckThickness.trim(),
    nutWidth: form.nutWidth.trim(),
    width12Fret: form.width12Fret.trim(),
    fretboardRadius: form.fretboardRadius.trim(),
    twelveFretAction: form.twelveFretAction.trim(),
    soldAmount: form.soldAmount.trim(),
    sellNotes: form.sellNotes.trim(),
    soldShipCostAccounted: form.soldShipCostAccounted,
    subscriptionId: form.subscriptionId || null,
    saleUrl: form.saleUrl.trim(),
    saleZip: form.saleZip.trim(),
    storageLocationId: form.storageLocationId ? Number(form.storageLocationId) : null,
    soldChannel: form.soldChannel || null,
    tagReprint: form.tagReprint,
  });

  const persistImages = async (
    nextImages: InventoryImageRecord[],
    previousImages: InventoryImageRecord[],
    _successMessage: string,
    failureMessage: string,
  ) => {
    if (!editId) return;

    setIsSubmitting(true);
    setMessage(null);

    try {
      const response = await fetch(`/api/inventory/${encodeURIComponent(editId)}/update`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // claudeGuardSince: this saves the whole form too, so a stale form must not overwrite Claude's save.
        body: JSON.stringify({ ...createSavePayload(nextImages), claudeGuardSince: claudeGuardSinceRef.current }),
        credentials: 'same-origin',
      });

      const data = (await response.json().catch(() => ({}))) as SaveResponse;
      if (!response.ok || !data.ok) {
        throw new Error(data.message || failureMessage);
      }
    } catch (error) {
      updateImages(previousImages);
      const text = error instanceof Error ? error.message : failureMessage;
      setMessage({ severity: 'error', text });
      enqueueSnackbar(text, { variant: 'error' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePromoteImage = async (index: number) => {
    if (index <= 0 || index >= images.length) return;

    const previousImages = [...images];
    const nextImages = [...images];
    const primaryImage = nextImages[0];
    const selectedImage = nextImages[index];
    nextImages[0] = { ...selectedImage, isPrivate: false };
    nextImages[index] = primaryImage;
    updateImages(nextImages);

    if (!editId) {
      return;
    }
    await persistImages(nextImages, previousImages, 'Primary image updated.', 'Unable to update inventory item.');
  };

  const handleMoveImage = async (index: number, direction: 'left' | 'right') => {
    if (index <= 0 || index >= images.length) return;
    const targetIndex = direction === 'left' ? index - 1 : index + 1;
    if (targetIndex <= 0 || targetIndex >= images.length) return;

    const previousImages = [...images];
    const nextImages = [...images];
    const selectedImage = nextImages[index];
    nextImages[index] = nextImages[targetIndex];
    nextImages[targetIndex] = selectedImage;
    updateImages(nextImages);

    if (!editId) {
      return;
    }
    await persistImages(nextImages, previousImages, 'Image order updated.', 'Unable to reorder inventory images.');
  };

  const handleToggleImagePrivate = async (index: number) => {
    if (index <= 0 || index >= images.length) return;

    const previousImages = [...images];
    const nextImages = [...images];
    nextImages[index] = {
      ...nextImages[index],
      isPrivate: !nextImages[index].isPrivate,
    };
    updateImages(nextImages);

    if (!editId) {
      return;
    }

    await persistImages(
      nextImages,
      previousImages,
      nextImages[index].isPrivate ? 'Image marked private.' : 'Image marked public.',
      'Unable to update image privacy.',
    );
  };

  const handleDeleteImage = async (index: number) => {
    if (images.length <= 1 || index < 0 || index >= images.length) return;

    const previousImages = [...images];
    const nextImages = images.filter((_, i) => i !== index);
    updateImages(nextImages);

    if (!editId) {
      return;
    }

    await persistImages(nextImages, previousImages, 'Image removed.', 'Unable to remove image.');
  };

  const uploadImage = async (file: File): Promise<string> => {
    const formData = new FormData();
    formData.set('image', file);
    const response = await fetch('/api/inventory/upload-image', {
      method: 'POST',
      body: formData,
      credentials: 'same-origin',
    });
    const data = (await response.json().catch(() => ({}))) as { imageUrl?: string; message?: string };
    if (!response.ok || !data.imageUrl) {
      throw new Error(data.message || 'Unable to upload image.');
    }
    return data.imageUrl;
  };

  const importSourceImage = async (url: string): Promise<string> => {
    const response = await fetch('/api/inventory/import-image', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sourceUrl: url }),
      credentials: 'same-origin',
    });
    const data = (await response.json().catch(() => ({}))) as { imageUrl?: string; message?: string };
    if (!response.ok || !data.imageUrl) {
      throw new Error(data.message || 'Unable to import source image.');
    }
    return data.imageUrl;
  };

  const openUpcLookupDialog = () => {
    setUpcLookupData(null);
    setUpcLookupBrand('DUNLOP');
    setUpcLookupOpen(true);
    setMessage(null);
  };

  const closeUpcLookupDialog = () => {
    if (isUpcSearching || isImporting) return;
    setUpcLookupOpen(false);
  };

  const handleUpcLookupGo = async () => {
    const barcode = form.barcode.trim();
    const barcodeValidationError = getBarcodeValidationError(barcode);
    if (barcodeValidationError) {
      enqueueSnackbar(barcodeValidationError, { variant: 'error' });
      return;
    }

    setIsUpcSearching(true);
    setUpcLookupData(null);
    try {
      const params = new URLSearchParams();
      params.set('barcode', barcode);
      params.set('brand', upcLookupBrand);
      const response = await fetch(`/api/admin-v2/upc-lookup?${params.toString()}`, {
        method: 'GET',
        credentials: 'same-origin',
      });
      const data = (await response.json().catch(() => ({}))) as UpcLookupResponse;
      if (!response.ok) {
        throw new Error(data.message || 'Unable to lookup UPC data.');
      }
      if (!data.found) {
        setUpcLookupOpen(false);
        enqueueSnackbar('UPC Data Not Found', { variant: 'warning' });
        return;
      }
      setUpcLookupData(data);
    } catch (error) {
      const text = error instanceof Error ? error.message : 'Unable to lookup UPC data.';
      enqueueSnackbar(text, { variant: 'error' });
    } finally {
      setIsUpcSearching(false);
    }
  };

  const handlePopulateFromUpc = async () => {
    if (!upcLookupData || isImporting) return;

    const preferredTitle = (upcLookupData.clean_title || upcLookupData.brand_desc || upcLookupData.title || '').trim();
    const brand = (upcLookupData.brand || upcLookupBrand || '').trim();
    const description = (upcLookupData.clean_description || upcLookupData.description || '').trim();
    const attributeLines = buildUpcAttributeLines(upcLookupData);
    const descriptionWithAttributes = appendAttributeLines(description, attributeLines);
    const bulletCandidates = (Array.isArray(upcLookupData.clean_bullets) ? upcLookupData.clean_bullets : [])
      .map(truncateBulletText)
      .filter(Boolean)
      .slice(0, 5);
    const msrpPrice = parsePopulatedPrice(upcLookupData.msrp);
    const hasMfrPriceList = Boolean(upcLookupData.mfr_price_list);
    const mapPrice = parsePopulatedPrice(upcLookupData.map) ?? (hasMfrPriceList ? msrpPrice : null);
    const dealerCost = parsePopulatedPrice(upcLookupData.dealer_cost);

    setForm((current) => ({
      ...current,
      title: preferredTitle || current.title,
      saleTitle: preferredTitle || current.saleTitle,
      saleUrl: preferredTitle ? generateSaleUrlSlugFromTitle(preferredTitle) : current.saleUrl,
      originalListingDesc: descriptionWithAttributes || current.originalListingDesc,
      saleDescription: descriptionWithAttributes || current.saleDescription,
      brand: brand || current.brand,
      model: preferredTitle ? removeBrandFromModel(preferredTitle, brand) : current.model,
      bullet1Text: bulletCandidates[0] || current.bullet1Text,
      bullet2Text: bulletCandidates[1] || current.bullet2Text,
      bullet3Text: bulletCandidates[2] || current.bullet3Text,
      bullet4Text: bulletCandidates[3] || current.bullet4Text,
      bullet5Text: bulletCandidates[4] || current.bullet5Text,
      mapPrice: mapPrice != null ? String(mapPrice) : current.mapPrice,
      salePrice: mapPrice != null ? String(mapPrice) : current.salePrice,
      privatePartyValue: mapPrice != null ? String(mapPrice) : current.privatePartyValue,
      regularPrice:
        msrpPrice != null
          ? String(msrpPrice)
          : mapPrice != null
            ? String(mapPrice)
            : current.regularPrice,
      unitPurchasePrice: dealerCost != null ? String(dealerCost) : current.unitPurchasePrice,
      condition: 'New',
    }));
    if (preferredTitle) {
      setSaleUrlReadOnly(true);
    }

    const imageUrls = (upcLookupData.images || []).filter(Boolean).slice(0, INVENTORY_MAX_IMAGES - images.length);
    if (imageUrls.length > 0) {
      setIsImporting(true);
      try {
        let nextImages = [...images];
        let importedCount = 0;
        for (const url of imageUrls) {
          if (nextImages.length >= INVENTORY_MAX_IMAGES) break;
          try {
            const importedUrl = await importSourceImage(url);
            nextImages = normalizeImages([...nextImages, { url: importedUrl, isPrivate: false }]);
            importedCount += 1;
            setImages(nextImages);
          } catch {
            // Best-effort UPC image import. Some external image URLs block downloads.
          }
        }
        if (importedCount > 0) {
          enqueueSnackbar(`Imported ${importedCount} UPC image${importedCount === 1 ? '' : 's'}.`, {
            variant: 'success',
          });
        }
      } finally {
        setIsImporting(false);
      }
    }

    setUpcLookupOpen(false);
    enqueueSnackbar('UPC data populated. Review and save when ready.', { variant: 'success' });
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;
    if (images.length >= INVENTORY_MAX_IMAGES) {
      const text = `You can upload up to ${INVENTORY_MAX_IMAGES} images.`;
      setMessage({ severity: 'error', text });
      enqueueSnackbar(text, { variant: 'error' });
      event.target.value = '';
      return;
    }

    setIsUploading(true);
    setMessage(null);

    try {
      let nextImages = [...images];
      let uploadedCount = 0;

      for (const file of files) {
        if (nextImages.length >= INVENTORY_MAX_IMAGES) break;
        const imageUrl = await uploadImage(file);
        nextImages = normalizeImages([...nextImages, { url: imageUrl, isPrivate: false }]);
        uploadedCount += 1;
        setImages(nextImages);
      }

      const text =
        uploadedCount > 0 ? `Uploaded ${uploadedCount} image${uploadedCount === 1 ? '' : 's'}.` : 'No images were uploaded.';
      setMessage({ severity: uploadedCount > 0 ? 'success' : 'error', text });
      enqueueSnackbar(text, { variant: uploadedCount > 0 ? 'success' : 'error' });
    } catch (error) {
      const text = error instanceof Error ? error.message : 'Unable to upload image.';
      setMessage({ severity: 'error', text });
      enqueueSnackbar(text, { variant: 'error' });
    } finally {
      setIsUploading(false);
      event.target.value = '';
    }
  };

  const handleImportSourceImage = async () => {
    if (!sourceImageUrl) return;
    if (images.length >= INVENTORY_MAX_IMAGES) {
      const text = `You can upload up to ${INVENTORY_MAX_IMAGES} images.`;
      setMessage({ severity: 'error', text });
      enqueueSnackbar(text, { variant: 'error' });
      return;
    }

    setIsImporting(true);
    setMessage(null);
    try {
      const importedUrl = await importSourceImage(sourceImageUrl);
      updateImages([...images, { url: importedUrl, isPrivate: false }]);
      setMessage({ severity: 'success', text: 'Source image imported.' });
      enqueueSnackbar('Source image imported.', { variant: 'success' });
    } catch (error) {
      const text = error instanceof Error ? error.message : 'Unable to import source image.';
      setMessage({ severity: 'error', text });
      enqueueSnackbar(text, { variant: 'error' });
    } finally {
      setIsImporting(false);
    }
  };

  const isFullQuantitySale = form.qtySold >= form.quantity;

  const handleSubmitWithSoldCheck = () => {
    if (isSubmitting) return;
    // If toggling sold on for the first time, confirm first. An active FBM listing or
    // Craigslist post or OfferUp listing has to be ended there before we clear the link here.
    if (form.isSold && !wasSoldOnLoad) {
      if ((form.fbListingId.trim() || form.clListingId.trim() || form.offerUpListingId.trim()) && isFullQuantitySale) {
        setFbmSoldWarningOpen(true);
      } else {
        setSoldConfirmOpen(true);
      }
      return;
    }
    void doSubmit();
  };

  const doSubmit = async () => {
    setSoldConfirmOpen(false);
    if (isSubmitting) return;
    if (!form.title.trim()) {
      setMessage({ severity: 'error', text: 'Title is required.' });
      return;
    }
    if (!form.purchasedDate.trim()) {
      setMessage({ severity: 'error', text: 'Purchased date is required.' });
      return;
    }
    if (!form.categoryId.trim()) {
      setMessage({ severity: 'error', text: 'Category is required.' });
      return;
    }
    if (!form.queue.trim()) {
      setMessage({ severity: 'error', text: 'Queue is required.' });
      return;
    }
    if (!form.merchantCenterCatCode.trim()) {
      setMessage({ severity: 'error', text: 'Merchant Center Category is required.' });
      return;
    }
    if (!form.storageLocationId) {
      setMessage({ severity: 'error', text: 'Storage Location is required.' });
      return;
    }
    const barcodeValidationError = form.barcode.trim()
      ? getBarcodeValidationError(form.barcode)
      : null;
    if (barcodeValidationError) {
      setMessage({ severity: 'error', text: barcodeValidationError });
      enqueueSnackbar(barcodeValidationError, { variant: 'error' });
      return;
    }
    if (images.length < 1) {
      setMessage({ severity: 'error', text: 'Please upload at least one image before saving.' });
      return;
    }
    const forSaleValidationError = getForSaleValidationError(form);
    if (forSaleValidationError) {
      setMessage({ severity: 'error', text: forSaleValidationError });
      enqueueSnackbar(forSaleValidationError, { variant: 'error' });
      // Show the missing Sale Details field.
      openSection('selling');
      window.requestAnimationFrame(() => {
        sellingSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      return;
    }
    if (!Number.isInteger(form.quantity) || form.quantity < 0) {
      setMessage({ severity: 'error', text: 'Qty must be a whole number greater than or equal to 0.' });
      return;
    }
    if (form.isSold) {
      if (!Number.isInteger(form.qtySold) || form.qtySold < 1) {
        setMessage({ severity: 'error', text: 'Qty Sold must be at least 1.' });
        return;
      }
      if (form.qtySold > form.quantity) {
        setMessage({ severity: 'error', text: 'Qty Sold cannot be greater than Qty.' });
        return;
      }
    }
    setIsSubmitting(true);
    setMessage(null);

    try {
      const endpoint = editId
        ? `/api/inventory/${encodeURIComponent(editId)}/update`
        : '/api/inventory';

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...createSavePayload(images),
          // CCG Eval: lets the server refuse this save if Claude updated the item after it loaded.
          ...(editId ? { claudeGuardSince: claudeGuardSinceRef.current } : {}),
          // Selling the last unit ends the FBM listing, Craigslist post and OfferUp listing (confirmed
          // via the warning dialog); a partial-quantity sale leaves them up for the remaining stock.
          ...(form.isSold && !wasSoldOnLoad && isFullQuantitySale ? { fbListingId: null, clListingId: null, offerUpListingId: null } : {}),
        }),
        credentials: 'same-origin',
      });

      const data = (await response.json().catch(() => ({}))) as SaveResponse;
      if (!response.ok || !data.ok) {
        throw new Error(
          data.message ||
            (editId ? 'Unable to update inventory item.' : 'Unable to create inventory item.'),
        );
      }

      const text = editId
        ? 'Item Updated'
        : data.duplicateSuppressed
          ? `Duplicate submit prevented. Using existing item ${data.ccgNumber || ''}.`
          : `Created inventory item: ${data.ccgNumber || ''}.`;
      enqueueSnackbar(text, { variant: 'success' });
      if (editId && data.becameSold && data.soldId) {
        setSoldOrderDialogItem({
          id: String(data.soldId),
          ccgNumber: data.soldCcgNumber || form.ccgNumber,
          title: form.saleTitle.trim() || form.title.trim(),
          soldAmount: form.soldAmount.trim(),
          soldChannel: form.soldChannel,
        });
      }
      if (editId && data.splitSale && data.soldId && String(data.soldId) !== editId) {
        // Partial-quantity sale: the sale lives on the new sold copy, so go there; the order
        // dialog (opened above for that copy) stays open across the navigation.
        navigate(paths.inventoryItemWithId(String(data.soldId)));
      } else if (editId) {
        setReloadToken((current) => current + 1);
      } else {
        navigate(inventoryManagerHref);
      }
    } catch (error) {
      const text = error instanceof Error ? error.message : 'Unable to save inventory item.';
      setMessage({ severity: 'error', text });
      enqueueSnackbar(text, { variant: 'error' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGenerateLargeTag = async () => {
    if (isGeneratingTag) return;

    if (savedSaleSnapshotRef.current && isSaleFieldsDirty(form, savedSaleSnapshotRef.current)) {
      enqueueSnackbar('There are unsaved changes. Please save first before printing a tag.', { variant: 'warning' });
      return;
    }

    setIsGeneratingTag(true);
    setMessage(null);

    try {
      const blob = await buildInventoryTagPdf(form, selectedCategoryName);
      const ccgNumber = form.ccgNumber.trim() || 'inventory';
      downloadBlob(blob, `${ccgNumber}-large-tag.pdf`);
      enqueueSnackbar('Large tag generated.', { variant: 'success' });

      if (editId) {
        setField('tagReprint', false);
        fetch(`/api/admin-v2/inventory/${encodeURIComponent(editId)}/clear-tag-reprint`, {
          method: 'POST',
          credentials: 'same-origin',
        }).catch(() => {});
      }
    } catch (error) {
      const text = error instanceof Error ? error.message : 'Unable to generate inventory tag.';
      setMessage({ severity: 'error', text });
      enqueueSnackbar(text, { variant: 'error' });
    } finally {
      setIsGeneratingTag(false);
    }
  };

  const handleReverbToggle = async () => {
    if (mode !== 'edit' || !editId || isReverbActionPending) return;

    if (buildFullFormSnapshot(form, images, tags) !== lastSavedFullSnapshotRef.current) {
      enqueueSnackbar('There are unsaved changes. Please save first before updating Reverb.', { variant: 'warning' });
      return;
    }

    const isListed = Boolean(form.reverbListingId);
    if (!isListed) {
      setReverbWizardOpen(true);
      return;
    }

    if (!window.confirm('Remove this listing from Reverb?')) return;

    setIsReverbActionPending(true);
    try {
      const response = await fetch(`/api/inventory/${encodeURIComponent(editId)}/reverb-remove`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = (await response.json().catch(() => ({}))) as { message?: string };
      if (!response.ok) {
        throw new Error(data.message || 'Unable to update Reverb listing.');
      }
      enqueueSnackbar('Removed from Reverb.', { variant: 'success' });
      setReloadToken((current) => current + 1);
    } catch (error) {
      const text = error instanceof Error ? error.message : 'Unable to update Reverb listing.';
      enqueueSnackbar(text, { variant: 'error' });
    } finally {
      setIsReverbActionPending(false);
    }
  };

  const handleReverbListed = (warning: string | null, published: boolean) => {
    setReverbWizardOpen(false);
    const listed = published ? 'Listed on Reverb.' : 'Added to Reverb as a draft — publish it on reverb.com.';
    if (warning) {
      enqueueSnackbar(`${listed} ${warning}`, { variant: 'warning', autoHideDuration: 10000 });
    } else {
      enqueueSnackbar(listed, { variant: 'success' });
    }
    setReloadToken((current) => current + 1);
  };

  const hasUnsavedChanges = () => buildFullFormSnapshot(form, images, tags) !== lastSavedFullSnapshotRef.current;
  // For the "Unsaved changes" dot in the save bar.
  const currentFullSnapshot = useMemo(() => buildFullFormSnapshot(form, images, tags), [form, images, tags]);
  const isDirty = !isLoading && currentFullSnapshot !== lastSavedFullSnapshotRef.current;

  // Collapsible sections. Each item starts with everything closed except Selling (when For Sale)
  // and Sold (when Is Sold). Turning For Sale or Is Sold on later opens that section too.
  const [openSections, setOpenSections] = useState<Record<SectionKey, boolean>>(CLOSED_SECTIONS);
  const sectionsInitKeyRef = useRef<string | null>(null);
  const sellingSectionRef = useRef<HTMLDivElement>(null);
  const toggleSection = (key: SectionKey) =>
    setOpenSections((current) => ({ ...current, [key]: !current[key] }));
  const openSection = (key: SectionKey) =>
    setOpenSections((current) => (current[key] ? current : { ...current, [key]: true }));

  useEffect(() => {
    if (isLoading) return;
    const itemKey = editId || 'new';
    if (sectionsInitKeyRef.current === itemKey) return;
    sectionsInitKeyRef.current = itemKey;
    setOpenSections({ ...CLOSED_SECTIONS, selling: form.forSale, sold: form.isSold });
  }, [isLoading, editId, form.forSale, form.isSold]);

  useEffect(() => {
    if (form.forSale) openSection('selling');
  }, [form.forSale]);

  // One-line summaries shown on the collapsed section headers.
  const otherCostsSummary = [
    formatSummaryMoney(form.mapPrice) ? `MAP ${formatSummaryMoney(form.mapPrice)}` : null,
    formatSummaryMoney(form.shipCost) ? `Ship ${formatSummaryMoney(form.shipCost)}` : null,
    Number.parseFloat(form.miles) > 0 ? `${form.miles} mi` : null,
    Number.parseFloat(form.minutesSpent) > 0 ? `${form.minutesSpent} min` : null,
  ].filter(Boolean).join(' · ') || 'MAP, ship, miles, minutes';
  const extDescSummary = [
    form.repairNotes.trim() ? 'Repair notes' : null,
    form.originalListingDesc.trim() ? 'Original desc.' : null,
  ].filter(Boolean).join(' · ') || 'Empty';
  const hasAiAnalysis = analysisHtmlToText(form.aiAnalysisText).trim() !== '';
  const activeChannelLabels = [
    form.salesChannelCcg ? 'CCG' : null,
    form.clListingId.trim() ? 'CL' : null,
    form.fbListingId.trim() ? 'FBM' : null,
    form.salesChannelReverb ? 'Reverb' : null,
    gxListing ? 'GX' : null,
    form.metaStore ? 'Meta' : null,
    form.offerUpListingId.trim() ? 'OfferUp' : null,
    form.salesChannelEbay ? 'EBay' : null,
    form.salesChannelNextdoor ? 'Nextdoor' : null,
    form.salesChannelOther ? 'Other' : null,
  ].filter(Boolean);
  const sellingSummary = form.forSale
    ? [
        formatSummaryMoney(form.salePrice),
        form.condition.trim() || null,
        activeChannelLabels.length ? activeChannelLabels.join(', ') : 'No channels',
      ].filter(Boolean).join(' · ')
    : 'Not for sale';
  const specsFilledCount = SPEC_FIELD_KEYS.filter((key) => String(form[key] ?? '').trim()).length;
  const soldSummary = form.isSold
    ? [formatSummaryMoney(form.soldAmount), form.soldChannel || null].filter(Boolean).join(' · ') || 'Sold'
    : 'Not sold';

  useEffect(() => {
    if (form.isSold) openSection('sold');
  }, [form.isSold]);

  const handleGxToggle = async () => {
    if (mode !== 'edit' || !editId || isGxActionPending) return;
    if (hasUnsavedChanges()) {
      enqueueSnackbar('There are unsaved changes. Please save first before updating Gear Exchange.', { variant: 'warning' });
      return;
    }
    if (!gxListing) {
      setGxWizardOpen(true);
      return;
    }
    if (!window.confirm('Delete this listing from Gear Exchange? This removes it on GX for good.')) return;

    setIsGxActionPending(true);
    try {
      const response = await fetch(`/api/inventory/${encodeURIComponent(editId)}/gx-remove`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = (await response.json().catch(() => ({}))) as { message?: string };
      if (!response.ok) throw new Error(data.message || 'Unable to remove the Gear Exchange listing.');
      enqueueSnackbar('Removed from Gear Exchange.', { variant: 'success' });
      setReloadToken((current) => current + 1);
    } catch (error) {
      enqueueSnackbar(error instanceof Error ? error.message : 'Unable to remove the Gear Exchange listing.', { variant: 'error' });
    } finally {
      setIsGxActionPending(false);
    }
  };

  const handleGxPublish = async () => {
    if (mode !== 'edit' || !editId || isGxActionPending || !gxListing) return;
    setIsGxActionPending(true);
    try {
      const response = await fetch(`/api/inventory/${encodeURIComponent(editId)}/gx-publish`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = (await response.json().catch(() => ({}))) as { message?: string; gxStatus?: string };
      if (!response.ok) throw new Error(data.message || 'Unable to publish on Gear Exchange.');
      enqueueSnackbar(
        data.gxStatus === 'pending_admin_review'
          ? 'Sent to Gear Exchange for review; it goes live once GX approves it.'
          : 'Published on Gear Exchange.',
        { variant: 'success' },
      );
      setReloadToken((current) => current + 1);
    } catch (error) {
      enqueueSnackbar(error instanceof Error ? error.message : 'Unable to publish on Gear Exchange.', { variant: 'error' });
    } finally {
      setIsGxActionPending(false);
    }
  };

  const handleEbayToggle = async () => {
    if (mode !== 'edit' || !editId || isEbayActionPending) return;
    if (hasUnsavedChanges()) {
      enqueueSnackbar('There are unsaved changes. Please save first before updating eBay.', { variant: 'warning' });
      return;
    }
    if (!ebayListing) {
      setEbayWizardOpen(true);
      return;
    }
    if (!window.confirm('End this eBay listing? It comes down on eBay right away.')) return;
    setIsEbayActionPending(true);
    try {
      const response = await fetch(`/api/inventory/${encodeURIComponent(editId)}/ebay-remove`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = (await response.json().catch(() => ({}))) as { message?: string };
      if (!response.ok) throw new Error(data.message || 'Unable to end the eBay listing.');
      enqueueSnackbar('Ended on eBay.', { variant: 'success' });
      setReloadToken((current) => current + 1);
    } catch (error) {
      enqueueSnackbar(error instanceof Error ? error.message : 'Unable to end the eBay listing.', { variant: 'error' });
    } finally {
      setIsEbayActionPending(false);
    }
  };

  const handleEbayListed = (text: string) => {
    setEbayWizardOpen(false);
    enqueueSnackbar(text, { variant: 'success', autoHideDuration: 8000 });
    setReloadToken((current) => current + 1);
  };

  const handleGxListed = (text: string) => {
    setGxWizardOpen(false);
    enqueueSnackbar(text, { variant: 'success', autoHideDuration: 8000 });
    setReloadToken((current) => current + 1);
  };

  const fbmSyncCommand = `cd /Users/dhp/Documents/Code/ccg/ccg-fbm-sync && ./venv/bin/python add_all.py --ccg-id ${getSavableCcgNumber(form.ccgNumber) || editId || ''}`;

  const handleCopyFbmCommand = () => {
    void navigator.clipboard.writeText(fbmSyncCommand).then(() => {
      enqueueSnackbar('Command copied.', { variant: 'success' });
    });
  };

  // Add to CL: copy a terminal command that runs ccg-cl-sync for just this item.
  const clSyncCommand = `cd /Users/dhp/Documents/Code/ccg/ccg-cl-sync && ./venv/bin/python add_all.py --ccg-id ${getSavableCcgNumber(form.ccgNumber) || editId || ''}`;

  const handleCopyClCommand = () => {
    void navigator.clipboard.writeText(clSyncCommand).then(() => {
      enqueueSnackbar('Command copied.', { variant: 'success' });
    });
  };

  // Facebook Marketplace via the CCG Agent: "Add to FBM" queues an fbm.add job; saves queue
  // fbm.update automatically (Worker side). This shows the job state and any out-of-sync warning.
  const loadFbmStatus = useCallback(async () => {
    if (!editId) {
      setFbmStatus(null);
      return null;
    }
    try {
      const response = await fetch(`/api/admin-v2/agent/fbm/items/${encodeURIComponent(editId)}/status`, {
        credentials: 'same-origin',
      });
      if (!response.ok) return null;
      const data = (await response.json()) as FbmItemStatus;
      setFbmStatus(data);
      return data;
    } catch {
      return null;
    }
  }, [editId]);

  useEffect(() => {
    void loadFbmStatus();
  }, [loadFbmStatus, reloadToken]);

  // While an add is queued or running, poll; when it finishes, reload the item to pick up the
  // listing ID the Worker linked.
  const fbmAddPending = Boolean(fbmStatus?.addPending);
  useEffect(() => {
    if (!fbmAddPending) return undefined;
    const timer = window.setInterval(() => {
      void loadFbmStatus().then((data) => {
        if (data && !data.addPending) {
          if (data.add?.status === 'done') enqueueSnackbar('Published on Facebook Marketplace.', { variant: 'success' });
          setReloadToken((current) => current + 1);
        }
      });
    }, 10000);
    return () => window.clearInterval(timer);
  }, [fbmAddPending, loadFbmStatus, enqueueSnackbar]);

  const handleFbmAdd = async () => {
    if (!editId || isFbmAddPending) return;
    if (hasUnsavedChanges()) {
      enqueueSnackbar('Save your changes first — the agent publishes the saved item.', { variant: 'warning' });
      return;
    }
    if (!window.confirm('Publish this item on Facebook Marketplace (and the 3 Colorado music groups)?')) return;
    setIsFbmAddPending(true);
    try {
      const response = await fetch(`/api/admin-v2/agent/fbm/items/${encodeURIComponent(editId)}/add`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = (await response.json().catch(() => ({}))) as { message?: string; status?: FbmItemStatus };
      if (!response.ok) throw new Error(data.message || 'Unable to queue the Facebook listing.');
      if (data.status) setFbmStatus(data.status);
      enqueueSnackbar('Queued for the CCG Agent. It will publish to Facebook shortly.', { variant: 'success' });
    } catch (error) {
      enqueueSnackbar(error instanceof Error ? error.message : 'Unable to queue the Facebook listing.', {
        variant: 'error',
      });
    } finally {
      setIsFbmAddPending(false);
    }
  };

  const handleEvalNextProduct = async () => {
    if (isFindingNextEval) return;
    if (
      buildFullFormSnapshot(form, images, tags) !== lastSavedFullSnapshotRef.current
      && !window.confirm('There are unsaved changes. Leave this item without saving?')
    ) {
      return;
    }

    setIsFindingNextEval(true);
    try {
      const params = new URLSearchParams();
      if (editId) params.set('exclude', editId);
      const response = await fetch(`/api/admin-v2/inventory/eval-next?${params.toString()}`, {
        method: 'GET',
        credentials: 'same-origin',
      });
      const data = (await response.json().catch(() => ({}))) as { id?: number | string | null; message?: string };
      if (!response.ok) {
        throw new Error(data.message || 'Unable to find next item to evaluate.');
      }
      if (data.id == null) {
        setNoEvalDialogOpen(true);
        return;
      }
      navigate(paths.inventoryItemWithId(String(data.id)));
    } catch (error) {
      const text = error instanceof Error ? error.message : 'Unable to find next item to evaluate.';
      enqueueSnackbar(text, { variant: 'error' });
    } finally {
      setIsFindingNextEval(false);
    }
  };

  const handleCheckReverbShipping = async () => {
    if (mode !== 'edit' || !editId || isCheckingReverbShipping) return;

    if (buildFullFormSnapshot(form, images, tags) !== lastSavedFullSnapshotRef.current) {
      enqueueSnackbar('There are unsaved changes. Please save first before checking Reverb shipping.', { variant: 'warning' });
      return;
    }

    setIsCheckingReverbShipping(true);
    try {
      const response = await fetch(`/api/inventory/${encodeURIComponent(editId)}/reverb-shipping-check`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = (await response.json().catch(() => ({}))) as { message?: string; labelFee?: number; newSoldAmount?: number };
      if (!response.ok) {
        throw new Error(data.message || 'Unable to check Reverb shipping.');
      }
      enqueueSnackbar(
        `Deducted $${(data.labelFee ?? 0).toFixed(2)} Reverb shipping label — new sold amount $${(data.newSoldAmount ?? 0).toFixed(2)}.`,
        { variant: 'success', autoHideDuration: 8000 },
      );
      setReloadToken((current) => current + 1);
    } catch (error) {
      enqueueSnackbar(error instanceof Error ? error.message : 'Unable to check Reverb shipping.', { variant: 'error' });
    } finally {
      setIsCheckingReverbShipping(false);
    }
  };

  const handleGenerateSaleDescription = async () => {
    try {
      const text = await buildSaleDescriptionFromTemplate(GUITAR_LISTING_TEMPLATE_URL, 'listing');
      setField('saleDescription', text);
      enqueueSnackbar('Sale description generated.', { variant: 'success' });
    } catch (error) {
      const text = error instanceof Error ? error.message : 'Unable to generate sale description.';
      setMessage({ severity: 'error', text });
      enqueueSnackbar(text, { variant: 'error' });
    }
  };

  const handleGeneratePackageDescription = async () => {
    try {
      const text = await buildSaleDescriptionFromTemplate(GUITAR_PACKAGE_TEMPLATE_URL, 'package');
      setField('saleDescription', text);
      enqueueSnackbar('Package description generated.', { variant: 'success' });
    } catch (error) {
      const text = error instanceof Error ? error.message : 'Unable to generate package description.';
      setMessage({ severity: 'error', text });
      enqueueSnackbar(text, { variant: 'error' });
    }
  };

  const handleReframeSaleTitleAndDescription = async () => {
    setIsReframing(true);
    try {
      const response = await fetch('/api/admin-v2/inventory/reframe', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: form.saleTitle, description: form.saleDescription }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.message || 'Unable to reframe title and description.');
      }
      setField('saleTitle', data.title);
      setField('saleDescription', data.description);
      enqueueSnackbar('Title and description reframed.', { variant: 'success' });
    } catch (error) {
      const text = error instanceof Error ? error.message : 'Unable to reframe title and description.';
      setMessage({ severity: 'error', text });
      enqueueSnackbar(text, { variant: 'error' });
    } finally {
      setIsReframing(false);
    }
  };

  const buildSaleDescriptionFromTemplate = async (templateUrl: string, templateName: string) => {
    const response = await fetch(templateUrl);
    if (!response.ok) throw new Error(`Unable to load guitar ${templateName} template.`);

    let text = await response.text();
    text = text.replaceAll('<ITEM_TEXT>', form.saleTitle.trim());
    text = replaceTemplatePrice(text, form.salePrice);

    [
      ['<BULLET1>', form.bullet1Text],
      ['<BULLET2>', form.bullet2Text],
      ['<BULLET3>', form.bullet3Text],
      ['<BULLET4>', form.bullet4Text],
      ['<BULLET5>', form.bullet5Text],
      ['<BULLET6>', form.bullet6Text],
    ].forEach(([placeholder, value]) => {
      text = replaceLinePlaceholder(text, placeholder, buildListingBulletText(value));
    });

    return text.trim();
  };

  const [isDownloadingZip, setIsDownloadingZip] = useState(false);
  // Name the ZIP after the title (when there is one) so it is easy to spot in Downloads.
  const handleDownloadZip = useCallback(async (title?: string) => {
    if (images.length === 0) return;
    setIsDownloadingZip(true);
    try {
      const titleSlug = (title ?? form.title)
        .replace(/[^A-Za-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 100);
      const ccgNumber = getSavableCcgNumber(form.ccgNumber);
      await downloadImagesAsZip(
        images.map((image) => new URL(image.url, window.location.origin).toString()),
        `${titleSlug || ccgNumber || 'inventory'}-images.zip`,
      );
    } finally {
      setIsDownloadingZip(false);
    }
  }, [images, form.ccgNumber, form.title]);

  const uploadButtonLabel = useMemo(() => {
    if (isUploading) return 'Uploading...';
    return images.length > 0 ? 'Add Images' : 'Upload Images';
  }, [images.length, isUploading]);

  const selectedCategoryName = useMemo(
    () => categoryOptions.find((option) => option.id === form.categoryId)?.name || '',
    [categoryOptions, form.categoryId],
  );
  const ccgProductUrl = mode === 'edit' && form.forSale && form.salesChannelCcg
    ? buildShopProductUrl(selectedCategoryName, form.saleUrl)
    : null;
  const parentCategoryOptions = useMemo(
    () => categoryOptions.filter((option) => option.parentId == null),
    [categoryOptions],
  );
  const secondaryCategoryOptions = useMemo(() => {
    const parentId = Number(form.categoryId);
    if (!Number.isFinite(parentId) || parentId <= 0) return [];
    return categoryOptions.filter((option) => option.parentId === parentId);
  }, [categoryOptions, form.categoryId]);
  const secondaryCategoryDisabled = !form.categoryId || secondaryCategoryOptions.length === 0;

  useEffect(() => {
    if (!form.secondaryCategoryId || categoryOptions.length === 0) return;
    if (!form.categoryId || !secondaryCategoryOptions.some((option) => option.id === form.secondaryCategoryId)) {
      setForm((current) => (
        current.secondaryCategoryId ? { ...current, secondaryCategoryId: '' } : current
      ));
    }
  }, [categoryOptions.length, form.categoryId, form.secondaryCategoryId, secondaryCategoryOptions]);

  const openAiAnalysisDialog = () => {
    setAiAnalysisDraft(form.aiAnalysisText);
    setAiAnalysisDialogOpen(true);
    setMessage(null);
  };

  const closeAiAnalysisDialog = () => {
    setAiAnalysisDialogOpen(false);
  };

  const saveAiAnalysisDraft = () => {
    setField('aiAnalysisText', aiAnalysisDraft);
    setAiAnalysisDialogOpen(false);
  };

  const openPhotoAnalysisDialog = () => {
    setPhotoAnalysisTitle(form.title);
    setPhotoAnalysisReply('');
    setPhotoAnalysisPromptCopied(false);
    setPhotoAnalysisDownloadImages(true);
    setPhotoAnalysisBuildListing(false);
    setPhotoAnalysisError('');
    setPhotoAnalysisDialogOpen(true);
    setMessage(null);
  };

  const closePhotoAnalysisDialog = () => {
    setPhotoAnalysisDialogOpen(false);
  };

  // "Parent > Child" (or just "Parent") for each category, as offered to Claude.
  const categoryPromptLines = useMemo(() => {
    const byId = new Map(categoryOptions.map((option) => [option.id, option]));
    return categoryOptions.map((option) => {
      const parent = option.parentId != null ? byId.get(String(option.parentId)) : undefined;
      return { option, line: parent ? `${parent.name} > ${option.name}` : option.name };
    });
  }, [categoryOptions]);

  const copyPhotoAnalysisPrompt = async (event: MouseEvent<HTMLButtonElement>) => {
    setPhotoAnalysisError('');
    const container = event.currentTarget.parentElement || document.body;
    const includeImages = photoAnalysisDownloadImages && images.length > 0;
    const prompt = buildClaudeItemPrompt({
      title: photoAnalysisTitle.trim(),
      notes: photoAnalysisNotes,
      previousAnalysis: analysisHtmlToText(form.aiAnalysisText),
      categoryLines: categoryPromptLines.map((entry) => entry.line),
      merchantCodes: MERCHANT_CENTER_CATEGORY_OPTIONS.map((option) => option.key),
      buildListing: photoAnalysisBuildListing,
      includeImages,
    });
    const copyError = await copyTextToClipboard(prompt, container);
    if (copyError) {
      setPhotoAnalysisError(copyError);
      return;
    }
    setPhotoAnalysisPromptCopied(true);
    if (includeImages) await handleDownloadZip(photoAnalysisTitle.trim());
  };

  // Fill the form from a pasted Claude reply (the paste flow; the CCG Eval connector saves on the
  // server instead): AI Analysis and the item fields (per the overwrite options), plus, when there is
  // a listing (Build Listing), the For Sale listing: sale title, description and bullets 1–5 are
  // replaced, the item is marked For Sale (same as checking the box), and the sale URL slug is
  // generated from the new title only when it is still blank. Returns the snackbar text.
  const applyClaudeResult = (result: {
    analysisHtml: string;
    replyFields: ClaudeDesktopFields;
    listing: ClaudeListing | null;
    dialogTitle: string;
    overwrite: boolean;
    replaceTitle: boolean;
  }): string => {
    const { analysisHtml, replyFields, listing, dialogTitle, overwrite, replaceTitle } = result;
    const wanted = replyFields.category.toLowerCase().replace(/\s+/g, ' ');
    const lastSegment = wanted.split('>').pop()?.trim() || '';
    const match = categoryPromptLines.find((entry) => entry.line.toLowerCase() === wanted)
      || categoryPromptLines.find((entry) => entry.option.name.toLowerCase() === lastSegment);
    const matchedParentId = match?.option.parentId != null ? String(match.option.parentId) : match?.option.id || '';
    const fields: PhotoAnalysisFields = {
      title: replyFields.title,
      brand: replyFields.brand,
      model: replyFields.model,
      finish: replyFields.finish,
      yearRange: replyFields.yearRange,
      serialNumber: replyFields.serialNumber,
      categoryId: matchedParentId,
      secondaryCategoryId: match?.option.parentId != null ? match.option.id : '',
      merchantCenterCatCode: MERCHANT_CENTER_CATEGORY_OPTIONS.some((option) => option.key === replyFields.merchantCenterCatCode)
        ? replyFields.merchantCenterCatCode
        : '',
      privatePartyValue: replyFields.privatePartyValue,
    };
    const { filled } = applyPhotoAnalysis(form, analysisHtml, fields, dialogTitle, overwrite, replaceTitle);
    const generatedSlug = listing && !form.saleUrl.trim() ? generateSaleUrlSlugFromTitle(listing.saleTitle) : '';
    setForm((current) => {
      const analyzed = applyPhotoAnalysis(current, analysisHtml, fields, dialogTitle, overwrite, replaceTitle).next;
      if (!listing) return analyzed;
      let next: FormState = { ...analyzed, forSale: true, salesChannelCcg: true, queue: 'For Sale' };
      if (!current.forSale && !wasForSaleOnLoadRef.current && !hasAnySaleBulletText(current)) {
        next = { ...next, bullet6Text: 'FINANCING AVAILABLE!', bullet6Danger: false, bullet6Highlight: true };
      }
      if (current.forSale) next = { ...next, salesChannelCcg: current.salesChannelCcg };
      return {
        ...next,
        saleTitle: listing.saleTitle || current.saleTitle,
        saleDescription: listing.description || current.saleDescription,
        bullet1Text: listing.bullets[0] ?? current.bullet1Text,
        bullet2Text: listing.bullets[1] ?? current.bullet2Text,
        bullet3Text: listing.bullets[2] ?? current.bullet3Text,
        bullet4Text: listing.bullets[3] ?? current.bullet4Text,
        bullet5Text: listing.bullets[4] ?? current.bullet5Text,
        saleUrl: !current.saleUrl.trim() && generatedSlug ? generatedSlug : current.saleUrl,
      };
    });
    if (generatedSlug) setSaleUrlReadOnly(true);
    return listing
      ? `Filled from Claude: ${[...filled, 'listing'].join(', ')}, and marked For Sale. Review and save.`
      : `Filled from Claude: ${filled.join(', ')}. Review and save.`;
  };

  // Paste flow: read Claude's pasted reply and fill the form with the dialog's options.
  const fillFromClaudeReply = () => {
    setPhotoAnalysisError('');
    let parsed: ReturnType<typeof parseClaudeItemPaste>;
    try {
      parsed = parseClaudeItemPaste(
        photoAnalysisReplyRef.current?.innerHTML || '',
        photoAnalysisReplyRef.current?.innerText || '',
        photoAnalysisBuildListing,
      );
    } catch (error) {
      setPhotoAnalysisError(error instanceof Error ? error.message : "Unable to read Claude's reply.");
      return;
    }
    const text = applyClaudeResult({
      analysisHtml: parsed.analysisHtml,
      replyFields: parsed.fields,
      listing: parsed.listing,
      dialogTitle: photoAnalysisTitle.trim(),
      overwrite: photoAnalysisOverwrite,
      replaceTitle: photoAnalysisReplaceTitle,
    });
    setPhotoAnalysisDialogOpen(false);
    enqueueSnackbar(text, { variant: 'success' });
  };

  // CCG Eval connector: tell the Worker which saved item is on screen (get_current_item).
  useEvalFocusPing(!isLoading && editId ? { kind: 'inventory', id: editId } : null);

  return (
    <Stack direction="column" height={1} gap={3} sx={{ minWidth: 0 }}>
      <Paper sx={{ px: { xs: 3, md: 5 }, py: 3 }}>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          sx={{
            gap: 2,
            alignItems: { sm: 'center' },
            justifyContent: 'space-between',
          }}
        >
          <Stack direction="row" sx={{ gap: 2, alignItems: 'center', flexWrap: 'wrap' }}>
            <Typography variant="h4">{pageTitle}</Typography>
            {ccgProductUrl ? (
              <Button
                variant="outlined"
                size="small"
                href={ccgProductUrl}
                target="_blank"
                rel="noopener noreferrer"
                endIcon={<IconifyIcon icon="material-symbols:open-in-new-rounded" fontSize={18} />}
              >
                View on CCG
              </Button>
            ) : null}
          </Stack>

          <Tooltip title="Back">
            <IconButton
              aria-label="Back"
              onClick={() => navigate(inventoryManagerHref)}
              sx={{
                width: 40,
                height: 40,
                border: 1,
                borderColor: 'divider',
                bgcolor: 'background.elevation1',
                color: 'text.primary',
                '&:hover': {
                  bgcolor: 'background.elevation2',
                },
              }}
            >
              <IconifyIcon icon="material-symbols:arrow-back-rounded" fontSize={20} />
            </IconButton>
          </Tooltip>
        </Stack>
      </Paper>

      {message ? <Alert severity={message.severity}>{message.text}</Alert> : null}
      {!isLoading ? (
        <ClaudeQueueBar
          key={`inventory-${editId || 'new'}`}
          kind="inventory"
          id={editId}
          showBuildListing
          onClaudeSaved={() => setReloadToken((current) => current + 1)}
        />
      ) : null}

      <Box sx={{ p: { xs: 2, md: 5 }, minWidth: 0 }}>
        {isLoading ? (
          <Stack sx={{ alignItems: 'center', py: 8 }} spacing={2}>
            <CircularProgress size={28} />
            <Typography sx={{ color: 'text.secondary' }}>Loading inventory item…</Typography>
          </Stack>
        ) : (
          <Stack direction="column" spacing={4}>
            <Grid container spacing={3}>
              <Grid size={{ xs: 12, md: 4 }}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  {mode === 'edit' ? (
                    <Tooltip title="Duplicate">
                      <IconButton
                        aria-label="Duplicate"
                        onClick={() => setDuplicateConfirmOpen(true)}
                        disabled={isSubmitting || isDuplicating}
                        sx={{
                          width: 44,
                          height: 44,
                          border: 1,
                          borderColor: 'divider',
                          bgcolor: 'background.elevation1',
                          color: 'text.primary',
                          flexShrink: 0,
                          '&:hover': {
                            bgcolor: 'background.elevation2',
                          },
                        }}
                      >
                        <IconifyIcon icon="material-symbols:content-copy-outline-rounded" fontSize={20} />
                      </IconButton>
                    </Tooltip>
                  ) : null}
                  <TextField
                    fullWidth
                    label="CCG Number"
                    value={form.ccgNumber}
                    InputProps={{ readOnly: true }}
                  />
                </Stack>
              </Grid>
              <Grid size={{ xs: 12, md: 4 }} data-admin-barcode-field="true">
                <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
                  <TextField
                    fullWidth
                    data-admin-barcode-field="true"
                    label="Barcode"
                    value={form.barcode}
                    onChange={(event) => setField('barcode', event.target.value)}
                    onFocus={() => {
                      (window as BarcodeFocusWindow).__ccgAdminBarcodeInputFocused = true;
                    }}
                    onBlur={() => {
                      (window as BarcodeFocusWindow).__ccgAdminBarcodeInputFocused = false;
                    }}
                    error={Boolean(form.barcode && getBarcodeValidationError(form.barcode))}
                    helperText={
                      form.barcode && getBarcodeValidationError(form.barcode)
                        ? getBarcodeValidationError(form.barcode)
                        : 'Scan or enter an official barcode, or leave blank.'
                    }
                    inputProps={{
                      name: 'barcode',
                      id: 'barcode',
                      'aria-label': 'Barcode',
                      'data-admin-barcode-field': 'true',
                      inputMode: 'numeric',
                      pattern: '[0-9]*',
                      minLength: 8,
                      maxLength: 20,
                    }}
                    slotProps={{
                      htmlInput: {
                        name: 'barcode',
                        id: 'barcode',
                        'aria-label': 'Barcode',
                        'data-admin-barcode-field': 'true',
                        inputMode: 'numeric',
                        pattern: '[0-9]*',
                        minLength: 8,
                        maxLength: 20,
                      },
                    }}
                  />
                  <Tooltip title="Lookup UPC data">
                    <span>
                      <IconButton
                        aria-label="Lookup UPC data"
                        color="primary"
                        disabled={!form.barcode.trim() || Boolean(getBarcodeValidationError(form.barcode))}
                        onClick={openUpcLookupDialog}
                        sx={{
                          width: 44,
                          height: 44,
                          mt: 0.75,
                          border: 1,
                          borderColor: 'primary.main',
                          bgcolor: 'background.elevation1',
                          '&:hover': {
                            bgcolor: 'background.elevation2',
                          },
                        }}
                      >
                        <IconifyIcon icon="material-symbols:search-rounded" fontSize={20} />
                      </IconButton>
                    </span>
                  </Tooltip>
                </Stack>
              </Grid>
              <Grid size={{ xs: 12, md: 2 }}>
                <TextField
                  fullWidth
                  label="Purchased Date"
                  type="date"
                  value={form.purchasedDate}
                  onChange={(event) => setField('purchasedDate', event.target.value)}
                  slotProps={{ inputLabel: { shrink: true } }}
                />
              </Grid>
              <Grid size={{ xs: 12, md: 2 }}>
                <TextField
                  fullWidth
                  label="Qty"
                  type="number"
                  value={form.quantity}
                  onChange={(event) => {
                    const parsed = Number.parseInt(event.target.value, 10);
                    setField('quantity', Number.isFinite(parsed) ? parsed : 0);
                  }}
                  inputProps={{ min: 0, step: 1 }}
                />
              </Grid>

              <Grid size={12}>
                <Stack spacing={1.5}>
                  <Typography variant="subtitle2">Images</Typography>
                  <input
                    ref={fileInputRef}
                    type="file"
                    hidden
                    accept="image/*"
                    multiple
                    onChange={handleFileChange}
                  />
                </Stack>
              </Grid>

              <Grid size={12}>
                <Stack spacing={1.5}>
                  <Stack
                    direction={{ xs: 'column', md: 'row' }}
                    spacing={1.5}
                    sx={{ alignItems: { md: 'center' }, width: 1 }}
                  >
                    <Button
                      variant="outlined"
                      color="inherit"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isUploading || isImporting || isSubmitting}
                      startIcon={<IconifyIcon icon="material-symbols:upload-rounded" />}
                    >
                      {uploadButtonLabel}
                    </Button>
                    {images.length ? (
                      <Tooltip title={isDownloadingZip ? 'Downloading…' : 'Download all images as ZIP'}>
                        <span>
                          <IconButton
                            onClick={() => handleDownloadZip()}
                            disabled={isDownloadingZip}
                            sx={{ border: 1, borderColor: 'divider', alignSelf: { xs: 'flex-start', md: 'center' } }}
                          >
                            <IconifyIcon
                              icon={isDownloadingZip ? 'material-symbols:hourglass-top-rounded' : 'material-symbols:folder-zip-outline-rounded'}
                              sx={{ fontSize: 20 }}
                            />
                          </IconButton>
                        </span>
                      </Tooltip>
                    ) : null}
                    {sourceImageUrl ? (
                      <Button
                        variant="outlined"
                        color="primary"
                        onClick={handleImportSourceImage}
                        disabled={isUploading || isImporting || isSubmitting}
                        startIcon={<IconifyIcon icon="material-symbols:download-rounded" />}
                      >
                        {isImporting ? 'Importing...' : 'Import Source Image'}
                      </Button>
                    ) : null}
                    <Chip
                      label={`${images.length}/${INVENTORY_MAX_IMAGES} images`}
                      color="primary"
                      variant="soft"
                    />
                  </Stack>

                  <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    Upload 1 primary image plus up to 19 additional images.
                  </Typography>
                </Stack>
              </Grid>

              {images.length ? (
                <Grid size={12}>
                  <Grid container spacing={2}>
                    {images.map((image, index) => (
                      <Grid key={`${image.url}-${index}`} size={{ xs: 12, sm: 6, md: 3 }}>
                        <Paper
                          variant="outlined"
                          sx={{
                            p: 1,
                            borderRadius: 3,
                            bgcolor: 'background.default',
                            '&:hover .inventory-image-promote': {
                              opacity: 1,
                              transform: 'translateY(0)',
                            },
                          }}
                        >
                          <Stack spacing={1}>
                            <Box
                              sx={{
                                position: 'relative',
                                width: '100%',
                                aspectRatio: '1 / 1',
                                borderRadius: 2,
                                overflow: 'hidden',
                                bgcolor: 'background.elevation1',
                                cursor: 'pointer',
                              }}
                              onClick={() => setPreviewImage(image.url)}
                            >
                              {index > 0 ? (
                                <Stack
                                  direction="row"
                                  spacing={1}
                                  className="inventory-image-promote"
                                  sx={{
                                    position: 'absolute',
                                    top: 8,
                                    right: 8,
                                    zIndex: 1,
                                    opacity: 0,
                                    transform: 'translateY(-4px)',
                                    transition: 'opacity 160ms ease, transform 160ms ease',
                                  }}
                                >
                                  {index > 1 ? (
                                    <Tooltip title="Move left">
                                      <IconButton
                                        size="small"
                                        aria-label="Move image left"
                                        disabled={isSubmitting}
                                        onClick={(event) => {
                                          event.stopPropagation();
                                          void handleMoveImage(index, 'left');
                                        }}
                                        sx={{
                                          bgcolor: 'rgba(15, 23, 42, 0.78)',
                                          color: 'common.white',
                                          border: 1,
                                          borderColor: 'rgba(255,255,255,0.12)',
                                          '&:hover': {
                                            bgcolor: 'rgba(15, 23, 42, 0.92)',
                                          },
                                        }}
                                      >
                                        <IconifyIcon icon="material-symbols:arrow-back-rounded" fontSize={18} />
                                      </IconButton>
                                    </Tooltip>
                                  ) : null}
                                  {index < images.length - 1 ? (
                                    <Tooltip title="Move right">
                                      <IconButton
                                        size="small"
                                        aria-label="Move image right"
                                        disabled={isSubmitting}
                                        onClick={(event) => {
                                          event.stopPropagation();
                                          void handleMoveImage(index, 'right');
                                        }}
                                        sx={{
                                          bgcolor: 'rgba(15, 23, 42, 0.78)',
                                          color: 'common.white',
                                          border: 1,
                                          borderColor: 'rgba(255,255,255,0.12)',
                                          '&:hover': {
                                            bgcolor: 'rgba(15, 23, 42, 0.92)',
                                          },
                                        }}
                                      >
                                        <IconifyIcon icon="material-symbols:arrow-forward-rounded" fontSize={18} />
                                      </IconButton>
                                    </Tooltip>
                                  ) : null}
                                </Stack>
                              ) : null}
                              <Box
                                component="img"
                                src={image.url}
                                alt={`Inventory image ${index + 1}`}
                                sx={{ width: 1, height: 1, objectFit: 'cover' }}
                              />
                            </Box>

                            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
                              {index === 0 ? (
                                <Chip label="Primary" size="small" color="warning" variant="soft" />
                              ) : (
                                <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
                                  <Tooltip title="Make primary image">
                                    <IconButton
                                      size="small"
                                      aria-label="Make image primary"
                                      disabled={isSubmitting}
                                      onClick={() => {
                                        void handlePromoteImage(index);
                                      }}
                                      sx={{ color: 'warning.main' }}
                                    >
                                      <IconifyIcon icon="material-symbols:star-outline-rounded" fontSize={18} />
                                    </IconButton>
                                  </Tooltip>
                                  <Tooltip title={image.isPrivate ? 'Private image' : 'Public image'}>
                                    <IconButton
                                      size="small"
                                      aria-label={image.isPrivate ? 'Mark image public' : 'Mark image private'}
                                      disabled={isSubmitting}
                                      onClick={() => {
                                        void handleToggleImagePrivate(index);
                                      }}
                                      sx={{
                                        color: image.isPrivate ? 'warning.main' : 'text.secondary',
                                      }}
                                    >
                                      <IconifyIcon
                                        icon={
                                          image.isPrivate
                                            ? 'material-symbols:lock-rounded'
                                            : 'material-symbols:lock-outline-rounded'
                                        }
                                        fontSize={18}
                                      />
                                    </IconButton>
                                  </Tooltip>
                                </Stack>
                              )}
                              <IconButton
                                size="small"
                                aria-label="Remove image"
                                disabled={images.length <= 1 || isSubmitting}
                                onClick={() => {
                                  void handleDeleteImage(index);
                                }}
                              >
                                <IconifyIcon icon="material-symbols:delete-outline-rounded" fontSize={18} />
                              </IconButton>
                            </Stack>
                          </Stack>
                        </Paper>
                      </Grid>
                    ))}
                  </Grid>
                </Grid>
              ) : null}

              <Grid size={12}>
                <TextField
                  fullWidth
                  label="YouTube Url"
                  value={form.videoUrl}
                  onChange={(event) => setField('videoUrl', event.target.value)}
                  inputProps={{ maxLength: 200 }}
                />
              </Grid>

              <Grid size={12}>
                <Typography variant="overline" sx={{ color: 'text.secondary', letterSpacing: 0.6 }}>
                  Inventory Details
                </Typography>
              </Grid>

              <Grid size={12}>
                <TextField
                  fullWidth
                  label="Title"
                  value={form.title}
                  onChange={(event) => setField('title', event.target.value)}
                  inputProps={{ maxLength: 240 }}
                />
              </Grid>

              <Grid size={{ xs: 12, md: 3 }}>
                <TextField
                  select
                  fullWidth
                  label="Queue"
                  value={form.queue}
                  onChange={(event) => setField('queue', event.target.value)}
                >
                  {INVENTORY_QUEUE_OPTIONS.map((option) => (
                    <MenuItem key={option} value={option}>
                      {option}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>

              <Grid size={{ xs: 12, md: 3 }}>
                <TextField
                  select
                  fullWidth
                  label="Category"
                  value={form.categoryId}
                  onChange={(event) => setField('categoryId', event.target.value)}
                >
                  {parentCategoryOptions.map((option) => (
                    <MenuItem key={option.id} value={option.id}>
                      {option.label}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>

              <Grid size={{ xs: 12, md: 3 }}>
                <TextField
                  select
                  fullWidth
                  label="Subcategory"
                  value={form.secondaryCategoryId}
                  onChange={(event) => setField('secondaryCategoryId', event.target.value)}
                  disabled={secondaryCategoryDisabled}
                  helperText={
                    !form.categoryId
                      ? 'Select a category first.'
                      : secondaryCategoryOptions.length === 0
                        ? 'No child categories available.'
                        : undefined
                  }
                >
                  <MenuItem value="">None</MenuItem>
                  {secondaryCategoryOptions.map((option) => (
                    <MenuItem key={`secondary-${option.id}`} value={option.id}>
                      {option.name}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>

              <Grid size={{ xs: 12, md: 3 }}>
                <TextField
                  select
                  fullWidth
                  label="Merchant Center Category"
                  value={form.merchantCenterCatCode}
                  onChange={(event) => setField('merchantCenterCatCode', event.target.value)}
                >
                  <MenuItem value="">—</MenuItem>
                  {MERCHANT_CENTER_CATEGORY_OPTIONS.map((option) => (
                    <MenuItem key={option.key} value={option.key}>
                      {option.key}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>

              <Grid size={{ xs: 12, md: 4 }}>
                <TextField
                  fullWidth
                  label="Brand"
                  value={form.brand}
                  onChange={(event) => setField('brand', event.target.value)}
                  inputProps={{ maxLength: 120 }}
                />
              </Grid>

              <Grid size={{ xs: 12, md: 4 }}>
                <TextField
                  fullWidth
                  label="Year Range"
                  value={form.yearRange}
                  onChange={(event) => setField('yearRange', event.target.value)}
                  inputProps={{ maxLength: 120 }}
                />
              </Grid>
              <Grid size={{ xs: 12, md: 4 }}>
                <TextField
                  fullWidth
                  label="Model"
                  value={form.model}
                  onChange={(event) => setField('model', event.target.value)}
                  inputProps={{ maxLength: 180 }}
                />
              </Grid>
              <Grid size={{ xs: 12, md: 4 }}>
                <TextField
                  fullWidth
                  label="Finish"
                  value={form.finish}
                  onChange={(event) => setField('finish', event.target.value)}
                  inputProps={{ maxLength: 120 }}
                />
              </Grid>

              <Grid size={{ xs: 12, md: 6 }}>
                <TextField
                  fullWidth
                  label="Serial Number"
                  value={form.serialNumber}
                  onChange={(event) => setField('serialNumber', event.target.value)}
                  inputProps={{ maxLength: 180 }}
                />
              </Grid>
              <Grid size={{ xs: 12, md: 6 }}>
                <TextField
                  select
                  fullWidth
                  label="Purchase Lot"
                  value={form.purchaseLotId}
                  onChange={(event) => setField('purchaseLotId', event.target.value)}
                >
                  <MenuItem value=""><em>None</em></MenuItem>
                  {purchaseLotOptions.map((lot) => (
                    <MenuItem key={lot.id} value={lot.id}>
                      {lot.name}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>
              <Grid size={{ xs: 12, md: 6 }}>
                <TextField
                  select
                  fullWidth
                  required
                  label="Storage Location"
                  value={
                    storageLocationOptions.some(
                      (location) => location.id === form.storageLocationId,
                    )
                      ? form.storageLocationId
                      : ''
                  }
                  onChange={(event) => setField('storageLocationId', event.target.value)}
                >
                  {storageLocationOptions
                    .filter(
                      (location) => location.isActive || location.id === form.storageLocationId,
                    )
                    .map((location) => (
                      <MenuItem key={location.id} value={location.id}>
                        {location.name}
                      </MenuItem>
                    ))}
                </TextField>
              </Grid>

              {/* Core costs. The rest sit under "Other costs". */}
              <Grid size={{ xs: 6, md: 3 }}>
                <TextField
                  fullWidth
                  label="Unit Cost ($)"
                  type="number"
                  value={form.unitPurchasePrice}
                  onChange={(event) => setField('unitPurchasePrice', event.target.value)}
                  inputProps={{ min: 0, step: 0.01 }}
                  InputProps={{
                    endAdornment: (
                      <InputAdornment position="end">
                        <Tooltip title="Profit margin targets">
                          <IconButton
                            aria-label="Show profit margin targets"
                            size="small"
                            onClick={() => setProfitTargetsOpen(true)}
                            edge="end"
                            sx={{
                              width: 24,
                              height: 24,
                              mr: 0.25,
                              border: 1,
                              borderColor: 'divider',
                              bgcolor: 'background.paper',
                              color: 'success.main',
                              fontSize: 13,
                              fontWeight: 800,
                              '&:hover': {
                                bgcolor: 'action.hover',
                              },
                            }}
                          >
                            $
                          </IconButton>
                        </Tooltip>
                      </InputAdornment>
                    ),
                  }}
                />
              </Grid>
              <Grid size={{ xs: 6, md: 3 }}>
                <TextField
                  fullWidth
                  label="Private Party Value ($)"
                  type="number"
                  value={form.privatePartyValue}
                  onChange={(event) => setField('privatePartyValue', event.target.value)}
                  inputProps={{ min: 0, step: 0.01 }}
                />
              </Grid>
              <Grid size={{ xs: 12, md: 6 }} sx={{ display: 'flex', alignItems: 'center' }}>
                <ButtonBase
                  onClick={() => toggleSection('otherCosts')}
                  aria-expanded={openSections.otherCosts}
                  sx={{ gap: 1, px: 1.5, py: 1, borderRadius: 2, minWidth: 0, maxWidth: 1, justifyContent: 'flex-start' }}
                >
                  <IconifyIcon
                    icon={openSections.otherCosts ? 'material-symbols:expand-less-rounded' : 'material-symbols:expand-more-rounded'}
                    fontSize={20}
                    style={{ flexShrink: 0 }}
                  />
                  <Typography variant="body2" sx={{ fontWeight: 600, flexShrink: 0 }}>
                    Other costs
                  </Typography>
                  <SectionSummaryText>{otherCostsSummary}</SectionSummaryText>
                </ButtonBase>
              </Grid>
              {openSections.otherCosts ? (
                <>
                  <Grid size={{ xs: 6, md: 3 }}>
                    <TextField
                      fullWidth
                      label="MAP Price ($)"
                      type="number"
                      value={form.mapPrice}
                      onChange={(event) => setField('mapPrice', event.target.value)}
                      inputProps={{ min: 0, step: 0.01 }}
                    />
                  </Grid>
                  <Grid size={{ xs: 6, md: 3 }}>
                    <TextField
                      fullWidth
                      label="Miles"
                      type="number"
                      value={form.miles}
                      onChange={(event) => setField('miles', event.target.value)}
                      inputProps={{ min: 0, step: 1 }}
                    />
                  </Grid>
                  <Grid size={{ xs: 6, md: 3 }}>
                    <TextField
                      fullWidth
                      label="Minutes Spent"
                      type="number"
                      value={form.minutesSpent}
                      onChange={(event) => setField('minutesSpent', event.target.value)}
                      inputProps={{ min: 0, step: 1 }}
                    />
                  </Grid>
                  <Grid size={{ xs: 6, md: 3 }}>
                    <TextField
                      fullWidth
                      label="Ship Cost ($)"
                      type="number"
                      value={form.shipCost}
                      onChange={(event) => setField('shipCost', event.target.value)}
                      inputProps={{ min: 0, step: 0.01 }}
                    />
                  </Grid>
                </>
              ) : null}

              <Grid size={12}>
                <Autocomplete
                  multiple
                  freeSolo
                  options={[]}
                  value={tags}
                  onChange={handleTagsChange}
                  renderValue={(value: readonly string[], getItemProps) =>
                    value.map((option: string, index: number) => {
                      const { key, ...rest } = getItemProps({ index });
                      return (
                        <Chip
                          key={key}
                          label={option}
                          color="primary"
                          variant="soft"
                          sx={{ m: 0.5 }}
                          {...rest}
                        />
                      );
                    })
                  }
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label="Tags"
                      placeholder="Type a tag and press Enter"
                    />
                  )}
                />
              </Grid>

              <Grid size={12}>
                <TextField
                  fullWidth
                  multiline
                  minRows={2}
                  label="Purchase Notes"
                  value={form.purchaseNotes}
                  onChange={(event) => setField('purchaseNotes', event.target.value)}
                  inputProps={{ maxLength: 4000 }}
                />
              </Grid>

              <Grid size={12}>
                <CollapsibleSection
                  title="Ext. Description Details"
                  summary={<SectionSummaryText>{extDescSummary}</SectionSummaryText>}
                  open={openSections.extDesc}
                  onToggle={() => toggleSection('extDesc')}
                >
                  <Stack direction="column" spacing={2.5} sx={{ pt: 1 }}>
                    <TextField
                      fullWidth
                      multiline
                      minRows={2}
                      maxRows={12}
                      label="Repair/Cleaning Notes"
                      value={form.repairNotes}
                      onChange={(event) => setField('repairNotes', event.target.value)}
                      inputProps={{ maxLength: 12000 }}
                      sx={notesFieldSx}
                    />
                    <TextField
                      fullWidth
                      multiline
                      minRows={2}
                      maxRows={12}
                      label="Original Listing Desc."
                      value={form.originalListingDesc}
                      onChange={(event) => setField('originalListingDesc', event.target.value)}
                      inputProps={{ maxLength: 12000 }}
                      sx={notesFieldSx}
                    />
                  </Stack>
                </CollapsibleSection>
              </Grid>

              <Grid size={12}>
                <CollapsibleSection
                  title="AI Analysis"
                  summary={
                    hasAiAnalysis ? (
                      <Chip
                        size="small"
                        color="success"
                        variant="soft"
                        label="Populated"
                        icon={<IconifyIcon icon="material-symbols:check-circle-rounded" fontSize={16} />}
                      />
                    ) : (
                      <SectionSummaryText>Empty</SectionSummaryText>
                    )
                  }
                  open={openSections.aiAnalysis}
                  onToggle={() => toggleSection('aiAnalysis')}
                  action={
                    <Button
                      size="small"
                      variant="outlined"
                      color="primary"
                      onClick={openPhotoAnalysisDialog}
                      disabled={isUploading}
                      startIcon={<IconifyIcon icon="material-symbols:imagesmode-rounded" />}
                      sx={{ flexShrink: 0, whiteSpace: 'nowrap' }}
                    >
                      <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
                        AI Analysis &amp;&nbsp;
                      </Box>
                      Listing Tools
                    </Button>
                  }
                >
                  {buildHtmlPreviewNode(
                    form.aiAnalysisText,
                    'Click to add AI analysis text.',
                    openAiAnalysisDialog,
                  )}
                </CollapsibleSection>
              </Grid>

              {/* Status flags: tap a pill to turn it on or off. */}
              <Grid size={12}>
                <Paper variant="outlined" sx={{ px: 2, py: 1.5, borderRadius: 3, bgcolor: 'background.default' }}>
                  <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                    <Typography
                      variant="overline"
                      sx={{ color: 'text.secondary', letterSpacing: 0.6, lineHeight: 1.5, mr: 0.5 }}
                    >
                      Status
                    </Typography>
                    <FlagChip label="Active" checked={form.isActive} onChange={(next) => setField('isActive', next)} />
                    <FlagChip label="Marked" checked={form.isMarked} onChange={(next) => setField('isMarked', next)} />
                    <FlagChip label="Personal" checked={form.isPersonal} onChange={(next) => setField('isPersonal', next)} />
                    <FlagChip
                      label="Consignment"
                      checked={form.isConsignment}
                      onChange={(next) => setField('isConsignment', next)}
                    />
                    <FlagChip label="Rented" checked={form.isRented} onChange={(next) => setField('isRented', next)} />
                    <FlagChip label="Custom" checked={form.isCustom} onChange={(next) => setField('isCustom', next)} />
                    <FlagChip
                      label="Only in-store"
                      checked={form.onlyInStore}
                      onChange={(next) => setField('onlyInStore', next)}
                    />
                    <FlagChip label="Tag Reprint" checked={form.tagReprint} onChange={(next) => setField('tagReprint', next)} />
                    <TextField
                      select
                      label="Subscription"
                      value={form.subscriptionId}
                      onChange={(event) => setField('subscriptionId', event.target.value)}
                      size="small"
                      sx={{ width: { xs: 1, sm: 220 }, ml: { sm: 'auto' } }}
                    >
                      <MenuItem value="">
                        <em>None</em>
                      </MenuItem>
                      {subscriptionOptions.map((sub) => (
                        <MenuItem key={sub.id} value={sub.id}>
                          {sub.name}
                        </MenuItem>
                      ))}
                    </TextField>
                  </Stack>
                </Paper>
              </Grid>

              {/* Selling: channels, listing actions and sale details. Opens when For Sale is on. */}
              <Grid size={12}>
                <CollapsibleSection
                  sectionRef={sellingSectionRef}
                  title="Selling"
                  summary={<SectionSummaryText>{sellingSummary}</SectionSummaryText>}
                  open={openSections.selling}
                  onToggle={() => toggleSection('selling')}
                  action={
                    <Tooltip title={form.isSold ? 'Turn off Sold first' : ''}>
                      <FormControlLabel
                        control={
                          <Switch
                            size="small"
                            checked={form.forSale}
                            disabled={form.isSold}
                            onChange={(event) => setField('forSale', event.target.checked)}
                          />
                        }
                        label="For Sale"
                        labelPlacement="start"
                        sx={{
                          m: 0,
                          gap: 0.5,
                          flexShrink: 0,
                          '& .MuiFormControlLabel-label': { fontWeight: 600, fontSize: 14, whiteSpace: 'nowrap' },
                        }}
                      />
                    </Tooltip>
                  }
                >
                  <Stack direction="column" spacing={2.5}>
                    <Box>
                      <Typography variant="caption" sx={{ display: 'block', mb: 1, color: 'text.secondary', fontWeight: 600 }}>
                        Channels
                      </Typography>
                      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                        <FlagChip label="CCG" checked={form.salesChannelCcg} onChange={(next) => setField('salesChannelCcg', next)} />
                        <FlagChip label="Meta Store" checked={form.metaStore} onChange={(next) => setField('metaStore', next)} />
                        <FlagChip
                          label="Nextdoor"
                          checked={form.salesChannelNextdoor}
                          onChange={(next) => setField('salesChannelNextdoor', next)}
                        />
                        <FlagChip label="Other" checked={form.salesChannelOther} onChange={(next) => setField('salesChannelOther', next)} />
                      </Stack>
                      {/* Reverb: status chip, listing link, add/delete + shipping */}
                      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center', mt: 1.5 }}>
                        <FlagChip
                          label="Reverb"
                          checked={form.salesChannelReverb}
                          tooltip="Set automatically by the Add to Reverb / Delete From Reverb button on this row."
                        />
                        {form.reverbListingId ? <ReverbListingLink reverbListingId={form.reverbListingId} /> : null}
                      <Tooltip title={mode !== 'edit' ? 'Save the item first before listing it on Reverb.' : ''}>
                        <span>
                          <Button
                            size="small"
                            variant="contained"
                            disabled={mode !== 'edit' || isReverbActionPending}
                            onClick={handleReverbToggle}
                            startIcon={
                              isReverbActionPending ? (
                                <CircularProgress color="inherit" size={16} />
                              ) : (
                                <Box component="img" src="/images/reverb-icon.svg" alt="" sx={{ width: 16, height: 16 }} />
                              )
                            }
                            sx={mode === 'edit' ? {
                              bgcolor: form.reverbListingId ? 'error.main' : 'warning.main',
                              color: '#fff',
                              '&:hover': { bgcolor: form.reverbListingId ? 'error.dark' : 'warning.dark' },
                            } : undefined}
                          >
                            {isReverbActionPending
                              ? 'Working...'
                              : (form.reverbListingId ? 'Delete From Reverb' : 'Add to Reverb')}
                          </Button>
                        </span>
                      </Tooltip>
                      {mode === 'edit' && form.reverbListingId ? (
                        <Button
                          size="small"
                          variant="outlined"
                          color="warning"
                          onClick={() => setReverbShippingOpen(true)}
                          startIcon={<Box component="img" src="/images/reverb-icon.svg" alt="" sx={{ width: 16, height: 16 }} />}
                        >
                          Reverb Shipping
                        </Button>
                      ) : null}
                      </Stack>
                      {/* Gear Exchange */}
                      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center', mt: 1.5 }}>
                        <FlagChip
                          label="Gear Exch."
                          checked={Boolean(gxListing)}
                          tooltip="Set automatically by the Add to GX / Delete From GX button on this row."
                        />
                        {gxListing ? (
                          <>
                            <Chip
                              size="small"
                              label={`${gxStatusLabel(gxListing.gxStatus)} · ${gxListing.payoutMethod === 'store_credit' ? 'gift card' : 'cash'}`}
                              color={gxListing.gxStatus === 'published' ? 'success' : 'default'}
                              variant="outlined"
                            />
                            <GxListingLink gxListingId={gxListing.gxListingId} title={form.saleTitle} brand={form.brand} />
                          </>
                        ) : null}
                      <Tooltip title={mode !== 'edit' ? 'Save the item first before listing it on Gear Exchange.' : (gxListing?.lastError ? `Last GX error: ${gxListing.lastError}` : '')}>
                        <span>
                          <Button
                            size="small"
                            variant="contained"
                            disabled={mode !== 'edit' || isGxActionPending}
                            onClick={() => void handleGxToggle()}
                            startIcon={
                              isGxActionPending ? (
                                <CircularProgress color="inherit" size={16} />
                              ) : (
                                <Box component="img" src="/images/gx-icon-white.svg" alt="" sx={{ width: 16, height: 16 }} />
                              )
                            }
                            sx={mode === 'edit' ? {
                              bgcolor: gxListing ? 'error.main' : '#1F2A44',
                              color: '#fff',
                              '&:hover': { bgcolor: gxListing ? 'error.dark' : '#141C2F' },
                            } : undefined}
                          >
                            {isGxActionPending ? 'Working...' : (gxListing ? 'Delete From GX' : 'Add to GX')}
                          </Button>
                        </span>
                      </Tooltip>
                      {gxListing?.gxStatus === 'draft' ? (
                        <Button
                          size="small"
                          variant="outlined"
                          disabled={isGxActionPending}
                          onClick={() => void handleGxPublish()}
                          startIcon={<Box component="img" src="/images/gx-icon.svg" alt="" sx={{ width: 16, height: 16 }} />}
                        >
                          Publish on GX
                        </Button>
                      ) : null}
                      </Stack>
                      {/* eBay: chip (system-managed), listing link, Add to / Delete From eBay */}
                      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center', mt: 1.5 }}>
                        <FlagChip
                          label="eBay"
                          checked={Boolean(ebayListing)}
                          tooltip="Set automatically by the Add to eBay / Delete From eBay button on this row."
                        />
                        {ebayListing?.ebayListingId ? (
                          <>
                            <Chip
                              size="small"
                              variant="outlined"
                              color={ebayListing.ebayStatus === 'published' ? 'success' : 'default'}
                              label={`${ebayListing.ebayStatus || 'listed'}${ebayListing.ebayPrice ? ` · $${Math.round(ebayListing.ebayPrice).toLocaleString('en-US')}` : ''}`}
                            />
                            <EbayListingLink ebayListingId={ebayListing.ebayListingId} />
                          </>
                        ) : null}
                        <Tooltip title={mode !== 'edit' ? 'Save the item first before listing it on eBay.' : (ebayListing?.lastError ? `Last eBay error: ${ebayListing.lastError}` : '')}>
                          <span>
                            <Button
                              size="small"
                              variant="contained"
                              disabled={mode !== 'edit' || isEbayActionPending}
                              onClick={() => void handleEbayToggle()}
                              startIcon={
                                isEbayActionPending ? (
                                  <CircularProgress color="inherit" size={16} />
                                ) : (
                                  <Box component="img" src="/images/ebay-icon.svg" alt="" sx={{ width: 16, height: 16 }} />
                                )
                              }
                              sx={mode === 'edit' ? {
                                bgcolor: ebayListing ? 'error.main' : '#0064D2',
                                color: '#fff',
                                '&:hover': { bgcolor: ebayListing ? 'error.dark' : '#0053B0' },
                              } : undefined}
                            >
                              {isEbayActionPending ? 'Working...' : (ebayListing ? 'Delete From eBay' : 'Add to eBay')}
                            </Button>
                          </span>
                        </Tooltip>
                      </Stack>
                      {ebayListing?.lastError ? (
                        <Alert severity="warning" sx={{ mt: 1 }}>eBay: {ebayListing.lastError}</Alert>
                      ) : null}
                      {/* Facebook Marketplace */}
                      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center', mt: 1.5 }}>
                        <TextField
                          size="small"
                          label="FBM Listing ID"
                          value={form.fbListingId}
                          onChange={(event) => setField('fbListingId', event.target.value)}
                          sx={{ width: { xs: 1, sm: 260 } }}
                        />
                        <FbmListingLink fbListingId={form.fbListingId} />
                      {form.fbListingId.trim() ? null : FBM_VIA_AGENT && fbmAddPending ? (
                        <Chip
                          size="small"
                          color="info"
                          variant="outlined"
                          icon={<CircularProgress size={12} />}
                          label={fbmStatus?.add?.status === 'claimed' ? 'FBM: publishing…' : 'FBM: queued for agent'}
                        />
                      ) : (
                        <Tooltip title={mode !== 'edit' ? 'Save the item first before listing it on FBM.' : ''}>
                          <span>
                            <Button
                              size="small"
                              variant="contained"
                              disabled={mode !== 'edit' || isFbmAddPending}
                              onClick={() => (FBM_VIA_AGENT ? void handleFbmAdd() : setFbmCommandOpen(true))}
                              startIcon={
                                isFbmAddPending ? (
                                  <CircularProgress color="inherit" size={16} />
                                ) : (
                                  <Box component="img" src="/images/fb.png" alt="" sx={{ width: 16, height: 16 }} />
                                )
                              }
                              sx={mode === 'edit' ? { bgcolor: '#1877F2', color: '#fff', '&:hover': { bgcolor: '#166FE5' } } : undefined}
                            >
                              Add to FBM
                            </Button>
                          </span>
                        </Tooltip>
                      )}
                      </Stack>
                      {FBM_VIA_AGENT && !form.fbListingId.trim() && !fbmAddPending && fbmStatus?.add?.status === 'failed' ? (
                        <Alert severity="warning" sx={{ mt: 1 }}>
                          Add to FBM failed
                          {fbmStatus.add.finishedAt ? ` (${new Date(fbmStatus.add.finishedAt).toLocaleString()})` : ''}:{' '}
                          {fbmStatus.add.error || 'unknown error'}
                        </Alert>
                      ) : null}
                      {form.fbListingId.trim() && fbmStatus?.outOfSync ? (
                        <Alert severity="warning" sx={{ mt: 1 }}>
                          Facebook Marketplace is out of sync as of {new Date(fbmStatus.outOfSync.since).toLocaleString()}
                          {fbmStatus.outOfSync.error ? `: ${fbmStatus.outOfSync.error}` : '.'}
                        </Alert>
                      ) : null}
                      {/* Craigslist */}
                      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center', mt: 1.5 }}>
                        <TextField
                          size="small"
                          label="CL Listing ID"
                          placeholder="Post id or link"
                          value={form.clListingId}
                          onChange={(event) => {
                            const value = event.target.value;
                            setForm((prev) => ({
                              ...prev,
                              clListingId: value,
                              // First time an id goes in: default the posted date to today.
                              clPostedAt: value.trim() && !prev.clListingId.trim() && !prev.clPostedAt ? todayYmd() : prev.clPostedAt,
                            }));
                          }}
                          sx={{ width: { xs: 1, sm: 260 } }}
                        />
                        <TextField
                          size="small"
                          select
                          label="Posted as"
                          value={form.clPostType}
                          onChange={(event) => setField('clPostType', event.target.value as FormState['clPostType'])}
                          disabled={!form.clListingId.trim()}
                          error={Boolean(form.clListingId.trim()) && !form.clPostType}
                          sx={{ width: 150 }}
                        >
                          <MenuItem value="">—</MenuItem>
                          <MenuItem value="owner">By owner</MenuItem>
                          <MenuItem value="dealer">By dealer ($5)</MenuItem>
                        </TextField>
                        <ClListingLink clListingId={form.clListingId} clPostType={form.clPostType} />
                      {form.clListingId.trim() ? null : (
                        <Tooltip title={mode !== 'edit' ? 'Save the item first before listing it on Craigslist.' : ''}>
                          <span>
                            <Button
                              size="small"
                              variant="contained"
                              disabled={mode !== 'edit'}
                              onClick={() => setClCommandOpen(true)}
                              startIcon={<Box component="img" src="/images/cl.png" alt="" sx={{ width: 16, height: 16, borderRadius: '2px' }} />}
                              sx={mode === 'edit' ? { bgcolor: '#5A1E9C', color: '#fff', '&:hover': { bgcolor: '#4A1782' } } : undefined}
                            >
                              Add to CL
                            </Button>
                          </span>
                        </Tooltip>
                      )}
                      </Stack>
                      {/* OfferUp */}
                      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center', mt: 1.5 }}>
                        <TextField
                          size="small"
                          label="OfferUp Listing ID"
                          placeholder="Listing id or link"
                          value={form.offerUpListingId}
                          onChange={(event) => setField('offerUpListingId', event.target.value)}
                          sx={{ width: { xs: 1, sm: 260 } }}
                        />
                        <OfferUpListingLink offerUpListingId={form.offerUpListingId} />
                      </Stack>
                    </Box>

                    <Box sx={{ pt: 2.5, borderTop: 1, borderColor: 'divider' }}>
                      <Typography variant="caption" sx={{ display: 'block', mb: 2, color: 'text.secondary', fontWeight: 600 }}>
                        Sale Details
                      </Typography>
                      <Grid container spacing={2.5}>
                        <Grid size={{ xs: 12, md: 10.2 }}>
                          <TextField
                            fullWidth
                            required
                            label="Title"
                            value={form.saleTitle}
                            onChange={(event) => setField('saleTitle', event.target.value)}
                            onFocus={handleSaleTitleFocus}
                            onBlur={handleSaleTitleBlur}
                            inputProps={{ maxLength: 200 }}
                          />
                        </Grid>
                        <Grid size={{ xs: 12, md: 1.8 }}>
                          <Button
                            fullWidth
                            variant="contained"
                            disabled={!form.forSale || !form.saleTitle.trim() || !form.saleDescription.trim() || isReframing}
                            onClick={handleReframeSaleTitleAndDescription}
                            startIcon={<IconifyIcon icon="material-symbols:auto-fix-high" fontSize={18} />}
                            sx={{ height: 56 }}
                          >
                            {isReframing ? 'Reframing...' : 'Reframe'}
                          </Button>
                        </Grid>
                        <Grid size={{ xs: 12, md: 3 }}>
                          <TextField
                            fullWidth
                            required
                            label="Sale Price"
                            type="number"
                            value={form.salePrice}
                            onChange={(event) => setField('salePrice', event.target.value)}
                            onBlur={() => {
                              const num = parseFloat(form.salePrice);
                              if (num > 0 && !form.regularPrice.trim()) {
                                setField('regularPrice', String(Math.ceil(num * 1.2)));
                              }
                            }}
                            inputProps={{ min: 0, step: 0.01 }}
                          />
                        </Grid>
                        <Grid size={{ xs: 12, md: 3 }}>
                          <TextField
                            fullWidth
                            required
                            label="Regular Price"
                            type="number"
                            value={form.regularPrice}
                            onChange={(event) => setField('regularPrice', event.target.value)}
                            inputProps={{ min: 0, step: 0.01 }}
                          />
                        </Grid>
                        <Grid size={{ xs: 12, md: 3 }}>
                          <TextField
                            select
                            fullWidth
                            required
                            label="Condition"
                            value={form.condition}
                            onChange={(event) => setField('condition', event.target.value)}
                          >
                            {SALE_CONDITION_OPTIONS.map((option) => (
                              <MenuItem key={option || 'blank'} value={option}>
                                {option || ' '}
                              </MenuItem>
                            ))}
                          </TextField>
                        </Grid>
                        <Grid size={{ xs: 12, md: 3 }}>
                          <Box
                            sx={{
                              height: 1,
                              minHeight: 90,
                              px: 2,
                              py: 1,
                              display: 'flex',
                              flexDirection: 'column',
                              justifyContent: 'center',
                              gap: 0.5,
                              bgcolor: 'background.paper',
                              border: 1,
                              borderColor: 'divider',
                              borderRadius: 3,
                            }}
                          >
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                              <FormControlLabel
                                control={(
                                  <Checkbox
                                    checked={form.allowShipping}
                                    onChange={(event) => setField('allowShipping', event.target.checked)}
                                  />
                                )}
                                label="Allow Shipping"
                              />
                              <TextField
                                label="Shipping $"
                                type="number"
                                size="small"
                                disabled={!form.allowShipping}
                                value={form.fixedShippingAmount}
                                onChange={(event) => setField('fixedShippingAmount', event.target.value)}
                                inputProps={{ min: 0, step: 0.01 }}
                                sx={{ width: 110 }}
                              />
                            </Box>
                            <FormControlLabel
                              control={(
                                <Checkbox
                                  checked={form.salesTaxIncluded}
                                  onChange={(event) => setField('salesTaxIncluded', event.target.checked)}
                                />
                              )}
                              label="Sales Tax Included"
                            />
                          </Box>
                        </Grid>
                        <Grid size={12}>
                          <TextField
                            fullWidth
                            required
                            multiline
                            minRows={4}
                            maxRows={8}
                            label="Description"
                            value={form.saleDescription}
                            onChange={(event) => setField('saleDescription', event.target.value)}
                            inputProps={{ maxLength: 12000 }}
                            sx={notesFieldSx}
                          />
                        </Grid>
                        <Grid size={12} sx={{ mt: -1 }}>
                          <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
                            <Button
                              size="small"
                              variant="contained"
                              onClick={handleGenerateSaleDescription}
                              startIcon={<IconifyIcon icon="material-symbols:sell-outline" fontSize={18} />}
                            >
                              Sale
                            </Button>
                            <Button
                              size="small"
                              variant="contained"
                              onClick={handleGeneratePackageDescription}
                              startIcon={<IconifyIcon icon="material-symbols:attach-money-rounded" fontSize={18} />}
                            >
                              Package
                            </Button>
                          </Stack>
                        </Grid>
                        <Grid size={{ xs: 12, md: 6 }}>
                          <TextField
                            fullWidth
                            required
                            label="Sale URL Slug"
                            inputRef={saleUrlInputRef}
                            value={form.saleUrl}
                            onChange={(event) => {
                              if (!saleUrlReadOnly) {
                                setField('saleUrl', event.target.value);
                              }
                            }}
                            onBlur={handleSaleUrlBlur}
                            InputProps={{
                              readOnly: saleUrlReadOnly,
                              endAdornment: saleUrlReadOnly ? (
                                <InputAdornment position="end">
                                  <Tooltip title="Edit sale URL slug">
                                    <IconButton
                                      aria-label="Edit sale URL slug"
                                      edge="end"
                                      size="small"
                                      onClick={unlockSaleUrl}
                                    >
                                      <IconifyIcon icon="material-symbols:edit-outline-rounded" fontSize={20} />
                                    </IconButton>
                                  </Tooltip>
                                </InputAdornment>
                              ) : null,
                            }}
                            inputProps={{ maxLength: 150 }}
                            helperText={
                              saleUrlReadOnly
                                ? 'URL segment is locked once populated.'
                                : 'URL segment used in the shop product URL, e.g. ovation-guitar-crate-amp-package'
                            }
                          />
                        </Grid>
                        <Grid size={{ xs: 12, md: 3 }}>
                          <TextField
                            fullWidth
                            required
                            label="Sale ZIP"
                            value={form.saleZip}
                            onChange={(event) => setField('saleZip', event.target.value)}
                            inputProps={{ maxLength: 10 }}
                          />
                        </Grid>
                        <Grid size={{ xs: 12, md: 3 }}>
                          <FormControlLabel
                            control={
                              <Checkbox
                                checked={form.clearance}
                                onChange={(event) => setField('clearance', event.target.checked)}
                              />
                            }
                            label="Clearance"
                          />
                        </Grid>
                        <Grid size={{ xs: 12, md: 6 }}>
                          <TextField
                            fullWidth
                            label="Bullet 1 Text"
                            value={form.bullet1Text}
                            onChange={(event) => setField('bullet1Text', event.target.value)}
                            inputProps={{ maxLength: 60 }}
                          />
                        </Grid>
                        <Grid size={{ xs: 12, md: 3 }}>
                          <FormControlLabel
                            control={
                              <Checkbox
                                checked={form.bullet1Danger}
                                onChange={(event) => setField('bullet1Danger', event.target.checked)}
                              />
                            }
                            label="Show in Red?"
                          />
                        </Grid>
                        <Grid size={{ xs: 12, md: 3 }}>
                          <FormControlLabel
                            control={
                              <Checkbox
                                checked={form.bullet1Highlight}
                                onChange={(event) => setField('bullet1Highlight', event.target.checked)}
                              />
                            }
                            label="Highlight Bullet?"
                          />
                        </Grid>
                        <Grid size={{ xs: 12, md: 6 }}>
                          <TextField
                            fullWidth
                            label="Bullet 2 Text"
                            value={form.bullet2Text}
                            onChange={(event) => setField('bullet2Text', event.target.value)}
                            inputProps={{ maxLength: 60 }}
                          />
                        </Grid>
                        <Grid size={{ xs: 12, md: 3 }}>
                          <FormControlLabel
                            control={
                              <Checkbox
                                checked={form.bullet2Danger}
                                onChange={(event) => setField('bullet2Danger', event.target.checked)}
                              />
                            }
                            label="Show in Red?"
                          />
                        </Grid>
                        <Grid size={{ xs: 12, md: 3 }}>
                          <FormControlLabel
                            control={
                              <Checkbox
                                checked={form.bullet2Highlight}
                                onChange={(event) => setField('bullet2Highlight', event.target.checked)}
                              />
                            }
                            label="Highlight Bullet?"
                          />
                        </Grid>
                        <Grid size={{ xs: 12, md: 6 }}>
                          <TextField
                            fullWidth
                            label="Bullet 3 Text"
                            value={form.bullet3Text}
                            onChange={(event) => setField('bullet3Text', event.target.value)}
                            inputProps={{ maxLength: 60 }}
                          />
                        </Grid>
                        <Grid size={{ xs: 12, md: 3 }}>
                          <FormControlLabel
                            control={
                              <Checkbox
                                checked={form.bullet3Danger}
                                onChange={(event) => setField('bullet3Danger', event.target.checked)}
                              />
                            }
                            label="Show in Red?"
                          />
                        </Grid>
                        <Grid size={{ xs: 12, md: 3 }}>
                          <FormControlLabel
                            control={
                              <Checkbox
                                checked={form.bullet3Highlight}
                                onChange={(event) => setField('bullet3Highlight', event.target.checked)}
                              />
                            }
                            label="Highlight Bullet?"
                          />
                        </Grid>
                        <Grid size={{ xs: 12, md: 6 }}>
                          <TextField
                            fullWidth
                            label="Bullet 4 Text"
                            value={form.bullet4Text}
                            onChange={(event) => setField('bullet4Text', event.target.value)}
                            inputProps={{ maxLength: 60 }}
                          />
                        </Grid>
                        <Grid size={{ xs: 12, md: 3 }}>
                          <FormControlLabel
                            control={
                              <Checkbox
                                checked={form.bullet4Danger}
                                onChange={(event) => setField('bullet4Danger', event.target.checked)}
                              />
                            }
                            label="Show in Red?"
                          />
                        </Grid>
                        <Grid size={{ xs: 12, md: 3 }}>
                          <FormControlLabel
                            control={
                              <Checkbox
                                checked={form.bullet4Highlight}
                                onChange={(event) => setField('bullet4Highlight', event.target.checked)}
                              />
                            }
                            label="Highlight Bullet?"
                          />
                        </Grid>
                        <Grid size={{ xs: 12, md: 6 }}>
                          <TextField
                            fullWidth
                            label="Bullet 5 Text"
                            value={form.bullet5Text}
                            onChange={(event) => setField('bullet5Text', event.target.value)}
                            inputProps={{ maxLength: 60 }}
                          />
                        </Grid>
                        <Grid size={{ xs: 12, md: 3 }}>
                          <FormControlLabel
                            control={
                              <Checkbox
                                checked={form.bullet5Danger}
                                onChange={(event) => setField('bullet5Danger', event.target.checked)}
                              />
                            }
                            label="Show in Red?"
                          />
                        </Grid>
                        <Grid size={{ xs: 12, md: 3 }}>
                          <FormControlLabel
                            control={
                              <Checkbox
                                checked={form.bullet5Highlight}
                                onChange={(event) => setField('bullet5Highlight', event.target.checked)}
                              />
                            }
                            label="Highlight Bullet?"
                          />
                        </Grid>
                        <Grid size={{ xs: 12, md: 6 }}>
                          <TextField
                            fullWidth
                            label="Bullet 6 Text"
                            value={form.bullet6Text}
                            onChange={(event) => setField('bullet6Text', event.target.value)}
                            inputProps={{ maxLength: 60 }}
                          />
                        </Grid>
                        <Grid size={{ xs: 12, md: 3 }}>
                          <FormControlLabel
                            control={
                              <Checkbox
                                checked={form.bullet6Danger}
                                onChange={(event) => setField('bullet6Danger', event.target.checked)}
                              />
                            }
                            label="Show in Red?"
                          />
                        </Grid>
                        <Grid size={{ xs: 12, md: 3 }}>
                          <FormControlLabel
                            control={
                              <Checkbox
                                checked={form.bullet6Highlight}
                                onChange={(event) => setField('bullet6Highlight', event.target.checked)}
                              />
                            }
                            label="Highlight Bullet?"
                          />
                        </Grid>
                        <Grid size={{ xs: 12, md: 3 }}>
                          <Button
                            fullWidth
                            variant="contained"
                            onClick={handleGenerateLargeTag}
                            disabled={isGeneratingTag}
                            startIcon={
                              isGeneratingTag ? (
                                <CircularProgress size={16} color="inherit" />
                              ) : (
                                <IconifyIcon icon="material-symbols:inventory-2-outline-rounded" fontSize={18} />
                              )
                            }
                          >
                            Gen. Large Tag
                          </Button>
                        </Grid>
                      </Grid>
                    </Box>
                  </Stack>
                </CollapsibleSection>
              </Grid>

              <Grid size={12}>
                <CollapsibleSection
                  title="Guitar Specs"
                  summary={<SectionSummaryText>{specsFilledCount} of {SPEC_FIELD_KEYS.length} filled</SectionSummaryText>}
                  open={openSections.specs}
                  onToggle={() => toggleSection('specs')}
                >
                  <Grid container spacing={2.5} sx={{ pt: 1 }}>
                    <Grid size={{ xs: 12, md: 4 }}>
                      <TextField
                        fullWidth
                        label="Weight (lbs)"
                        value={form.weightLbs}
                        onChange={(event) => setField('weightLbs', event.target.value)}
                        inputProps={{ maxLength: 10 }}
                        placeholder='e.g. 9.5'
                      />
                    </Grid>
                    <Grid size={{ xs: 12, md: 4 }}>
                      <TextField
                        fullWidth
                        label="Neck Profile"
                        value={form.neckProfile}
                        onChange={(event) => setField('neckProfile', event.target.value)}
                        inputProps={{ maxLength: 100 }}
                        placeholder="e.g. C Shape (modern, rounded)"
                      />
                    </Grid>
                    <Grid size={{ xs: 12, md: 4 }}>
                      <TextField
                        fullWidth
                        label="Neck Thickness"
                        value={form.neckThickness}
                        onChange={(event) => setField('neckThickness', event.target.value)}
                        inputProps={{ maxLength: 100 }}
                        placeholder='e.g. 0.86"–0.95"+ (chunky)'
                      />
                    </Grid>
                    <Grid size={{ xs: 12, md: 4 }}>
                      <TextField
                        fullWidth
                        label="Nut Width"
                        value={form.nutWidth}
                        onChange={(event) => setField('nutWidth', event.target.value)}
                        inputProps={{ maxLength: 100 }}
                        placeholder='e.g. 1.69" (standard)'
                      />
                    </Grid>
                    <Grid size={{ xs: 12, md: 4 }}>
                      <TextField
                        fullWidth
                        label="Neck Width (12th Fret)"
                        value={form.width12Fret}
                        onChange={(event) => setField('width12Fret', event.target.value)}
                        inputProps={{ maxLength: 100 }}
                        placeholder='e.g. 2.06"'
                      />
                    </Grid>
                    <Grid size={{ xs: 12, md: 4 }}>
                      <TextField
                        fullWidth
                        label="Fretboard Radius"
                        value={form.fretboardRadius}
                        onChange={(event) => setField('fretboardRadius', event.target.value)}
                        inputProps={{ maxLength: 100 }}
                        placeholder='e.g. 9.5" → modern Fender'
                      />
                    </Grid>
                    <Grid size={{ xs: 12, md: 4 }}>
                      <TextField
                        fullWidth
                        label="12th Fret Action"
                        value={form.twelveFretAction}
                        onChange={(event) => setField('twelveFretAction', event.target.value)}
                        inputProps={{ maxLength: 100 }}
                        placeholder='e.g. ~4/64"–5/64"'
                      />
                    </Grid>
                  </Grid>
                </CollapsibleSection>
              </Grid>

              {/* Sold: starts open when the item is sold. */}
              <Grid size={12}>
                <CollapsibleSection
                  title="Sold"
                  summary={<SectionSummaryText>{soldSummary}</SectionSummaryText>}
                  open={openSections.sold}
                  onToggle={() => toggleSection('sold')}
                >
                  <Grid container spacing={2.5} sx={{ pt: 1 }}>
                    <Grid size={12}>
                      <Stack direction="row" sx={{ alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
                        <FormControlLabel
                          control={
                            <Checkbox
                              checked={form.isSold}
                              onChange={(event) => setField('isSold', event.target.checked)}
                            />
                          }
                          label="Is Sold"
                        />
                        {editId && wasSoldOnLoad && form.isSold ? (
                          itemOrder ? (
                        <Button
                          size="small"
                          href={paths.orderManagerItemWithId(itemOrder.id)}
                          startIcon={<IconifyIcon icon="material-symbols:receipt-long-outline-rounded" fontSize={18} />}
                        >
                          Order {formatOrderNumber(itemOrder.orderNumber)}
                        </Button>
                      ) : (
                        <Button
                          size="small"
                          variant="outlined"
                          onClick={() => setSoldOrderDialogItem({
                            id: editId,
                            ccgNumber: form.ccgNumber,
                            title: form.saleTitle.trim() || form.title.trim(),
                            soldAmount: form.soldAmount.trim(),
                            soldChannel: form.soldChannel,
                          })}
                        >
                          Create / attach order
                        </Button>
                          )
                        ) : null}
                      </Stack>
                    </Grid>
                    <Grid size={{ xs: 12, md: 4 }}>
                      <TextField
                        fullWidth
                        label="Sold Amount"
                        type="number"
                        value={form.soldAmount}
                        onChange={(event) => setField('soldAmount', event.target.value)}
                        inputProps={{ min: 0, step: 0.01 }}
                      />
                    </Grid>
                    {form.isSold ? (
                      <Grid size={{ xs: 12, md: 4 }}>
                        <TextField
                          fullWidth
                          label="Qty Sold"
                          type="number"
                          value={form.qtySold}
                          disabled={form.quantity <= 1}
                          onChange={(event) => {
                            const parsed = Number.parseInt(event.target.value, 10);
                            const nextValue = Number.isFinite(parsed)
                              ? Math.min(Math.max(1, parsed), Math.max(1, form.quantity))
                              : 1;
                            setField('qtySold', nextValue);
                          }}
                          inputProps={{ min: 1, max: Math.max(1, form.quantity), step: 1 }}
                        />
                      </Grid>
                    ) : null}
                    <Grid size={{ xs: 12, md: 4 }}>
                      <TextField
                        select
                        fullWidth
                        label="Sold Channel"
                        value={form.soldChannel}
                        onChange={(event) => setField('soldChannel', event.target.value)}
                      >
                        <MenuItem value=""><em>None</em></MenuItem>
                        <MenuItem value="FBM">FBM</MenuItem>
                        <MenuItem value="CL">CL</MenuItem>
                        <MenuItem value="CCG External Web">CCG External Web</MenuItem>
                        <MenuItem value="CCG In-Store">CCG In-Store</MenuItem>
                        <MenuItem value="Reverb">Reverb</MenuItem>
                        <MenuItem value="OfferUp">OfferUp</MenuItem>
                        <MenuItem value="EBay">EBay</MenuItem>
                        <MenuItem value="Nextdoor">Nextdoor</MenuItem>
                        <MenuItem value="Sweetwater Gear Exchange">Sweetwater Gear Exchange</MenuItem>
                        <MenuItem value="Other">Other</MenuItem>
                      </TextField>
                    </Grid>
                    <Grid size={{ xs: 12, md: 4 }} sx={{ display: 'flex', alignItems: 'center' }}>
                      <Stack direction="row" sx={{ alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
                        <FormControlLabel
                          control={
                            <Checkbox
                              checked={form.soldShipCostAccounted}
                              onChange={(event) => setField('soldShipCostAccounted', event.target.checked)}
                            />
                          }
                          label="Ship Cost Accounted"
                        />
                        {!form.soldShipCostAccounted && form.soldChannel === 'Reverb' ? (
                          <Button
                            size="small"
                            variant="outlined"
                            loading={isCheckingReverbShipping}
                            onClick={() => void handleCheckReverbShipping()}
                          >
                            Check Reverb Shipping
                          </Button>
                        ) : null}
                      </Stack>
                    </Grid>
                    <Grid size={12}>
                      <TextField
                        fullWidth
                        multiline
                        minRows={2}
                        label="Sell Notes"
                        value={form.sellNotes}
                        onChange={(event) => setField('sellNotes', event.target.value)}
                        inputProps={{ maxLength: 4000 }}
                      />
                    </Grid>
                  </Grid>
                </CollapsibleSection>
              </Grid>
            </Grid>
            {/* Save bar: pinned to the bottom of the screen. */}
            <Box
              sx={{
                position: 'sticky',
                bottom: 0,
                zIndex: 5,
                mx: { xs: -2, md: -5 },
                px: { xs: 2, md: 5 },
                py: 1.5,
                bgcolor: 'background.paper',
                borderTop: 1,
                borderColor: 'divider',
                boxShadow: '0 -6px 16px rgba(0, 0, 0, 0.25)',
              }}
            >
              <Stack direction="row" sx={{ alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
                <Button
                  variant="contained"
                  color="primary"
                  disabled={isSubmitting || isUploading || isImporting}
                  onClick={handleSubmitWithSoldCheck}
                  startIcon={
                    isSubmitting ? (
                      <CircularProgress color="inherit" size={16} />
                    ) : (
                      <IconifyIcon icon="material-symbols:save-outline-rounded" />
                    )
                  }
                >
                  {isSubmitting ? 'Saving...' : submitLabel}
                </Button>
                {isDirty ? (
                  <Stack direction="row" sx={{ alignItems: 'center', gap: 0.75 }}>
                    <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: 'warning.main' }} />
                    <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                      Unsaved changes
                    </Typography>
                  </Stack>
                ) : null}
                <Box sx={{ flex: 1 }} />
                <Button
                  variant="contained"
                  color="secondary"
                  disabled={isFindingNextEval}
                  onClick={handleEvalNextProduct}
                  startIcon={
                    isFindingNextEval ? (
                      <CircularProgress color="inherit" size={16} />
                    ) : (
                      <IconifyIcon icon="material-symbols:shuffle-rounded" />
                    )
                  }
                >
                  {isFindingNextEval ? 'Finding...' : 'Eval Next Product'}
                </Button>
              </Stack>
            </Box>
          </Stack>
        )}
      </Box>

      <Dialog open={fbmCommandOpen} onClose={() => setFbmCommandOpen(false)} fullWidth maxWidth="md">
        <DialogTitle>Add to FBM</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            <DialogContentText>
              Run this command locally to launch the FBM sync tool for this listing.
            </DialogContentText>
            <TextField
              fullWidth
              multiline
              value={fbmSyncCommand}
              slotProps={{
                input: { readOnly: true, sx: { fontFamily: 'monospace', fontSize: 13 } },
              }}
              onFocus={(event) => event.target.select()}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={handleCopyFbmCommand} startIcon={<IconifyIcon icon="material-symbols:content-copy-outline-rounded" />}>
            Copy
          </Button>
          <Button variant="contained" onClick={() => setFbmCommandOpen(false)}>
            Close
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={clCommandOpen} onClose={() => setClCommandOpen(false)} fullWidth maxWidth="md">
        <DialogTitle>Add to CL</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            <DialogContentText>
              Run this command locally to launch the Craigslist sync tool for this listing. It asks
              By owner (free) or By dealer ($5), posts it, and links the post id here.
            </DialogContentText>
            <TextField
              fullWidth
              multiline
              value={clSyncCommand}
              slotProps={{
                input: { readOnly: true, sx: { fontFamily: 'monospace', fontSize: 13 } },
              }}
              onFocus={(event) => event.target.select()}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={handleCopyClCommand} startIcon={<IconifyIcon icon="material-symbols:content-copy-outline-rounded" />}>
            Copy
          </Button>
          <Button variant="contained" onClick={() => setClCommandOpen(false)}>
            Close
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={noEvalDialogOpen} onClose={() => setNoEvalDialogOpen(false)}>
        <DialogTitle>Nothing to Eval</DialogTitle>
        <DialogContent>
          <DialogContentText>
            There are no other active, unsold, marked products to evaluate.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button variant="contained" onClick={() => setNoEvalDialogOpen(false)}>
            OK
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={upcLookupOpen} onClose={closeUpcLookupDialog} fullWidth maxWidth="md">
        <DialogTitle>UPC Lookup</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2.5}>
            <Grid container spacing={2}>
              <Grid size={{ xs: 12, md: 6 }}>
                <TextField
                  fullWidth
                  label="Barcode"
                  value={form.barcode.trim()}
                  InputProps={{ readOnly: true }}
                />
              </Grid>
              <Grid size={{ xs: 12, md: 4 }}>
                <TextField
                  select
                  fullWidth
                  label="Brand"
                  value={upcLookupBrand}
                  onChange={(event) => setUpcLookupBrand(event.target.value)}
                  disabled={isUpcSearching}
                >
                  <MenuItem value="DUNLOP">Dunlop</MenuItem>
                  <MenuItem value="NOMAD">Nomad</MenuItem>
                  <MenuItem value="OTHER">Other</MenuItem>
                </TextField>
              </Grid>
              <Grid size={{ xs: 12, md: 2 }}>
                <Button
                  fullWidth
                  variant="contained"
                  onClick={() => void handleUpcLookupGo()}
                  disabled={isUpcSearching}
                  startIcon={
                    isUpcSearching ? (
                      <CircularProgress size={16} color="inherit" />
                    ) : (
                      <IconifyIcon icon="material-symbols:search-rounded" />
                    )
                  }
                  sx={{ minHeight: 56 }}
                >
                  Go
                </Button>
              </Grid>
            </Grid>

            {isUpcSearching ? (
              <Stack sx={{ alignItems: 'center', justifyContent: 'center', py: 5 }} spacing={1.5}>
                <CircularProgress size={24} />
                <Typography sx={{ color: 'text.secondary' }}>Searching...</Typography>
              </Stack>
            ) : upcLookupData ? (
              <TextField
                fullWidth
                multiline
                minRows={12}
                maxRows={18}
                label="UPC JSON"
                value={JSON.stringify(upcLookupData, null, 2)}
                InputProps={{ readOnly: true }}
                sx={notesFieldSx}
              />
            ) : (
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                Select a brand and click Go to lookup UPC data.
              </Typography>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={closeUpcLookupDialog} disabled={isUpcSearching || isImporting}>
            Cancel
          </Button>
          <Button
            variant="contained"
            onClick={() => void handlePopulateFromUpc()}
            disabled={!upcLookupData || isUpcSearching || isImporting}
          >
            {isImporting ? 'Importing Images...' : 'Populate'}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(previewImage)} onClose={() => setPreviewImage(null)} maxWidth="lg">
        <DialogContent sx={{ p: 1, bgcolor: 'background.default' }}>
          {previewImage ? (
            <Box
              component="img"
              src={previewImage}
              alt="Inventory preview"
              sx={{ display: 'block', maxWidth: '90vw', maxHeight: '85vh' }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
      <Dialog open={profitTargetsOpen} onClose={() => setProfitTargetsOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>Profit Targets</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={1.25}>
            {profitTargetRows.map((row) => (
              <Stack
                key={row.label}
                direction="row"
                sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 2 }}
              >
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                  {row.label}:
                </Typography>
                <Typography variant="subtitle2">
                  {row.value != null ? formatMoney(row.value) : 'Enter paid amount'}
                </Typography>
              </Stack>
            ))}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setProfitTargetsOpen(false)}>Close</Button>
        </DialogActions>
      </Dialog>
      <Dialog open={aiAnalysisDialogOpen} onClose={closeAiAnalysisDialog} fullWidth maxWidth="md">
        <DialogTitle>AI Analysis</DialogTitle>
        <DialogContent dividers sx={{ display: 'block' }}>
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: '1fr',
              rowGap: 2,
              width: 1,
            }}
          >
            <Box sx={{ width: 1 }}>
              <Typography variant="caption" color="text.secondary">Enter rich text content</Typography>
              <Box
                ref={setAiAnalysisEditorNode}
                contentEditable
                suppressContentEditableWarning
                onInput={(event) => {
                  const html = (event.currentTarget as HTMLDivElement).innerHTML;
                  setAiAnalysisDraft(html);
                }}
                sx={{
                  mt: 0.75,
                  minHeight: 320,
                  maxHeight: 520,
                  overflowY: 'auto',
                  width: 1,
                  borderRadius: 1.5,
                  p: 1.5,
                  border: '1px solid',
                  borderColor: 'divider',
                  bgcolor: 'background.default',
                  color: 'text.primary',
                  fontSize: '0.95rem',
                  lineHeight: 1.6,
                  '&:focus': {
                    outline: 'none',
                    borderColor: 'primary.main',
                  },
                  '& p, & ul, & ol, & blockquote, & h3, & h4': {
                    mt: 0,
                    mb: 1,
                  },
                  '&[contenteditable=\"true\"]:empty:before': {
                    content: '\"Paste formatted content here\"',
                    color: 'text.disabled',
                  },
                }}
              />
            </Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', columnGap: 1, width: 1 }}>
              <Button variant="outlined" onClick={closeAiAnalysisDialog} sx={{ width: 1 }}>
                Cancel
              </Button>
              <Button variant="contained" onClick={saveAiAnalysisDraft} sx={{ width: 1 }}>
                Save
              </Button>
            </Box>
          </Box>
        </DialogContent>
      </Dialog>
      <Dialog open={photoAnalysisDialogOpen} onClose={closePhotoAnalysisDialog} fullWidth maxWidth="sm">
        <DialogTitle>AI Analysis &amp; Listing Tools</DialogTitle>
        <DialogContent dividers sx={{ display: 'block' }}>
          <Stack direction="column" spacing={2} sx={{ width: 1, pt: 1 }}>
            <Typography variant="subtitle2">1. Copy the prompt</Typography>
            <TextField
              fullWidth
              autoFocus
              label="Title"
              value={photoAnalysisTitle}
              onChange={(event) => setPhotoAnalysisTitle(event.target.value)}
              helperText="Leave blank to have Claude identify the item and suggest a title."
              inputProps={{ maxLength: 240 }}
            />
            <TextField
              fullWidth
              multiline
              minRows={3}
              label="Additional details (optional)"
              placeholder="e.g. Hard case is not included. One volume pot not working."
              value={photoAnalysisNotes}
              onChange={(event) => setPhotoAnalysisNotes(event.target.value)}
              inputProps={{ maxLength: 4000 }}
            />
            <Typography variant="body2" color="text.secondary">
              {form.aiAnalysisText.trim()
                ? 'The current AI Analysis is included so Claude can build on it.'
                : 'There is no AI Analysis yet, so Claude will do a full evaluation.'}
            </Typography>
            <Stack direction="row" sx={{ alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
              <Button
                variant="outlined"
                onClick={copyPhotoAnalysisPrompt}
                disabled={isDownloadingZip || (photoAnalysisDownloadImages && images.length === 0)}
                startIcon={(
                  <IconifyIcon
                    icon={isDownloadingZip ? 'material-symbols:hourglass-top-rounded' : 'material-symbols:content-copy-outline-rounded'}
                  />
                )}
              >
                {isDownloadingZip ? 'Downloading pics…' : 'Copy Prompt'}
              </Button>
              <FormControlLabel
                control={(
                  <Checkbox
                    checked={photoAnalysisDownloadImages}
                    onChange={(event) => setPhotoAnalysisDownloadImages(event.target.checked)}
                  />
                )}
                label="Download Images"
              />
              <FormControlLabel
                control={(
                  <Checkbox
                    checked={photoAnalysisBuildListing}
                    onChange={(event) => setPhotoAnalysisBuildListing(event.target.checked)}
                  />
                )}
                label="Build Listing"
              />
            </Stack>
            {photoAnalysisDownloadImages && images.length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                This item has no images. Untick Download Images to have Claude use the pictures already in the chat.
              </Typography>
            ) : null}
            {photoAnalysisPromptCopied ? (
              <Alert severity="success">
                {photoAnalysisDownloadImages && images.length > 0
                  ? `Prompt copied. In Claude desktop, attach the ZIP (${images.length} pic${images.length === 1 ? '' : 's'}), paste the prompt and send.`
                  : 'Prompt copied. Paste it into the Claude desktop chat that already has the pictures and send.'}
                {' '}When it finishes, use the copy button under the reply and paste it below.
              </Alert>
            ) : null}

            <Typography variant="subtitle2" sx={{ pt: 1 }}>2. Paste Claude&apos;s response</Typography>
            <Box
              ref={photoAnalysisReplyRef}
              contentEditable
              suppressContentEditableWarning
              onInput={(event) => setPhotoAnalysisReply((event.currentTarget as HTMLDivElement).innerText)}
              sx={claudePasteBoxSx}
            />
            <FormControlLabel
              control={(
                <Checkbox
                  checked={photoAnalysisOverwrite}
                  onChange={(event) => setPhotoAnalysisOverwrite(event.target.checked)}
                />
              )}
              label="Overwrite fields that already have values"
              sx={{ mb: -1.5 }}
            />
            <FormControlLabel
              control={(
                <Checkbox
                  checked={photoAnalysisOverwrite && photoAnalysisReplaceTitle}
                  onChange={(event) => setPhotoAnalysisReplaceTitle(event.target.checked)}
                  disabled={!photoAnalysisOverwrite}
                />
              )}
              label="Replace item title"
            />
            {photoAnalysisBuildListing ? (
              <Typography variant="body2" color="text.secondary">
                Fill also replaces the sale title, description and bullets 1–5, and marks the item For Sale.
              </Typography>
            ) : null}
          </Stack>
        </DialogContent>
        {/* Outside the scrolling content, so a long paste can't push the error out of view. */}
        {photoAnalysisError ? <Alert severity="error" sx={{ mx: 3, mt: 2 }}>{photoAnalysisError}</Alert> : null}
        <DialogActions>
          <Button variant="outlined" onClick={closePhotoAnalysisDialog}>
            Cancel
          </Button>
          <Button variant="contained" onClick={fillFromClaudeReply} disabled={!photoAnalysisReply.trim()}>
            {photoAnalysisBuildListing ? 'Fill Fields & Listing' : 'Fill Fields'}
          </Button>
        </DialogActions>
      </Dialog>
      <SoldOrderDialog
        open={Boolean(soldOrderDialogItem)}
        item={soldOrderDialogItem}
        onClose={() => setSoldOrderDialogItem(null)}
        onDone={(order) => {
          setSoldOrderDialogItem(null);
          if (soldOrderDialogItem?.id === editId) setItemOrder({ id: order.orderId, orderNumber: order.orderNumber });
        }}
      />
      <Dialog open={fbmSoldWarningOpen} onClose={() => setFbmSoldWarningOpen(false)}>
        <DialogTitle>
          {`Listed on ${[
            form.fbListingId.trim() ? 'FBM' : null,
            form.clListingId.trim() ? 'Craigslist' : null,
            form.offerUpListingId.trim() ? 'OfferUp' : null,
          ].filter(Boolean).join(' and ')}`}
        </DialogTitle>
        <DialogContent>
          {form.fbListingId.trim() ? (
            <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
              <DialogContentText>
                FBM listing id must be marked sold first.
              </DialogContentText>
              <FbmListingLink fbListingId={form.fbListingId} />
            </Stack>
          ) : null}
          {form.clListingId.trim() ? (
            <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
              <DialogContentText>
                Delete the Craigslist post first.
              </DialogContentText>
              <ClListingLink clListingId={form.clListingId} clPostType={form.clPostType} />
            </Stack>
          ) : null}
          {form.offerUpListingId.trim() ? (
            <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
              <DialogContentText>
                Mark the OfferUp listing sold first.
              </DialogContentText>
              <OfferUpListingLink offerUpListingId={form.offerUpListingId} />
            </Stack>
          ) : null}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setFbmSoldWarningOpen(false)}>Cancel</Button>
          <Button
            onClick={() => {
              setFbmSoldWarningOpen(false);
              setSoldConfirmOpen(true);
            }}
            color="error"
            variant="contained"
          >
            Marked Sold
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog open={soldConfirmOpen} onClose={() => setSoldConfirmOpen(false)}>
        <DialogTitle>Mark as sold</DialogTitle>
        <DialogContent>
          <DialogContentText>
            You are about to mark this item sold. Parts of this process cannot be undone. Proceed?
            {form.reverbListingId && isFullQuantitySale ? ' The active Reverb listing will be deleted as part of this save.' : ''}
            {gxListing && isFullQuantitySale ? ' The active Gear Exchange listing will be deleted as part of this save.' : ''}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSoldConfirmOpen(false)}>Cancel</Button>
          <Button onClick={() => doSubmit()} color="error" variant="contained">
            Mark Sold & Save
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog open={duplicateConfirmOpen} onClose={() => !isDuplicating && setDuplicateConfirmOpen(false)}>
        <DialogTitle>Duplicate product</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Are you sure you want to duplicate this product?
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDuplicateConfirmOpen(false)} disabled={isDuplicating}>
            Cancel
          </Button>
          <Button
            onClick={() => void handleConfirmDuplicate()}
            variant="contained"
            disabled={isDuplicating}
          >
            {isDuplicating ? 'Duplicating...' : 'Yes'}
          </Button>
        </DialogActions>
      </Dialog>
      {editId ? (
        <ReverbListingWizard
          open={reverbWizardOpen}
          itemId={editId}
          ccgCondition={form.condition}
          allowShipping={form.allowShipping}
          fixedShippingAmount={Number.parseFloat(form.fixedShippingAmount) || 0}
          onClose={() => setReverbWizardOpen(false)}
          onListed={handleReverbListed}
        />
      ) : null}
      {editId ? (
        <ReverbShippingDialog open={reverbShippingOpen} itemId={editId} onClose={() => setReverbShippingOpen(false)} />
      ) : null}
      {editId ? (
        <EbayListingWizard
          open={ebayWizardOpen}
          itemId={editId}
          onClose={() => setEbayWizardOpen(false)}
          onListed={handleEbayListed}
        />
      ) : null}
      {editId ? (
        <GxListingWizard
          open={gxWizardOpen}
          itemId={editId}
          quantity={Math.max(1, Number(form.quantity) || 1)}
          onClose={() => setGxWizardOpen(false)}
          onListed={handleGxListed}
        />
      ) : null}
    </Stack>
  );
};

export default InventoryItem;
