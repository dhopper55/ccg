import { gxStatusLabel } from 'lib/gearExchange';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { useSnackbar } from 'notistack';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Collapse,
  CircularProgress,
  FormControl,
  FormControlLabel,
  Avatar,
  ListItemText,
  IconButton,
  MenuItem,
  Paper,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TableSortLabel,
  Tooltip,
  Typography,
  Link,
} from '@mui/material';
import { useBreakpoints } from 'providers/BreakpointsProvider';
import IconifyIcon from 'components/base/IconifyIcon';
import paths from 'routes/paths';

type InventorySortKey = 'ccgNumber' | 'title' | 'paid' | 'private' | 'price' | 'addDate' | 'updateDate';
type InventorySortDir = 'asc' | 'desc';

type InventoryRecord = {
  id: string;
  ccgNumber: string;
  title: string;
  imageUrl?: string | null;
  categoryId?: number | null;
  categoryName?: string;
  categoryPath?: string;
  brand?: string;
  queue?: string;
  repairNotes?: string;
  isMarked?: boolean;
  isPersonal?: boolean;
  forSale?: boolean;
  isSold?: boolean;
  reverbListingId?: string | null;
  fbListingId?: string | null;
  gxListingId?: number | null;
  gxStatus?: string | null;
  clListingId?: string | null;
  offerUpListingId?: string | null;
  salesChannelEbay?: boolean;
  unitPurchasePrice?: number | null;
  privatePartyValue?: number | null;
  saleTitle?: string;
  regularPrice?: number | null;
  salePrice?: number | null;
  soldAmount?: number | null;
  createdAt?: string | null;
  quantity?: number | null;
};

type InventoryListResponse = {
  records: InventoryRecord[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  availableBrands?: string[];
  message?: string;
};

type InventoryFilters = {
  categoryId: string;
  brand: string;
  queue: string;
  sold: 'all' | 'yes' | 'no' | 'no_order';
  active: 'all' | 'yes' | 'no';
  marked: 'all' | 'yes' | 'no';
  personal: 'all' | 'yes' | 'no';
  shipping: '' | 'yes' | 'no';
  salesChannel: '' | 'ccg_only' | 'ccg_fbm' | 'ccg_reverb' | 'ccg_fbm_reverb' | 'on_gx' | 'on_cl' | 'on_offerup' | 'on_ebay' | 'not_ccg' | 'not_for_sale';
  tagReprint: boolean;
  // Empty = every location.
  storageLocationIds: string[];
};

type StorageLocationOption = {
  id: string;
  name: string;
};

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

type InventoryCategoryOption = {
  id: string;
  label: string;
};

const PAGE_SIZE = 50;

const DEFAULT_FILTERS: InventoryFilters = {
  categoryId: '',
  brand: '',
  queue: '',
  sold: 'no',
  active: 'yes',
  marked: 'all',
  personal: 'all',
  shipping: '',
  salesChannel: '',
  tagReprint: false,
  storageLocationIds: [],
};

// Extended ("More filters") fields that differ from their defaults.
function countExtendedFilters(filters: InventoryFilters): number {
  return [
    filters.queue !== DEFAULT_FILTERS.queue,
    filters.shipping !== DEFAULT_FILTERS.shipping,
    filters.salesChannel !== DEFAULT_FILTERS.salesChannel,
    filters.sold !== DEFAULT_FILTERS.sold,
    filters.active !== DEFAULT_FILTERS.active,
    filters.marked !== DEFAULT_FILTERS.marked,
    filters.personal !== DEFAULT_FILTERS.personal,
    filters.tagReprint !== DEFAULT_FILTERS.tagReprint,
  ].filter(Boolean).length;
}

const SORT_OPTIONS = [
  { value: 'updateDate:desc', label: 'Modified Desc' },
  { value: 'addDate:desc', label: 'Created Desc' },
  { value: 'price:asc', label: 'Price Low to High' },
  { value: 'price:desc', label: 'Price High to Low' },
] as const;

// Picking "All" in the storage location multi-select clears the selection.
const ALL_LOCATIONS_VALUE = '__all__';

function formatAddDate(value: string | null | undefined): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Denver',
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
  });
  return formatter.format(parsed);
}

function formatCurrency(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function formatForSalePrice(record: InventoryRecord): string {
  return record.forSale ? formatCurrency(record.salePrice) : '';
}

function formatLabelPrice(value: number | null | undefined): string {
  const amount = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return `$${Number.isInteger(amount) ? amount : amount.toFixed(2)}`;
}

function escapeCsvField(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

const LABEL_CSV_PAGE_SIZE = 100;

const FILTER_LABEL_SX = {
  display: 'block',
  mb: 0.5,
  color: 'text.secondary',
  fontWeight: 600,
  lineHeight: 1.2,
} as const;

const FILTER_SELECT_SX = {
  '& .MuiSelect-select': {
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
} as const;

// A small label above a filter control.
function FilterField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography component="label" variant="caption" sx={FILTER_LABEL_SX}>
        {label}
      </Typography>
      {children}
    </Box>
  );
}

const InventoryManager = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { enqueueSnackbar } = useSnackbar();
  const { down } = useBreakpoints();
  const downSm = down('sm');
  const [filters, setFilters] = useState<InventoryFilters>(() => ({
    categoryId: searchParams.get('categoryId') || '',
    brand: searchParams.get('brand') || '',
    queue: searchParams.get('queue') || '',
    sold: searchParams.get('sold') === 'yes' || searchParams.get('sold') === '1' || searchParams.get('sold') === 'true'
      ? 'yes'
      : searchParams.get('sold') === 'all'
        ? 'all'
        : searchParams.get('sold') === 'no_order'
          ? 'no_order'
          : 'no',
    active: searchParams.get('active') === 'all'
      ? 'all'
      : searchParams.get('active') === 'no' || searchParams.get('active') === '0' || searchParams.get('active') === 'false'
        ? 'no'
        : 'yes',
    marked: searchParams.get('marked') === 'yes' || searchParams.get('onlyMarked') === '1'
      ? 'yes'
      : searchParams.get('marked') === 'no'
        ? 'no'
        : 'all',
    personal: searchParams.get('personal') === 'yes' || searchParams.get('onlyPersonal') === '1'
      ? 'yes'
      : searchParams.get('personal') === 'no'
        ? 'no'
        : 'all',
    shipping: searchParams.get('shipping') === 'yes'
      ? 'yes'
      : searchParams.get('shipping') === 'no'
        ? 'no'
        : '',
    salesChannel: (['ccg_only', 'ccg_fbm', 'ccg_reverb', 'ccg_fbm_reverb', 'on_gx', 'on_cl', 'on_offerup', 'on_ebay', 'not_ccg', 'not_for_sale'] as readonly string[]).includes(
      searchParams.get('salesChannel') || '',
    )
      ? (searchParams.get('salesChannel') as InventoryFilters['salesChannel'])
      : '',
    tagReprint: searchParams.get('tagReprint') === '1' || searchParams.get('tagReprint') === 'true',
    storageLocationIds: (searchParams.get('storageLocationIds') || '')
      .split(',')
      .map((id) => id.trim())
      .filter((id) => /^\d+$/.test(id)),
  }));
  const [page, setPage] = useState(() => {
    const parsed = Number.parseInt(searchParams.get('page') || '1', 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
  });
  const [sortBy, setSortBy] = useState<InventorySortKey>(() => {
    const value = searchParams.get('sortBy');
    return value === 'ccgNumber' || value === 'title' || value === 'paid' || value === 'private' || value === 'price' || value === 'addDate' || value === 'updateDate'
      ? value
      : 'updateDate';
  });
  const [sortDir, setSortDir] = useState<InventorySortDir>(() => (
    searchParams.get('sortDir') === 'asc' ? 'asc' : 'desc'
  ));
  const [records, setRecords] = useState<InventoryRecord[]>([]);
  const [availableBrands, setAvailableBrands] = useState<string[]>([]);
  const [categoryOptions, setCategoryOptions] = useState<InventoryCategoryOption[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  // Starts open when any extended filter is set (e.g. from a bookmarked URL).
  const extendedFilterCount = countExtendedFilters(filters);
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(() => countExtendedFilters(filters) > 0);
  const [storageLocationOptions, setStorageLocationOptions] = useState<StorageLocationOption[]>([]);
  const [selectAllChecked, setSelectAllChecked] = useState(false);
  const [isUnmarkingAll, setIsUnmarkingAll] = useState(false);
  const [isMergingMarked, setIsMergingMarked] = useState(false);
  const [togglingMarkedIds, setTogglingMarkedIds] = useState<string[]>([]);
  const [errorMessage, setErrorMessage] = useState('');
  const [actionErrorMessage, setActionErrorMessage] = useState('');
  const [reloadToken, setReloadToken] = useState(0);
  const [isSyncingReverbSales, setIsSyncingReverbSales] = useState(false);
  const [isSyncingGxSales, setIsSyncingGxSales] = useState(false);
  const [isSyncingEbaySales, setIsSyncingEbaySales] = useState(false);
  const [isExportingLabelCsv, setIsExportingLabelCsv] = useState(false);

  const buildInventoryQueryParams = (pageNumber: number, limit: number) => {
    const params = new URLSearchParams();
    params.set('page', String(pageNumber));
    params.set('limit', String(limit));
    params.set('sortBy', sortBy);
    params.set('sortDir', sortDir);
    // "Sold, no order" is sold items that still need an order (see MANUAL_ORDERS_START_DATE).
    params.set('sold', filters.sold === 'no_order' ? 'yes' : filters.sold);
    if (filters.sold === 'no_order') params.set('noOrder', '1');
    params.set('active', filters.active);
    params.set('marked', filters.marked);
    params.set('personal', filters.personal);
    if (filters.shipping) params.set('shipping', filters.shipping);
    if (filters.salesChannel) params.set('salesChannel', filters.salesChannel);
    if (filters.tagReprint) params.set('tagReprint', '1');
    if (filters.categoryId) params.set('categoryId', filters.categoryId);
    if (filters.brand) params.set('brand', filters.brand);
    if (filters.queue) params.set('queue', filters.queue);
    if (filters.storageLocationIds.length > 0) params.set('storageLocationIds', filters.storageLocationIds.join(','));
    return params;
  };

  useEffect(() => {
    document.title = 'CCG Admin | Inventory Manager';
  }, []);

  useEffect(() => {
    const nextParams = new URLSearchParams();
    if (page > 1) nextParams.set('page', String(page));
    if (sortBy !== 'updateDate') nextParams.set('sortBy', sortBy);
    if (sortDir !== 'desc') nextParams.set('sortDir', sortDir);
    if (filters.categoryId) nextParams.set('categoryId', filters.categoryId);
    if (filters.brand) nextParams.set('brand', filters.brand);
    if (filters.queue) nextParams.set('queue', filters.queue);
    if (filters.sold !== 'no') nextParams.set('sold', filters.sold);
    if (filters.active !== 'yes') nextParams.set('active', filters.active);
    if (filters.marked !== 'all') nextParams.set('marked', filters.marked);
    if (filters.personal !== 'all') nextParams.set('personal', filters.personal);
    if (filters.shipping) nextParams.set('shipping', filters.shipping);
    if (filters.salesChannel) nextParams.set('salesChannel', filters.salesChannel);
    if (filters.tagReprint) nextParams.set('tagReprint', '1');
    if (filters.storageLocationIds.length > 0) nextParams.set('storageLocationIds', filters.storageLocationIds.join(','));

    if (nextParams.toString() !== searchParams.toString()) {
      setSearchParams(nextParams, { replace: true });
    }
  }, [filters, page, sortBy, sortDir, searchParams, setSearchParams]);

  useEffect(() => {
    let cancelled = false;

    const flattenCategoryTree = (
      nodes: InventoryCategoryNode[],
      depth = 0,
    ): InventoryCategoryOption[] =>
      nodes.flatMap((node) => [
        {
          id: String(node.id),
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
        const tree = Array.isArray(data.tree) ? data.tree : [];
        setCategoryOptions(flattenCategoryTree(tree));
      } catch (error) {
        if (cancelled) return;
        setCategoryOptions([]);
        setErrorMessage((current) =>
          current || (error instanceof Error ? error.message : 'Unable to load inventory categories.'),
        );
      }
    };

    // Active locations only (GET /api/admin-v2/storage-locations).
    const loadStorageLocations = async () => {
      try {
        const response = await fetch('/api/admin-v2/storage-locations', {
          method: 'GET',
          credentials: 'same-origin',
        });
        const data = (await response.json()) as {
          locations?: Array<{ id: number; name: string; isActive: boolean }>;
        };
        if (!response.ok || cancelled) return;
        setStorageLocationOptions(
          (data.locations ?? [])
            .filter((row) => row.isActive)
            .map((row) => ({ id: String(row.id), name: row.name })),
        );
      } catch {
        /* best effort: the filter just shows no options */
      }
    };

    void loadCategories();
    void loadStorageLocations();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const loadInventory = async () => {
      setIsLoading(true);
      setErrorMessage('');

      try {
        const params = buildInventoryQueryParams(page, PAGE_SIZE);

        const response = await fetch(`/api/inventory?${params.toString()}`, {
          method: 'GET',
          credentials: 'same-origin',
        });
        const data = (await response.json()) as InventoryListResponse;

        if (!response.ok) {
          throw new Error(data.message || 'Unable to load inventory.');
        }

        if (cancelled) return;

        const nextBrands = Array.isArray(data.availableBrands) ? data.availableBrands : [];
        setRecords(Array.isArray(data.records) ? data.records : []);
        setAvailableBrands(nextBrands);
        setTotal(Number(data.total || 0));
        setTotalPages(Math.max(1, Number(data.totalPages || 1)));
        setPage(Math.max(1, Number(data.page || 1)));

        if (filters.brand && !nextBrands.includes(filters.brand)) {
          setFilters((current) => ({ ...current, brand: '' }));
        }
      } catch (error) {
        if (cancelled) return;
        setRecords([]);
        setAvailableBrands([]);
        setTotal(0);
        setTotalPages(1);
        setErrorMessage(error instanceof Error ? error.message : 'Unable to load inventory.');
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    void loadInventory();

    return () => {
      cancelled = true;
    };
  }, [filters, page, sortBy, sortDir, reloadToken]);

  const handleSort = (key: InventorySortKey) => {
    setPage(1);
    if (sortBy === key) {
      setSortDir((current) => (current === 'asc' ? 'desc' : 'asc'));
      return;
    }
    setSortBy(key);
    setSortDir('asc');
  };

  const handleFilterChange = <K extends keyof InventoryFilters>(key: K, value: InventoryFilters[K]) => {
    setPage(1);
    setFilters((current) => {
      const next = { ...current, [key]: value };
      if (key === 'categoryId') next.brand = '';
      return next;
    });
  };

  const clearFilters = () => {
    setPage(1);
    setSortBy('updateDate');
    setSortDir('desc');
    setFilters(DEFAULT_FILTERS);
    setActionErrorMessage('');
  };

  const handleLabelCsvDownload = async () => {
    setIsExportingLabelCsv(true);
    try {
      const allRecords: InventoryRecord[] = [];
      let totalPagesToFetch = 1;
      for (let pageNumber = 1; pageNumber <= totalPagesToFetch; pageNumber += 1) {
        const params = buildInventoryQueryParams(pageNumber, LABEL_CSV_PAGE_SIZE);
        const response = await fetch(`/api/inventory?${params.toString()}`, {
          method: 'GET',
          credentials: 'same-origin',
        });
        const data = (await response.json()) as InventoryListResponse;
        if (!response.ok) {
          throw new Error(data.message || 'Unable to load inventory.');
        }
        allRecords.push(...(Array.isArray(data.records) ? data.records : []));
        totalPagesToFetch = Math.max(1, Number(data.totalPages || 1));
      }

      const lines = ['CCG Number,Title,Regular Price,Sale Price,Item Title,Repair Notes'];
      for (const record of allRecords) {
        const title = (record.saleTitle || '').trim() || record.title || '';
        lines.push([
          escapeCsvField(record.ccgNumber || ''),
          escapeCsvField(title),
          formatLabelPrice(record.regularPrice),
          formatLabelPrice(record.salePrice),
          escapeCsvField(record.title || ''),
          escapeCsvField(record.repairNotes || ''),
        ].join(','));
      }

      const blob = new Blob([`${lines.join('\n')}\n`], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'ccg_sale_labels.csv';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      enqueueSnackbar(`Label CSV downloaded (${allRecords.length} items).`, { variant: 'success' });
    } catch (error) {
      enqueueSnackbar(error instanceof Error ? error.message : 'Unable to generate label CSV.', { variant: 'error' });
    } finally {
      setIsExportingLabelCsv(false);
    }
  };

  const handleReverbSaleSync = async () => {
    if (!window.confirm('Check Reverb for sold items and mark them sold locally? This ends the matching Reverb listings and updates CCG inventory.')) return;
    setIsSyncingReverbSales(true);
    try {
      const response = await fetch('/api/admin-v2/reverb/sync-sold', { method: 'POST', credentials: 'same-origin' });
      const data = await response.json().catch(() => ({})) as {
        message?: string;
        processed?: Array<{ ccgNumber: string; soldAmount: number }>;
        skippedCount?: number;
      };
      if (!response.ok) throw new Error(data.message || 'Unable to sync Reverb sales.');

      const processed = data.processed || [];
      if (!processed.length) {
        enqueueSnackbar(
          data.skippedCount ? `No new sales marked. ${data.skippedCount} item(s) skipped — see console.` : 'No new Reverb sales found.',
          { variant: 'info' },
        );
      } else {
        const summary = processed.map((p) => `${p.ccgNumber} ($${p.soldAmount.toFixed(2)})`).join(', ');
        enqueueSnackbar(`Marked sold from Reverb: ${summary}`, { variant: 'success', autoHideDuration: 10000 });
        setReloadToken((current) => current + 1);
      }
    } catch (error) {
      enqueueSnackbar(error instanceof Error ? error.message : 'Unable to sync Reverb sales.', { variant: 'error' });
    } finally {
      setIsSyncingReverbSales(false);
    }
  };

  // Safety net for missed GX webhooks: dry run first, then record what it found once confirmed.
  const handleEbaySaleSync = async () => {
    if (!window.confirm('Check eBay for sold items and mark them sold in CCG? Ends their Gear Exchange listings too.')) return;
    setIsSyncingEbaySales(true);
    try {
      const response = await fetch('/api/admin-v2/ebay/sync-sold', { method: 'POST', credentials: 'same-origin' });
      const data = await response.json().catch(() => ({})) as {
        message?: string;
        processed?: Array<{ ccgNumber: string; soldAmount: number; warnings?: string[] }>;
        skipped?: Array<{ ccgNumber: string; reason: string }>;
      };
      if (!response.ok) throw new Error(data.message || 'Unable to sync eBay sales.');
      const processed = data.processed || [];
      if (processed.length) setReloadToken((current) => current + 1);
      const warnings = processed.flatMap((p) => (p.warnings || []).map((w) => `${p.ccgNumber}: ${w}`));
      enqueueSnackbar(
        [
          processed.length
            ? `Marked sold from eBay: ${processed.map((p) => `${p.ccgNumber} ($${p.soldAmount.toFixed(2)})`).join(', ')}.`
            : 'No new eBay sales found.',
          ...warnings,
          ...(data.skipped || []).map((s) => `${s.ccgNumber}: ${s.reason}`),
        ].join(' '),
        { variant: warnings.length || data.skipped?.length ? 'warning' : processed.length ? 'success' : 'info', autoHideDuration: 12000 },
      );
    } catch (error) {
      enqueueSnackbar(error instanceof Error ? error.message : 'Unable to sync eBay sales.', { variant: 'error' });
    } finally {
      setIsSyncingEbaySales(false);
    }
  };

  const handleGxSaleSync = async () => {
    setIsSyncingGxSales(true);
    try {
      const runSync = async (dryRun: boolean) => {
        const response = await fetch('/api/admin-v2/gx/sync-sold', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ dryRun }),
        });
        const data = await response.json().catch(() => ({})) as {
          message?: string;
          results?: Array<{ gxOrderId: number; action: string; message?: string; soldPrice?: string }>;
        };
        if (!response.ok) throw new Error(data.message || 'Unable to sync Gear Exchange sales.');
        return data.results || [];
      };

      const pending = (await runSync(true)).filter((result) => result.action === 'would_record');
      if (!pending.length) {
        enqueueSnackbar('No unrecorded Gear Exchange sales found.', { variant: 'info' });
        return;
      }
      const list = pending.map((result) => `GX order ${result.gxOrderId} ($${result.soldPrice})`).join(', ');
      if (!window.confirm(`Record ${pending.length} Gear Exchange sale(s) in CCG? ${list}`)) return;

      const recorded = await runSync(false);
      const processed = recorded.filter((result) => result.action === 'processed');
      const failed = recorded.filter((result) => result.action === 'failed');
      if (processed.length) setReloadToken((current) => current + 1);
      enqueueSnackbar(
        [
          processed.length ? `Recorded ${processed.length} Gear Exchange sale(s).` : null,
          ...failed.map((result) => `GX order ${result.gxOrderId}: ${result.message}`),
        ].filter(Boolean).join(' ') || 'Nothing recorded.',
        { variant: failed.length ? 'warning' : 'success', autoHideDuration: 10000 },
      );
    } catch (error) {
      enqueueSnackbar(error instanceof Error ? error.message : 'Unable to sync Gear Exchange sales.', { variant: 'error' });
    } finally {
      setIsSyncingGxSales(false);
    }
  };

  const handleToggleMarked = async (recordId: string, isMarked: boolean) => {
    setActionErrorMessage('');
    setTogglingMarkedIds((current) => [...current, recordId]);
    setRecords((current) =>
      current.map((record) => (record.id === recordId ? { ...record, isMarked } : record)),
    );

    try {
      const response = await fetch(`/api/admin-v2/inventory/${encodeURIComponent(recordId)}/mark`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ isMarked }),
      });

      if (!response.ok) {
        let message = 'Unable to update marked state.';
        try {
          const data = (await response.json()) as { message?: string };
          if (data?.message) message = data.message;
        } catch {
          // Ignore parse failures and use fallback message.
        }
        throw new Error(message);
      }

      if (filters.marked !== 'all' && (filters.marked === 'yes') !== isMarked) {
        setReloadToken((current) => current + 1);
      }
    } catch (error) {
      setRecords((current) =>
        current.map((record) =>
          record.id === recordId ? { ...record, isMarked: !isMarked } : record,
        ),
      );
      setActionErrorMessage(
        error instanceof Error ? error.message : 'Unable to update marked state.',
      );
    } finally {
      setTogglingMarkedIds((current) => current.filter((id) => id !== recordId));
    }
  };

  // Reset the select-all header checkbox whenever the page of records changes.
  useEffect(() => {
    setSelectAllChecked(false);
  }, [records]);

  const handleSelectAll = (checked: boolean) => {
    setSelectAllChecked(checked);
    records.forEach((record) => {
      if (record.isMarked !== checked) {
        void handleToggleMarked(record.id, checked);
      }
    });
  };

  const handleUnmarkAll = async () => {
    setIsUnmarkingAll(true);
    setActionErrorMessage('');

    try {
      const response = await fetch('/api/admin-v2/inventory/unmark-all', {
        method: 'POST',
        credentials: 'same-origin',
      });

      if (!response.ok) {
        let message = 'Unable to unmark inventory items.';
        try {
          const data = (await response.json()) as { message?: string };
          if (data?.message) message = data.message;
        } catch {
          // Ignore parse failures and use fallback message.
        }
        throw new Error(message);
      }

      setPage(1);
      setSortBy('title');
      setSortDir('asc');
      setFilters(DEFAULT_FILTERS);
      setRecords((current) => current.map((record) => ({ ...record, isMarked: false })));
    } catch (error) {
      setActionErrorMessage(
        error instanceof Error ? error.message : 'Unable to unmark inventory items.',
      );
    } finally {
      setIsUnmarkingAll(false);
    }
  };

  const handleMergeMarked = async () => {
    const isConfirmed = window.confirm("Are you sure you want to merge all 'Marked' items?");
    if (!isConfirmed) return;

    setIsMergingMarked(true);
    setActionErrorMessage('');

    try {
      const response = await fetch('/api/admin-v2/inventory/merge-marked', {
        method: 'POST',
        credentials: 'same-origin',
      });

      let message = 'Marked items were merged.';
      let mergedCount = 0;
      try {
        const data = (await response.json()) as { message?: string; mergedCount?: number };
        if (data?.message) message = data.message;
        if (typeof data?.mergedCount === 'number' && Number.isFinite(data.mergedCount)) {
          mergedCount = data.mergedCount;
        }
      } catch {
        // Ignore parse failures and use fallback message.
      }

      if (!response.ok) {
        throw new Error(message || 'Unable to merge marked inventory items.');
      }

      setPage(1);
      setSortBy('title');
      setSortDir('asc');
      setFilters(DEFAULT_FILTERS);
      setRecords([]);
      const successText = mergedCount > 0
        ? `Merged ${mergedCount} marked items.`
        : 'Marked items were merged.';
      enqueueSnackbar(successText, { variant: 'success' });
    } catch (error) {
      const text = error instanceof Error ? error.message : 'Unable to merge marked inventory items.';
      setActionErrorMessage(text);
      enqueueSnackbar(text, { variant: 'error' });
    } finally {
      setIsMergingMarked(false);
    }
  };

  const pageLabel = useMemo(() => {
    if (total === 0) return 'Page 1 of 1 • 0 total items';
    return `Page ${Math.min(page, totalPages)} of ${totalPages} • ${total} total items`;
  }, [page, total, totalPages]);

  const inventoryItemHref = (recordId: string) =>
    `${paths.inventoryItemWithId(recordId)}${location.search || ''}`;

  const renderDesktopTable = () => (
    <TableContainer>
      <Table>
        <TableHead>
          <TableRow>
            <TableCell sx={{ whiteSpace: 'nowrap' }}>
              <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5 }}>
                <Checkbox
                  size="small"
                  checked={selectAllChecked}
                  disabled={isUnmarkingAll || records.length === 0 || isLoading}
                  onChange={(event) => handleSelectAll(event.target.checked)}
                  sx={{ p: 0.25 }}
                />
                <TableSortLabel
                  active={sortBy === 'ccgNumber'}
                  direction={sortBy === 'ccgNumber' ? sortDir : 'asc'}
                  onClick={() => handleSort('ccgNumber')}
                >
                  CCG #
                </TableSortLabel>
              </Stack>
            </TableCell>
            <TableCell sx={{ width: '100%' }}>
              <TableSortLabel
                active={sortBy === 'title'}
                direction={sortBy === 'title' ? sortDir : 'asc'}
                onClick={() => handleSort('title')}
              >
                Title
              </TableSortLabel>
            </TableCell>
            <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
              <TableSortLabel
                active={sortBy === 'paid'}
                direction={sortBy === 'paid' ? sortDir : 'asc'}
                onClick={() => handleSort('paid')}
              >
                Unit Cost
              </TableSortLabel>
            </TableCell>
            <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
              <TableSortLabel
                active={sortBy === 'private'}
                direction={sortBy === 'private' ? sortDir : 'asc'}
                onClick={() => handleSort('private')}
              >
                Private $
              </TableSortLabel>
            </TableCell>
            <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
              For Sale Price
            </TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {isLoading ? (
            <TableRow>
              <TableCell colSpan={5}>
                <Stack sx={{ alignItems: 'center', py: 6 }} spacing={2}>
                  <CircularProgress size={28} />
                  <Typography sx={{ color: 'text.secondary' }}>Loading inventory…</Typography>
                </Stack>
              </TableCell>
            </TableRow>
          ) : records.length === 0 ? (
            <TableRow>
              <TableCell colSpan={5}>
                <Typography sx={{ py: 4, color: 'text.secondary' }}>
                  No inventory items match the selected filters.
                </Typography>
              </TableCell>
            </TableRow>
          ) : (
            records.map((record) => (
              <TableRow key={record.id} hover>
                <TableCell sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                  <Stack direction="row" sx={{ alignItems: 'center', gap: 0.75 }}>
                    <Checkbox
                      size="small"
                      checked={Boolean(record.isMarked)}
                      disabled={isUnmarkingAll || togglingMarkedIds.includes(record.id)}
                      onChange={(event) => handleToggleMarked(record.id, event.target.checked)}
                      onClick={(event) => event.stopPropagation()}
                      sx={{ p: 0.25, mr: 0.25 }}
                    />
                    <Link
                      underline="none"
                      color="text.primary"
                      href={inventoryItemHref(record.id)}
                      onClick={(event) => {
                        event.preventDefault();
                        navigate(inventoryItemHref(record.id));
                      }}
                      sx={{ fontWeight: 600 }}
                    >
                      {record.ccgNumber || '—'}
                    </Link>
                    {record.isPersonal ? (
                      <Tooltip title="Personal item">
                        <Box component="span" sx={{ color: '#f4c542', display: 'inline-flex' }}>
                          <IconifyIcon icon="material-symbols:group-rounded" fontSize={16} />
                        </Box>
                      </Tooltip>
                    ) : null}
                  </Stack>
                </TableCell>
                <TableCell>
                  <Stack direction="row" sx={{ gap: 2, alignItems: 'center', minWidth: 0 }}>
                    <Avatar
                      variant="rounded"
                      src={record.imageUrl || undefined}
                      alt={record.title || 'Inventory item'}
                      sx={{
                        width: 56,
                        height: 56,
                        borderRadius: 2.5,
                        bgcolor: 'background.elevation1',
                        flexShrink: 0,
                      }}
                    >
                      <IconifyIcon icon="material-symbols:image-outline-rounded" />
                    </Avatar>
                    <Link
                      underline="none"
                      color="text.primary"
                      href={inventoryItemHref(record.id)}
                      onClick={(event) => {
                        event.preventDefault();
                        navigate(inventoryItemHref(record.id));
                      }}
                      sx={{
                        display: 'inline',
                        fontWeight: 500,
                        fontSize: 'subtitle2.fontSize',
                        lineHeight: 1.4,
                      }}
                    >
                      <Box component="span">{record.title || '—'}</Box>
                      {Number(record.quantity || 0) > 1 ? (
                        <Box
                          component="span"
                          sx={{
                            ml: 1,
                            px: 0.75,
                            py: 0.125,
                            borderRadius: 999,
                            fontSize: '0.7rem',
                            fontWeight: 700,
                            letterSpacing: 0.2,
                            color: 'primary.dark',
                            bgcolor: 'primary.lighter',
                            border: 1,
                            borderColor: 'primary.light',
                            verticalAlign: 'middle',
                            display: 'inline-flex',
                            alignItems: 'center',
                            lineHeight: 1.2,
                          }}
                        >
                          Qty {Number(record.quantity || 0)}
                        </Box>
                      ) : null}
                      {record.forSale && !record.isSold ? (
                        <Tooltip title="For sale">
                          <Box
                            component="span"
                            sx={{
                              color: '#3b82f6',
                              display: 'inline-flex',
                              verticalAlign: 'text-bottom',
                              ml: 0.75,
                            }}
                          >
                            <IconifyIcon icon="material-symbols:sell" fontSize={16} />
                          </Box>
                        </Tooltip>
                      ) : null}
                      {record.queue === 'Repair' ? (
                        <Tooltip title={record.repairNotes?.trim() || 'Repair queue'}>
                          <Box
                            component="span"
                            sx={{
                              color: 'error.main',
                              display: 'inline-flex',
                              verticalAlign: 'text-bottom',
                              ml: 0.75,
                            }}
                          >
                            <IconifyIcon icon="material-symbols:construction-rounded" fontSize={16} />
                          </Box>
                        </Tooltip>
                      ) : null}
                      {record.reverbListingId ? (
                        <Tooltip title="Listed on Reverb">
                          <Box
                            component="img"
                            src="/images/reverb-icon.svg"
                            alt="Reverb"
                            sx={{
                              width: 14,
                              height: 14,
                              display: 'inline-flex',
                              verticalAlign: 'text-bottom',
                              ml: 0.75,
                            }}
                          />
                        </Tooltip>
                      ) : null}
                      {record.gxListingId ? (
                        <Tooltip title={`On Gear Exchange (${gxStatusLabel(record.gxStatus)})`}>
                          <Box
                            component="img"
                            src="/images/gx-icon.svg"
                            alt="Gear Exchange"
                            sx={{
                              width: 14,
                              height: 14,
                              display: 'inline-flex',
                              verticalAlign: 'text-bottom',
                              ml: 0.75,
                              opacity: record.gxStatus === 'published' ? 1 : 0.5,
                            }}
                          />
                        </Tooltip>
                      ) : null}
                      {record.fbListingId ? (
                        <Tooltip title="Listed on Facebook Marketplace">
                          <Box
                            component="img"
                            src="/images/fb.png"
                            alt="Facebook Marketplace"
                            sx={{
                              width: 14,
                              height: 14,
                              display: 'inline-flex',
                              verticalAlign: 'text-bottom',
                              ml: 0.75,
                              borderRadius: '2px',
                            }}
                          />
                        </Tooltip>
                      ) : null}
                      {record.salesChannelEbay ? (
                        <Tooltip title="Listed on eBay">
                          <Box
                            component="img"
                            src="/images/ebay-icon.svg"
                            alt="eBay"
                            sx={{ width: 14, height: 14, display: 'inline-flex', verticalAlign: 'text-bottom', ml: 0.75, flexShrink: 0 }}
                          />
                        </Tooltip>
                      ) : null}
                      {record.clListingId ? (
                        <Tooltip title="Listed on Craigslist">
                          <Box
                            component="img"
                            src="/images/cl.png"
                            alt="Craigslist"
                            sx={{
                              width: 14,
                              height: 14,
                              display: 'inline-flex',
                              verticalAlign: 'text-bottom',
                              ml: 0.75,
                              borderRadius: '2px',
                            }}
                          />
                        </Tooltip>
                      ) : null}
                      {record.offerUpListingId ? (
                        <Tooltip title="Listed on OfferUp">
                          <Box
                            component="img"
                            src="/images/offerup.svg"
                            alt="OfferUp"
                            sx={{ width: 14, height: 14, display: 'inline-flex', verticalAlign: 'text-bottom', ml: 0.75 }}
                          />
                        </Tooltip>
                      ) : null}
                    </Link>
                  </Stack>
                </TableCell>
                <TableCell align="right">{formatCurrency(record.unitPurchasePrice)}</TableCell>
                <TableCell align="right">{formatCurrency(record.privatePartyValue)}</TableCell>
                <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{formatForSalePrice(record)}</TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </TableContainer>
  );

  const renderMobileCards = () => (
    <Stack direction="column" spacing={2}>
      {isLoading ? (
        <Stack sx={{ alignItems: 'center', py: 6 }} spacing={2}>
          <CircularProgress size={28} />
          <Typography sx={{ color: 'text.secondary' }}>Loading inventory…</Typography>
        </Stack>
      ) : records.length === 0 ? (
        <Typography sx={{ py: 4, color: 'text.secondary' }}>
          No inventory items match the selected filters.
        </Typography>
      ) : (
        records.map((record) => (
          <Paper
            key={record.id}
            variant="outlined"
            onClick={() => navigate(inventoryItemHref(record.id))}
            sx={{
              p: 2,
              borderRadius: 3,
              bgcolor: 'background.default',
              cursor: 'pointer',
            }}
          >
            <Stack spacing={1.5}>
              <Stack direction="row" sx={{ gap: 1.5, alignItems: 'center' }}>
                <Avatar
                  variant="rounded"
                  src={record.imageUrl || undefined}
                  alt={record.title || 'Inventory item'}
                  sx={{
                    width: 56,
                    height: 56,
                    borderRadius: 2.5,
                    bgcolor: 'background.elevation1',
                    flexShrink: 0,
                  }}
                >
                  <IconifyIcon icon="material-symbols:image-outline-rounded" />
                </Avatar>
                <Box>
                  <Stack direction="row" sx={{ alignItems: 'center', gap: 0.75, minWidth: 0 }}>
                    <Typography variant="subtitle2">{record.title || '—'}</Typography>
                    {Number(record.quantity || 0) > 1 ? (
                      <Box
                        component="span"
                        sx={{
                          ml: 0.25,
                          px: 0.75,
                          py: 0.125,
                          borderRadius: 999,
                          fontSize: '0.68rem',
                          fontWeight: 700,
                          color: 'primary.dark',
                          bgcolor: 'primary.lighter',
                          border: 1,
                          borderColor: 'primary.light',
                          display: 'inline-flex',
                          alignItems: 'center',
                          lineHeight: 1.2,
                        }}
                      >
                        Qty {Number(record.quantity || 0)}
                      </Box>
                    ) : null}
                    {record.forSale && !record.isSold ? (
                      <Tooltip title="For sale">
                        <Box component="span" sx={{ color: '#3b82f6', display: 'inline-flex', flexShrink: 0 }}>
                          <IconifyIcon icon="material-symbols:sell" fontSize={15} />
                        </Box>
                      </Tooltip>
                    ) : null}
                    {record.queue === 'Repair' ? (
                      <Tooltip title={record.repairNotes?.trim() || 'Repair queue'}>
                        <Box component="span" sx={{ color: 'error.main', display: 'inline-flex', flexShrink: 0 }}>
                          <IconifyIcon icon="material-symbols:construction-rounded" fontSize={15} />
                        </Box>
                      </Tooltip>
                    ) : null}
                    {record.reverbListingId ? (
                      <Tooltip title="Listed on Reverb">
                        <Box
                          component="img"
                          src="/images/reverb-icon.svg"
                          alt="Reverb"
                          sx={{ width: 14, height: 14, display: 'inline-flex', flexShrink: 0 }}
                        />
                      </Tooltip>
                    ) : null}
                    {record.gxListingId ? (
                      <Tooltip title={`On Gear Exchange (${gxStatusLabel(record.gxStatus)})`}>
                        <Box
                          component="img"
                          src="/images/gx-icon.svg"
                          alt="Gear Exchange"
                          sx={{ width: 14, height: 14, display: 'inline-flex', flexShrink: 0, opacity: record.gxStatus === 'published' ? 1 : 0.5 }}
                        />
                      </Tooltip>
                    ) : null}
                    {record.fbListingId ? (
                      <Tooltip title="Listed on Facebook Marketplace">
                        <Box
                          component="img"
                          src="/images/fb.png"
                          alt="Facebook Marketplace"
                          sx={{ width: 14, height: 14, display: 'inline-flex', flexShrink: 0, borderRadius: '2px' }}
                        />
                      </Tooltip>
                    ) : null}
                    {record.salesChannelEbay ? (
                      <Tooltip title="Listed on eBay">
                        <Box
                          component="img"
                          src="/images/ebay-icon.svg"
                          alt="eBay"
                          sx={{ width: 14, height: 14, display: 'inline-flex', verticalAlign: 'text-bottom', ml: 0.75, flexShrink: 0 }}
                        />
                      </Tooltip>
                    ) : null}
                    {record.clListingId ? (
                      <Tooltip title="Listed on Craigslist">
                        <Box
                          component="img"
                          src="/images/cl.png"
                          alt="Craigslist"
                          sx={{ width: 14, height: 14, display: 'inline-flex', flexShrink: 0, borderRadius: '2px' }}
                        />
                      </Tooltip>
                    ) : null}
                    {record.offerUpListingId ? (
                      <Tooltip title="Listed on OfferUp">
                        <Box
                          component="img"
                          src="/images/offerup.svg"
                          alt="OfferUp"
                          sx={{ width: 14, height: 14, display: 'inline-flex', flexShrink: 0 }}
                        />
                      </Tooltip>
                    ) : null}
                  </Stack>
                  <Stack direction="row" sx={{ alignItems: 'center', gap: 0.75 }}>
                    <Checkbox
                      size="small"
                      checked={Boolean(record.isMarked)}
                      disabled={isUnmarkingAll || togglingMarkedIds.includes(record.id)}
                      onChange={(event) => handleToggleMarked(record.id, event.target.checked)}
                      onClick={(event) => {
                        event.stopPropagation();
                      }}
                      onMouseDown={(event) => {
                        event.stopPropagation();
                      }}
                      sx={{ p: 0.25, ml: -0.5 }}
                    />
                    <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                      {record.ccgNumber || '—'}
                    </Typography>
                    {record.isPersonal ? (
                      <Tooltip title="Personal item">
                        <Box component="span" sx={{ color: '#f4c542', display: 'inline-flex' }}>
                          <IconifyIcon icon="material-symbols:group-rounded" fontSize={15} />
                        </Box>
                      </Tooltip>
                    ) : null}
                  </Stack>
                </Box>
              </Stack>
              <Stack direction="row" sx={{ gap: 2, flexWrap: 'wrap' }}>
                <Typography variant="body2">Unit cost: {formatCurrency(record.unitPurchasePrice)}</Typography>
                <Typography variant="body2">
                  Private: {formatCurrency(record.privatePartyValue)}
                </Typography>
                {record.forSale ? (
                  <Typography variant="body2">For sale: {formatCurrency(record.salePrice)}</Typography>
                ) : null}
              </Stack>
            </Stack>
          </Paper>
        ))
      )}
    </Stack>
  );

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
          <Typography variant="h4">Inventory Manager</Typography>

          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
            {filters.marked === 'yes' ? (
              <Button
                variant="outlined"
                color="inherit"
                disabled={isUnmarkingAll}
                onClick={handleUnmarkAll}
                startIcon={
                  isUnmarkingAll ? (
                    <CircularProgress color="inherit" size={16} />
                  ) : (
                    <IconifyIcon icon="material-symbols:check-rounded" />
                  )
                }
              >
                {isUnmarkingAll ? 'Unmarking…' : 'Unmark All'}
              </Button>
            ) : null}

            {filters.marked === 'yes' ? (
              <Button
                variant="outlined"
                color="inherit"
                onClick={handleMergeMarked}
                disabled={isMergingMarked || isUnmarkingAll}
                startIcon={
                  isMergingMarked ? (
                    <CircularProgress color="inherit" size={16} />
                  ) : (
                    <IconifyIcon icon="material-symbols:check-rounded" />
                  )
                }
              >
                {isMergingMarked ? 'Merging…' : 'Merge Marked'}
              </Button>
            ) : null}

            <Tooltip title="Add">
              <IconButton
                aria-label="Add"
                onClick={() => navigate(paths.inventoryItem)}
                color="success"
                sx={{
                  width: 40,
                  height: 40,
                  border: 1,
                  borderColor: 'success.main',
                  bgcolor: 'success.main',
                  color: 'common.white',
                  '&:hover': {
                    bgcolor: 'success.dark',
                  },
                }}
              >
                <IconifyIcon icon="material-symbols:add-rounded" fontSize={20} />
              </IconButton>
            </Tooltip>
          </Stack>
        </Stack>
      </Paper>

      {errorMessage ? <Alert severity="error">{errorMessage}</Alert> : null}
      {actionErrorMessage ? <Alert severity="error">{actionErrorMessage}</Alert> : null}

      <Box
        sx={{
          flex: 1,
          px: { xs: 2, md: 5 },
          pb: { xs: 2, md: 5 },
          pt: { xs: 1, md: 1.5 },
          minWidth: 0,
          overflow: 'hidden',
        }}
      >
        <Stack direction="column" spacing={3}>
          <Paper
            variant="outlined"
            sx={{
              p: 1.5,
              borderRadius: 3,
              bgcolor: 'background.paper',
            }}
          >
            <Stack direction="column" spacing={1.5}>
              {/* Core filters: always visible. Two per row on phones. */}
              <Box
                sx={{
                  display: 'grid',
                  gap: 1.5,
                  alignItems: 'end',
                  gridTemplateColumns: {
                    xs: 'repeat(2, minmax(0, 1fr))',
                    md: 'repeat(4, minmax(0, 220px)) auto',
                  },
                }}
              >
                <FilterField label="Category">
                  <FormControl fullWidth size="small">
                    <Select
                      displayEmpty
                      value={filters.categoryId}
                      onChange={(event) => handleFilterChange('categoryId', event.target.value)}
                      inputProps={{ 'aria-label': 'Category' }}
                      sx={FILTER_SELECT_SX}
                    >
                      <MenuItem value="">All</MenuItem>
                      {categoryOptions.map((option) => (
                        <MenuItem key={option.id} value={option.id}>
                          {option.label}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                </FilterField>

                <FilterField label="Brand">
                  <FormControl fullWidth size="small">
                    <Select
                      displayEmpty
                      value={filters.brand}
                      onChange={(event) => handleFilterChange('brand', event.target.value)}
                      inputProps={{ 'aria-label': 'Brand' }}
                      sx={FILTER_SELECT_SX}
                    >
                      <MenuItem value="">All</MenuItem>
                      {availableBrands.map((option) => (
                        <MenuItem key={option} value={option}>
                          {option}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                </FilterField>

                <FilterField label="Storage Location">
                  <FormControl fullWidth size="small">
                    <Select<string[]>
                      multiple
                      displayEmpty
                      value={filters.storageLocationIds}
                      onChange={(event) => {
                        const value = event.target.value;
                        const ids = typeof value === 'string' ? value.split(',') : value;
                        handleFilterChange(
                          'storageLocationIds',
                          ids.includes(ALL_LOCATIONS_VALUE) ? [] : ids,
                        );
                      }}
                      renderValue={(selected) => {
                        if (selected.length === 0) return 'All';
                        if (selected.length === 1) {
                          return storageLocationOptions.find((option) => option.id === selected[0])?.name ?? '1 location';
                        }
                        return `${selected.length} locations`;
                      }}
                      inputProps={{ 'aria-label': 'Storage location' }}
                      sx={FILTER_SELECT_SX}
                    >
                      <MenuItem value={ALL_LOCATIONS_VALUE}>
                        <Checkbox size="small" checked={filters.storageLocationIds.length === 0} sx={{ p: 0.5, mr: 1 }} />
                        <ListItemText primary="All" />
                      </MenuItem>
                      {storageLocationOptions.map((option) => (
                        <MenuItem key={option.id} value={option.id}>
                          <Checkbox
                            size="small"
                            checked={filters.storageLocationIds.includes(option.id)}
                            sx={{ p: 0.5, mr: 1 }}
                          />
                          <ListItemText primary={option.name} />
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                </FilterField>

                <FilterField label="Sort">
                  <FormControl fullWidth size="small">
                    <Select
                      value={`${sortBy}:${sortDir}`}
                      onChange={(event) => {
                        const [nextSortBy, nextSortDir] = event.target.value.split(':') as [
                          InventorySortKey,
                          InventorySortDir,
                        ];
                        setPage(1);
                        setSortBy(nextSortBy);
                        setSortDir(nextSortDir);
                      }}
                      inputProps={{ 'aria-label': 'Sort' }}
                      sx={FILTER_SELECT_SX}
                    >
                      {SORT_OPTIONS.map((option) => (
                        <MenuItem key={option.value} value={option.value}>
                          {option.label}
                        </MenuItem>
                      ))}
                      {/* A table-header sort isn't in the list; keep the Select from going blank. */}
                      {SORT_OPTIONS.some((option) => option.value === `${sortBy}:${sortDir}`) ? null : (
                        <MenuItem value={`${sortBy}:${sortDir}`} sx={{ display: 'none' }}>
                          Column sort
                        </MenuItem>
                      )}
                    </Select>
                  </FormControl>
                </FilterField>

                <Stack
                  direction="row"
                  sx={{
                    gridColumn: { xs: '1 / -1', md: 'auto' },
                    alignItems: 'center',
                    justifyContent: { xs: 'space-between', md: 'flex-start' },
                    gap: 1,
                    minHeight: 40,
                  }}
                >
                  <Button
                    variant="text"
                    color="inherit"
                    size="small"
                    onClick={() => setMoreFiltersOpen((current) => !current)}
                    aria-expanded={moreFiltersOpen}
                    endIcon={
                      <IconifyIcon
                        icon={moreFiltersOpen ? 'material-symbols:expand-less-rounded' : 'material-symbols:expand-more-rounded'}
                      />
                    }
                    sx={{ whiteSpace: 'nowrap', fontWeight: extendedFilterCount > 0 ? 700 : 500 }}
                  >
                    {extendedFilterCount > 0 ? `More filters (${extendedFilterCount})` : 'More filters'}
                  </Button>
                  <Button variant="text" color="inherit" size="small" onClick={clearFilters}>
                    Clear
                  </Button>
                </Stack>
              </Box>

              <Collapse in={moreFiltersOpen} timeout="auto" unmountOnExit>
                <Stack direction="column" spacing={2} sx={{ pt: 1.5, borderTop: 1, borderColor: 'divider' }}>
                  <Box
                    sx={{
                      display: 'grid',
                      gap: 1.5,
                      alignItems: 'end',
                      gridTemplateColumns: {
                        xs: 'repeat(2, minmax(0, 1fr))',
                        md: 'repeat(auto-fill, minmax(170px, 1fr))',
                      },
                    }}
                  >
                    <FilterField label="Queue">
                      <FormControl fullWidth size="small">
                        <Select
                          displayEmpty
                          value={filters.queue}
                          onChange={(event) => handleFilterChange('queue', event.target.value)}
                          inputProps={{ 'aria-label': 'Queue' }}
                          sx={FILTER_SELECT_SX}
                        >
                          <MenuItem value="">All</MenuItem>
                          <MenuItem value="Triage">Triage</MenuItem>
                          <MenuItem value="Repair">Repair</MenuItem>
                          <MenuItem value="To Sell">To Sell</MenuItem>
                          <MenuItem value="For Sale">For Sale</MenuItem>
                          <MenuItem value="Sold">Sold</MenuItem>
                          <MenuItem value="Rented">Rented</MenuItem>
                          <MenuItem value="Parking Lot">Parking Lot</MenuItem>
                        </Select>
                      </FormControl>
                    </FilterField>

                    <FilterField label="Shipping">
                      <FormControl fullWidth size="small">
                        <Select
                          displayEmpty
                          value={filters.shipping}
                          onChange={(event) => handleFilterChange('shipping', event.target.value as InventoryFilters['shipping'])}
                          inputProps={{ 'aria-label': 'Shipping' }}
                          sx={FILTER_SELECT_SX}
                        >
                          <MenuItem value="">All</MenuItem>
                          <MenuItem value="yes">Allow</MenuItem>
                          <MenuItem value="no">Don't Allow</MenuItem>
                        </Select>
                      </FormControl>
                    </FilterField>

                    <FilterField label="Sales Channel">
                      <FormControl fullWidth size="small">
                        <Select
                          displayEmpty
                          value={filters.salesChannel}
                          onChange={(event) => handleFilterChange('salesChannel', event.target.value as InventoryFilters['salesChannel'])}
                          inputProps={{ 'aria-label': 'Sales channel' }}
                          sx={FILTER_SELECT_SX}
                        >
                          <MenuItem value="">All</MenuItem>
                          <MenuItem value="ccg_only">CCG Only</MenuItem>
                          <MenuItem value="ccg_fbm">CCG & FBM</MenuItem>
                          <MenuItem value="ccg_reverb">CCG & Reverb</MenuItem>
                          <MenuItem value="ccg_fbm_reverb">CCG, FBM, & Reverb</MenuItem>
                          <MenuItem value="on_gx">On Gear Exchange</MenuItem>
                          <MenuItem value="on_cl">On Craigslist</MenuItem>
                          <MenuItem value="on_offerup">On OfferUp</MenuItem>
                          <MenuItem value="on_ebay">On eBay</MenuItem>
                          <MenuItem value="not_ccg">Not On CCG</MenuItem>
                          <MenuItem value="not_for_sale">Not For Sale</MenuItem>
                        </Select>
                      </FormControl>
                    </FilterField>

                    <FilterField label="Sold">
                      <FormControl fullWidth size="small">
                        <Select
                          value={filters.sold}
                          onChange={(event) => handleFilterChange('sold', event.target.value as InventoryFilters['sold'])}
                          inputProps={{ 'aria-label': 'Sold' }}
                          sx={FILTER_SELECT_SX}
                        >
                          <MenuItem value="all">All</MenuItem>
                          <MenuItem value="yes">Sold</MenuItem>
                          <MenuItem value="no">UnSold</MenuItem>
                          <MenuItem value="no_order">Sold, no order</MenuItem>
                        </Select>
                      </FormControl>
                    </FilterField>

                    <FilterField label="Active">
                      <FormControl fullWidth size="small">
                        <Select
                          value={filters.active}
                          onChange={(event) => handleFilterChange('active', event.target.value as InventoryFilters['active'])}
                          inputProps={{ 'aria-label': 'Active' }}
                          sx={FILTER_SELECT_SX}
                        >
                          <MenuItem value="all">All</MenuItem>
                          <MenuItem value="yes">Active</MenuItem>
                          <MenuItem value="no">In-Active</MenuItem>
                        </Select>
                      </FormControl>
                    </FilterField>

                    <FilterField label="Marked">
                      <FormControl fullWidth size="small">
                        <Select
                          value={filters.marked}
                          onChange={(event) => handleFilterChange('marked', event.target.value as InventoryFilters['marked'])}
                          inputProps={{ 'aria-label': 'Marked' }}
                          sx={FILTER_SELECT_SX}
                        >
                          <MenuItem value="all">All</MenuItem>
                          <MenuItem value="yes">Marked</MenuItem>
                          <MenuItem value="no">UnMarked</MenuItem>
                        </Select>
                      </FormControl>
                    </FilterField>

                    <FilterField label="Personal">
                      <FormControl fullWidth size="small">
                        <Select
                          value={filters.personal}
                          onChange={(event) => handleFilterChange('personal', event.target.value as InventoryFilters['personal'])}
                          inputProps={{ 'aria-label': 'Personal' }}
                          sx={FILTER_SELECT_SX}
                        >
                          <MenuItem value="all">All</MenuItem>
                          <MenuItem value="yes">Personal</MenuItem>
                          <MenuItem value="no">Not Personal</MenuItem>
                        </Select>
                      </FormControl>
                    </FilterField>

                    <FormControlLabel
                      control={
                        <Checkbox
                          size="small"
                          checked={filters.tagReprint}
                          onChange={(event) => handleFilterChange('tagReprint', event.target.checked)}
                        />
                      }
                      label="Tag Reprints"
                      sx={{ m: 0, minHeight: 40 }}
                    />
                  </Box>

                  <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
                    <Button
                      variant="contained"
                      size="small"
                      loading={isSyncingReverbSales}
                      onClick={() => void handleReverbSaleSync()}
                      startIcon={
                        isSyncingReverbSales ? null : (
                          <Box component="img" src="/images/reverb-icon.svg" alt="" sx={{ width: 16, height: 16 }} />
                        )
                      }
                      sx={{
                        bgcolor: 'warning.main',
                        color: '#fff',
                        '&:hover': { bgcolor: 'warning.dark' },
                      }}
                    >
                      {isSyncingReverbSales ? 'Syncing...' : 'Reverb Sync'}
                    </Button>
                    <Button
                      variant="contained"
                      size="small"
                      loading={isSyncingGxSales}
                      onClick={() => void handleGxSaleSync()}
                      startIcon={
                        isSyncingGxSales ? null : (
                          <Box component="img" src="/images/gx-icon-white.svg" alt="" sx={{ width: 16, height: 16 }} />
                        )
                      }
                      sx={{
                        bgcolor: '#1F2A44',
                        color: '#fff',
                        '&:hover': { bgcolor: '#141C2F' },
                      }}
                    >
                      {isSyncingGxSales ? 'Syncing...' : 'GX Sync'}
                    </Button>
                    <Button
                      variant="contained"
                      size="small"
                      loading={isSyncingEbaySales}
                      onClick={() => void handleEbaySaleSync()}
                      startIcon={
                        isSyncingEbaySales ? null : (
                          <Box component="img" src="/images/ebay-icon.svg" alt="" sx={{ width: 16, height: 16 }} />
                        )
                      }
                      sx={{ bgcolor: '#0064D2', color: '#fff', '&:hover': { bgcolor: '#0053B0' } }}
                    >
                      {isSyncingEbaySales ? 'Syncing...' : 'eBay Sync'}
                    </Button>
                    <Button
                      variant="outlined"
                      color="inherit"
                      size="small"
                      loading={isExportingLabelCsv}
                      disabled={total === 0}
                      onClick={() => void handleLabelCsvDownload()}
                      startIcon={<IconifyIcon icon="material-symbols:download-rounded" />}
                    >
                      Label CSV
                    </Button>
                  </Stack>
                </Stack>
              </Collapse>
            </Stack>
          </Paper>

          {downSm ? renderMobileCards() : renderDesktopTable()}

          {!isLoading ? (
            <Stack
              direction="row"
              sx={{
                gap: 2,
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
              }}
            >
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {pageLabel}
              </Typography>

              <Stack direction="row" spacing={1}>
                <Button
                  variant="outlined"
                  color="inherit"
                  disabled={page <= 1}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  startIcon={<IconifyIcon icon="material-symbols:chevron-left-rounded" />}
                >
                  Previous
                </Button>
                <Button
                  variant="contained"
                  color="primary"
                  disabled={page >= totalPages}
                  onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                  endIcon={<IconifyIcon icon="material-symbols:chevron-right-rounded" />}
                >
                  Next
                </Button>
              </Stack>
            </Stack>
          ) : null}
        </Stack>
      </Box>
    </Stack>
  );
};

export default InventoryManager;
