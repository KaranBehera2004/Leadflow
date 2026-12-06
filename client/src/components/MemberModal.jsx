import { useState } from 'react';
import { Copy, Eye, EyeOff, RefreshCw } from 'lucide-react';
import { api } from '../lib/api';
import { useToast } from '../lib/context';
import { ROLE_INFO, ROLE_LABELS } from '../lib/meta';
import { Button, Field, IconButton, Input, Modal, Toggle, cx } from './ui';

function generatePassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return [...bytes].map((byte) => alphabet[byte % alphabet.length]).join('');
}

// Add or edit a team member. `roles` = the roles the signed-in person may give.
export function MemberModal({ member, roles, business, selfId, onClose, onSaved }) {
  const toast = useToast();
  const isNew = !member;
  const [form, setForm] = useState({
    firstName: member?.firstName || '',
    lastName: member?.lastName || '',
    email: member?.email || '',
    phone: member?.phone || '',
    role: member?.role || (roles.includes('agent') ? 'agent' : roles[0]),
    password: isNew ? generatePassword() : '',
    isActive: member?.isActive ?? true,
  });
  const [showPassword, setShowPassword] = useState(isNew);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (patch) => setForm((current) => ({ ...current, ...patch }));
  const isSelf = member && String(member._id) === String(selfId);

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const payload = { firstName: form.firstName, lastName: form.lastName, phone: form.phone };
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
    <Modal title={isNew ? 'Add team member' : `Edit ${member.firstName}`} subtitle={isNew ? 'They sign in with this email and password.' : member.email} onClose={onClose} size="md"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={saving}>{isNew ? 'Create account' : 'Save changes'}</Button></>}>
      <div className="form-grid two">
        <Input label="First name" required value={form.firstName} onChange={(event) => set({ firstName: event.target.value })} />
        <Input label="Last name" value={form.lastName} onChange={(event) => set({ lastName: event.target.value })} />
        {isNew && <Input label="Email" type="email" required value={form.email} onChange={(event) => set({ email: event.target.value })} autoComplete="off" />}
        <Input label="Mobile" value={form.phone} inputMode="tel" onChange={(event) => set({ phone: event.target.value })} className={cx(!isNew && 'span-2')} />
      </div>

      {!isSelf && roles.length > 0 && (
        <Field label="Role">
          <div className="role-options">
            {roles.map((role) => (
              <button key={role} type="button" className={cx('role-option', form.role === role && 'active')} onClick={() => set({ role })} aria-pressed={form.role === role}>
                <strong>{ROLE_LABELS[role]}</strong>
                <small>{ROLE_INFO[role]}</small>
              </button>
            ))}
          </div>
        </Field>
      )}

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
      {error && <p className="form-error">{error}</p>}
    </Modal>
  );
}
