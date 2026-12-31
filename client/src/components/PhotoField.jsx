import { useRef, useState } from 'react';
import { Camera, Trash2 } from 'lucide-react';
import { photoFrom } from '../lib/photo';
import { Avatar, Button } from './ui';

// A person's photo in a form (My profile, Team). What is chosen shows at once and goes with the form's Save.
// photo, isOwn: the one they have now, and whether it was added in LeadFlow (then it can be taken away here).
// value: undefined (leave it), { blob, url } (a new one) or null (take it away).
export default function PhotoField({ name, photo = '', isOwn = false, value, onChange, note, disabled = false }) {
  const picker = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const kept = value === null ? '' : photo;
  const choose = async (event) => {
    const [file] = event.target.files;
    event.target.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      onChange(await photoFrom(file));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const open = () => picker.current.click();
  return (
    <div className="photo-field">
      <button type="button" className="photo-field-face" tabIndex={-1} aria-hidden="true" disabled={disabled} onClick={open}>
        {value ? <span className="avatar avatar-xl"><img className="ready" src={value.url} alt="" /></span> : <Avatar name={name || '?'} photo={kept} size="xl" />}
        <span className="photo-field-mark"><Camera size={13} /></span>
      </button>
      <div>
        <div className="photo-field-actions">
          <Button size="sm" variant="secondary" icon={Camera} loading={busy} disabled={disabled} onClick={open}>{value || kept ? 'Change photo' : 'Add photo'}</Button>
          {(value || (isOwn && kept)) && <Button size="sm" variant="ghost" icon={Trash2} disabled={disabled} onClick={() => { setError(''); onChange(value ? undefined : null); }}>Remove</Button>}
        </div>
        {error ? <p className="field-error" role="alert">{error}</p> : note && <p className="field-hint">{note}</p>}
      </div>
      <input ref={picker} type="file" accept="image/*" hidden onChange={choose} aria-label="Photo" />
    </div>
  );
}
