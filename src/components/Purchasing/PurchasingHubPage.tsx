// One purchasing workspace with five tabs. Vendor invoices, purchase returns, the party master,
// direct stock receiving and head-office transfers all belong to the same supplier/stock-in
// workflow, so they share one nav entry instead of five. Each legacy URL is kept and still opens
// its own tab: /purchases, /purchase-returns, /vendors, /receiving and /head-office-receiving.
import { useLocation, useNavigate } from 'react-router-dom';
import { Box, Tab, Tabs } from '@mui/material';
import { useColoredTabStyles } from '../common/tabStyles';
import PageHeader from '../common/PageHeader';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import AssignmentReturnIcon from '@mui/icons-material/AssignmentReturn';
import StorefrontIcon from '@mui/icons-material/Storefront';
import LocalShippingIcon from '@mui/icons-material/LocalShipping';
import MoveToInboxIcon from '@mui/icons-material/MoveToInbox';
import PurchaseInvoicePage from './PurchaseInvoicePage';
import ReturnPurchaseInvoicePage from './ReturnPurchaseInvoicePage';
import VendorsPage from './VendorsPage';
import ReceivingPage from '../Receiving/ReceivingPage';
import HeadOfficeReceivingPage from '../Receiving/HeadOfficeReceivingPage';

import { T, useT } from '../../i18n';
const TABS = [
  { path: '/purchases', label: 'Purchase Invoice', icon: <ReceiptLongIcon fontSize="small" />, color: '#1f5e40' }, // stock in
  { path: '/purchase-returns', label: 'Purchase Returns', icon: <AssignmentReturnIcon fontSize="small" />, color: '#7d5714' }, // reversal
  { path: '/vendors', label: 'Vendors & Customers', icon: <StorefrontIcon fontSize="small" />, color: '#1565c0' }, // parties
  { path: '/receiving', label: 'Stock Receiving', icon: <LocalShippingIcon fontSize="small" />, color: '#283593' }, // inbound
  { path: '/head-office-receiving', label: 'Receive from Head Office', icon: <MoveToInboxIcon fontSize="small" />, color: '#00695c' }, // transfer
];

export default function PurchasingHubPage() {
  const tr = useT();
  const { coloredTabSx, coloredTabsIndicatorSx } = useColoredTabStyles();
  const location = useLocation();
  const navigate = useNavigate();
  // Resolved from the path (not remembered in state) so a refresh or a pasted link always opens
  // the tab that URL names. Anything unexpected falls back to the vendor invoice tab.
  const tabIndex = Math.max(0, TABS.findIndex((entry) => entry.path === location.pathname));

  return (
    <Box sx={{ p: 3 }}>
      <PageHeader
        icon={<ReceiptLongIcon fontSize="small" />}
        iconColor="#5d4037"
        title={<T>Purchasing Invoice</T>}
        subtitle={<T>Vendor invoices, purchase returns, the party master, direct stock receiving and head-office transfers</T>}
      />
      <Tabs
        value={tabIndex}
        onChange={(_, value: number) => navigate(TABS[value].path)}
        variant="scrollable"
        allowScrollButtonsMobile
        sx={{ mt: 1.5, mb: 2.5, borderBottom: 1, borderColor: 'divider', ...coloredTabsIndicatorSx(TABS[tabIndex].color) }}
      >
        {TABS.map((entry) => (
          <Tab key={entry.path} icon={entry.icon} iconPosition="start" label={tr(entry.label)} sx={coloredTabSx(entry.color)} />
        ))}
      </Tabs>
      {tabIndex === 0 && <PurchaseInvoicePage />}
      {tabIndex === 1 && <ReturnPurchaseInvoicePage />}
      {tabIndex === 2 && <VendorsPage />}
      {tabIndex === 3 && <ReceivingPage />}
      {tabIndex === 4 && <HeadOfficeReceivingPage />}
    </Box>
  );
}
