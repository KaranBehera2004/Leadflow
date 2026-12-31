import { useState } from 'react';
import { LogOut } from 'lucide-react';
import { api } from '../lib/api';
import { useApp, useToast } from '../lib/context';
import { personName } from '../lib/format';
import { mobileProblem } from '../lib/phone';
import PhotoField from './PhotoField';
import { Button, Input, Modal, showFirstError } from './ui';

// My profile: a person's own photo, name, mobile number and email ID. The last two are mandatory, so someone
// without a mobile number gets this window when they open LeadFlow, and goes on once it is saved (App.jsx: required).
export default function MyProfile({ required = false, onClose }) {
  const { user, setUser, business, bumpData, signOut } = useApp();
  const toast = useToast();
  const [form, setForm] = useState({ firstName: user.firstName || '', lastName: user.lastName || '', phone: user.phone || '', email: user.email || '' });
  const [password, setPassword] = useState('');
  const [photo, setPhoto] = useState(undefined);
  const [tried, setTried] = useState(false); // Save was pressed, so what is missing shows at its box
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (patch) => setForm((current) => ({ ...current, ...patch }));

  const email = form.email.trim().toLowerCase();
  const newEmail = email !== user.email;
  const wrong = {
    firstName: form.firstName.trim() ? '' : 'Enter your first name.',
    phone: mobileProblem(form.phone, 'Enter your mobile number.'),
    email: !email ? 'Enter your email ID.' : /^\S+@\S+\.\S+$/.test(email) ? '' : 'Enter a valid email address.',
    password: newEmail && !password ? 'Type your current password to change your email ID.' : '',
  };
  const say = (field) => (tried ? wrong[field] : '');

  const save = async () => {
    setTried(true);
    if (Object.values(wrong).some(Boolean)) { showFirstError(); return; }
    setSaving(true);
    setError('');
    try {
      let { user: saved } = await api.updateMe({ ...form, email, ...(newEmail ? { currentPassword: password } : {}) });
      let photoError = '';
      if (photo !== undefined) {
        try {
          ({ user: saved } = photo ? await api.photos.saveMine(photo.blob) : await api.photos.removeMine());
        } catch (err) {
          photoError = err.message;
        }
      }
      if (photoError) toast(`Your details are saved, but not the photo. ${photoError}`, 'error');
      else toast(newEmail ? `Saved. You sign in with ${email} from now on` : 'Your profile was saved');
      setUser(saved);
      bumpData();
      onClose?.();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  const photoNote = photo ? 'Press Save to keep this photo.'
    : photo === null ? `Press Save to remove it.${business?.hrms ? ' Your HRMS photo shows again, if you have one.' : ''}`
      : user.photo && !user.photoIsOwn ? 'This one comes from HRMS. A photo you add here is shown instead.'
        : 'Your team sees it in LeadFlow.';
  return (
    <Modal title={required ? 'Complete your profile' : 'My profile'} subtitle={required ? 'Your mobile number and email ID are needed to go on.' : 'Your photo and details, as your team sees them.'}
      onClose={required ? undefined : onClose} size="md" className="my-profile"
      footer={(
        <>
          {required ? <Button variant="ghost" icon={LogOut} className="modal-foot-start" onClick={() => signOut()}>Sign out</Button> : <Button variant="secondary" onClick={onClose}>Cancel</Button>}
          <Button onClick={save} loading={saving}>{required ? 'Save and continue' : 'Save'}</Button>
        </>
      )}>
      <PhotoField name={personName(user)} photo={user.photo} isOwn={user.photoIsOwn} value={photo} onChange={setPhoto} note={photoNote} disabled={saving} />
      <div className="form-grid two">
        <Input label="First name" required value={form.firstName} onChange={(event) => set({ firstName: event.target.value })} error={say('firstName')} />
        <Input label="Last name" value={form.lastName} onChange={(event) => set({ lastName: event.target.value })} />
        <Input label="Mobile number" required value={form.phone} onChange={(event) => set({ phone: event.target.value })} inputMode="tel" autoComplete="tel" placeholder="98765 43210" error={say('phone')} data-autofocus={required ? true : undefined} />
        <Input label="Email ID" required type="email" value={form.email} onChange={(event) => set({ email: event.target.value })} autoComplete="email"
          hint={newEmail ? 'You sign in with this one from now on.' : 'You sign in with this.'} error={say('email')} />
        {newEmail && <Input label="Current password" required type="password" className="span-2" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password"
          hint="Needed to change your email ID." error={say('password')} />}
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </Modal>
  );
}
