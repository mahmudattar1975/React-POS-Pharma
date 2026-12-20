// One Inventory workspace with five tabs. The legacy app had separate windows for stock data, the
// batch/expiry inquiry and the company (manufacturer) file; in this app they all describe "what we
// have and who makes it", so they share one nav entry. Every URL is kept: /inventory opens the
// batches tab, /items the item master tab, /manufacturers the company master, /dosages the
// reusable dosage-instruction library and /wasfaty-mapping the NUPCO approved-list mapping, so
// existing bookmarks/deep links always land on the right screen.
import { useLocation, useNavigate } from 'react-router-dom';
import { Box, Tab, Tabs } from '@mui/material';
import { masterTabsSx, usePillTabStyles } from '../common/tabStyles';
import PageHeader from '../common/PageHeader';
import Inventory2Icon from '@mui/icons-material/Inventory2';
import ListAltIcon from '@mui/icons-material/ListAlt';
import FactoryIcon from '@mui/icons-material/Factory';
import MedicationOutlinedIcon from '@mui/icons-material/MedicationOutlined';
import LocalPharmacyOutlinedIcon from '@mui/icons-material/LocalPharmacyOutlined';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import TwoWheelerOutlinedIcon from '@mui/icons-material/TwoWheelerOutlined';
import InventoryPage from './InventoryPage';
import ItemMasterPage from './ItemMasterPage';
import ManufacturersPage from './ManufacturersPage';
import DosagesPage from './DosagesPage';
import WasfatyMappingPage from './WasfatyMappingPage';
import StockTransfersPage from './StockTransfersPage';
import DeliveryOrdersPage from './DeliveryOrdersPage';
import StocktakePage from './StocktakePage';
import RecallsPage from './RecallsPage';
import AdrPage from './AdrPage';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import MonitorHeartOutlinedIcon from '@mui/icons-material/MonitorHeartOutlined';

import { T, useT } from '../../i18n';
const TABS = [
  { path: '/inventory', label: 'Batches & Expiry', icon: <Inventory2Icon fontSize="small" />, color: '#7d5714' }, // expiry watch
  { path: '/items', label: 'Item Master', icon: <ListAltIcon fontSize="small" />, color: '#1565c0' }, // catalogue
  { path: '/manufacturers', label: 'Companies (Manufacturers)', icon: <FactoryIcon fontSize="small" />, color: '#283593' }, // suppliers
  { path: '/dosages', label: 'Dosage Instructions', icon: <MedicationOutlinedIcon fontSize="small" />, color: '#00695c' }, // clinical
  { path: '/wasfaty-mapping', label: 'Wasfaty / NUPCO Mapping', icon: <LocalPharmacyOutlinedIcon fontSize="small" />, color: '#7b1fa2' }, // external program
  { path: '/stock-transfers', label: 'Stock Transfers', icon: <SwapHorizIcon fontSize="small" />, color: '#6a1b9a' }, // inter-branch ledger
  { path: '/delivery-orders', label: 'Delivery Orders', icon: <TwoWheelerOutlinedIcon fontSize="small" />, color: '#1b5e20' }, // customer home delivery
  { path: '/stocktake', label: 'Physical Stocktake', icon: <FactCheckOutlinedIcon fontSize="small" />, color: '#283593' }, // counted vs system
  { path: '/recalls', label: 'Product Recalls', icon: <BlockOutlinedIcon fontSize="small" />, color: '#c62828' }, // SFDA recall register
  { path: '/pharmacovigilance', label: 'Pharmacovigilance', icon: <MonitorHeartOutlinedIcon fontSize="small" />, color: '#6a1b9a' }, // ADR reports
];

export default function InventoryHubPage() {
  const tr = useT();
  const { masterTabSxFor } = usePillTabStyles();
  const location = useLocation();
  const navigate = useNavigate();
  // Resolved from the path (not remembered in state) so a refresh or a pasted link always opens the
  // tab that URL names.
  const tab = Math.max(0, TABS.findIndex((entry) => entry.path === location.pathname));

  return (
    <Box sx={{ p: 3 }}>
      <PageHeader
        icon={<Inventory2Icon fontSize="small" />}
        iconColor="#2e7d32"
        title={<T>Inventory &amp; Expiry</T>}
        subtitle={<T>Batch expiry, stock levels, the item master file, the manufacturer file and the dosage library</T>}
      />
      <Tabs
        value={tab}
        onChange={(_, value: number) => navigate(TABS[value].path)}
        variant="scrollable"
        allowScrollButtonsMobile
        sx={[masterTabsSx, { mt: 1.5, mb: 2.5 }]}
      >
        {TABS.map((entry) => (
          <Tab key={entry.path} icon={entry.icon} iconPosition="start" label={tr(entry.label)} sx={masterTabSxFor(entry.color)} />
        ))}
      </Tabs>
      {tab === 0 && <InventoryPage />}
      {tab === 1 && <ItemMasterPage />}
      {tab === 2 && <ManufacturersPage />}
      {tab === 3 && <DosagesPage />}
      {tab === 4 && <WasfatyMappingPage />}
      {tab === 5 && <StockTransfersPage />}
      {tab === 6 && <DeliveryOrdersPage />}
      {tab === 7 && <StocktakePage />}
      {tab === 8 && <RecallsPage />}
      {tab >= 9 && <AdrPage />}
    </Box>
  );
}
