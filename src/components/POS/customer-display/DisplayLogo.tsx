import { Box, Stack, Typography } from '@mui/material';
import LocalPharmacyOutlinedIcon from '@mui/icons-material/LocalPharmacyOutlined';

// Pharmacy branding block shared by all customer-display screens. `light` is for use on
// the primary-gradient screens (welcome / success fallback).
export default function DisplayLogo({ nameAr, nameEn, light = false }: { nameAr: string; nameEn: string; light?: boolean }) {
  return (
    <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
      <Box
        sx={{
          width: 72, height: 72, borderRadius: '50%', display: 'grid', placeItems: 'center', flexShrink: 0,
          bgcolor: light ? 'rgba(255,255,255,0.16)' : 'primary.main', color: 'common.white',
        }}
      >
        <LocalPharmacyOutlinedIcon sx={{ fontSize: 42 }} />
      </Box>
      <Box>
        <Typography variant="h4" sx={{ fontWeight: 800, lineHeight: 1.15 }}>{nameAr}</Typography>
        <Typography variant="h6" sx={{ fontWeight: 600, opacity: 0.85 }}>{nameEn}</Typography>
      </Box>
    </Stack>
  );
}
