import { lazy, Suspense, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Box, List, ListItem, ListItemButton, ListItemIcon, ListItemText, Typography, Divider, Chip, Button, IconButton, Tooltip, useTheme } from '@mui/material';
import { alpha } from '@mui/material/styles';
import CompanyLogo from '../common/CompanyLogo';
import SyncStatusIndicator from '../Sync/SyncStatusIndicator';
import PointOfSaleIcon from '@mui/icons-material/PointOfSale';
import Inventory2Icon from '@mui/icons-material/Inventory2';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import LocalOfferIcon from '@mui/icons-material/LocalOffer';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import LocalShippingIcon from '@mui/icons-material/LocalShipping';
import InsightsIcon from '@mui/icons-material/Insights';
import SettingsIcon from '@mui/icons-material/Settings';
import LogoutIcon from '@mui/icons-material/Logout';
import PaidIcon from '@mui/icons-material/Paid';
import LanguageIcon from '@mui/icons-material/Language';
import PaletteOutlinedIcon from '@mui/icons-material/PaletteOutlined';
import { T, useT, useI18n } from '../../i18n';
import { useSettingsStore } from '../../store/settingsStore';
import { lightenTowardWhite } from '../common/tabStyles';
import { useAuthStore } from '../../store/authStore';
import { useShiftStore } from '../../store/shiftStore';
// Close dialog is occasional-use UI (once per shift), not POS hot path - keep it out of the
// eager bundle like the compliance pages in App.tsx.
const CloseDrawerDialog = lazy(() => import('../Auth/CloseDrawerDialog'));
const ShiftHistoryDialog = lazy(() => import('../Auth/ShiftHistoryDialog'));
// Appearance picker (mode + accent themes) is occasional-use UI - keep its menu code and
// the accent palette out of the eager header bundle, like the dialogs above.
const ThemePicker = lazy(() => import('./ThemePicker'));
import { formatMoney } from '../../utils/format';
import CalculatorLauncher from '../common/CalculatorLauncher';

// Each module gets its own icon color so the sidebar reads as a colorful, scannable icon set
// rather than uniform gray glyphs - blue (the selected/brand color) is reserved for the active
// row's background and text, not tied to any one icon.
const NAV: Array<{
  to: string;
  label: string;
  icon: ReactNode;
  color: string;
  adminOnly?: boolean;
  // Server-enforced permission code (session snapshot gates visibility only; the API re-checks).
  permission?: string;
}> = [
  { to: '/', label: 'Point of Sale', icon: <PointOfSaleIcon fontSize="small" />, color: '#1565c0' },
  { to: '/inventory', label: 'Inventory & Expiry', icon: <Inventory2Icon fontSize="small" />, color: '#2e7d32' },
  { to: '/purchases', label: 'Purchasing & Receiving', icon: <ReceiptLongIcon fontSize="small" />, color: '#5d4037' },
  { to: '/replenishment', label: 'Replenishment', icon: <LocalShippingIcon fontSize="small" />, color: '#00838f' },
  { to: '/hq-replenishment', label: 'HQ Replenishment', icon: <LocalShippingIcon fontSize="small" />, color: '#6a1b9a', adminOnly: true },
  { to: '/offers', label: 'Offers & Promotions', icon: <LocalOfferIcon fontSize="small" />, color: '#e65100' },
  { to: '/cost-centers', label: 'Cost Centers & Expenses', icon: <AccountTreeIcon fontSize="small" />, color: '#4527a0' },
  { to: '/dashboard', label: 'Dashboard & Reports', icon: <InsightsIcon fontSize="small" />, color: '#00695c' },
  { to: '/settings', label: 'Settings', icon: <SettingsIcon fontSize="small" />, color: '#546e7a' },
  // Head Office Accounting correction screen - permission-gated in the API (pos.payment.adjust),
  // nav visibility follows the same code from the login snapshot.
  { to: '/payment-adjustments', label: 'Payment Method Adjustment', icon: <PaidIcon fontSize="small" />, color: '#07518A', permission: 'pos.payment.adjust' },
];

// Some screens share one tabbed workspace, so a single sidebar row must stay highlighted on
// every tab URL (the row points at the first tab).
const HUB_PATHS: Record<string, string[]> = {
  '/': ['/', '/returns', '/sales-invoices', '/prescriptions', '/controlled-register', '/rsd-reporting', '/incentives'],
  '/inventory': ['/inventory', '/items', '/manufacturers', '/dosages', '/wasfaty-mapping'],
  '/purchases': ['/purchases', '/purchase-returns', '/vendors', '/receiving', '/head-office-receiving', '/replenishment', '/hq-replenishment'],
  '/cost-centers': ['/cost-centers', '/category-map', '/expenses'],
  '/dashboard': ['/dashboard', '/reports', '/incentive-report'],
  // The guided ZATCA setup screen is still configuration, so the Settings row stays highlighted.
  '/settings': ['/settings', '/zatca-setup'],
};

export default function AppLayout() {
  const tr = useT();
  const settings = useSettingsStore((s) => s.settings);
  const location = useLocation();
  const navigate = useNavigate();
  const session = useAuthStore((s) => s.session);
  const logout = useAuthStore((s) => s.logout);
  const shift = useShiftStore((s) => s.shift);
  const { locale, direction, toggleLocale, t } = useI18n();
  const muiTheme = useTheme();
  // Sidebar identity colours are authored for the light palette; in dark mode the darkest
  // ones (purchasing brown, cost-center indigo) nearly vanish on the paper background.
  const navIconColor = (c: string) => (muiTheme.palette.mode === 'dark' ? lightenTowardWhite(c, 0.45) : c);
  const [closeDrawerOpen, setCloseDrawerOpen] = useState(false);
  const [shiftHistoryOpen, setShiftHistoryOpen] = useState(false);

  return (
    <>
      <Box
        component="a"
        href="#main-content"
        sx={{
          position: 'absolute',
          insetInlineStart: -9999,
          top: 0,
          zIndex: 9999,
          bgcolor: 'background.paper',
          p: 1,
          '&:focus': { insetInlineStart: 8, outline: '2px solid', outlineColor: 'primary.main' },
        }}
      >
        <T>Skip to main content</T>
      </Box>
      <Box sx={{ display: 'flex', height: '100vh' }}>
      <Box
        component="nav"
        aria-label={tr("Main navigation")}
        sx={{
          width: 236,
          flex: 'none',
          borderInlineEnd: '1px solid',
          borderColor: 'divider',
          // Accent-tinted bar: a whisper of the active primary over the page background so
          // the sidebar carries the theme colour instead of flat paper white/black.
          bgcolor: alpha(muiTheme.palette.primary.main, muiTheme.palette.mode === 'dark' ? 0.1 : 0.05),
          display: 'flex',
          flexDirection: 'column',
          boxShadow: direction === 'rtl' ? '-2px 0 8px rgba(20, 18, 10, 0.03)' : '2px 0 8px rgba(20, 18, 10, 0.03)',
        }}
      >
        <Box sx={{ px: 2.5, py: 2.5, display: 'flex', alignItems: 'center', gap: 1.25 }}>
          <CompanyLogo size="small" framed sx={{ flex: 'none' }} />
          <Box sx={{ minWidth: 0 }}>
            <Typography component="h1" variant="subtitle1" sx={{ fontWeight: 700, lineHeight: 1.2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {settings.storeNameEn}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              <T>Pharmacy POS</T>
              {settings.branchCode ? ` · ${settings.branchCode}` : ''}
            </Typography>
          </Box>
          <Tooltip title={tr("العربية / English")}>
            <IconButton
              size="small"
              onClick={toggleLocale}
              aria-label={t('Switch language')}
              sx={{ marginInlineStart: 'auto', flex: 'none', color: 'text.secondary' }}
            >
              <LanguageIcon fontSize="small" />
              <Typography component="span" variant="caption" sx={{ marginInlineStart: 0.5, fontWeight: 700 }}>
                {locale === 'en' ? 'AR' : 'EN'}
              </Typography>
            </IconButton>
          </Tooltip>
          <Suspense
            fallback={
              <IconButton size="small" disabled aria-label={t('Theme')} sx={{ flex: 'none', color: 'text.secondary' }}>
                <PaletteOutlinedIcon fontSize="small" />
              </IconButton>
            }
          >
            <ThemePicker />
          </Suspense>
        </Box>
        <Divider />
        <List sx={{ px: 1, py: 1 }}>
          {NAV.filter((n) => (!n.adminOnly || session?.isAdmin === true) && (!n.permission || (session?.permissions ?? []).includes(n.permission))).map((n) => (
            <ListItem key={n.to} disablePadding sx={{ mb: 0.5 }}>
              <ListItemButton
                component={NavLink}
                to={n.to}
                selected={
                  HUB_PATHS[n.to]?.includes(location.pathname) ?? location.pathname === n.to
                }
                sx={{ borderRadius: 2 }}
              >
                <ListItemIcon sx={{ minWidth: 34, color: navIconColor(n.color) }}>{n.icon}</ListItemIcon>
                <ListItemText slotProps={{ primary: { sx: { fontSize: 14 } } }} primary={t(n.label)} />
              </ListItemButton>
            </ListItem>
          ))}
        </List>
        <Box sx={{ mt: 'auto', px: 2.5, py: 2, color: 'text.secondary' }}>
          <Typography variant="caption" sx={{ display: 'block', fontWeight: 600 }}>
            {session?.fullName ?? settings.cashierName}
          </Typography>
          <Typography variant="caption" sx={{ display: 'block', mb: 1 }}><T>VAT</T> {settings.vatRegistrationNo}</Typography>
          {settings.branchConfigured === false && (
            <Chip
              label={t('Branch not configured — check server branch.json')}
              size="small"
              color="warning"
              variant="outlined"
              sx={{ mb: 1, width: '100%' }}
            />
          )}
          {settings.branchIsActive === false && (
            <Chip
              label={t('Branch deactivated — contact admin')}
              size="small"
              color="error"
              variant="outlined"
              sx={{ mb: 1, width: '100%' }}
            />
          )}
          {shift && (
            <Chip
              label={`${t('Drawer open • float')} ${formatMoney(shift.openingFloat)} ${t('SAR')}`}
              size="small"
              color="success"
              variant="outlined"
              sx={{ mb: 1, width: '100%' }}
            />
          )}
          <SyncStatusIndicator />
          <Box sx={{ display: 'flex', gap: 0.5 }}>
            {shift && (
              <Button size="small" variant="outlined" fullWidth onClick={() => setCloseDrawerOpen(true)}>
                <T>Close Drawer</T>
              </Button>
            )}
            <Button size="small" variant="outlined" fullWidth onClick={() => setShiftHistoryOpen(true)}>
              <T>Shift History</T>
            </Button>
            <Button
              size="small"
              color="inherit"
              onClick={() => {
                logout();
                navigate('/login', { replace: true });
              }}
              title={t('Sign out')}
              aria-label={t('Sign out')}
            >
              <LogoutIcon fontSize="small" />
            </Button>
          </Box>
        </Box>
      </Box>
      <Box component="main" id="main-content" sx={{ flex: 1, minWidth: 0, overflow: 'auto', bgcolor: 'background.default' }}>
        <Outlet />
      </Box>
      </Box>
      {closeDrawerOpen && (
        <Suspense fallback={null}>
          <CloseDrawerDialog onClose={() => setCloseDrawerOpen(false)} />
        </Suspense>
      )}
      {shiftHistoryOpen && (
        <Suspense fallback={null}>
          <ShiftHistoryDialog onClose={() => setShiftHistoryOpen(false)} />
        </Suspense>
      )}
      <CalculatorLauncher />
    </>
  );
}
