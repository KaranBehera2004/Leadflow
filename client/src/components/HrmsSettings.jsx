import { useEffect, useState } from 'react';
import { Copy, KeyRound, Trash2, UsersRound } from 'lucide-react';
import { api } from '../lib/api';
import { useConfirm, useToast } from '../lib/context';
import { dateLong, dateTime } from '../lib/format';
import { Badge, Button, Card, Input, Notice, Spinner } from './ui';

// Settings → HRMS: the key that lets HRMS (JustConnect HR) show each employee's leads, follow-ups, quotations and
// customers on their page there, and give the team its profile photos here.
export default function HrmsSettings() {
  const toast = useToast();
  const confirm = useConfirm();
  const [key, setKey] = useState(null);
  const [secret, setSecret] = useState(''); // the new key, shown until this page is left
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => { api.hrms.get().then((result) => setKey(result.key)).catch((err) => setLoadError(err.message)); }, []);

  const run = async (name, call, message) => {
    setBusy(name);
    setError('');
    try {
      const result = await call();
      setKey(result.key);
      setSecret(result.secret || '');
      toast(message);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };
  const create = () => run('create', api.hrms.create, 'Key created');
  const renew = async () => {
    if (await confirm({ title: 'Make a new key?', message: 'The key used now stops working straight away. Paste the new one in HRMS after that.', confirmLabel: 'Make a new key' })) await create();
  };
  const remove = async () => {
    if (await confirm({ title: 'Remove this key?', message: 'HRMS stops showing leads, follow-ups, quotations and customers straight away, and the profile photos from HRMS go from LeadFlow. Photos added in LeadFlow stay, and nothing else is deleted here.', confirmLabel: 'Remove key', danger: true })) {
      await run('remove', api.hrms.remove, 'Key removed');
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(secret);
      toast('Key copied', 'info');
    } catch {
      toast('Could not copy. Select the key and copy it yourself.', 'error');
    }
  };

  if (loadError) return <Card title="HRMS"><Notice tone="danger" title="Could not load the HRMS key">{loadError}</Notice></Card>;
  if (!key) return <Card title="HRMS"><Spinner /></Card>;

  return (
    <Card title="HRMS" subtitle="Shows each employee’s leads, follow-ups, quotations and customers on their page in HRMS (JustConnect HR), and your team’s HRMS profile photos here. A photo someone adds in LeadFlow is shown instead."
      actions={key.made && <Badge tone={key.lastUsedAt ? 'success' : 'neutral'} dot>{key.lastUsedAt ? 'In use' : 'Not used yet'}</Badge>}>
      {secret && (
        <>
          <Notice tone="success" icon={KeyRound} title="Copy this key now">It is shown only this once. In HRMS, open Setup &amp; Configuration → Integrations &amp; API → LeadFlow → Connect and paste it there.</Notice>
          <div className="wa-key-form">
            <Input label="HRMS key" value={secret} readOnly inputClassName="mono" onFocus={(event) => event.target.select()} />
            <div className="wa-key-actions"><Button icon={Copy} onClick={copy}>Copy key</Button></div>
          </div>
        </>
      )}
      {!key.made && (
        <ol className="steps">
          <li>Press <strong>Create key</strong> and copy the key.</li>
          <li>In HRMS, open <strong>Setup &amp; Configuration → Integrations &amp; API</strong>, find <strong>LeadFlow</strong> and press <strong>Connect</strong>.</li>
          <li>Paste the key. HRMS matches your team with its employees, and their photos show here.</li>
        </ol>
      )}
      {key.made && (
        <div className="mini-stats wa-stats hrms-stats">
          <div><span>Key</span><strong className="mono">{key.hint}…</strong></div>
          <div><span>Created</span><strong>{dateLong(key.createdAt)}</strong>{key.createdBy && <small>by {key.createdBy}</small>}</div>
          <div><span>Last used by HRMS</span><strong>{key.lastUsedAt ? dateTime(key.lastUsedAt) : 'Never'}</strong></div>
          <div><span>Profile photos</span><strong>{key.photos} of {key.people}</strong><small>active people</small></div>
        </div>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="wa-key-actions">
        {key.made ? (
          <>
            <Button variant="ghost" icon={Trash2} loading={busy === 'remove'} onClick={remove}>Remove key</Button>
            <Button variant="secondary" icon={KeyRound} loading={busy === 'create'} onClick={renew}>Make a new key</Button>
          </>
        ) : <Button icon={UsersRound} loading={busy === 'create'} onClick={create}>Create key</Button>}
      </div>
      <p className="muted small">With this key HRMS reads this business and sends its people’s profile photos. It cannot change or delete anything else in LeadFlow.</p>
    </Card>
  );
}
