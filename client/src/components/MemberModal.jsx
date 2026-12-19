import { useEffect, useState } from 'react';
import { Copy, Eye, EyeOff, RefreshCw } from 'lucide-react';
import { api } from '../lib/api';
import { useApp, useToast } from '../lib/context';
import { ROLE_INFO, ROLE_LABELS } from '../lib/meta';
import { personName } from '../lib/format';
import { Button, Field, IconButton, Input, Modal, Notice, Segmented, Select, Spinner, Toggle, cx } from './ui';

function generatePassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return [...bytes].map((byte) => alphabet[byte % alphabet.length]).join('');
}

// Add or edit a team member. `roles` = the roles the signed-in person may give.
export function MemberModal({ member, roles, business, selfId, onClose, onSaved, managers: suppliedManagers, members: suppliedMembers,
  defaultReportsTo = '', lockManager = false, initialMode = 'new', canCreate = true }) {
  const toast = useToast();
  const { user } = useApp();
  const isNew = !member;
  const canAssignExisting = isNew && roles.includes('agent') && ['super_admin', 'business_admin'].includes(user.role);
  const [mode, setMode] = useState(canAssignExisting && (initialMode === 'existing' || !canCreate) ? 'existing' : 'new');
  const existingMode = canAssignExisting && mode === 'existing';
  const [existingId, setExistingId] = useState('');
  const [existingAgents, setExistingAgents] = useState(null);
  const [form, setForm] = useState({
    firstName: member?.firstName || '',
    lastName: member?.lastName || '',
    email: member?.email || '',
    phone: member?.phone || '',
    role: member?.role || (roles.includes('agent') ? 'agent' : roles[0]),
    password: isNew ? generatePassword() : '',
    isActive: member?.isActive ?? true,
    reportsTo: member?.reportsTo?._id || member?.reportsTo || defaultReportsTo,
  });
  const [showPassword, setShowPassword] = useState(isNew);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [managers, setManagers] = useState(suppliedManagers || []);
  const [loadingManagers, setLoadingManagers] = useState(!suppliedManagers);
  useEffect(() => {
    if (suppliedManagers) return undefined;
    let cancelled = false;
    api.users.list(business).then((result) => { if (!cancelled) setManagers(result.managers || []); })
      .catch((err) => { if (!cancelled) setError(err.message); })
      .finally(() => { if (!cancelled) setLoadingManagers(false); });
    return () => { cancelled = true; };
  }, [business, suppliedManagers]);
  useEffect(() => {
    if (!existingMode) return undefined;
    if (suppliedMembers) {
      setExistingAgents(suppliedMembers.filter((person) => person.role === 'agent' && person.isActive));
      return undefined;
    }
    let cancelled = false;
    setExistingAgents(null);
    api.users.list(business).then((result) => {
      if (!cancelled) setExistingAgents(result.users.filter((person) => person.role === 'agent' && person.isActive));
    }).catch((err) => { if (!cancelled) { setError(err.message); setExistingAgents([]); } });
    return () => { cancelled = true; };
  }, [existingMode, business, suppliedMembers]);
  const set = (patch) => setForm((current) => ({ ...current, ...patch }));
  const isSelf = member && String(member._id) === String(selfId);
  const existingAgent = existingAgents?.find((person) => person._id === existingId);
  const currentManagerId = existingAgent?.reportsTo?._id || existingAgent?.reportsTo || '';
  const alreadyAssigned = Boolean(existingAgent && currentManagerId === form.reportsTo);
  const managerName = (id) => personName(managers.find((manager) => manager._id === id));

  const save = async () => {
    if ((existingMode || form.role === 'agent') && !form.reportsTo) { setError('Choose an Operational Manager. Add a manager first if none are available.'); return; }
    if (existingMode && !existingAgent) { setError('Choose an existing agent.'); return; }
    if (existingMode && alreadyAssigned) { setError('This agent already reports to the selected manager.'); return; }
    if (isNew && !existingMode && !canCreate) { setError('All seats are in use. You can still assign an existing agent.'); return; }
    setSaving(true);
    setError('');
    try {
      if (existingMode) {
        const result = await api.users.update(existingAgent._id, { reportsTo: form.reportsTo }, business);
        toast(`${result.user.firstName} added to ${managerName(form.reportsTo) || 'the manager'}'s team`);
        onSaved?.(result.user);
        onClose();
        return;
      }
      const payload = { firstName: form.firstName, lastName: form.lastName, phone: form.phone, reportsTo: form.role === 'agent' ? form.reportsTo : null };
      if (!isSelf) Object.assign(payload, { role: form.role, isActive: form.isActive });
      if (form.password) payload.password = form.password;
      const result = isNew
        ? await api.users.create({ ...payload, email: form.email }, business)
        : await api.users.update(member._id, payload, business);
      toast(isNew ? `${result.user.firstName}'s account is ready — share the email and password with them` : 'Team member updated');
      onSaved?.(result.user);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(form.password);
      toast('Password copied', 'info');
    } catch {
      setShowPassword(true);
    }
  };

  return (
    <Modal title={isNew ? 'Add team member' : `Edit ${member.firstName}`}
      subtitle={existingMode ? 'Assign an existing Agent / Employee to an Operational Manager.' : isNew ? 'They sign in with this email and password.' : member.email}
      onClose={() => !saving && onClose()} size="md"
      footer={<><Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button><Button onClick={save} loading={saving}
        disabled={existingMode ? loadingManagers || !existingAgent || !form.reportsTo || alreadyAssigned : (isNew && !canCreate) || (form.role === 'agent' && (loadingManagers || !form.reportsTo))}>
        {existingMode ? 'Add existing agent' : isNew ? 'Create account' : 'Save changes'}</Button></>}>
      {canAssignExisting && <div className="member-add-mode"><Segmented value={mode} onChange={(next) => { if (!saving) { setMode(next); setError(''); } }}
        options={[{ value: 'new', label: 'New account' }, { value: 'existing', label: 'Existing agent' }]} /></div>}

      {existingMode ? <>
        {!existingAgents ? <Spinner inline label="Loading existing agents..." /> : <Select label="Existing Agent / Employee" required
          value={existingId} placeholder="Choose an existing agent" options={existingAgents.map((person) => ({ value: person._id, label: `${personName(person)} — ${person.email}` }))}
          onChange={(event) => { setExistingId(event.target.value); setError(''); }} />}
        {existingAgents?.length === 0 && <Notice tone="info" title="No active agents available">Create an Agent / Employee account first, or reactivate an existing account from Team.</Notice>}
        {existingAgent && <div className="existing-agent-summary">
          <strong>{personName(existingAgent)}</strong><span>{existingAgent.email}</span>
          <small>Current manager: {currentManagerId ? managerName(currentManagerId) || 'Another Operational Manager' : 'Not assigned'}</small>
        </div>}
      </> : <>
      {isNew && !canCreate && <Notice tone="warning" title="All seats are in use">Choose Existing agent to assign someone who already has an account.</Notice>}
      <div className="form-grid two">
        <Input label="First name" required value={form.firstName} onChange={(event) => set({ firstName: event.target.value })} />
        <Input label="Last name" value={form.lastName} onChange={(event) => set({ lastName: event.target.value })} />
        {isNew && <Input label="Email" type="email" required value={form.email} onChange={(event) => set({ email: event.target.value })} autoComplete="off" />}
        <Input label="Mobile" value={form.phone} inputMode="tel" onChange={(event) => set({ phone: event.target.value })} className={cx(!isNew && 'span-2')} />
      </div>

      {!isSelf && roles.length > 0 && (
        <Field label="Role">
          <div className="role-options">
            {roles.filter((role) => role !== 'admin' || member?.role === 'admin').map((role) => (
              <button key={role} type="button" className={cx('role-option', form.role === role && 'active')} onClick={() => set({ role })} aria-pressed={form.role === role}>
                <strong>{ROLE_LABELS[role]}</strong>
                <small>{ROLE_INFO[role]}</small>
              </button>
            ))}
          </div>
        </Field>
      )}
      </>}

      {(existingMode || form.role === 'agent') && <Select label="Reports to Operational Manager" required value={form.reportsTo}
        placeholder={loadingManagers ? 'Loading managers...' : 'Choose a manager'} disabled={lockManager || loadingManagers}
        options={managers.map((manager) => ({ value: manager._id, label: personName(manager) }))}
        onChange={(event) => set({ reportsTo: event.target.value })}
        hint={managers.length ? 'Their leads and discount requests will be visible to this manager and the Business Admin.' : 'Create an Operational Manager first, then add their members.'} />}

      {existingMode ? <Notice tone="info" title={alreadyAssigned ? 'Already in this team' : 'Keep the existing account'}>
        {alreadyAssigned ? 'This agent already reports to the selected Operational Manager.'
          : <>Their email, password and existing leads stay the same. {currentManagerId ? 'Assigning them here transfers their reporting manager and pending discount requests.' : 'Their leads and discount requests will become visible to the selected manager.'} No extra user seat is needed.</>}
      </Notice> : <>
      <Field label={isNew ? 'Password' : 'New password'} hint={isNew ? 'A strong password was made for you. Copy it now to share with them.' : 'Leave empty to keep their current password.'}>
        <div className="input-wrap">
          <input className="input mono" type={showPassword ? 'text' : 'password'} value={form.password} autoComplete="new-password"
            onChange={(event) => set({ password: event.target.value })} placeholder={isNew ? '' : 'Unchanged'} aria-label="Password" />
          <span className="input-actions">
            <IconButton icon={showPassword ? EyeOff : Eye} size="sm" label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((value) => !value)} />
            <IconButton icon={RefreshCw} size="sm" label="Make a new password" onClick={() => { set({ password: generatePassword() }); setShowPassword(true); }} />
            {form.password && <IconButton icon={Copy} size="sm" label="Copy password" onClick={copy} />}
          </span>
        </div>
      </Field>

      {!isNew && !isSelf && (
        <Toggle checked={form.isActive} onChange={(isActive) => set({ isActive })} label="Account active" description="Inactive members cannot sign in. Their leads stay where they are." />
      )}
      </>}
      {error && <p className="form-error">{error}</p>}
    </Modal>
  );
}
