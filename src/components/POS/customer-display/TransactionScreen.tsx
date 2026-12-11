import { Box, Stack, Typography } from '@mui/material';
import DisplayLogo from './DisplayLogo';
import { formatMoney } from '../../../utils/format';
import type { CustomerDisplayState } from '../../../store/customerDisplayStore';

// State 2 - TRANSACTION: the item being scanned (with its price) while the cart is built,
// then the amount due once payment opens. Amounts only - no customer identity, phone,
// or national ID is ever shown on the customer-facing screen.
export default function TransactionScreen({
  display, nameAr, nameEn,
}: {
  display: CustomerDisplayState;
  nameAr: string;
  nameEn: string;
}) {
  if (display.screen === 'payment') {
    return (
      <>
        <Box sx={{ p: 5, pb: 3 }}>
          <DisplayLogo nameAr={nameAr} nameEn={nameEn} />
        </Box>
        <Box
          sx={{
            flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
            gap: 3, px: 6, minHeight: 0, width: '100%', maxWidth: 1100, mx: 'auto',
          }}
        >
          <Typography color="text.secondary" sx={{ fontWeight: 700, letterSpacing: 2, fontSize: 'clamp(1.1rem, 2.2vw, 1.7rem)' }}>
            TOTAL DUE · المبلغ المطلوب
          </Typography>
          <Typography color="primary.main" sx={{ fontWeight: 800, fontSize: 'clamp(3.2rem, 8vw, 7rem)', lineHeight: 1.05 }}>
            SAR {formatMoney(display.patientDue)}
          </Typography>
          <Stack spacing={1.5} sx={{ width: '100%', maxWidth: 760 }}>
            <AmountRow labelEn="Invoice total" labelAr="إجمالي الفاتورة" value={`SAR ${formatMoney(display.invoiceTotal)}`} />
            {display.wasfatyCovered > 0 && (
              <AmountRow labelEn="Wasfaty coverage" labelAr="تغطية وصفتي" value={`SAR ${formatMoney(display.wasfatyCovered)}`} />
            )}
          </Stack>
        </Box>
      </>
    );
  }

  return (
    <>
      <Box sx={{ p: 5, pb: 3 }}>
        <DisplayLogo nameAr={nameAr} nameEn={nameEn} />
      </Box>
      <Box
        sx={{
          flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
          gap: 2, px: 6, textAlign: 'center', minHeight: 0,
        }}
      >
        <Typography color="text.secondary" sx={{ fontWeight: 700, letterSpacing: 2, fontSize: 'clamp(1rem, 2vw, 1.5rem)' }}>
          ITEM · الصنف
        </Typography>
        <Typography sx={{ fontWeight: 800, fontSize: 'clamp(2.2rem, 4.5vw, 4rem)', lineHeight: 1.15 }}>{display.itemNameEn}</Typography>
        {display.itemNameAr && (
          <Typography dir="rtl" color="text.secondary" sx={{ fontWeight: 600, fontSize: 'clamp(1.6rem, 3vw, 2.6rem)' }}>
            {display.itemNameAr}
          </Typography>
        )}
        <Typography color="text.secondary" sx={{ fontSize: 'clamp(1.2rem, 2.2vw, 1.8rem)' }}>
          {display.qty} × SAR {formatMoney(display.unitPrice ?? 0)}
        </Typography>
        <Typography color="primary.main" sx={{ fontWeight: 800, fontSize: 'clamp(2.6rem, 5vw, 4.5rem)' }}>
          SAR {formatMoney(display.lineTotal ?? 0)}
        </Typography>
      </Box>
      <Box
        sx={{
          bgcolor: 'primary.main', color: 'common.white', px: 6, py: 3,
          display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 3,
        }}
      >
        <Typography sx={{ fontWeight: 700, fontSize: 'clamp(1.2rem, 2.4vw, 2rem)' }}>
          {display.linesCount} ITEM{display.linesCount === 1 ? '' : 'S'} · الإجمالي
        </Typography>
        <Typography sx={{ fontWeight: 800, fontSize: 'clamp(2rem, 4vw, 3.2rem)', whiteSpace: 'nowrap' }}>
          SAR {formatMoney(display.invoiceTotal)}
        </Typography>
      </Box>
    </>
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
