// The owner's analysis workspace is one sidebar entry with three tabs: the Dashboard for the
// at-a-glance view, Reports for the same figures broken out into printable sections, and the
// Incentive Report for the profit-bonus ledger. All pages stay addressable on their original URLs
// (/dashboard, /reports and /incentive-report), so old links and the dashboard's "Detailed reports"
// button still land on the right tab.
import { useLocation, useNavigate } from 'react-router-dom';
import { Box, Tab, Tabs } from '@mui/material';
import { useColoredTabStyles } from '../common/tabStyles';
import InsightsIcon from '@mui/icons-material/Insights';
import BarChartIcon from '@mui/icons-material/BarChart';
import DashboardPage from '../Dashboard/DashboardPage';
import ReportsPage from '../Reports/ReportsPage';
import IncentiveReportPage from '../Incentives/IncentiveReportPage';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';

import { useT } from '../../i18n';
const TABS = [
  { path: '/dashboard', label: 'Dashboard', icon: <InsightsIcon fontSize="small" />, color: '#1565c0' }, // overview
  { path: '/reports', label: 'Reports', icon: <BarChartIcon fontSize="small" />, color: '#283593' }, // analysis
  { path: '/incentive-report', label: 'Incentive Report', icon: <TrendingUpIcon fontSize="small" />, color: '#7b1fa2' }, // profit bonus
];

export default function InsightsHubPage() {
  const tr = useT();
  const { coloredTabSx, coloredTabsIndicatorSx } = useColoredTabStyles();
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
        sx={{ flex: 'none', px: 2, pt: 1, borderBottom: 1, borderColor: 'divider', ...coloredTabsIndicatorSx(TABS[activeTab].color) }}
      >
        {TABS.map((entry) => (
          <Tab key={entry.path} icon={entry.icon} iconPosition="start" label={tr(entry.label)} sx={coloredTabSx(entry.color)} />
        ))}
      </Tabs>
      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        {activeTab === 0 ? <DashboardPage /> : activeTab === 1 ? <ReportsPage /> : <IncentiveReportPage />}
      </Box>
    </Box>
  );
}
