// Full-screen customer-facing display (/customer-display) for the second monitor.
// Container only: state sync with the POS window, the welcome clock, the contact QR,
// the 10-second success->welcome timer, and screen switching. The screens themselves
// live in ./customer-display (WelcomeScreen / TransactionScreen / PaymentSuccessScreen).
import { useEffect, useState } from 'react';
import { Box, Fade } from '@mui/material';
import QRCode from 'qrcode';
import { useCustomerDisplayStore } from '../../store/customerDisplayStore';
import { useSettingsStore } from '../../store/settingsStore';
import { CUSTOMER_DISPLAY_CONFIG } from './customer-display/customerDisplayConfig';
import WelcomeScreen from './customer-display/WelcomeScreen';
import TransactionScreen from './customer-display/TransactionScreen';
import PaymentSuccessScreen from './customer-display/PaymentSuccessScreen';

export default function CustomerDisplayPage() {
  const display = useCustomerDisplayStore();
  const settings = useSettingsStore((s) => s.settings);
  const [now, setNow] = useState(() => new Date());
  const [qrDataUrl, setQrDataUrl] = useState('');

  const nameAr = settings.storeNameAr || CUSTOMER_DISPLAY_CONFIG.pharmacyNameAr;
  const nameEn = settings.storeNameEn || CUSTOMER_DISPLAY_CONFIG.pharmacyNameEn;

  // Keep this window in sync with the POS window (same browser profile, second monitor):
  // the POS writes the shared store; this window rehydrates on the storage event.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'pharmacy-customer-display') void useCustomerDisplayStore.persist.rehydrate();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 20_000);
    return () => clearInterval(t);
  }, []);

  // Auto-return to welcome after the success duration. Any new POS state (scan, payment,
  // new sale) changes `screen`/`paidAt`, which cleans this timer up - so a new transaction
  // always cancels a pending return.
  const { screen, paidAt, showWelcome } = display;
  useEffect(() => {
    if (screen !== 'thankyou' || !paidAt) return;
    const remaining = Math.max(0, CUSTOMER_DISPLAY_CONFIG.successDurationMs - (Date.now() - paidAt));
    const t = setTimeout(() => showWelcome(nameEn, nameAr), remaining);
    return () => clearTimeout(t);
  }, [screen, paidAt, showWelcome, nameEn, nameAr]);

  // QR encodes the pharmacy contact card (name/address/phone from Settings).
  useEffect(() => {
    const text = [nameEn, nameAr, settings.address, settings.storePhone ?? ''].filter(Boolean).join('\n');
    QRCode.toDataURL(text, { margin: 1, width: 220 }).then(setQrDataUrl).catch(() => setQrDataUrl(''));
  }, [nameEn, nameAr, settings.address, settings.storePhone]);

  const screenKey = display.screen === 'item' ? `item-${display.updatedAt}` : display.screen;

  return (
    <Box
      sx={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column', bgcolor: 'background.default' }}
      onDoubleClick={() => {
        if (document.fullscreenElement) void document.exitFullscreen();
        else void document.documentElement.requestFullscreen().catch(() => undefined);
      }}
    >
      <Fade key={screenKey} in timeout={450}>
        <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          {display.screen === 'welcome' && <WelcomeScreen nameAr={nameAr} nameEn={nameEn} now={now} />}
          {(display.screen === 'item' || display.screen === 'payment') && (
            <TransactionScreen display={display} nameAr={nameAr} nameEn={nameEn} />
          )}
          {display.screen === 'thankyou' && (
            <PaymentSuccessScreen display={display} nameAr={nameAr} nameEn={nameEn} qrDataUrl={qrDataUrl} />
          )}
        </Box>
      </Fade>
    </Box>
  );
}
