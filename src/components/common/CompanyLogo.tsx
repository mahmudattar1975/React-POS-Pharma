// Rateel Al Dawa company logo, used on the login screen, the app header, the dashboard and the
// printed documents (A4 tax invoice + 80mm receipt). The artwork is the official file at
// public/images/rateel-logo.jpeg (copied byte-for-byte from server/Logo/Rateel logo.jpeg) -
// always that original file, never recreated or recoloured; sizing only changes its box, and
// object-fit: contain preserves its proportions at every size. If the file is ever missing, a
// typographic wordmark in the brand colours stands in so no surface shows a broken image.
import { useState } from 'react';
import { Box, Typography, type SxProps, type Theme } from '@mui/material';

export const COMPANY_LOGO_SRC = '/images/rateel-logo.jpeg';
export const COMPANY_NAME_EN = 'RATEEL ALDAWA FOR TRADING CO.';
export const COMPANY_NAME_AR = 'شركة رتيل الدواء للتجارة';
export const BRAND_BLUE = '#07518A';
export const BRAND_GREEN = '#83C341';

export type CompanyLogoSize = 'small' | 'medium' | 'large';

const HEIGHTS: Record<CompanyLogoSize, { xs: number; sm: number }> = {
  small: { xs: 30, sm: 36 },
  medium: { xs: 52, sm: 68 },
  large: { xs: 96, sm: 128 },
};

const WORDMARK_SCALE: Record<CompanyLogoSize, { ar: number; en: number; sub: number }> = {
  small: { ar: 11, en: 12, sub: 8.5 },
  medium: { ar: 15, en: 16, sub: 11 },
  large: { ar: 21, en: 23, sub: 16 },
};

interface CompanyLogoProps {
  size?: CompanyLogoSize;
  // White backing card for dark/photo backgrounds (the artwork's own ground is white).
  framed?: boolean;
  sx?: SxProps<Theme>;
}

export default function CompanyLogo({ size = 'medium', framed = false, sx }: CompanyLogoProps) {
  const [failed, setFailed] = useState(false);
  const frameSx: SxProps<Theme> = framed
    ? { bgcolor: '#ffffff', borderRadius: 1.5, p: 0.75, boxShadow: '0 4px 14px rgba(7, 81, 138, 0.18)' }
    : {};
  const scale = WORDMARK_SCALE[size];

  if (failed) {
    return (
      <Box
        role="img"
        aria-label={`${COMPANY_NAME_EN} — ${COMPANY_NAME_AR}`}
        sx={{
          display: 'inline-flex', flexDirection: 'column', alignItems: 'center',
          ...frameSx, px: framed ? 0 : 0.25, py: framed ? 0 : 0.25, maxWidth: 1, ...sx,
        }}
      >
        <Typography dir="rtl" sx={{ fontSize: scale.ar, fontWeight: 800, lineHeight: 1.25, color: BRAND_BLUE, textAlign: 'center', whiteSpace: 'nowrap' }}>
          {COMPANY_NAME_AR}
        </Typography>
        <Typography sx={{ fontSize: scale.en, fontWeight: 800, letterSpacing: '0.04em', lineHeight: 1.2, color: BRAND_BLUE, textAlign: 'center', whiteSpace: 'nowrap' }}>
          RATEEL ALDAWA
        </Typography>
        <Typography sx={{ fontSize: scale.sub, fontWeight: 700, letterSpacing: '0.22em', lineHeight: 1.2, color: BRAND_BLUE, textAlign: 'center', whiteSpace: 'nowrap' }}>
          FOR TRADING CO.
        </Typography>
        <Box sx={{ height: 3, width: '52%', bgcolor: BRAND_GREEN, borderRadius: 99, mt: 0.5 }} aria-hidden="true" />
      </Box>
    );
  }

  return (
    <Box
      component="img"
      src={COMPANY_LOGO_SRC}
      alt={`${COMPANY_NAME_EN} — ${COMPANY_NAME_AR}`}
      onError={() => setFailed(true)}
      sx={{
        height: HEIGHTS[size],
        width: 'auto',
        maxWidth: 1,
        objectFit: 'contain',
        display: 'block',
        ...frameSx,
        ...sx,
      }}
    />
  );
}
