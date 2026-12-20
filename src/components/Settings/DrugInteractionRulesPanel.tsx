import { useMemo, useState } from 'react';
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControl, IconButton, InputLabel, MenuItem, Paper, Select, Stack, Switch,
  Table, TableBody, TableCell, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import { useDrugInteractionStore } from '../../store/drugInteractionStore';
import type { DrugInteractionRule, InteractionSeverity } from '../../types/drugInteraction';
import { T, useT } from '../../i18n';

const SEVERITY_COLOR: Record<InteractionSeverity, 'default' | 'info' | 'warning' | 'error'> = {
  minor: 'info',
  moderate: 'warning',
  major: 'error',
  contraindicated: 'error',
};

const EMPTY: DrugInteractionRule = {
  id: '',
  substanceA: { name: '' },
  substanceB: { name: '' },
  severity: 'moderate',
  effectEn: '',
  effectAr: '',
  recommendationEn: '',
  recommendationAr: '',
  source: 'local',
  enabled: true,
};

function newId() {
  return `di-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export default function DrugInteractionRulesPanel() {
  const tr = useT();
  const rules = useDrugInteractionStore((s) => s.rules);
  const setRuleEnabled = useDrugInteractionStore((s) => s.setRuleEnabled);
  const upsertRule = useDrugInteractionStore((s) => s.upsertRule);
  const removeRule = useDrugInteractionStore((s) => s.removeRule);

  const [q, setQ] = useState('');
  const [draft, setDraft] = useState<DrugInteractionRule | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<DrugInteractionRule | null>(null);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const sorted = [...rules].sort((a, b) => a.substanceA.name.localeCompare(b.substanceA.name));
    if (!needle) return sorted;
    return sorted.filter((r) =>
      [r.substanceA.name, r.substanceB.name, r.effectEn, r.effectAr, r.severity].join(' ').toLowerCase().includes(needle)
    );
  }, [rules, q]);

  const openNew = () => setDraft({ ...EMPTY, id: newId() });
  const openEdit = (r: DrugInteractionRule) => setDraft(JSON.parse(JSON.stringify(r)) as DrugInteractionRule);

  const saveDraft = () => {
    if (!draft) return;
    const a = draft.substanceA.name.trim();
    const b = draft.substanceB.name.trim();
    if (!a || !b || !draft.effectEn.trim()) return;
    upsertRule({
      ...draft,
      substanceA: { ...draft.substanceA, name: a.toLowerCase() },
      substanceB: { ...draft.substanceB, name: b.toLowerCase() },
      effectEn: draft.effectEn.trim(),
      effectAr: draft.effectAr.trim(),
      recommendationEn: draft.recommendationEn?.trim() || undefined,
      recommendationAr: draft.recommendationAr?.trim() || undefined,
    });
    setDraft(null);
  };

  return (
    <Box>
      <Stack direction="row" spacing={1} sx={{ mb: 1.5, alignItems: 'center', flexWrap: 'wrap' }}>
        <TextField
          size="small"
          label={tr('Search rules (substance / effect)')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          sx={{ minWidth: 280 }}
        />
        <Chip label={`${rules.filter((r) => r.enabled).length} ${tr('active')}`} size="small" color="primary" variant="outlined" />
        <Box sx={{ flex: 1 }} />
        <Button variant="contained" startIcon={<AddIcon />} onClick={openNew}>
          <T>Add rule</T>
        </Button>
      </Stack>

      <Alert severity="info" sx={{ mb: 1.5 }}>
        <T>Rules match by active-ingredient name (or material ID). They warn the pharmacist at POS — they never block a sale. Keep names aligned with the Scientific Materials master.</T>
      </Alert>

      <Paper variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell><T>Substance A</T></TableCell>
              <TableCell><T>Substance B</T></TableCell>
              <TableCell><T>Severity</T></TableCell>
              <TableCell><T>Effect</T></TableCell>
              <TableCell><T>Recommendation</T></TableCell>
              <TableCell align="center"><T>Active</T></TableCell>
              <TableCell align="right"><T>Actions</T></TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {filtered.length === 0 && (
              <TableRow>
                <TableCell colSpan={7}>
                  <Typography color="text.secondary" sx={{ py: 2, textAlign: 'center' }}><T>No rules</T></Typography>
                </TableCell>
              </TableRow>
            )}
            {filtered.map((r) => (
              <TableRow key={r.id} hover>
                <TableCell sx={{ fontWeight: 600 }}>{r.substanceA.name}</TableCell>
                <TableCell sx={{ fontWeight: 600 }}>{r.substanceB.name}</TableCell>
                <TableCell>
                  <Chip size="small" label={tr(r.severity)} color={SEVERITY_COLOR[r.severity]} variant={r.severity === 'contraindicated' ? 'filled' : 'outlined'} />
                </TableCell>
                <TableCell>
                  <Typography variant="body2">{r.effectEn}</Typography>
                  {r.effectAr && <Typography variant="caption" color="text.secondary" dir="rtl" sx={{ display: 'block' }}>{r.effectAr}</Typography>}
                </TableCell>
                <TableCell>
                  <Typography variant="caption">{r.recommendationEn || '—'}</Typography>
                </TableCell>
                <TableCell align="center">
                  <Switch size="small" checked={r.enabled} onChange={(e) => setRuleEnabled(r.id, e.target.checked)} />
                </TableCell>
                <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                  <Tooltip title={tr('Edit')}>
                    <IconButton size="small" onClick={() => openEdit(r)} aria-label={`edit ${r.substanceA.name} ${r.substanceB.name}`}><EditOutlinedIcon fontSize="small" /></IconButton>
                  </Tooltip>
                  <Tooltip title={tr('Delete')}>
                    <IconButton size="small" color="error" onClick={() => setConfirmDelete(r)} aria-label={`delete ${r.substanceA.name} ${r.substanceB.name}`}><DeleteOutlineIcon fontSize="small" /></IconButton>
                  </Tooltip>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Paper>

      <Dialog open={!!draft} onClose={() => setDraft(null)} fullWidth maxWidth="sm">
        <DialogTitle>{draft && rules.some((r) => r.id === draft.id) ? <T>Edit rule</T> : <T>Add rule</T>}</DialogTitle>
        <DialogContent>
          {draft && (
            <Stack spacing={2} sx={{ mt: 0.5 }}>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField label={tr('Substance A (active ingredient)')} value={draft.substanceA.name} onChange={(e) => setDraft({ ...draft, substanceA: { ...draft.substanceA, name: e.target.value } })} fullWidth size="small" />
                <TextField label={tr('Substance B (active ingredient)')} value={draft.substanceB.name} onChange={(e) => setDraft({ ...draft, substanceB: { ...draft.substanceB, name: e.target.value } })} fullWidth size="small" />
              </Stack>
              <FormControl size="small" fullWidth>
                <InputLabel id="di-sev-label"><T>Severity</T></InputLabel>
                <Select labelId="di-sev-label" label={tr('Severity')} value={draft.severity} onChange={(e) => setDraft({ ...draft, severity: e.target.value as InteractionSeverity })}>
                  <MenuItem value="minor"><T>minor</T></MenuItem>
                  <MenuItem value="moderate"><T>moderate</T></MenuItem>
                  <MenuItem value="major"><T>major</T></MenuItem>
                  <MenuItem value="contraindicated"><T>contraindicated</T></MenuItem>
                </Select>
              </FormControl>
              <TextField label={tr('Effect (English)')} value={draft.effectEn} onChange={(e) => setDraft({ ...draft, effectEn: e.target.value })} fullWidth size="small" multiline minRows={2} />
              <TextField label={tr('Effect (Arabic)')} value={draft.effectAr} onChange={(e) => setDraft({ ...draft, effectAr: e.target.value })} fullWidth size="small" multiline minRows={2} />
              <TextField label={tr('Recommendation (English)')} value={draft.recommendationEn ?? ''} onChange={(e) => setDraft({ ...draft, recommendationEn: e.target.value })} fullWidth size="small" />
              <TextField label={tr('Recommendation (Arabic)')} value={draft.recommendationAr ?? ''} onChange={(e) => setDraft({ ...draft, recommendationAr: e.target.value })} fullWidth size="small" />
            </Stack>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setDraft(null)}><T>Cancel</T></Button>
          <Button variant="contained" onClick={saveDraft} disabled={!draft?.substanceA.name.trim() || !draft?.substanceB.name.trim() || !draft?.effectEn.trim()}>
            <T>Save</T>
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={!!confirmDelete} onClose={() => setConfirmDelete(null)} maxWidth="xs" fullWidth>
        <DialogTitle><T>Delete rule</T></DialogTitle>
        <DialogContent>
          <Typography variant="body2">
            {confirmDelete ? `${confirmDelete.substanceA.name} + ${confirmDelete.substanceB.name}` : ''}
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setConfirmDelete(null)}><T>Cancel</T></Button>
          <Button color="error" variant="contained" onClick={() => { if (confirmDelete) removeRule(confirmDelete.id); setConfirmDelete(null); }}>
            <T>Delete</T>
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
