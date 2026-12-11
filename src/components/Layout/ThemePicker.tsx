import { useState } from 'react';
import { Box, Divider, IconButton, Menu, MenuItem, Tooltip, Typography, useTheme } from '@mui/material';
import PaletteOutlinedIcon from '@mui/icons-material/PaletteOutlined';
import DarkModeOutlinedIcon from '@mui/icons-material/DarkModeOutlined';
import LightModeOutlinedIcon from '@mui/icons-material/LightModeOutlined';
import BrightnessAutoOutlinedIcon from '@mui/icons-material/BrightnessAutoOutlined';
import CheckIcon from '@mui/icons-material/Check';
import { useT, useI18n } from '../../i18n';
import { useThemeStore } from '../../store/themeStore';
import { ACCENTS, ACCENT_IDS, resolveAccent } from '../../theme';
import { lightenTowardWhite } from '../common/tabStyles';

// Sidebar appearance picker: light/dark mode plus the accent themes. Kept in its own
// lazy chunk (AppLayout imports it lazily like the drawer dialogs) so the menu code and
// accent palette stay out of the eager header bundle. The button icon is tinted with the
// active accent so the current theme reads at a glance.
export default function ThemePicker() {
  const tr = useT();
  const { t } = useI18n();
  const muiTheme = useTheme();
  const themeMode = useThemeStore((s) => s.mode);
  const setThemeMode = useThemeStore((s) => s.setMode);
  const accent = useThemeStore((s) => s.accent);
  const setAccent = useThemeStore((s) => s.setAccent);
  const customColor = useThemeStore((s) => s.customColor);
  const setCustomColor = useThemeStore((s) => s.setCustomColor);
  const [anchor, setAnchor] = useState<null | HTMLElement>(null);
  const activeDef = resolveAccent(accent, customColor);
  const swatch = activeDef.swatch;
  const customDef = resolveAccent('custom', customColor);
  const iconColor = muiTheme.palette.mode === 'dark' ? lightenTowardWhite(swatch, 0.45) : swatch;

  const choose = (apply: () => void) => () => {
    apply();
    setAnchor(null);
  };

  return (
    <>
      <Tooltip title={tr('Theme')}>
        <IconButton
          size="small"
          onClick={(e) => setAnchor(e.currentTarget)}
          aria-label={t('Theme')}
          aria-haspopup="menu"
          aria-expanded={anchor !== null}
          sx={{ flex: 'none', color: iconColor }}
        >
          <PaletteOutlinedIcon fontSize="small" />
        </IconButton>
      </Tooltip>
      <Menu
        anchorEl={anchor}
        open={anchor !== null}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      >
        <MenuItem
          selected={themeMode === 'light'}
          onClick={choose(() => setThemeMode('light'))}
          sx={{ minWidth: 210, gap: 1.25 }}
        >
          <LightModeOutlinedIcon fontSize="small" />
          <Typography variant="body2">{t('Light mode')}</Typography>
          {themeMode === 'light' && <CheckIcon fontSize="small" sx={{ marginInlineStart: 'auto' }} />}
        </MenuItem>
        <MenuItem
          selected={themeMode === 'dark'}
          onClick={choose(() => setThemeMode('dark'))}
          sx={{ minWidth: 210, gap: 1.25 }}
        >
          <DarkModeOutlinedIcon fontSize="small" />
          <Typography variant="body2">{t('Dark mode')}</Typography>
          {themeMode === 'dark' && <CheckIcon fontSize="small" sx={{ marginInlineStart: 'auto' }} />}
        </MenuItem>
        <MenuItem
          selected={themeMode === 'auto'}
          onClick={choose(() => setThemeMode('auto'))}
          sx={{ minWidth: 210, gap: 1.25 }}
        >
          <BrightnessAutoOutlinedIcon fontSize="small" />
          <Typography variant="body2">{t('Auto')}</Typography>
          {themeMode === 'auto' && <CheckIcon fontSize="small" sx={{ marginInlineStart: 'auto' }} />}
        </MenuItem>
        <Divider />
        {ACCENT_IDS.map((id) => (
          <MenuItem
            key={id}
            selected={accent === id}
            onClick={choose(() => setAccent(id))}
            sx={{ minWidth: 210, gap: 1.25 }}
          >
            <Box sx={{ width: 14, height: 14, borderRadius: '50%', bgcolor: ACCENTS[id].swatch, flex: 'none' }} />
            <Typography variant="body2">{t(ACCENTS[id].label)}</Typography>
            {accent === id && <CheckIcon fontSize="small" sx={{ marginInlineStart: 'auto' }} />}
          </MenuItem>
        ))}
        <MenuItem
          selected={accent === 'custom'}
          onClick={choose(() => setAccent('custom'))}
          sx={{ minWidth: 210, gap: 1.25 }}
        >
          <Box sx={{ position: 'relative', width: 14, height: 14, borderRadius: '50%', bgcolor: customDef.swatch, flex: 'none' }}>
            <input
              type="color"
              aria-label={t('Custom colour')}
              value={customColor}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => {
                setCustomColor(e.target.value);
                setAccent('custom');
              }}
              style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer', border: 'none', padding: 0 }}
            />
          </Box>
          <Typography variant="body2">{t('Custom colour')}</Typography>
          {accent === 'custom' && <CheckIcon fontSize="small" sx={{ marginInlineStart: 'auto' }} />}
        </MenuItem>
      </Menu>
    </>
  );
}
