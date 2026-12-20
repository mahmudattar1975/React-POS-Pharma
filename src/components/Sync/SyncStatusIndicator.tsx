import { useEffect, useState } from 'react';
import { Chip, Tooltip } from '@mui/material';
import SyncIcon from '@mui/icons-material/Sync';
import SyncProblemIcon from '@mui/icons-material/SyncProblem';
import CloudOffIcon from '@mui/icons-material/CloudOff';
import { getSyncStatus, type SyncStatus } from '../../api/syncApi';
import { usePendingSyncStore } from '../../store/pendingSyncStore';
import { useT } from '../../i18n';

const POLL_MS = 30_000;

/**
 * Sync status chip: shows server outbox status (when enabled) plus local pending backup queue.
 * Sales never block on sync; this is visibility only.
 */
export default function SyncStatusIndicator() {
  const tr = useT();
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [reachable, setReachable] = useState(true);
  const localPending = usePendingSyncStore((s) => s.queue.length);
  const localFlushing = usePendingSyncStore((s) => s.isFlushing);
  const localLastError = usePendingSyncStore((s) => s.lastError);
  const localLastFlushAt = usePendingSyncStore((s) => s.lastFlushAt);

  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      try {
        const next = await getSyncStatus();
        if (cancelled) return;
        setStatus(next);
        setReachable(true);
      } catch {
        if (!cancelled) setReachable(false);
      }
    };
    void tick();
    const id = window.setInterval(() => void tick(), POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);

  // When server sync is explicitly disabled, still show local queue status if there is something to show.
  if (status && !status.enabled && localPending === 0 && !localLastError) return null;

  const serverPending = (status?.pending ?? 0) + (status?.failed ?? 0);
  const dead = status?.dead ?? 0;
  const totalPending = serverPending + localPending;
  const hasProblem = dead > 0 || Boolean(status?.lastError) || Boolean(localLastError) || (!reachable && status?.enabled === true);
  const syncing = localFlushing;
  const icon = !reachable && status?.enabled === true ? <CloudOffIcon fontSize="small" /> : hasProblem ? <SyncProblemIcon fontSize="small" /> : <SyncIcon fontSize="small" />;

  const label = syncing
    ? tr('Syncing...')
    : dead > 0
      ? `${tr('Sync')} — ${dead} ${tr('failed')}`
      : totalPending > 0
        ? `${tr('Sync')} — ${totalPending} ${tr('pending')}`
        : tr('Sync up to date');

  const last = status?.lastSyncAt ? new Date(status.lastSyncAt).toLocaleString() : (localLastFlushAt ? new Date(localLastFlushAt).toLocaleString() : '—');
  const title = [
    `${tr('Last sync')}: ${last}`,
    localPending > 0 ? `${tr('Local pending backups')}: ${localPending}` : null,
    serverPending > 0 ? `${tr('Server outbox pending')}: ${serverPending}` : null,
    localLastError ? `${tr('Local sync error')}: ${localLastError}` : null,
    status?.lastError ? `${tr('Server sync error')}: ${status.lastError}` : null,
    !reachable && status?.enabled === true ? tr('Local server unreachable — sales continue offline; sync will resume automatically.') : null,
    totalPending > 0 ? tr('Click to retry now.') : null,
  ].filter(Boolean).join('\n');

  return (
    <Tooltip title={title}>
      <Chip
        size="small"
        variant="outlined"
        icon={icon}
        label={label}
        color={hasProblem || (!reachable && status?.enabled === true) ? 'warning' : 'success'}
        onClick={() => { void usePendingSyncStore.getState().flush(); void getSyncStatus().then(setStatus).catch(() => setReachable(false)); }}
        sx={{ mb: 1, width: '100%' }}
      />
    </Tooltip>
  );
}
