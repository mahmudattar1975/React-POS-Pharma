import { useState } from 'react';
import { Box, Fade, Stack, Typography, Zoom } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import DisplayLogo from './DisplayLogo';
import { CUSTOMER_DISPLAY_CONFIG } from './customerDisplayConfig';
import { formatMoney } from '../../../utils/format';
import type { CustomerDisplayState } from '../../../store/customerDisplayStore';

// State 3 - PAYMENT SUCCESS: shown ONLY after the invoice is saved and payment settled
// (POSPage calls showThankYou at that single point). The approved Al-Shifa thank-you
// artwork is the hero; invoice total / paid / change and the contact QR sit below it.
// If the artwork is unavailable the same bilingual message renders as live text.
export default function PaymentSuccessScreen({
  display, nameAr, nameEn, qrDataUrl,
}: {
  display: CustomerDisplayState;
  nameAr: string;
  nameEn: string;
  qrDataUrl: string;
}) {
  const theme = useTheme();
  const [imageOk, setImageOk] = useState(true);
  const gradient = `linear-gradient(135deg, ${theme.palette.primary.dark} 0%, ${theme.palette.primary.main} 100%)`;

  const summary = (
    <Box
      sx={{
        bgcolor: 'background.paper', color: 'text.primary', borderRadius: 3, p: 3.5,
        minWidth: 320, flex: '0 1 440px', boxShadow: 3,
      }}
    >
      <Stack spacing={1.5}>
        {display.invoiceNo && <AmountRow labelEn="Invoice" labelAr="فاتورة" value={display.invoiceNo} />}
        <AmountRow labelEn="Invoice total" labelAr="إجمالي الفاتورة" value={`SAR ${formatMoney(display.invoiceTotal)}`} />
        {display.wasfatyCovered > 0 && (
          <AmountRow labelEn="Wasfaty coverage" labelAr="تغطية وصفتي" value={`SAR ${formatMoney(display.wasfatyCovered)}`} />
        )}
        <AmountRow labelEn="Paid" labelAr="المدفوع" value={`SAR ${formatMoney(display.paidAmount ?? 0)}`} bold />
        {(display.changeDue ?? 0) > 0 && (
          <AmountRow labelEn="Change due" labelAr="الباقي" value={`SAR ${formatMoney(display.changeDue ?? 0)}`} bold />
        )}
      </Stack>
      {qrDataUrl && (
        <Box sx={{ textAlign: 'center', mt: 3 }}>
          <Box component="img" src={qrDataUrl} alt="Pharmacy contact QR code" sx={{ width: 150, height: 150 }} />
          <Typography color="text.secondary" sx={{ fontWeight: 600, mt: 1 }}>
            امسح للتواصل · Scan to contact us
          </Typography>
        </Box>
      )}
    </Box>
  );

  if (imageOk) {
    // Full artwork visible (contain, never cropped) beside the live summary card;
    // stacks vertically on narrower displays.
    return (
      <Box sx={{ flex: 1, display: 'flex', flexDirection: 'row', flexWrap: 'wrap', minHeight: 0, bgcolor: '#f4f8fc', overflow: 'auto' }}>
        <Zoom in timeout={550}>
          <Box sx={{ flex: '1 1 720px', minHeight: 320, display: 'flex', alignItems: 'center', justifyContent: 'center', p: 2 }}>
            <Box
              component="img"
              src={CUSTOMER_DISPLAY_CONFIG.thankYouImagePath}
              alt="Al-Shifa Pharmacy - شكراً لزيارتكم - Thank you for visiting us"
              onError={() => setImageOk(false)}
              sx={{ width: '100%', height: 'auto', maxHeight: '100%', objectFit: 'contain', display: 'block' }}
            />
          </Box>
        </Zoom>
        <Fade in timeout={800}>
          <Box sx={{ flex: '0 1 460px', display: 'flex', alignItems: 'center', justifyContent: 'center', p: 4 }}>
            {summary}
          </Box>
        </Fade>
      </Box>
    );
  }

  return (
    <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', p: 5, color: 'common.white', background: gradient, overflow: 'auto' }}>
      <DisplayLogo light nameAr={nameAr} nameEn={nameEn} />
      <Box sx={{ flex: 1, display: 'flex', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 5, py: 4 }}>
        <Box sx={{ textAlign: 'center', minWidth: 320, flex: '1 1 420px' }}>
          <Box dir="rtl">
            <Typography sx={{ fontWeight: 800, fontSize: 'clamp(2.2rem, 4vw, 3.4rem)', lineHeight: 1.3 }}>شكراً لزيارتكم ❤️</Typography>
            <Typography sx={{ fontWeight: 700, fontSize: 'clamp(1.6rem, 3vw, 2.4rem)', lineHeight: 1.4 }}>تم إتمام عملية الشراء بنجاح</Typography>
            <Typography sx={{ fontSize: 'clamp(1.15rem, 2vw, 1.6rem)', opacity: 0.92, mt: 1 }}>
              نسعد دائماً بخدمتكم ونتمنى لكم دوام الصحة والعافية
            </Typography>
            <Typography sx={{ fontWeight: 700, fontSize: 'clamp(1.3rem, 2.4vw, 2rem)', mt: 2 }}>صحتكم تهمنا</Typography>
            <Typography sx={{ fontSize: 'clamp(1.15rem, 2vw, 1.6rem)', opacity: 0.92 }}>نتطلع إلى زيارتكم القادمة</Typography>
          </Box>
          <Box sx={{ mt: 4 }}>
            <Typography sx={{ fontWeight: 800, fontSize: 'clamp(2rem, 3.6vw, 3rem)' }}>Thank You for Visiting Us!</Typography>
            <Typography sx={{ fontWeight: 600, fontSize: 'clamp(1.3rem, 2.4vw, 2rem)' }}>Your Purchase Is Complete</Typography>
            <Typography sx={{ fontSize: 'clamp(1.05rem, 1.8vw, 1.4rem)', opacity: 0.92, mt: 1 }}>
              We appreciate your trust and wish you good health and happiness.
            </Typography>
            <Typography sx={{ fontWeight: 700, fontSize: 'clamp(1.15rem, 2vw, 1.7rem)', mt: 2 }}>Your Health Matters to Us</Typography>
            <Typography sx={{ fontSize: 'clamp(1.05rem, 1.8vw, 1.4rem)', opacity: 0.92 }}>
              We look forward to seeing you again!
            </Typography>
          </Box>
        </Box>
        {summary}
      </Box>
    </Box>
  );
}

function AmountRow({ labelEn, labelAr, value, bold = false }: { labelEn: string; labelAr: string; value: string; bold?: boolean }) {
  return (
    <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline', gap: 3 }}>
      <Typography sx={{ fontWeight: bold ? 800 : 600, fontSize: 'clamp(1.1rem, 2vw, 1.6rem)' }}>
        {labelEn} <Typography component="span" sx={{ opacity: 0.75, fontSize: '0.85em' }}>· {labelAr}</Typography>
      </Typography>
      <Typography sx={{ fontWeight: bold ? 800 : 600, fontSize: 'clamp(1.1rem, 2vw, 1.6rem)', whiteSpace: 'nowrap' }}>{value}</Typography>
    </Stack>
  );
}
