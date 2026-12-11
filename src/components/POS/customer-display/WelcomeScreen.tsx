import { Box, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import DisplayLogo from './DisplayLogo';

// State 1 - WELCOME: pharmacy branding + bilingual greeting + current date/time.
// Shown whenever no transaction is in progress on the POS.
export default function WelcomeScreen({ nameAr, nameEn, now }: { nameAr: string; nameEn: string; now: Date }) {
  const theme = useTheme();
  const gradient = `linear-gradient(135deg, ${theme.palette.primary.dark} 0%, ${theme.palette.primary.main} 100%)`;
  return (
    <Box
      sx={{
        flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
        gap: 5, p: 6, color: 'common.white', background: gradient, textAlign: 'center', minHeight: 0,
      }}
    >
      <DisplayLogo light nameAr={nameAr} nameEn={nameEn} />
      <Box>
        <Typography sx={{ fontWeight: 800, fontSize: 'clamp(3rem, 7vw, 6rem)', lineHeight: 1.1 }}>Welcome</Typography>
        <Typography dir="rtl" sx={{ fontWeight: 700, fontSize: 'clamp(2.4rem, 5.5vw, 4.5rem)', lineHeight: 1.3 }}>مرحباً بكم</Typography>
      </Box>
      <Typography sx={{ fontSize: 'clamp(1.2rem, 2.4vw, 2rem)', opacity: 0.9 }}>
        {now.toLocaleString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
        {' · '}
        {now.toLocaleString(undefined, { hour: '2-digit', minute: '2-digit' })}
      </Typography>
    </Box>
  );
}
