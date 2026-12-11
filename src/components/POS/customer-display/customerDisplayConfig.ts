// Centralized configuration for the customer-facing display (/customer-display).
// Pharmacy names are the Settings defaults (Settings can override them at runtime);
// these constants are the fallback every screen shares.
export const CUSTOMER_DISPLAY_CONFIG = {
  pharmacyNameEn: 'Al-Shifa Pharmacy',
  pharmacyNameAr: 'صيدلية الشفاء',
  // How long the payment-success screen stays up before returning to welcome.
  successDurationMs: 10_000,
  // Approved thank-you artwork (Al-Shifa Pharmacy banner) served from public/.
  thankYouImagePath: '/customer-display-thankyou.png',
  // Design reference size; the layout itself is fluid (100dvh, clamp type) for any panel.
  referenceWidth: 1920,
  referenceHeight: 1080,
} as const;
