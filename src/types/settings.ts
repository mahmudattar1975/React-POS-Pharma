export interface StoreSettings {
  storeNameAr: string;
  storeNameEn: string;
  vatRegistrationNo: string; // 15 digits, ZATCA requires it start and end with '3'
  crNumber: string; // commercial registration number
  address: string;
  // Contact number printed on prescription labels (represcription.md Phase 2). Optional: an older
  // persisted settings object simply has no phone until the owner types one.
  storePhone?: string;
  defaultVatRate: number;
  currency: string;
  cashierName: string;
  // Play a short success/info/warning/error tone whenever the app shows a message. On by default;
  // the Settings toggle lets a quiet counter switch it off (see hooks/useAlertSounds.ts).
  alertSoundsEnabled?: boolean;
  // Which BRANCH cost center (see types/costCenters.ts) this register belongs to. New sale
  // headers and purchase invoices are tagged with it by default ("current store" defaulting,
  // costcenter.md §7.1) so branch-level expense/revenue reporting works with ZERO extra clicks
  // at the register - per-document/tag overrides stay optional and only exist on the purchase
  // invoice header, not the POS. settingsStore's merge backfills this for sessions persisted
  // before the field existed (same backfill idea as purchasingStore's merge).
  costCenterId?: string;
  // Which pharmacy this terminal belongs to. Set from /api/context at boot (the server reads this
  // PC's gitignored config/branch.json). These are cached locally so an offline till keeps the
  // same branch code on new invoices; they are never edited by the cashier.
  branchId?: string;
  branchCode?: string;
  branchNameEn?: string;
  branchNameAr?: string;
  // Last /api/context verdict for this terminal (Governance §13.2 #3/#4): false when the server
  // has no branch.json for this PC, or when this PC's branch was deactivated in Settings. The
  // layout warns visibly on either; undefined means "not heard from the server yet".
  branchConfigured?: boolean;
  branchIsActive?: boolean;
  // Opt-in for SFDA RSD (Drug Track & Trace) reporting. Off by default: a fresh register must not
  // send national movements until the pharmacy has confirmed its GLN/credentials in Settings > RSD.
  // Turning it off stops NEW units from being queued; already queued units are still sent, because
  // abandoning a half-reported movement is worse than finishing it.
  rsdEnabled?: boolean;
}
