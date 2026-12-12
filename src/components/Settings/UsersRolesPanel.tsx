import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert, Autocomplete, Box, Button, Checkbox, Chip, CircularProgress, Dialog, DialogActions,
  DialogContent, DialogTitle, FormControlLabel, IconButton, MenuItem, Paper, Stack, Step,
  StepLabel, Stepper, Switch, Tab, Table, TableBody, TableCell, TableHead, TableRow, Tabs,
  TextField, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import LockOpenOutlinedIcon from '@mui/icons-material/LockOpenOutlined';
import KeyOutlinedIcon from '@mui/icons-material/KeyOutlined';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import CheckCircleOutlinedIcon from '@mui/icons-material/CheckCircleOutlined';
import DeleteOutlinedIcon from '@mui/icons-material/DeleteOutlined';
import {
  createRole, createUser, deactivateUser, deleteRole, listPermissions, listRoles, listUsers,
  resetUserPassword, setRolePermissions, unlockUser, updateRole, updateUser,
} from '../../api/userAdminApi';
import { getBranches } from '../../api/branchApi';
import type { Branch } from '../../types/branch';
import type {
  AdminRole, AdminUser, PermissionCatalogItem,
} from '../../types/userAdmin';
import { useAuthStore } from '../../store/authStore';
import { masterTabsSx, masterTabSx } from '../common/tabStyles';
import { T, useT } from '../../i18n';

// Settings > Users & Roles (RBAC Phase 3): the administration screen for cashier accounts,
// role assignments and the permission matrix. The server (dotnet-pos) is the authority -
// this screen only collects choices and surfaces its errors; hiding controls here never
// replaces the server-side requirePermission checks.
export default function UsersRolesPanel() {
  const session = useAuthStore((s) => s.session);
  const canManage = session?.isAdmin === true || (session?.permissions ?? []).includes('admin.users.manage');

  if (!session) return null;
  if (!canManage) {
    return (
      <Alert severity="warning">
        <T>Users &amp; Roles administration requires the admin.users.manage permission.</T>
      </Alert>
    );
  }
  return <UsersRolesAdmin />;
}

function initialsOf(fullName: string): string {
  return fullName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || '?';
}

function UsersRolesAdmin() {
  const tr = useT();
  const [tab, setTab] = useState(0);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [roles, setRoles] = useState<AdminRole[]>([]);
  const [catalog, setCatalog] = useState<PermissionCatalogItem[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [userDialog, setUserDialog] = useState<{ open: boolean; user: AdminUser | null }>({ open: false, user: null });
  const [resetFor, setResetFor] = useState<AdminUser | null>(null);
  const [roleDialog, setRoleDialog] = useState<{ open: boolean; role: AdminRole | null }>({ open: false, role: null });

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      setUsers(await listUsers(debouncedSearch));
      setError(null);
    } catch (err) {
      setUsers([]);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch]);

  const loadRoles = useCallback(async () => {
    try {
      setRoles(await listRoles());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- loadUsers flips the loading flag, then awaits the server.
    void loadUsers();
  }, [loadUsers]);

  useEffect(() => {
    void loadRoles();
    listPermissions().then(setCatalog).catch(() => undefined);
    getBranches().then((result) => setBranches(result.branches)).catch(() => undefined);
  }, [loadRoles]);

  async function act(id: number, run: () => Promise<void>) {
    setBusyId(id);
    setError(null);
    try {
      await run();
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  const branchById = useMemo(() => new Map(branches.map((branch) => [branch.id, `${branch.code} — ${branch.nameEn}`])), [branches]);

  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Tabs value={tab} onChange={(_, value: number) => setTab(value)} variant="scrollable" allowScrollButtonsMobile sx={masterTabsSx}>
        <Tab label={tr('Users')} sx={masterTabSx} />
        <Tab label={tr('Roles')} sx={masterTabSx} />
        <Tab label={tr('Permissions')} sx={masterTabSx} />
      </Tabs>

      {error && <Alert severity="warning" sx={{ mb: 2 }}>{error}</Alert>}

      {tab === 0 && (
        <Box>
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', mb: 2, flexWrap: 'wrap' }}>
            <TextField
              size="small" label={tr('Search users')} value={search}
              onChange={(e) => setSearch(e.target.value)} sx={{ minWidth: 260 }}
            />
            {loading && <CircularProgress size={22} />}
            <Box sx={{ flex: 1 }} />
            <Button variant="contained" color="success" startIcon={<AddIcon />} onClick={() => setUserDialog({ open: true, user: null })}>
              <T>Add user</T>
            </Button>
          </Stack>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell><T>User</T></TableCell>
                <TableCell><T>Branches</T></TableCell>
                <TableCell><T>Roles</T></TableCell>
                <TableCell><T>Status</T></TableCell>
                <TableCell><T>Last login</T></TableCell>
                <TableCell align="right"><T>Actions</T></TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {!loading && users.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6}>
                    <Typography color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>
                      <T>No users match this search.</T>
                    </Typography>
                  </TableCell>
                </TableRow>
              )}
              {users.map((user) => {
                const locked = user.lockedUntil !== null && new Date(user.lockedUntil) > new Date();
                return (
                  <TableRow key={user.id} hover>
                    <TableCell>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
                        <Box
                          sx={{
                            width: 34, height: 34, borderRadius: '50%', display: 'grid', placeItems: 'center',
                            bgcolor: 'primary.main', color: 'primary.contrastText', fontSize: 13, fontWeight: 700, flex: '0 0 auto',
                          }}
                        >
                          {initialsOf(user.fullName)}
                        </Box>
                        <Box>
                          <Typography variant="body2" sx={{ fontWeight: 600 }}>{user.fullName}</Typography>
                          <Typography variant="caption" color="text.secondary">
                            {user.username}{user.mustChangePassword ? ` · ${tr('must change password')}` : ''}
                          </Typography>
                        </Box>
                      </Box>
                    </TableCell>
                    <TableCell>
                      <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap' }}>
                        {(user.branchIds.length ? user.branchIds : user.defaultBranchId ? [user.defaultBranchId] : []).map((branchId) => (
                          <Chip key={branchId} size="small" variant="outlined" label={branchById.get(branchId) ?? branchId} />
                        ))}
                      </Stack>
                    </TableCell>
                    <TableCell>
                      <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap' }}>
                        {user.roleCodes.map((code) => (
                          <Chip key={code} size="small" color={code === 'ADMIN' ? 'primary' : 'default'} label={code} />
                        ))}
                        {user.roleCodes.length === 0 && <Typography variant="caption" color="text.secondary">—</Typography>}
                      </Stack>
                    </TableCell>
                    <TableCell>
                      {!user.isActive ? (
                        <Chip size="small" color="default" label={tr('Inactive')} />
                      ) : locked ? (
                        <Chip size="small" color="error" label={tr('Locked')} />
                      ) : (
                        <Chip size="small" color="success" label={tr('Active')} />
                      )}
                    </TableCell>
                    <TableCell>
                      <Typography variant="body2">{user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleString() : '—'}</Typography>
                    </TableCell>
                    <TableCell align="right">
                      <Stack direction="row" spacing={0.5} sx={{ justifyContent: 'flex-end' }}>
                        <IconButton size="small" color="warning" aria-label={tr('Edit user')} disabled={busyId === user.id} onClick={() => setUserDialog({ open: true, user })}>
                          <EditOutlinedIcon fontSize="small" />
                        </IconButton>
                        <IconButton size="small" aria-label={tr('Reset password')} disabled={busyId === user.id} onClick={() => setResetFor(user)}>
                          <KeyOutlinedIcon fontSize="small" />
                        </IconButton>
                        {locked && (
                          <IconButton
                            size="small" aria-label={tr('Unlock user')} disabled={busyId === user.id}
                            onClick={() => void act(user.id, () => unlockUser(user.id))}
                          >
                            <LockOpenOutlinedIcon fontSize="small" />
                          </IconButton>
                        )}
                        {user.isActive ? (
                          <IconButton size="small" color="error" aria-label={tr('Deactivate user')} disabled={busyId === user.id} onClick={() => void act(user.id, () => deactivateUser(user.id))}>
                            <BlockOutlinedIcon fontSize="small" />
                          </IconButton>
                        ) : (
                          <IconButton
                            size="small" color="success" aria-label={tr('Activate user')} disabled={busyId === user.id}
                            onClick={() => void act(user.id, async () => { await updateUser(user.id, { isActive: true }); })}
                          >
                            <CheckCircleOutlinedIcon fontSize="small" />
                          </IconButton>
                        )}
                      </Stack>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Box>
      )}

      {tab === 1 && (
        <RolesTab
          roles={roles}
          onChanged={() => void loadRoles()}
          onUserCountChange={() => void loadUsers()}
          setError={setError}
          openRoleDialog={(role) => setRoleDialog({ open: true, role })}
        />
      )}

      {tab === 2 && <PermissionsCatalog catalog={catalog} />}

      {userDialog.open && (
        <UserFormDialog
          open
          user={userDialog.user}
          roles={roles}
          branches={branches}
          catalog={catalog}
          onClose={() => setUserDialog({ open: false, user: null })}
          onSaved={() => {
            setUserDialog({ open: false, user: null });
            void loadUsers();
          }}
        />
      )}

      {resetFor && (
        <ResetPasswordDialog
          open
          user={resetFor}
          onClose={() => setResetFor(null)}
          onDone={() => {
            setResetFor(null);
            void loadUsers();
          }}
        />
      )}

      {roleDialog.open && (
        <RoleDialog
          open
          role={roleDialog.role}
          catalog={catalog}
          onClose={() => setRoleDialog({ open: false, role: null })}
          onSaved={() => {
            setRoleDialog({ open: false, role: null });
            void loadRoles();
            void loadUsers();
          }}
        />
      )}
    </Paper>
  );
}

function PermissionsCatalog({ catalog }: { catalog: PermissionCatalogItem[] }) {
  const byModule = useMemo(() => {
    const groups = new Map<string, PermissionCatalogItem[]>();
    for (const item of catalog) groups.set(item.module, [...(groups.get(item.module) ?? []), item]);
    return [...groups.entries()];
  }, [catalog]);

  if (catalog.length === 0) {
    return <Typography color="text.secondary"><T>Loading the permission catalogue…</T></Typography>;
  }
  return (
    <Stack spacing={2}>
      {byModule.map(([module, items]) => (
        <Box key={module}>
          <Typography variant="subtitle2" sx={{ textTransform: 'uppercase', mb: 0.5 }}>{module}</Typography>
          <Stack spacing={0.25}>
            {items.map((item) => (
              <Box key={item.code} sx={{ display: 'flex', gap: 1.5, alignItems: 'baseline' }}>
                <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: 12, minWidth: 230 }}>{item.code}</Typography>
                <Typography variant="body2">{item.nameEn}</Typography>
                {item.nameAr && <Typography variant="caption" color="text.secondary">{item.nameAr}</Typography>}
              </Box>
            ))}
          </Stack>
        </Box>
      ))}
    </Stack>
  );
}

function PermissionMatrix({ catalog, selected, onChange, disabled }: {
  catalog: PermissionCatalogItem[];
  selected: Set<string>;
  onChange: (next: Set<string>) => void;
  disabled?: boolean;
}) {
  const tr = useT();
  const byModule = useMemo(() => {
    const groups = new Map<string, PermissionCatalogItem[]>();
    for (const item of catalog) groups.set(item.module, [...(groups.get(item.module) ?? []), item]);
    return [...groups.entries()];
  }, [catalog]);

  function toggle(code: string, checked: boolean) {
    const next = new Set(selected);
    if (checked) next.add(code);
    else next.delete(code);
    onChange(next);
  }

  function toggleModule(items: PermissionCatalogItem[], checked: boolean) {
    const next = new Set(selected);
    for (const item of items) {
      if (checked) next.add(item.code);
      else next.delete(item.code);
    }
    onChange(next);
  }

  return (
    <Stack spacing={2}>
      {byModule.map(([module, items]) => {
        const picked = items.filter((item) => selected.has(item.code)).length;
        return (
          <Box key={module}>
            <FormControlLabel
              disabled={disabled}
              control={(
                <Checkbox
                  size="small"
                  checked={picked === items.length}
                  indeterminate={picked > 0 && picked < items.length}
                  onChange={(e) => toggleModule(items, e.target.checked)}
                />
              )}
              label={<Typography variant="subtitle2" sx={{ textTransform: 'uppercase' }}>{module} ({picked}/{items.length})</Typography>}
            />
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 0.25, pl: 3 }}>
              {items.map((item) => (
                <FormControlLabel
                  key={item.code}
                  disabled={disabled}
                  control={<Checkbox size="small" checked={selected.has(item.code)} onChange={(e) => toggle(item.code, e.target.checked)} />}
                  label={(
                    <Box>
                      <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: 12 }}>{item.code}</Typography>
                      <Typography variant="caption" color="text.secondary">{item.nameEn}</Typography>
                    </Box>
                  )}
                />
              ))}
            </Box>
          </Box>
        );
      })}
      <Typography variant="caption" color="text.secondary">
        {tr('Selected')}: {selected.size}
      </Typography>
    </Stack>
  );
}

function RolesTab({ roles, onChanged, onUserCountChange, setError, openRoleDialog }: {
  roles: AdminRole[];
  onChanged: () => void;
  onUserCountChange: () => void;
  setError: (message: string | null) => void;
  openRoleDialog: (role: AdminRole | null) => void;
}) {
  const tr = useT();
  const [busyId, setBusyId] = useState<number | null>(null);

  async function remove(role: AdminRole) {
    setBusyId(role.id);
    setError(null);
    try {
      await deleteRole(role.id);
      onChanged();
      onUserCountChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Box>
      <Stack direction="row" sx={{ alignItems: 'center', mb: 2 }}>
        <Typography variant="body2" color="text.secondary">
          <T>System roles ship with a fixed permission matrix; custom roles are fully editable.</T>
        </Typography>
        <Box sx={{ flex: 1 }} />
        <Button variant="contained" color="success" startIcon={<AddIcon />} onClick={() => openRoleDialog(null)}>
          <T>New role</T>
        </Button>
      </Stack>
      <Table size="small">
        <TableHead>
          <TableRow>
            <TableCell><T>Role</T></TableCell>
            <TableCell><T>Type</T></TableCell>
            <TableCell align="right"><T>Permissions</T></TableCell>
            <TableCell align="right"><T>Users</T></TableCell>
            <TableCell><T>Status</T></TableCell>
            <TableCell align="right"><T>Actions</T></TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {roles.map((role) => (
            <TableRow key={role.id} hover>
              <TableCell>
                <Typography variant="body2" sx={{ fontWeight: 700, fontFamily: 'monospace', fontSize: 12 }}>{role.code}</Typography>
                <Typography variant="caption" color="text.secondary">
                  {role.nameEn}{role.nameAr ? ` · ${role.nameAr}` : ''}
                </Typography>
              </TableCell>
              <TableCell>
                <Chip size="small" variant="outlined" color={role.isSystem ? 'primary' : 'default'} label={role.isSystem ? tr('System') : tr('Custom')} />
              </TableCell>
              <TableCell align="right">{role.permissions.length}</TableCell>
              <TableCell align="right">{role.userCount}</TableCell>
              <TableCell>
                <Chip size="small" color={role.isActive ? 'success' : 'default'} label={role.isActive ? tr('Active') : tr('Inactive')} />
              </TableCell>
              <TableCell align="right">
                <Stack direction="row" spacing={0.5} sx={{ justifyContent: 'flex-end' }}>
                  <Button size="small" variant="outlined" color="warning" onClick={() => openRoleDialog(role)}>
                    {role.isSystem ? tr('View matrix') : tr('Edit matrix')}
                  </Button>
                  {!role.isSystem && (
                    <IconButton
                      size="small" color="error" aria-label={tr('Delete role')} disabled={busyId === role.id}
                      onClick={() => void remove(role)}
                    >
                      <DeleteOutlinedIcon fontSize="small" />
                    </IconButton>
                  )}
                </Stack>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Box>
  );
}

function ResetPasswordDialog({ open, user, onClose, onDone }: {
  open: boolean;
  user: AdminUser;
  onClose: () => void;
  onDone: () => void;
}) {
  const tr = useT();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit() {
    setError(null);
    if (password.length < 8) {
      setError(tr('Password must be at least 8 characters.'));
      return;
    }
    setSaving(true);
    try {
      await resetUserPassword(user.id, password);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>
        <T>Reset password</T> — {user.username}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography variant="body2" color="text.secondary">
            <T>The user must change this password at next login, and existing sessions lose effect.</T>
          </Typography>
          <TextField
            size="small" type="password" label={tr('New password')} value={password}
            onChange={(e) => setPassword(e.target.value)} fullWidth autoFocus
          />
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button variant="outlined" color="secondary" onClick={onClose} disabled={saving}><T>Cancel</T></Button>
        <Button variant="contained" onClick={() => void submit()} disabled={saving}>
          {saving ? <T>Saving…</T> : <T>Reset password</T>}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function RoleDialog({ open, role, catalog, onClose, onSaved }: {
  open: boolean;
  role: AdminRole | null;
  catalog: PermissionCatalogItem[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const tr = useT();
  const creating = role === null;
  const [code, setCode] = useState(role?.code ?? '');
  const [nameEn, setNameEn] = useState(role?.nameEn ?? '');
  const [nameAr, setNameAr] = useState(role?.nameAr ?? '');
  const [description, setDescription] = useState(role?.description ?? '');
  const [isActive, setIsActive] = useState(role?.isActive ?? true);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(role?.permissions ?? []));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit() {
    setError(null);
    setSaving(true);
    try {
      if (creating) {
        await createRole({
          code: code.trim(),
          nameEn: nameEn.trim(),
          nameAr: nameAr.trim(),
          description: description.trim() || null,
          permissions: [...selected],
        });
      } else {
        await updateRole(role!.id, {
          nameEn: nameEn.trim(),
          nameAr: nameAr.trim(),
          description: description.trim() || null,
          isActive,
        });
        if (!role!.isSystem) await setRolePermissions(role!.id, [...selected]);
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="md">
      <DialogTitle>{creating ? <T>New role</T> : <>{tr('Edit role')} — {role!.code}</>}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {role?.isSystem && (
            <Alert severity="info">
              <T>System role: its permission matrix is fixed by the seed and cannot be changed here.</T>
            </Alert>
          )}
          <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap' }}>
            <TextField size="small" label={tr('Code')} value={code} onChange={(e) => setCode(e.target.value)} disabled={!creating} sx={{ width: 190 }} />
            <TextField size="small" label={tr('English name')} value={nameEn} onChange={(e) => setNameEn(e.target.value)} sx={{ flex: 1, minWidth: 160 }} />
            <TextField size="small" label={tr('Arabic name')} value={nameAr} onChange={(e) => setNameAr(e.target.value)} sx={{ flex: 1, minWidth: 160 }} />
          </Box>
          <TextField size="small" label={tr('Description')} value={description} onChange={(e) => setDescription(e.target.value)} fullWidth />
          {!creating && (
            <FormControlLabel
              control={<Switch checked={isActive} onChange={(e) => setIsActive(e.target.checked)} disabled={role!.isSystem} />}
              label={tr('Role active')}
            />
          )}
          <PermissionMatrix catalog={catalog} selected={selected} onChange={setSelected} disabled={role?.isSystem === true} />
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button variant="outlined" color="secondary" onClick={onClose} disabled={saving}><T>Cancel</T></Button>
        <Button variant="contained" onClick={() => void submit()} disabled={saving}>
          {saving ? <T>Saving…</T> : creating ? <T>Create role</T> : <T>Save changes</T>}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function UserFormDialog({ open, user, roles, branches, catalog, onClose, onSaved }: {
  open: boolean;
  user: AdminUser | null;
  roles: AdminRole[];
  branches: Branch[];
  catalog: PermissionCatalogItem[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const tr = useT();
  const creating = user === null;
  const [step, setStep] = useState(0);
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [username, setUsername] = useState(user?.username ?? '');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState(user?.email ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [isAdmin, setIsAdmin] = useState(user?.isAdmin ?? false);
  const [isActive, setIsActive] = useState(user?.isActive ?? true);
  const [defaultBranchId, setDefaultBranchId] = useState(
    user?.defaultBranchId ?? branches[0]?.id ?? '',
  );
  const [branchIds, setBranchIds] = useState<string[]>(
    () => user?.branchIds.length ? [...user.branchIds] : user?.defaultBranchId ? [user.defaultBranchId] : branches[0] ? [branches[0].id] : [],
  );
  const [roleIds, setRoleIds] = useState<number[]>(() => user?.roleIds ?? []);
  const [allowCodes, setAllowCodes] = useState<string[]>(
    () => (user?.permissionOverrides ?? []).filter((o) => o.isAllow).map((o) => o.code),
  );
  const [denyCodes, setDenyCodes] = useState<string[]>(
    () => (user?.permissionOverrides ?? []).filter((o) => !o.isAllow).map((o) => o.code),
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const branchById = useMemo(() => new Map(branches.map((b) => [b.id, b])), [branches]);
  const selectedBranches = useMemo(
    () => branchIds.flatMap((id) => (branchById.get(id) ? [branchById.get(id)!] : [])),
    [branchIds, branchById],
  );
  const selectedRoles = useMemo(
    () => roles.filter((role) => roleIds.includes(role.id)),
    [roles, roleIds],
  );
  const effectiveCount = useMemo(() => {
    if (isAdmin) return catalog.length;
    const effective = new Set<string>();
    for (const role of selectedRoles) for (const code of role.permissions) effective.add(code);
    for (const code of allowCodes) effective.add(code);
    for (const code of denyCodes) effective.delete(code);
    return effective.size;
  }, [isAdmin, selectedRoles, allowCodes, denyCodes, catalog.length]);

  function branchLabel(branch: Branch): string {
    return `${branch.code} — ${branch.nameEn}`;
  }

  async function submit() {
    setError(null);
    if (!fullName.trim()) {
      setError(tr('Full name is required.'));
      return;
    }
    if (creating && (!username.trim() || password.length < 8)) {
      setError(tr('Username and a password of at least 8 characters are required.'));
      return;
    }
    if (branchIds.length === 0) {
      setError(tr('Assign at least one branch.'));
      return;
    }
    if (defaultBranchId && !branchIds.includes(defaultBranchId)) {
      setError(tr('The default branch must be among the assigned branches.'));
      return;
    }
    const overrides = [
      ...allowCodes.map((code) => ({ code, isAllow: true })),
      ...denyCodes.map((code) => ({ code, isAllow: false })),
    ];
    setSaving(true);
    try {
      if (creating) {
        await createUser({
          username: username.trim(),
          password,
          fullName: fullName.trim(),
          email: email.trim() || null,
          phone: phone.trim() || null,
          isAdmin,
          defaultBranchId: defaultBranchId || null,
          branchIds,
          roleIds,
          permissionOverrides: overrides,
        });
      } else {
        await updateUser(user!.id, {
          fullName: fullName.trim(),
          email: email.trim() || null,
          phone: phone.trim() || null,
          isActive,
          isAdmin,
          defaultBranchId: defaultBranchId || null,
          branchIds,
          roleIds,
          permissionOverrides: overrides,
        });
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  }

  const steps = [tr('Basic details'), tr('Branches'), tr('Roles & exceptions')];

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="md">
      <DialogTitle>{creating ? <T>Add user</T> : <>{tr('Edit user')} — {user!.username}</>}</DialogTitle>
      <DialogContent>
        <Stepper activeStep={step} sx={{ mb: 3 }}>
          {steps.map((label) => (
            <Step key={label}><StepLabel>{label}</StepLabel></Step>
          ))}
        </Stepper>

        {step === 0 && (
          <Stack spacing={2}>
            <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap' }}>
              <TextField size="small" label={tr('Full name')} value={fullName} onChange={(e) => setFullName(e.target.value)} sx={{ flex: 1, minWidth: 200 }} />
              <TextField size="small" label={tr('Username')} value={username} onChange={(e) => setUsername(e.target.value)} disabled={!creating} sx={{ flex: 1, minWidth: 160 }} />
            </Box>
            {creating && (
              <TextField
                size="small" type="password" label={tr('Temporary password')} value={password}
                onChange={(e) => setPassword(e.target.value)}
                helperText={tr('The user must change it at first login.')}
                sx={{ maxWidth: 320 }}
              />
            )}
            <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap' }}>
              <TextField size="small" label={tr('Email')} value={email} onChange={(e) => setEmail(e.target.value)} sx={{ flex: 1, minWidth: 200 }} />
              <TextField size="small" label={tr('Phone')} value={phone} onChange={(e) => setPhone(e.target.value)} sx={{ flex: 1, minWidth: 160 }} />
            </Box>
            <FormControlLabel control={<Switch checked={isAdmin} onChange={(e) => setIsAdmin(e.target.checked)} />} label={tr('Administrator (superuser)')} />
            {!creating && (
              <FormControlLabel control={<Switch checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />} label={tr('User active')} />
            )}
          </Stack>
        )}

        {step === 1 && (
          <Stack spacing={2}>
            <TextField select size="small" label={tr('Default branch')} value={defaultBranchId} onChange={(e) => setDefaultBranchId(e.target.value)} sx={{ maxWidth: 340 }}>
              <MenuItem value="">{tr('None')}</MenuItem>
              {branches.map((branch) => (
                <MenuItem key={branch.id} value={branch.id}>{branchLabel(branch)}</MenuItem>
              ))}
            </TextField>
            <Autocomplete<Branch, true, false, false>
              multiple
              options={branches}
              value={selectedBranches}
              getOptionLabel={branchLabel}
              isOptionEqualToValue={(option, value) => option.id === value.id}
              onChange={(_, value) => setBranchIds(value.map((b) => b.id))}
              renderInput={(params) => <TextField {...params} size="small" label={tr('Assigned branches')} placeholder={tr('Choose branches')} />}
            />
            <Typography variant="caption" color="text.secondary">
              <T>Login is refused at terminals of branches not assigned here.</T>
            </Typography>
          </Stack>
        )}

        {step === 2 && (
          <Stack spacing={2}>
            <Autocomplete<AdminRole, true, false, false>
              multiple
              options={roles}
              value={selectedRoles}
              getOptionLabel={(role) => `${role.code} — ${role.nameEn}`}
              isOptionEqualToValue={(option, value) => option.id === value.id}
              onChange={(_, value) => setRoleIds(value.map((r) => r.id))}
              renderInput={(params) => <TextField {...params} size="small" label={tr('Roles')} placeholder={tr('Choose roles')} />}
            />
            <Autocomplete<PermissionCatalogItem, true, false, false>
              multiple
              options={catalog}
              value={catalog.filter((item) => allowCodes.includes(item.code))}
              getOptionLabel={(item) => item.code}
              isOptionEqualToValue={(option, value) => option.code === value.code}
              onChange={(_, value) => {
                setAllowCodes(value.map((item) => item.code));
                setDenyCodes((current) => current.filter((code) => !value.some((item) => item.code === code)));
              }}
              renderInput={(params) => <TextField {...params} size="small" label={tr('Always allow (exceptions)')} placeholder={tr('Add permission')} />}
            />
            <Autocomplete<PermissionCatalogItem, true, false, false>
              multiple
              options={catalog}
              value={catalog.filter((item) => denyCodes.includes(item.code))}
              getOptionLabel={(item) => item.code}
              isOptionEqualToValue={(option, value) => option.code === value.code}
              onChange={(_, value) => {
                setDenyCodes(value.map((item) => item.code));
                setAllowCodes((current) => current.filter((code) => !value.some((item) => item.code === code)));
              }}
              renderInput={(params) => <TextField {...params} size="small" label={tr('Always deny (exceptions)')} placeholder={tr('Add permission')} />}
            />
            <Alert severity="info">
              {isAdmin
                ? <T>Administrators effectively hold every permission.</T>
                : <>{tr('Effective permissions after roles and exceptions')}: {effectiveCount}</>}
            </Alert>
          </Stack>
        )}

        {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button variant="outlined" color="secondary" onClick={onClose} disabled={saving}><T>Cancel</T></Button>
        {step > 0 && <Button onClick={() => setStep(step - 1)} disabled={saving}><T>Back</T></Button>}
        {step < 2 ? (
          <Button variant="contained" onClick={() => setStep(step + 1)}><T>Continue</T></Button>
        ) : (
          <Button variant="contained" onClick={() => void submit()} disabled={saving}>
            {saving ? <T>Saving…</T> : creating ? <T>Create user</T> : <T>Save changes</T>}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
