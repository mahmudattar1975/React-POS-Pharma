import type { ReactNode } from 'react';
import { Box, Typography, alpha, useTheme } from '@mui/material';
import { lightenTowardWhite } from './tabStyles';

// Standard page header for ERP screens: a tinted icon tile, title + subtitle, and trailing
// actions. Pages keep owning their buttons/dialogs - this component only standardises the
// layout and colours. The icon colour is authored for the light palette; in dark mode it is
// lightened (same rule as the hub tabs) so the tile stays visible on the dark background.
export default function PageHeader({
  icon,
  iconColor,
  title,
  subtitle,
  children,
}: {
  icon: ReactNode;
  iconColor: string;
  title: ReactNode;
  subtitle?: ReactNode;
  children?: ReactNode;
}) {
  const theme = useTheme();
  const resolved = theme.palette.mode === 'dark' ? lightenTowardWhite(iconColor, 0.45) : iconColor;
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, mb: 0.5, flexWrap: 'wrap' }}>
      <Box
        sx={{
          display: 'grid', placeItems: 'center', width: 36, height: 36, borderRadius: 1.5,
          color: resolved, bgcolor: alpha(resolved, 0.08), flex: '0 0 auto',
        }}
      >
        {icon}
      </Box>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="h5" sx={{ fontWeight: 700, lineHeight: 1.2 }}>
          {title}
        </Typography>
        {subtitle != null && (
          <Typography variant="caption" color="text.secondary">
            {subtitle}
          </Typography>
        )}
      </Box>
      {children != null && (
        <>
          <Box sx={{ flex: 1 }} />
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>{children}</Box>
        </>
      )}
    </Box>
  );
}
