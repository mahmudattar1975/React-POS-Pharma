import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Box, Button, Checkbox, Divider, FormControlLabel, Paper, Stack, Switch,
  TextField, Typography,
} from '@mui/material';
import { T, useT } from '../../i18n';
import { getBranches } from '../../api/branchApi';
import {
  dispatchNotificationsNow, getNotifySettings, testNotifyChannel, updateNotifySettings,
} from '../../api/replenishmentApi';
import type {
  BranchRecipients, NotifyChannel, NotifyEventType, NotifySettingsUpdate, NotifySettingsView,
} from '../../types/replenishment';
import type { Branch } from '../../types/branch';

const EVENT_TYPES: NotifyEventType[] = ['sla_breach', 'po_overdue', 'request_decided', 'low_cover'];
const CHANNELS: NotifyChannel[] = ['whatsapp', 'email', 'webhook'];

function splitList(text: string): string[] {
  return text.split(/[\n,]+/).map((v) => v.trim()).filter(Boolean);
}

// Settings > Replenishment Notifications (Phase 5): WhatsApp / email / webhook delivery for the
// replenishment alerts the server already derives. Credentials are write-only here (the server
// returns hasToken-style booleans) and live in the tenant's encrypted settings file server-side;
// a blank secret box on save keeps the stored credential.
export default function NotifySettingsPanel() {
  const tr = useT();
  const [view, setView] = useState<NotifySettingsView | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [forbidden, setForbidden] = useState(false);

  // Editable mirrors of the loaded view (secrets start blank = keep stored value).
  const [waEnabled, setWaEnabled] = useState(false);
  const [waToken, setWaToken] = useState('');
  const [waPhoneId, setWaPhoneId] = useState('');
  const [waVersion, setWaVersion] = useState('21.0');
  const [waTemplate, setWaTemplate] = useState('');
  const [waLanguage, setWaLanguage] = useState('ar');
  const [emEnabled, setEmEnabled] = useState(false);
  const [emHost, setEmHost] = useState('');
  const [emPort, setEmPort] = useState('587');
  const [emSecure, setEmSecure] = useState(false);
  const [emUser, setEmUser] = useState('');
  const [emPass, setEmPass] = useState('');
  const [emFrom, setEmFrom] = useState('');
  const [whEnabled, setWhEnabled] = useState(false);
  const [whUrl, setWhUrl] = useState('');
  const [whSecret, setWhSecret] = useState('');
  const [events, setEvents] = useState<NotifySettingsView['events'] | null>(null);
  const [hqPhones, setHqPhones] = useState('');
  const [hqEmails, setHqEmails] = useState('');
  const [branchText, setBranchText] = useState<Record<string, { phones: string; emails: string }>>({});

  const applyView = useCallback((next: NotifySettingsView) => {
    setView(next);
    setWaEnabled(next.whatsapp.enabled);
    setWaToken('');
    setWaPhoneId(next.whatsapp.phoneNumberId);
    setWaVersion(next.whatsapp.apiVersion);
    setWaTemplate(next.whatsapp.templateName);
    setWaLanguage(next.whatsapp.templateLanguage);
    setEmEnabled(next.email.enabled);
    setEmHost(next.email.host);
    setEmPort(String(next.email.port));
    setEmSecure(next.email.secure);
    setEmUser(next.email.username);
    setEmPass('');
    setEmFrom(next.email.from);
    setWhEnabled(next.webhook.enabled);
    setWhUrl(next.webhook.url);
    setWhSecret('');
    setEvents(next.events);
    setHqPhones(next.hqRecipients.whatsapp.join('\n'));
    setHqEmails(next.hqRecipients.emails.join('\n'));
    const branchInitial: Record<string, { phones: string; emails: string }> = {};
    for (const entry of next.branchRecipients) {
      branchInitial[entry.branchId] = {
        phones: entry.whatsapp.join('\n'),
        emails: entry.emails.join('\n'),
      };
    }
    setBranchText(branchInitial);
  }, []);

  const load = useCallback(async () => {
    try {
      applyView(await getNotifySettings());
      setForbidden(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (/administrator|403/i.test(message)) setForbidden(true);
      else setError(message);
    }
  }, [applyView]);

  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- load() flips the loading flag, then awaits the server.
    void load();
    getBranches()
      .then((r) => setBranches(r.branches))
      .catch(() => undefined);
  }, [load]);

  const payload = useCallback((): NotifySettingsUpdate => {
    const branchRecipients: BranchRecipients[] = branches.map((branch) => ({
      branchId: branch.id,
      whatsapp: splitList(branchText[branch.id]?.phones ?? ''),
      emails: splitList(branchText[branch.id]?.emails ?? ''),
    }));
    return {
      whatsapp: {
        enabled: waEnabled,
        accessToken: waToken.trim() || undefined,
        phoneNumberId: waPhoneId.trim(),
        apiVersion: waVersion.trim(),
        templateName: waTemplate.trim(),
        templateLanguage: waLanguage.trim() || 'ar',
      },
      email: {
        enabled: emEnabled,
        host: emHost.trim(),
        port: Number(emPort) || 587,
        secure: emSecure,
        username: emUser.trim(),
        password: emPass || undefined,
        from: emFrom.trim(),
      },
      webhook: {
        enabled: whEnabled,
        url: whUrl.trim(),
        secret: whSecret || undefined,
      },
      events: events!,
      hqRecipients: { whatsapp: splitList(hqPhones), emails: splitList(hqEmails) },
      branchRecipients: branchRecipients.filter((b) => b.whatsapp.length > 0 || b.emails.length > 0),
    };
  }, [
    waEnabled, waToken, waPhoneId, waVersion, waTemplate, waLanguage,
    emEnabled, emHost, emPort, emSecure, emUser, emPass, emFrom,
    whEnabled, whUrl, whSecret, events, hqPhones, hqEmails, branchText, branches,
  ]);

  const save = useCallback(async () => {
    if (!events) return;
    setBusy(true);
    setError(null);
    try {
      applyView(await updateNotifySettings(payload()));
      setNotice(tr('Notification settings saved'));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }, [applyView, events, payload, tr]);

  const test = useCallback(
    async (channel: NotifyChannel) => {
      setBusy(true);
      setError(null);
      setNotice(null);
      try {
        await save();
        await testNotifyChannel(channel);
        setNotice(`${tr('Test notification sent')} (${channel})`);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(false);
      }
    },
    [save, tr],
  );

  const dispatchNow = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const summary = await dispatchNotificationsNow();
      setNotice(
        `${tr('Dispatch done')}: ${summary.sent} ${tr('sent')} · ${summary.skipped} ${tr('skipped')} · ${summary.failed} ${tr('failed')}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }, [tr]);

  if (forbidden) {
    return (
      <Alert severity="info">
        <T>Notification settings are restricted to administrators.</T>
      </Alert>
    );
  }
  if (!view || !events) {
    return (
      <Alert severity="info">
        <T>Loading notification settings…</T>
        {error ? ` ${error}` : ''}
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

      <Stack spacing={2}>
        <Box>
          <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
            <FormControlLabel
              control={<Switch checked={waEnabled} onChange={(e) => setWaEnabled(e.target.checked)} />}
              label={<T>WhatsApp (Cloud API)</T>}
            />
            <Button size="small" variant="outlined" color="info" disabled={busy} onClick={() => void test('whatsapp')}>
              <T>Send test</T>
            </Button>
          </Stack>
          <Typography variant="caption" color="text.secondary">
            {view.whatsapp.hasAccessToken
              ? tr('Access token is stored.')
              : tr('No access token stored yet.')}{' '}
            <T>Proactive messages outside the 24h window need an approved template name below.</T>
          </Typography>
          <Stack spacing={1.5} sx={{ mt: 1 }}>
            <TextField
              label={tr('Access token')}
              type="password"
              value={waToken}
              placeholder={view.whatsapp.hasAccessToken ? '••••••••' : ''}
              onChange={(e) => setWaToken(e.target.value)}
            />
            <TextField label={tr('Phone number ID')} value={waPhoneId} onChange={(e) => setWaPhoneId(e.target.value)} />
            <Stack direction="row" spacing={1.5}>
              <TextField label={tr('API version')} value={waVersion} onChange={(e) => setWaVersion(e.target.value)} sx={{ width: 160 }} />
              <TextField label={tr('Template name (optional)')} value={waTemplate} onChange={(e) => setWaTemplate(e.target.value)} sx={{ flex: 1 }} />
              <TextField label={tr('Template language')} value={waLanguage} onChange={(e) => setWaLanguage(e.target.value)} sx={{ width: 150 }} />
            </Stack>
          </Stack>
        </Box>

        <Divider />

        <Box>
          <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
            <FormControlLabel
              control={<Switch checked={emEnabled} onChange={(e) => setEmEnabled(e.target.checked)} />}
              label={<T>Email (SMTP)</T>}
            />
            <Button size="small" variant="outlined" color="info" disabled={busy} onClick={() => void test('email')}>
              <T>Send test</T>
            </Button>
          </Stack>
          <Stack spacing={1.5} sx={{ mt: 1 }}>
            <Stack direction="row" spacing={1.5}>
              <TextField label={tr('SMTP host')} value={emHost} onChange={(e) => setEmHost(e.target.value)} sx={{ flex: 2 }} />
              <TextField label={tr('Port')} value={emPort} onChange={(e) => setEmPort(e.target.value)} sx={{ width: 110 }} />
              <FormControlLabel
                control={<Checkbox checked={emSecure} onChange={(e) => setEmSecure(e.target.checked)} />}
                label={tr('Secure (TLS)')}
              />
            </Stack>
            <Stack direction="row" spacing={1.5}>
              <TextField label={tr('Username')} value={emUser} onChange={(e) => setEmUser(e.target.value)} sx={{ flex: 1 }} />
              <TextField
                label={tr('Password')}
                type="password"
                value={emPass}
                placeholder={view.email.hasPassword ? '••••••••' : ''}
                onChange={(e) => setEmPass(e.target.value)}
                sx={{ flex: 1 }}
              />
              <TextField label={tr('From address')} value={emFrom} onChange={(e) => setEmFrom(e.target.value)} sx={{ flex: 1 }} />
            </Stack>
          </Stack>
        </Box>

        <Divider />

        <Box>
          <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
            <FormControlLabel
              control={<Switch checked={whEnabled} onChange={(e) => setWhEnabled(e.target.checked)} />}
              label={<T>Webhook</T>}
            />
            <Button size="small" variant="outlined" color="info" disabled={busy} onClick={() => void test('webhook')}>
              <T>Send test</T>
            </Button>
          </Stack>
          <Stack direction="row" spacing={1.5} sx={{ mt: 1 }}>
            <TextField label={tr('Webhook URL')} value={whUrl} onChange={(e) => setWhUrl(e.target.value)} sx={{ flex: 2 }} />
            <TextField
              label={tr('Shared secret (optional)')}
              type="password"
              value={whSecret}
              placeholder={view.webhook.hasSecret ? '••••••••' : ''}
              onChange={(e) => setWhSecret(e.target.value)}
              sx={{ flex: 1 }}
            />
          </Stack>
        </Box>

        <Divider />

        <Box>
          <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>
            <T>Events per channel</T>
          </Typography>
          <Stack spacing={0.5}>
            {EVENT_TYPES.map((type) => (
              <Stack key={type} direction="row" spacing={2} sx={{ alignItems: 'center' }}>
                <Typography sx={{ width: 170 }}>{type}</Typography>
                {CHANNELS.map((channel) => (
                  <FormControlLabel
                    key={channel}
                    control={
                      <Checkbox
                        checked={events[type][channel]}
                        onChange={(e) =>
                          setEvents((prev) =>
                            prev ? { ...prev, [type]: { ...prev[type], [channel]: e.target.checked } } : prev,
                          )
                        }
                      />
                    }
                    label={channel}
                  />
                ))}
              </Stack>
            ))}
          </Stack>
        </Box>

        <Divider />

        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
          <TextField
            multiline
            minRows={2}
            label={tr('HQ WhatsApp numbers (one per line)')}
            value={hqPhones}
            onChange={(e) => setHqPhones(e.target.value)}
            sx={{ flex: 1 }}
          />
          <TextField
            multiline
            minRows={2}
            label={tr('HQ emails (one per line)')}
            value={hqEmails}
            onChange={(e) => setHqEmails(e.target.value)}
            sx={{ flex: 1 }}
          />
        </Stack>

        <Box>
          <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>
            <T>Branch recipients</T>
          </Typography>
          <Stack spacing={1.5}>
            {branches.map((branch) => (
              <Stack key={branch.id} direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
                <Typography sx={{ width: 170, pt: 1 }}>
                  {branch.code} — {branch.nameEn}
                </Typography>
                <TextField
                  multiline
                  minRows={1}
                  label={tr('WhatsApp numbers')}
                  value={branchText[branch.id]?.phones ?? ''}
                  onChange={(e) =>
                    setBranchText((prev) => ({
                      ...prev,
                      [branch.id]: { phones: e.target.value, emails: prev[branch.id]?.emails ?? '' },
                    }))
                  }
                  sx={{ flex: 1 }}
                />
                <TextField
                  multiline
                  minRows={1}
                  label={tr('Emails')}
                  value={branchText[branch.id]?.emails ?? ''}
                  onChange={(e) =>
                    setBranchText((prev) => ({
                      ...prev,
                      [branch.id]: { phones: prev[branch.id]?.phones ?? '', emails: e.target.value },
                    }))
                  }
                  sx={{ flex: 1 }}
                />
              </Stack>
            ))}
          </Stack>
        </Box>

        <Stack direction="row" spacing={1.5}>
          <Button variant="contained" disabled={busy} onClick={() => void save()}>
            <T>Save notification settings</T>
          </Button>
          <Button variant="outlined" disabled={busy} onClick={() => void dispatchNow()}>
            <T>Dispatch now</T>
          </Button>
        </Stack>
        <Typography variant="caption" color="text.secondary">
          <T>Automatic dispatch runs periodically on the server. Each alert is sent once per recipient; low-cover reminders repeat daily.</T>
        </Typography>
      </Stack>
    </Paper>
  );
}
