import { useEffect, useState } from 'react';
import { Copy, Eye, EyeOff, RefreshCw, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { useApp, useToast } from '../lib/context';
import { ROLE_INFO, ROLE_LABELS } from '../lib/meta';
import { personName } from '../lib/format';
import { mobileProblem } from '../lib/phone';
import PhotoField from './PhotoField';
import { Button, Field, IconButton, Input, Modal, Notice, Segmented, Select, Spinner, Toggle, cx, showFirstError } from './ui';

function generatePassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return [...bytes].map((byte) => alphabet[byte % alphabet.length]).join('');
}

// Add or edit a team member. `roles` = the roles the signed-in person may give. `onDelete`, when given,
// adds "Delete member" to the edit window (the page then opens DeleteMemberModal).
export function MemberModal({ member, roles, business, selfId, onClose, onSaved, onDelete, managers: suppliedManagers, members: suppliedMembers,
  defaultReportsTo = '', lockManager = false, initialMode = 'new', canCreate = true }) {
  const toast = useToast();
  const { user, setUser } = useApp();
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
  const [photo, setPhoto] = useState(undefined);
  const [tried, setTried] = useState(false); // Save was pressed, so what is missing shows at its box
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
  const newEmail = form.email.trim().toLowerCase();
  const emailChanged = !isNew && newEmail !== (member.email || '');
  // Someone who is switched off can be saved without a number: they may have left before it was asked for.
  const needsPhone = form.isActive || Boolean(form.phone.trim());
  const wrong = existingMode ? {} : {
    firstName: form.firstName.trim() ? '' : 'Enter the first name.',
    phone: needsPhone ? mobileProblem(form.phone) : '',
    email: !newEmail ? 'Enter the email ID.' : /^\S+@\S+\.\S+$/.test(newEmail) ? '' : 'Enter a valid email address.',
  };
  const say = (field) => (tried ? wrong[field] : '');

  const save = async () => {
    setTried(true);
    if (Object.values(wrong).some(Boolean)) { setError(''); showFirstError(); return; }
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
      const payload = { firstName: form.firstName, lastName: form.lastName, ...(needsPhone ? { phone: form.phone } : {}), reportsTo: form.role === 'agent' ? form.reportsTo : null };
      if (!isSelf) Object.assign(payload, { role: form.role, isActive: form.isActive });
      if (form.password) payload.password = form.password;
      if (isNew || emailChanged) payload.email = newEmail;
      const result = isNew
        ? await api.users.create(payload, business)
        : await api.users.update(member._id, payload, business);
      let photoError = '';
      if (photo !== undefined) {
        try {
          await (photo ? api.photos.save(result.user._id, photo.blob, business) : api.photos.remove(result.user._id, business));
        } catch (err) {
          photoError = err.message;
        }
      }
      if (photoError) toast(`${result.user.firstName}'s details are saved, but not the photo. ${photoError}`, 'error');
      else toast(isNew ? `${result.user.firstName}'s account is ready — share the email and password with them`
        : emailChanged ? `Saved. ${result.user.firstName} now signs in with ${result.user.email}` : 'Team member updated');
      if (isSelf) api.me().then((me) => setUser(me.user)).catch(() => {}); // the name and photo in the top bar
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
      footer={<>{!isNew && !isSelf && onDelete && <Button variant="ghost" icon={Trash2} className="btn-ghost-danger modal-foot-start" disabled={saving}
        onClick={() => onDelete(member)}>Delete member</Button>}
        <Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button><Button onClick={save} loading={saving}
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
      <PhotoField name={[form.firstName, form.lastName].filter(Boolean).join(' ')} photo={member?.photo} isOwn={member?.photoIsOwn} value={photo} onChange={setPhoto} disabled={saving}
        note={photo ? `Goes with ${isNew ? '“Create account”' : '“Save changes”'}.` : photo === null ? 'Goes away with “Save changes”.' : member?.photo && !member.photoIsOwn ? 'This one comes from HRMS. A photo added here is shown instead.' : 'Optional. They can add it in My profile too.'} />
      <div className="form-grid two">
        <Input label="First name" required value={form.firstName} onChange={(event) => set({ firstName: event.target.value })} error={say('firstName')} />
        <Input label="Last name" value={form.lastName} onChange={(event) => set({ lastName: event.target.value })} />
        <Input label="Mobile number" required={needsPhone} value={form.phone} inputMode="tel" autoComplete="off" placeholder="98765 43210" onChange={(event) => set({ phone: event.target.value })} error={say('phone')} />
        <Input label="Email ID" type="email" required value={form.email} onChange={(event) => set({ email: event.target.value })} autoComplete="off"
          hint={emailChanged ? `They sign in with this email from now on (was ${member.email}).` : isNew ? 'They sign in with this.' : 'Their sign-in email. You can change it.'} error={say('email')} />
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

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Deletes a member from the team: first hands over their open leads and customers (to someone, or to
// nobody), and a manager's Agents / Employees to another Operational Manager. `members` = the team the
// signed-in person sees; the server checks every choice again.
export function DeleteMemberModal({ member, members: suppliedMembers, business, onClose, onDeleted }) {
  const toast = useToast();
  const { user } = useApp();
  const [handover, setHandover] = useState(null);
  const [members, setMembers] = useState(suppliedMembers || null);
  const [moveTo, setMoveTo] = useState(null);
  const [moveTeamTo, setMoveTeamTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const name = personName(member);

  useEffect(() => {
    let cancelled = false;
    api.users.handover(member._id, business).then((result) => { if (!cancelled) setHandover(result); })
      .catch((err) => { if (!cancelled) setError(err.message); });
    if (!suppliedMembers) {
      api.users.list(business).then((result) => { if (!cancelled) setMembers(result.users); })
        .catch((err) => { if (!cancelled) { setError(err.message); setMembers([]); } });
    }
    return () => { cancelled = true; };
  }, [member._id, business, suppliedMembers]);

  const takers = (members || []).filter((person) => person.isActive && person._id !== member._id && person.role !== 'super_admin');
  const managers = takers.filter((person) => person.role === 'operational_manager');
  // Their own manager takes over an Agent's work by default, else the person deleting (if on this team).
  const ownManager = member.reportsTo?._id || member.reportsTo;
  const suggested = takers.some((person) => person._id === ownManager) ? ownManager : takers.some((person) => person._id === user._id) ? user._id : '';
  const taker = moveTo ?? suggested;
  const teamTaker = moveTeamTo || (managers.length === 1 ? managers[0]._id : '');
  const ready = handover && members;
  const hasWork = ready && (handover.openLeads > 0 || handover.customers > 0);
  const needsManager = ready && handover.agents > 0;
  const blocked = needsManager && !managers.length;
  const work = ready ? [handover.openLeads && plural(handover.openLeads, 'open lead'), handover.customers && plural(handover.customers, 'customer')].filter(Boolean).join(' and ') : '';
  const roleText = (person) => ROLE_LABELS[person.role] || '';

  const submit = async () => {
    if (needsManager && !teamTaker) { setError(`Choose who ${name}'s team members report to now.`); return; }
    setBusy(true);
    setError('');
    try {
      const result = await api.users.remove(member._id, { moveTo: taker || null, moveTeamTo: needsManager ? teamTaker : null }, business);
      const moved = [result.moved.leads && plural(result.moved.leads, 'open lead'), result.moved.customers && plural(result.moved.customers, 'customer')].filter(Boolean).join(' and ');
      toast(moved ? `${name} deleted. ${moved} ${result.to ? `moved to ${result.to}` : 'left unassigned'}.` : `${name} deleted from the team`);
      onDeleted?.();
      onClose();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal title={`Delete ${name}?`} subtitle={`${roleText(member)} · ${member.email}`} size="sm" onClose={() => !busy && onClose()}
      footer={<><Button variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button>
        <Button variant="danger" icon={Trash2} onClick={submit} loading={busy} disabled={!ready || blocked || (needsManager && !teamTaker)}>Delete member</Button></>}>
      <ul className="member-delete-facts">
        <li>They can no longer sign in. Their seat and email become free for someone new.</li>
        <li>Their name stays on past lead history and on won and lost leads.</li>
      </ul>

      {!ready && !error ? <Spinner inline label="Checking their leads and customers..." /> : ready && <>
        {hasWork ? <Select label="Give their open leads and customers to" value={taker}
          options={[...takers.map((person) => ({ value: person._id, label: `${personName(person)} · ${roleText(person)}` })), { value: '', label: 'No one (leave unassigned)' }]}
          hint={`${work} to hand over. Each lead's history notes the change.`} onChange={(event) => setMoveTo(event.target.value)} />
          : <p className="member-delete-none">They have no open leads or customers to hand over.</p>}

        {needsManager && (blocked
          ? <Notice tone="warning" title="Add another Operational Manager first">{name} manages {plural(handover.agents, 'team member')}. They need a new Operational Manager before {member.firstName} can be deleted.</Notice>
          : <Select label={`${plural(handover.agents, 'team member')} report to ${member.firstName}. Move them to`} required value={teamTaker} placeholder="Choose an Operational Manager"
            options={managers.map((person) => ({ value: person._id, label: personName(person) }))} onChange={(event) => setMoveTeamTo(event.target.value)} />)}

        {member.isActive && <p className="member-delete-alt">Only need to stop their sign-in for a while? Edit them and switch <b>Account active</b> off instead.</p>}
      </>}
      {error && <p className="form-error">{error}</p>}
    </Modal>
  );
}
