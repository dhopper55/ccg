import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Box,
  Chip,
  ChipOwnProps,
  Link,
  MenuItem,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import { DataGrid, GridColDef } from '@mui/x-data-grid';
import dayjs from 'dayjs';
import useNumberFormat from 'hooks/useNumberFormat';
import { formatOrderNumber } from 'lib/utils';
import paths from 'routes/paths';
import { orderChannelLabel } from 'lib/orderLabels';
import IconifyIcon from 'components/base/IconifyIcon';
import DataGridPagination from 'components/pagination/DataGridPagination';
import PageBreadcrumb from 'components/sections/common/PageBreadcrumb';
import StyledTextField from 'components/styled/StyledTextField';

type ShipStatus = 'pickup' | 'needs_shipment' | 'shipped';

type AdminOrderSummary = {
  id: string;
  orderNumber: string;
  date: string;
  customerName: string;
  customerEmail: string;
  itemTitle: string;
  itemCount: number;
  totalCents: number;
  paymentStatus: string;
  fulfillmentStatus: string;
  checkoutProvider: string;
  paymentMethodLabel: string;
  listingsUpdated: boolean;
  settled: boolean;
  moneyAccounted: boolean;
  channel: string;
  // null for orders from before payments were tracked
  feeCents: number | null;
  netCents: number | null;
  payoutStatus: 'pending' | 'received' | null;
  items: Array<{ title: string; imageUrl: string }>;
  shipStatus: ShipStatus;
};

const SHIP_STATUS_LABEL: Record<ShipStatus, string> = {
  pickup: 'In-store / pickup',
  needs_shipment: 'Needs shipment',
  shipped: 'Shipped',
};

const ShipStatusIcon = ({ status }: { status: ShipStatus }) => {
  let icon;
  if (status === 'pickup') {
    icon = <IconifyIcon icon="material-symbols:home-outline-rounded" sx={{ fontSize: 24, color: 'text.disabled' }} />;
  } else if (status === 'shipped') {
    icon = <IconifyIcon icon="material-symbols:local-shipping-outline-rounded" sx={{ fontSize: 24, color: 'success.main' }} />;
  } else {
    icon = (
      <Badge
        badgeContent="!"
        color="error"
        overlap="circular"
        sx={{ '& .MuiBadge-badge': { fontWeight: 800, minWidth: 16, height: 16, fontSize: 11, p: 0 } }}
      >
        <IconifyIcon icon="material-symbols:package-2-outline" sx={{ fontSize: 24, color: 'error.main' }} />
      </Badge>
    );
  }
  return (
    <Tooltip title={SHIP_STATUS_LABEL[status]}>
      <Box sx={{ display: 'inline-flex', alignItems: 'center' }}>{icon}</Box>
    </Tooltip>
  );
};

type OrdersResponse = {
  records?: AdminOrderSummary[];
};

const getPaymentStatusBadgeColor = (value: string): ChipOwnProps['color'] => {
  switch (value) {
    case 'paid':
      return 'success';
    case 'cancelled':
    case 'expired':
    case 'refunded':
      return 'error';
    case 'checkout_open':
      return 'warning';
    default:
      return 'neutral';
  }
};

const OrderManager = () => {
  const { currencyFormat } = useNumberFormat();
  const [orders, setOrders] = useState<AdminOrderSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [listingsUpdatedFilter, setListingsUpdatedFilter] = useState('');
  const [settledFilter, setSettledFilter] = useState('');
  const [moneyAccountedFilter, setMoneyAccountedFilter] = useState('');
  const [shipStatusFilter, setShipStatusFilter] = useState('');

  const loadOrders = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await fetch('/api/admin-v2/orders', { credentials: 'same-origin' });
      const payload = (await response.json()) as OrdersResponse;
      if (!response.ok) throw new Error('Unable to load orders.');
      setOrders(payload.records || []);
    } catch {
      setOrders([]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const filteredOrders = useMemo(() => {
    const matchesFilter = (value: boolean, filter: string) => {
      if (!filter) return true;
      return filter === 'yes' ? value : !value;
    };

    return orders.filter((order) =>
      matchesFilter(order.listingsUpdated, listingsUpdatedFilter) &&
      matchesFilter(order.settled, settledFilter) &&
      matchesFilter(order.moneyAccounted, moneyAccountedFilter) &&
      (!shipStatusFilter ||
        (order.paymentStatus !== 'expired' && order.shipStatus === shipStatusFilter)),
    );
  }, [listingsUpdatedFilter, moneyAccountedFilter, orders, settledFilter, shipStatusFilter]);

  const columns: GridColDef<AdminOrderSummary>[] = useMemo(
    () => [
      {
        field: 'orderNumber',
        headerName: 'Order',
        width: 150,
        renderCell: (params) => (
          <Link
            variant="subtitle2"
            href={paths.orderManagerItemWithId(params.row.id)}
            sx={{ fontWeight: 600 }}
          >
            {formatOrderNumber(params.row.orderNumber)}
          </Link>
        ),
      },
      {
        field: 'date',
        headerName: 'Date',
        minWidth: 180,
        valueFormatter: (value) => (value ? dayjs(value).format('MMM D, YYYY h:mm A') : '—'),
      },
      {
        field: 'channel',
        headerName: 'Channel',
        minWidth: 120,
        valueFormatter: (value: string) => orderChannelLabel(value),
      },
      {
        field: 'itemTitle',
        headerName: 'Items',
        minWidth: 220,
        flex: 1,
        renderCell: (params) => {
          const items = params.row.items ?? [];
          return (
            <Stack sx={{ alignItems: 'center', gap: 1, height: 1, minWidth: 0 }}>
              {items.length > 0 ? (
                <Stack sx={{ gap: 0.5, flexShrink: 0 }}>
                  {items.map((item, index) => (
                    <Tooltip key={index} title={item.title}>
                      {item.imageUrl ? (
                        <Box
                          component="img"
                          src={item.imageUrl}
                          alt={item.title}
                          loading="lazy"
                          sx={{ width: 32, height: 32, borderRadius: 1, objectFit: 'cover', bgcolor: 'background.elevation2' }}
                        />
                      ) : (
                        <Box
                          sx={{
                            width: 32,
                            height: 32,
                            borderRadius: 1,
                            bgcolor: 'background.elevation2',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <IconifyIcon icon="material-symbols:image-outline" sx={{ fontSize: 16, color: 'text.disabled' }} />
                        </Box>
                      )}
                    </Tooltip>
                  ))}
                </Stack>
              ) : null}
              <Tooltip title={params.row.itemTitle}>
                <Typography variant="caption" noWrap sx={{ color: 'text.secondary', minWidth: 0 }}>
                  {params.row.itemTitle || '—'}
                  {params.row.itemCount > items.length && items.length > 0
                    ? ` +${params.row.itemCount - items.length} more`
                    : ''}
                </Typography>
              </Tooltip>
            </Stack>
          );
        },
      },
      {
        field: 'shipStatus',
        headerName: 'Ship Status',
        width: 110,
        align: 'center',
        headerAlign: 'center',
        renderCell: (params) =>
          params.row.paymentStatus === 'expired' ? null : <ShipStatusIcon status={params.row.shipStatus} />,
      },
      {
        field: 'paymentStatus',
        headerName: 'Payment status',
        minWidth: 160,
        renderCell: (params) => (
          <Chip
            label={params.row.paymentStatus.replace(/_/g, ' ')}
            variant="soft"
            color={getPaymentStatusBadgeColor(params.row.paymentStatus)}
            sx={{ textTransform: 'capitalize' }}
          />
        ),
      },
      {
        field: 'totalCents',
        headerName: 'Total',
        minWidth: 132,
        renderCell: (params) => <strong>{currencyFormat(params.row.totalCents / 100)}</strong>,
      },
      {
        field: 'feeCents',
        headerName: 'Fees',
        minWidth: 110,
        renderCell: (params) => (params.row.feeCents == null ? '—' : currencyFormat(params.row.feeCents / 100)),
      },
      {
        field: 'netCents',
        headerName: 'Net',
        minWidth: 120,
        renderCell: (params) => (params.row.netCents == null ? '—' : <strong>{currencyFormat(params.row.netCents / 100)}</strong>),
      },
    ],
    [currencyFormat],
  );

  return (
    <Stack direction="column" height={1} sx={{ gap: 4 }}>
      <Stack
        sx={{
          gap: 2,
          alignItems: { md: 'flex-end' },
          justifyContent: 'space-between',
          flexDirection: { xs: 'column', md: 'row' },
        }}
      >
        <Stack direction="column" sx={{ gap: 1 }}>
        <PageBreadcrumb
          items={[
          { label: 'Home', url: paths.starter },
          { label: 'Order Manager', active: true },
        ]}
        />
        <Typography variant="h4">Order Manager</Typography>
        </Stack>
        <Stack sx={{ gap: 1.5, flexWrap: 'wrap', justifyContent: { md: 'flex-end' } }}>
          <StyledTextField
            select
            size="small"
            label="Ship Status"
            value={shipStatusFilter}
            onChange={(event) => setShipStatusFilter(event.target.value)}
            sx={filterSx}
          >
            <MenuItem value="">Any</MenuItem>
            <MenuItem value="pickup">In-store</MenuItem>
            <MenuItem value="needs_shipment">Needs shipment</MenuItem>
            <MenuItem value="shipped">Shipped</MenuItem>
          </StyledTextField>
          <OrderStatusFilter
            label="Listings Updated"
            value={listingsUpdatedFilter}
            onChange={setListingsUpdatedFilter}
          />
          <OrderStatusFilter
            label="Settled"
            value={settledFilter}
            onChange={setSettledFilter}
          />
          <OrderStatusFilter
            label="Money Accounted"
            value={moneyAccountedFilter}
            onChange={setMoneyAccountedFilter}
          />
        </Stack>
      </Stack>
      <Stack direction="column" sx={{ gap: 4, flex: 1 }}>
        <Box sx={{ width: 1 }}>
          <DataGrid
            rowHeight={64}
            rows={filteredOrders}
            columns={columns}
            loading={isLoading}
            pageSizeOptions={[10]}
            initialState={{
              pagination: {
                paginationModel: {
                  pageSize: 10,
                },
              },
            }}
            slots={{
              basePagination: (props) => <DataGridPagination showFullPagination {...props} />,
            }}
          />
        </Box>
      </Stack>
    </Stack>
  );
};

const filterSx = {
  minWidth: 154,
  '& .MuiInputBase-input': {
    fontSize: 13,
  },
  '& .MuiInputLabel-root': {
    fontSize: 13,
  },
};

const OrderStatusFilter = ({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) => (
  <StyledTextField
    select
    size="small"
    label={label}
    value={value}
    onChange={(event) => onChange(event.target.value)}
    sx={filterSx}
  >
    <MenuItem value="">Any</MenuItem>
    <MenuItem value="yes">Yes</MenuItem>
    <MenuItem value="no">No</MenuItem>
  </StyledTextField>
);

export default OrderManager;
