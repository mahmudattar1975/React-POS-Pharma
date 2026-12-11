import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, LinearProgress, Paper, Stack, Typography } from '@mui/material';
import { T, useT } from '../../i18n';
import {
  deleteLoginHero, getLoginHeroMeta, loginHeroUrl, uploadLoginHero,
} from '../../api/loginHeroApi';

const DEFAULT_HERO_SRC = '/images/login-hero.jpg';
const MAX_EDGE = 1600;

/**
 * Settings > Login Screen Image: replace the login hero photo with the pharmacy's own picture.
 * The file is resized/re-encoded in the browser (max 1600px JPEG) and stored server-side per
 * company; removing it falls back to the bundled default. Administrator-only on the server.
 */
export default function LoginHeroPanel() {
  const tr = useT();
  const [version, setVersion] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const meta = await getLoginHeroMeta();
      setVersion(meta.exists ? meta.version : null);
    } catch {
      setVersion(null);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const previewSrc = version ? loginHeroUrl(version) : DEFAULT_HERO_SRC;

  const onFile = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      setBusy(true);
      setError(null);
      setNotice(null);
      try {
        const bitmap = await createImageBitmap(file);
        const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error(tr('Could not process the image.'));
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close();
        const imageDataUrl = canvas.toDataURL('image/jpeg', 0.85);
        const result = await uploadLoginHero(imageDataUrl);
        setVersion(result.version);
        setNotice(tr('Login image saved'));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (/administrator|403|permission/i.test(message)) setForbidden(true);
        else setError(message);
      } finally {
        setBusy(false);
        if (fileRef.current) fileRef.current.value = '';
      }
    },
    [tr],
  );

  const remove = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      await deleteLoginHero();
      setVersion(null);
      setNotice(tr('Custom login image removed — using the default'));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (/administrator|403|permission/i.test(message)) setForbidden(true);
      else setError(message);
    } finally {
      setBusy(false);
    }
  }, [tr]);

  if (forbidden) {
    return (
      <Alert severity="info">
        <T>Login image settings are restricted to administrators.</T>
      </Alert>
    );
  }

  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      {error && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
      {notice && (
        <Alert severity="success" sx={{ mb: 2 }} onClose={() => setNotice(null)}>
          {notice}
        </Alert>
      )}
      <Stack spacing={1.5}>
        <Box
          component="img"
          src={previewSrc}
          alt=""
          sx={{
            width: '100%',
            height: 180,
            objectFit: 'cover',
            objectPosition: '70% 30%',
            borderRadius: 2,
            border: '1px solid',
            borderColor: 'divider',
          }}
          onError={(e) => {
            const img = e.currentTarget;
            if (img.src !== DEFAULT_HERO_SRC) img.src = DEFAULT_HERO_SRC;
          }}
        />
        <Typography variant="caption" color="text.secondary">
          {version ? <T>A custom image is active.</T> : <T>Using the bundled default image.</T>}{' '}
          <T>Images are resized to at most 1600px and stored on the server for this company.</T>
        </Typography>
        {busy && <LinearProgress />}
        <Stack direction="row" spacing={1.5}>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
          <Button variant="contained" disabled={busy} onClick={() => fileRef.current?.click()}>
            <T>Upload image</T>
          </Button>
          {version !== null && (
            <Button variant="outlined" color="error" disabled={busy} onClick={() => void remove()}>
              <T>Remove custom image</T>
            </Button>
          )}
        </Stack>
      </Stack>
    </Paper>
  );
}
