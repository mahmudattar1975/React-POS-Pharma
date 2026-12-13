import { useEffect, useState } from 'react';
import { Chip, Tooltip } from '@mui/material';
import SyncIcon from '@mui/icons-material/Sync';
import SyncProblemIcon from '@mui/icons-material/SyncProblem';
import CloudOffIcon from '@mui/icons-material/CloudOff';
import { getSyncStatus, type SyncStatus } from '../../api/syncApi';
import { useT } from '../../i18n';

const POLL_MS = 30_000;

/**
 * POS Sync status chip (Phase 5): polls the local server every 30s. Sales never block on this —
 * a failed poll only flips the chip to "Offline" (the local server itself is unreachable or its
 * sync state could not be read). Hidden entirely when sync is not enabled on this deployment.
 */
export default function SyncStatusIndicator() {
  const tr = useT();
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [reachable, setReachable] = useState(true);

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

  if (status && !status.enabled) return null;

  const pending = (status?.pending ?? 0) + (status?.failed ?? 0);
  const dead = status?.dead ?? 0;
  const hasProblem = dead > 0 || Boolean(status?.lastError);
  const icon = !reachable ? <CloudOffIcon fontSize="small" /> : hasProblem ? <SyncProblemIcon fontSize="small" /> : <SyncIcon fontSize="small" />;
  const label = !reachable
    ? tr('Sync offline')
    : dead > 0
      ? `${tr('Sync')} • ${dead} ${tr('failed')}`
      : pending > 0
        ? `${tr('Sync')} • ${pending} ${tr('pending')}`
        : tr('Sync up to date');
  const last = status?.lastSyncAt ? new Date(status.lastSyncAt).toLocaleString() : '—';
  const title = !reachable
    ? tr('Local server unreachable — sales continue offline; sync will resume automatically.')
    : `${tr('Last sync')}: ${last}${status?.lastError ? `\n${status.lastError}` : ''}`;

  return (
    <Tooltip title={title}>
      <Chip
        size="small"
        variant="outlined"
        icon={icon}
        label={label}
        color={!reachable || hasProblem ? 'warning' : 'success'}
        sx={{ mb: 1, width: '100%' }}
      />
    </Tooltip>
  );
}
