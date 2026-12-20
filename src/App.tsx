import { lazy, Suspense, useEffect } from 'react';
import { Box, CircularProgress } from '@mui/material';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { usePendingSyncStore } from './store/pendingSyncStore';
import { useRsdOutboxStore } from './store/rsdOutboxStore';
import { getBranchContext } from './api/branchApi';
import { getItemCategories } from './api/itemCategoryApi';
import { getUnits } from './api/unitApi';
import { getLocations } from './api/locationApi';
import { getBrands } from './api/brandApi';
import { getScientificMaterials } from './api/scientificMaterialApi';
import { getManufacturers } from './api/manufacturerApi';
import { getVendors } from './api/vendorApi';
import { useItemCategoryStore } from './store/itemCategoryStore';
import { useUnitStore } from './store/unitStore';
import { useLocationStore } from './store/locationStore';
import { useBrandStore } from './store/brandStore';
import { useScientificMaterialStore } from './store/scientificMaterialStore';
import { useManufacturerStore } from './store/manufacturerStore';
import { usePurchasingStore } from './store/purchasingStore';
import { syncSharedCatalog } from './utils/catalogSync';
import AppLayout from './components/Layout/AppLayout';
import LoginPage from './components/Auth/LoginPage';
import RequireAuth from './components/Auth/RequireAuth';
import DrawerGate from './components/Auth/DrawerGate';
import SalesHubPage from './components/Sales/SalesHubPage';
import InventoryHubPage from './components/Inventory/InventoryHubPage';
import PurchasingHubPage from './components/Purchasing/PurchasingHubPage';
import { useAlertSounds } from './hooks/useAlertSounds';
import { useAuthStore } from './store/authStore';

// The till, inventory and purchasing hubs stay eager: they are the cashier's hot path.
// Compliance, reporting and configuration screens load on demand so their heavy dependencies
// (spreadsheet export, QR/ZATCA panels, claim tooling) are not in the first paint.
const OffersPage = lazy(() => import('./components/Offers/OffersPage'));
const CostCentersHubPage = lazy(() => import('./components/CostCenters/CostCentersHubPage'));
const InsightsHubPage = lazy(() => import('./components/Insights/InsightsHubPage'));
const WasfatyClaimsPage = lazy(() => import('./components/Reports/WasfatyClaimsPage'));
const SettingsPage = lazy(() => import('./components/Settings/SettingsPage'));
const IncentiveReportPage = lazy(() => import('./components/Incentives/IncentiveReportPage'));
const BranchShortagePage = lazy(() => import('./components/Replenishment/BranchShortagePage'));
const HqReplenishmentPage = lazy(() => import('./components/Replenishment/HqReplenishmentPage'));
const ZatcaSetupPage = lazy(() => import('./components/Zatca/ZatcaSetupPage'));
const PaymentMethodAdjustmentPage = lazy(() => import('./components/Accounting/PaymentMethodAdjustmentPage'));
// Customer-facing second-monitor display: intentionally OUTSIDE RequireAuth/DrawerGate so
// it can run fullscreen on the customer monitor without a cashier session/shift gate.
const CustomerDisplayPage = lazy(() => import('./components/POS/CustomerDisplayPage'));

export default function App() {
  // Every success / error / warning / info alert gets a matching short tone, so a message is
  // noticed even when the cashier's eyes are on the customer rather than the screen.
  useAlertSounds();

  // Boot-time syncs call the now-authenticated :4300 API. Before login there is no JWT to send,
  // so they must not run; they resume as soon as a session exists. Local offline data stays intact.
  const authToken = useAuthStore((state) => state.session?.token);

  // Retries any sale/return/receiving backup that failed earlier (server was down, etc.) - once
  // on load, then periodically, so a server that comes back online catches the SQL mirror back up
  // on its own instead of a human having to notice and fix drifted quantities by hand (see
  // store/pendingSyncStore.ts).
  useEffect(() => {
    if (!authToken) return;
    const flush = () => { void usePendingSyncStore.getState().flush(); };
    flush();
    const interval = setInterval(flush, 60_000);
    const onOnline = () => flush();
    const onVisible = () => { if (document.visibilityState === 'visible') flush(); };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(interval);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [authToken]);

  // RSD reports each serialised drug pack in the background; a failed or unreachable report stays
  // in the outbox. Same cadence as the SQL mirror: once on load, then every 60 seconds. Terminal
  // SFDA rejections are never retried here - they wait for an operator (see the RSD tab).
  useEffect(() => {
    if (!authToken) return;
    const flushRsd = () => useRsdOutboxStore.getState().flush();
    flushRsd();
    const interval = setInterval(flushRsd, 60_000);
    return () => clearInterval(interval);
  }, [authToken]);

  // This terminal's branch comes from config/branch.json on the server. Cache it in settings so
  // invoice numbers get the right prefix. If the server is unreachable, keep the last known value:
  // an offline pharmacy still sells, with the same branch stamped on every document.
  useEffect(() => {
    if (!authToken) return;
    // getBranchContext() caches the configured terminal branch in settingsStore; an unconfigured
    // terminal deliberately keeps the historical numbering. Failure is advisory - an offline till
    // keeps the last known branch, and checkout retries the refresh before issuing a number.
    getBranchContext().catch(() => {
      // No notification at the till; the next successful boot or sale will refresh it.
    });
  }, [authToken]);

  // The item catalogue is shared across branches; stock is not. Adopt master rows that another
  // terminal imported (or that were seeded into SQL) into this browser's offline-first catalogue.
  // Failure is advisory: an offline till keeps working from its last known copy, and the next boot
  // retries. Local-only fields (pack ladders, directions, Wasfaty mapping) are preserved by the
  // store's merge, and batches are never touched by this call.
  useEffect(() => {
    if (!authToken) return;
    const controller = new AbortController();
    // The full item master is a few MB once the shared catalogue is seeded (6,900+ RATEEL rows),
    // so this one sync gets a longer budget than the small lookup masters below; aborting it would
    // silently strand the till on its old catalogue until the next boot.
    const timeout = setTimeout(() => controller.abort(), 15_000);
    syncSharedCatalog(controller.signal)
      .catch(() => {
        // No till-facing alert: the local catalogue is still valid, and the next boot retries.
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [authToken]);

  // The Categories master is shared like the item catalogue. A failed sync keeps the seeded
  // 28-row fallback, so the Item Master dropdown and Excel importer still work at the till.
  useEffect(() => {
    if (!authToken) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    getItemCategories(controller.signal)
      .then((rows) => useItemCategoryStore.getState().replaceCategories(rows))
      .catch(() => {
        // Advisory only: the persisted/seeded category list remains authoritative offline.
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [authToken]);

  // Units and Locations are shared lookup masters too. Their seeded fallbacks let the Item Master
  // dropdowns work before the sync completes; a failed sync never blocks the till.
  useEffect(() => {
    if (!authToken) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    getUnits(controller.signal)
      .then((rows) => useUnitStore.getState().replaceUnits(rows))
      .catch(() => {
        // Advisory only: the persisted/seeded unit list remains authoritative offline.
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [authToken]);

  useEffect(() => {
    if (!authToken) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    getLocations(controller.signal)
      .then((rows) => useLocationStore.getState().replaceLocations(rows))
      .catch(() => {
        // Advisory only: the persisted/seeded location list remains authoritative offline.
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [authToken]);

  // Brands are the fourth shared lookup master. The 131-row offline seed keeps the Item Master
  // dropdown usable before this finishes or while the till has no connection.
  useEffect(() => {
    if (!authToken) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    getBrands(controller.signal)
      .then((rows) => useBrandStore.getState().replaceBrands(rows))
      .catch(() => {
        // Advisory only: the persisted/seeded brand list remains authoritative offline.
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [authToken]);

  // Scientific materials are the fifth shared lookup master (no offline seed: the persisted
  // list from the last successful sync is the fallback, and a failed sync never blocks the till).
  useEffect(() => {
    if (!authToken) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    getScientificMaterials(controller.signal)
      .then((rows) => useScientificMaterialStore.getState().replaceMaterials(rows))
      .catch(() => {
        // Advisory only: the persisted material list remains authoritative offline.
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [authToken]);

  // The Manufacturers master is shared like the item catalogue, brands and categories. The seeded
  // rows keep the Item Master / Manufacturers screens usable before this finishes or while the till
  // has no connection; a failed sync never blocks the till.
  useEffect(() => {
    if (!authToken) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    getManufacturers(controller.signal)
      .then((rows) => useManufacturerStore.getState().replaceManufacturers(rows))
      .catch(() => {
        // Advisory only: the persisted/seeded manufacturer list remains authoritative offline.
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [authToken]);

  // The purchasing party master (vendors + business customers) is shared like the other masters. The
  // persisted/seeded vendor list keeps the Purchases screen usable offline; a failed sync keeps it.
  useEffect(() => {
    if (!authToken) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    getVendors(controller.signal)
      .then((rows) => usePurchasingStore.getState().replaceVendors(rows))
      .catch(() => {
        // Advisory only: the persisted/seeded vendor list remains authoritative offline.
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [authToken]);

  // Roadmap 4.2: light polling for near-live multi-branch updates (no WS, no local-model change).
  // Polls tiny version stamps and re-runs existing boot syncs only for changed resources.
  useEffect(() => {
    if (!authToken) return;
    let cancelled = false;
    let baseline: Record<string, string> | null = null;
    const poll = async () => {
      try {
        const res = await fetch(`${import.meta.env.VITE_ZATCA_SERVER_URL ?? 'http://localhost:4300'}/api/updates/versions`, {
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        });
        if (!res.ok) return;
        const body = (await res.json()) as { versions?: Record<string, string> | null };
        const versions = body.versions;
        if (!versions || cancelled) return;
        if (!baseline) { baseline = versions; return; } // first poll = baseline (boot already synced)
        const changed = (k: string) => versions[k] && baseline && versions[k] !== baseline[k];
        if (changed('catalog')) { void syncSharedCatalog().catch(() => {}); }
        if (changed('vendors')) { void getVendors().then((rows) => usePurchasingStore.getState().replaceVendors(rows)).catch(() => {}); }
        if (changed('manufacturers')) { void getManufacturers().then((rows) => useManufacturerStore.getState().replaceManufacturers(rows)).catch(() => {}); }
        if (changed('categories')) { void getItemCategories().then((rows) => useItemCategoryStore.getState().replaceCategories(rows)).catch(() => {}); }
        if (changed('brands')) { void getBrands().then((rows) => useBrandStore.getState().replaceBrands(rows)).catch(() => {}); }
        baseline = versions;
      } catch {
        // Advisory only: offline/timeout never blocks the till.
      }
    };
    const id = setInterval(poll, 45_000);
    void poll();
    return () => { cancelled = true; clearInterval(id); };
  }, [authToken]);

  return (
    <BrowserRouter>
        <Suspense fallback={<Box sx={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><CircularProgress /></Box>}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/customer-display" element={<CustomerDisplayPage />} />
          <Route element={<RequireAuth />}>
            <Route element={<AppLayout />}>
              <Route element={<DrawerGate />}>
                <Route path="/" element={<SalesHubPage />} />
                <Route path="/inventory" element={<InventoryHubPage />} />
                <Route path="/items" element={<InventoryHubPage />} />
                <Route path="/manufacturers" element={<InventoryHubPage />} />
                <Route path="/dosages" element={<InventoryHubPage />} />
                <Route path="/wasfaty-mapping" element={<InventoryHubPage />} />
                <Route path="/stock-transfers" element={<InventoryHubPage />} />
                <Route path="/delivery-orders" element={<InventoryHubPage />} />
                <Route path="/stocktake" element={<InventoryHubPage />} />
                <Route path="/recalls" element={<InventoryHubPage />} />
                <Route path="/pharmacovigilance" element={<InventoryHubPage />} />
                <Route path="/purchases" element={<PurchasingHubPage />} />
                <Route path="/purchase-returns" element={<PurchasingHubPage />} />
                <Route path="/vendors" element={<PurchasingHubPage />} />
                <Route path="/contracts" element={<PurchasingHubPage />} />
                <Route path="/offers" element={<OffersPage />} />
                <Route path="/receiving" element={<PurchasingHubPage />} />
                <Route path="/head-office-receiving" element={<PurchasingHubPage />} />
                <Route path="/replenishment" element={<BranchShortagePage />} />
                <Route path="/hq-replenishment" element={<HqReplenishmentPage />} />
                <Route path="/returns" element={<SalesHubPage />} />
                <Route path="/sales-invoices" element={<SalesHubPage />} />
                <Route path="/rsd-reporting" element={<SalesHubPage />} />
                <Route path="/controlled-register" element={<SalesHubPage />} />
                <Route path="/cost-centers" element={<CostCentersHubPage />} />
                <Route path="/expenses" element={<CostCentersHubPage />} />
                <Route path="/category-map" element={<CostCentersHubPage />} />
                <Route path="/reports" element={<InsightsHubPage />} />
                <Route path="/dashboard" element={<InsightsHubPage />} />
                {/* Prescriptions and Incentive Items are Point of Sale tabs, so their direct URLs
                    must land on the hub; otherwise the tab strip disappears. */}
                <Route path="/prescriptions" element={<SalesHubPage />} />
                <Route path="/wasfaty-claims" element={<WasfatyClaimsPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="/incentives" element={<SalesHubPage />} />
                <Route path="/incentive-report" element={<IncentiveReportPage />} />
                <Route path="/insurance-claims" element={<InsightsHubPage />} />
                <Route path="/refill-reminders" element={<InsightsHubPage />} />
                {/* Guided data-entry screen for a pharmacy that is onboarding ZATCA for the first
                    time. It shows the checklist and both setup panels on one page; Settings keeps
                    the same panels for an operator who only wants to change one field. */}
                <Route path="/zatca-setup" element={<ZatcaSetupPage />} />
                <Route path="/payment-adjustments" element={<PaymentMethodAdjustmentPage />} />
                {/* The invoice ledger lives beside the till now (Point of Sale > ZATCA sales
                    invoices), so old /e-invoices links and bookmarks land there instead of on
                    Settings, which no longer owns the invoice list. */}
                <Route path="/e-invoices" element={<Navigate to="/sales-invoices" replace />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Route>
          </Route>
        </Routes>
        </Suspense>
    </BrowserRouter>
  );
}
