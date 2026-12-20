// The owner's analysis workspace is one sidebar entry with five tabs: the Dashboard for the
// at-a-glance view, Reports for the same figures broken out into printable sections, the
// Incentive Report for the profit-bonus ledger, Insurance Claims for the insurer ledger, and
// Refill Reminders for patients whose course is running out. All pages stay addressable on
// their original URLs, so old links still land on the right tab.
import { useLocation, useNavigate } from 'react-router-dom';
import { Box, Tab, Tabs } from '@mui/material';
import { masterTabsSx, usePillTabStyles } from '../common/tabStyles';
import InsightsIcon from '@mui/icons-material/Insights';
import BarChartIcon from '@mui/icons-material/BarChart';
import DashboardPage from '../Dashboard/DashboardPage';
import ReportsPage from '../Reports/ReportsPage';
import IncentiveReportPage from '../Incentives/IncentiveReportPage';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import HealthAndSafetyOutlinedIcon from '@mui/icons-material/HealthAndSafetyOutlined';
import InsuranceClaimsPage from '../Reports/InsuranceClaimsPage';
import RefillRemindersPage from '../Reports/RefillRemindersPage';
import NotificationsActiveOutlinedIcon from '@mui/icons-material/NotificationsActiveOutlined';

import { useT } from '../../i18n';
const TABS = [
  { path: '/dashboard', label: 'Dashboard', icon: <InsightsIcon fontSize="small" />, color: '#1565c0' }, // overview
  { path: '/reports', label: 'Reports', icon: <BarChartIcon fontSize="small" />, color: '#283593' }, // analysis
  { path: '/incentive-report', label: 'Incentive Report', icon: <TrendingUpIcon fontSize="small" />, color: '#7b1fa2' }, // profit bonus
  { path: '/insurance-claims', label: 'Insurance Claims', icon: <HealthAndSafetyOutlinedIcon fontSize="small" />, color: '#00695c' }, // insurer ledger
  { path: '/refill-reminders', label: 'Refill Reminders', icon: <NotificationsActiveOutlinedIcon fontSize="small" />, color: '#e65100' }, // due refills
];

export default function InsightsHubPage() {
  const tr = useT();
  const { masterTabSxFor } = usePillTabStyles();
  const location = useLocation();
  const navigate = useNavigate();
  // Path-driven (not state) so a refresh on a tab keeps the owner where they were.
  const tabIndex = TABS.findIndex((entry) => entry.path === location.pathname);
  const activeTab = tabIndex === -1 ? 0 : tabIndex;

  return (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <Tabs
        value={activeTab}
        onChange={(_, value: number) => navigate(TABS[value].path)}
        sx={[masterTabsSx, { flex: 'none', px: 2, pt: 1, mb: 0 }]}
      >
        {TABS.map((entry) => (
          <Tab key={entry.path} icon={entry.icon} iconPosition="start" label={tr(entry.label)} sx={masterTabSxFor(entry.color)} />
        ))}
      </Tabs>
      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        {activeTab === 0 ? <DashboardPage /> : activeTab === 1 ? <ReportsPage /> : activeTab === 2 ? <IncentiveReportPage /> : activeTab === 3 ? <InsuranceClaimsPage /> : <RefillRemindersPage />}
      </Box>
    </Box>
  );
}
