import { useEffect, useState } from 'react';
import { CheckCircle2, FlaskConical, KeyRound, Palette, ReceiptText, Send, Server, SlidersHorizontal, XCircle } from 'lucide-react';
import { api } from '../../lib/api';
import { useApp, useToast } from '../../lib/context';
import { showSender } from '../../lib/email';
import { count, namesText } from '../../lib/format';
import { cleanGstin } from '../../lib/gstin';
import { ACCENTS, FEATURES, RULES } from '../../lib/meta';
import { navigate } from '../../lib/router';
import { ListEditor, StageEditor, SwitchList, stagesPayload } from '../../components/editors';
import { Badge, Button, Card, Field, Input, KeyValue, Notice, PageHeader, Segmented, Select, Spinner, Tabs, TextArea, cx } from '../../components/ui';

const TABS = [
  { id: 'branding', label: 'Branding', icon: Palette },
  { id: 'defaults', label: 'New business defaults', icon: SlidersHorizontal },
  { id: 'gst', label: 'GST lookup', icon: ReceiptText },
  { id: 'passwords', label: 'Password emails', icon: KeyRound },
  { id: 'system', label: 'System & database', icon: Server },
];

function Branding({ platform, onSaved }) {
  const toast = useToast();
  const [appName, setAppName] = useState(platform.appName);
  const [accent, setAccent] = useState(platform.accent);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      const result = await api.platform.update({ appName, accent });
      onSaved(result.platform);
      toast('Branding saved');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };
  return (
    <Card title="Branding" subtitle="The product name and colour every business sees.">
      <Input label="App name" value={appName} maxLength={40} onChange={(event) => setAppName(event.target.value)} hint="Shown in the sidebar, sign-in page and browser tab." />
      <Field label="Accent colour">
        <div className="accent-grid" role="radiogroup" aria-label="Accent colour">
          {Object.entries(ACCENTS).map(([key, item]) => (
            <button key={key} type="button" role="radio" aria-checked={accent === key} className={cx('accent-choice', accent === key && 'active')} onClick={() => setAccent(key)}
              style={{ '--choice': item.accent, '--choice-strong': item.strong, '--choice-soft': item.soft }}>
              <span className="accent-swatch"><i /><i /><i /></span>
              <strong>{item.label}</strong>
            </button>
          ))}
        </div>
      </Field>
      <div className="save-bar"><Button onClick={save} loading={saving}>Save branding</Button></div>
    </Card>
  );
}

function Defaults({ platform, onSaved }) {
  const toast = useToast();
  const defaults = platform.defaults || {};
  const [stages, setStages] = useState(() => (defaults.stages || []).map((stage) => ({ ...stage })));
  const [sources, setSources] = useState(defaults.sources || []);
  const [lostReasons, setLostReasons] = useState(defaults.lostReasons || []);
  const [features, setFeatures] = useState({ ...defaults.features });
  const [rules, setRules] = useState({ ...defaults.rules });
  const [numbers, setNumbers] = useState({ gstRate: defaults.gstRate ?? 18, userLimit: defaults.userLimit ?? 25, leadLimit: defaults.leadLimit ?? 10000 });
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      const result = await api.platform.update({
        defaults: { stages: stagesPayload(stages), sources, lostReasons, features, rules, gstRate: Number(numbers.gstRate), userLimit: Number(numbers.userLimit), leadLimit: Number(numbers.leadLimit) },
      });
      onSaved(result.platform);
      toast('Defaults saved — new businesses start with these');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <Notice tone="info">These apply to businesses created from now on. Existing businesses keep their own settings — change those under Businesses → Manage.</Notice>
      <Card title="Lead stages" subtitle="Identified → Demo → Quotation → Approval pending → Approval received → Order closed">
        <StageEditor stages={stages} onChange={setStages} />
      </Card>
      <Card title="Features switched on" subtitle="What a new business can use.">
        <SwitchList items={FEATURES} values={features} onChange={setFeatures} />
      </Card>
      <Card title="Access rules">
        <SwitchList items={RULES} values={rules} onChange={setRules} />
      </Card>
      <Card title="Lists & limits">
        <div className="options-grid">
          <div><h3 className="sub-title">Lead sources</h3><ListEditor values={sources} onChange={setSources} /></div>
          <div><h3 className="sub-title">Lost reasons</h3><ListEditor values={lostReasons} onChange={setLostReasons} /></div>
        </div>
        <div className="form-grid three">
          <Input label="GST rate" type="number" suffix="%" value={numbers.gstRate} onChange={(event) => setNumbers({ ...numbers, gstRate: event.target.value })} />
          <Input label="User limit" type="number" min="1" value={numbers.userLimit} onChange={(event) => setNumbers({ ...numbers, userLimit: event.target.value })} />
          <Input label="Lead limit" type="number" min="1" value={numbers.leadLimit} onChange={(event) => setNumbers({ ...numbers, leadLimit: event.target.value })} />
        </div>
      </Card>
      <div className="save-bar sticky"><Button onClick={save} loading={saving}>Save defaults</Button></div>
    </>
  );
}

function GstLookup({ platform, onSaved }) {
  const toast = useToast();
  const gst = platform.gst || {};
  const [form, setForm] = useState({
    provider: gst.provider || 'none', environment: gst.environment || 'production', clientId: gst.clientId || '', clientSecret: '',
    url: gst.url || '', method: gst.method || 'GET', headerName: gst.headerName || '', headerValue: gst.headerValue || '{key}',
    bodyTemplate: gst.bodyTemplate || '{"gstin":"{gstin}"}', apiKey: '', cacheDays: gst.cacheDays ?? 30,
  });
  const [saving, setSaving] = useState(false);
  const [testGstin, setTestGstin] = useState('');
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState(null);
  const set = (patch) => setForm((current) => ({ ...current, ...patch }));

  const save = async (extra = {}) => {
    setSaving(true);
    try {
      const body = { ...form, cacheDays: Number(form.cacheDays), ...extra };
      if (!body.clientSecret) delete body.clientSecret;
      if (!body.apiKey) delete body.apiKey;
      const result = await api.platform.update({ gst: body });
      onSaved(result.platform);
      set({ clientSecret: '', apiKey: '' });
      toast(result.platform.gst.ready ? 'GST lookup saved and ready' : 'GST lookup saved');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const runTest = async () => {
    setTesting(true);
    setTest(null);
    try { setTest(await api.platform.testGst(cleanGstin(testGstin))); } catch (err) { setTest({ ok: false, message: err.message }); } finally { setTesting(false); }
  };

  return (
    <>
      <Card title="GST lookup" subtitle="Fills a customer's business name and address from their GSTIN. Needs an account with a GST data provider."
        actions={<Badge tone={gst.ready ? 'success' : 'neutral'} dot>{gst.ready ? 'Ready' : 'Not set up'}</Badge>}>
        <Notice tone="info">
          Without a provider the app still checks every GSTIN (check digit, state and PAN) and reuses details of customers you already saved.
          Business users never see which provider is used.
        </Notice>
        <Field label="Provider">
          <Segmented value={form.provider} onChange={(provider) => set({ provider })}
            options={[{ value: 'none', label: 'Off' }, { value: 'gstincheck', label: 'GSTINCheck' }, { value: 'cashfree', label: 'Cashfree' }, { value: 'custom', label: 'Other provider (URL)' }]} />
        </Field>

        {form.provider === 'gstincheck' && (
          <div className="form-grid two">
            <Notice tone="info" className="span-2">
              Needs only an API key, so it works from any server. Enter your email at{' '}
              <a href="https://gstincheck.co.in" target="_blank" rel="noreferrer">gstincheck.co.in</a> to get a free key with 20 lookups, then buy credits there when you need more.
            </Notice>
            <Input label="API key" type="password" className="span-2" value={form.apiKey} autoComplete="new-password" onChange={(event) => set({ apiKey: event.target.value })}
              placeholder={gst.hasApiKey ? `Saved (${gst.apiKeyMask}) — type to replace` : 'Paste the API key'}
              hint="Stored encrypted. It is never shown again or sent to the browser." />
            <Input label="Cache replies for" type="number" suffix="days" value={form.cacheDays} onChange={(event) => set({ cacheDays: event.target.value })}
              hint="Saves credits: a GSTIN looked up again within this time is not charged again." />
            {gst.hasApiKey && <div className="span-2"><button type="button" className="link-btn danger" onClick={() => save({ clearApiKey: true })}>Remove the saved key</button></div>}
          </div>
        )}

        {form.provider === 'cashfree' && (
          <div className="form-grid two">
            <Notice tone="warning" className="span-2">
              Cashfree answers only calls from server IP addresses you add in its Secure ID dashboard (Developers → Two-Factor Authentication → IP Whitelist), in Sandbox too.
              A server without a fixed IP address cannot use it; choose GSTINCheck instead.
            </Notice>
            <Select label="Environment" value={form.environment} options={[{ value: 'production', label: 'Production' }, { value: 'sandbox', label: 'Sandbox (test data)' }]} onChange={(event) => set({ environment: event.target.value })} />
            <Input label="Client ID" value={form.clientId} onChange={(event) => set({ clientId: event.target.value })} autoComplete="off" />
            <Input label="Client secret" type="password" className="span-2" value={form.clientSecret} autoComplete="new-password" onChange={(event) => set({ clientSecret: event.target.value })}
              placeholder={gst.hasClientSecret ? `Saved (${gst.clientSecretMask}) — type to replace` : 'Paste the client secret'}
              hint="Stored encrypted. It is never shown again or sent to the browser." />
            {gst.hasClientSecret && <div className="span-2"><button type="button" className="link-btn danger" onClick={() => save({ clearClientSecret: true })}>Remove the saved secret</button></div>}
          </div>
        )}

        {form.provider === 'custom' && (
          <div className="form-grid two">
            <Input label="Service URL" className="span-2" value={form.url} onChange={(event) => set({ url: event.target.value })} placeholder="https://api.example.com/gstin/{gstin}" hint="{gstin} is replaced by the number. The reply can be in the GST portal's format, or carry only the mobile and email." />
            <Select label="Method" value={form.method} options={['GET', 'POST']} onChange={(event) => set({ method: event.target.value })} />
            <Input label="Cache replies for" type="number" suffix="days" value={form.cacheDays} onChange={(event) => set({ cacheDays: event.target.value })} />
            <Input label="Key header name" value={form.headerName} onChange={(event) => set({ headerName: event.target.value })} placeholder="e.g. x-api-key or Authorization" />
            <Input label="Key header value" value={form.headerValue} onChange={(event) => set({ headerValue: event.target.value })} placeholder="{key} or Bearer {key}" hint="{key} is replaced by the API key below." />
            <Input label="API key" type="password" className="span-2" value={form.apiKey} autoComplete="new-password" onChange={(event) => set({ apiKey: event.target.value })}
              placeholder={gst.hasApiKey ? `Saved (${gst.apiKeyMask}) — type to replace` : 'Paste the API key'} hint="Stored encrypted." />
            {form.method === 'POST' && <TextArea label="Request body" className="span-2" rows={2} value={form.bodyTemplate} onChange={(event) => set({ bodyTemplate: event.target.value })} />}
            {gst.hasApiKey && <div className="span-2"><button type="button" className="link-btn danger" onClick={() => save({ clearApiKey: true })}>Remove the saved key</button></div>}
          </div>
        )}
        {form.provider === 'cashfree' && (
          <Input label="Cache replies for" type="number" suffix="days" value={form.cacheDays} onChange={(event) => set({ cacheDays: event.target.value })} hint="Saves cost: a GSTIN looked up again within this time is not charged again." />
        )}
        <div className="save-bar"><Button onClick={() => save()} loading={saving}>Save GST lookup</Button></div>
      </Card>

      <Card title="Test it" subtitle="Looks the number up with the provider now, without the cache.">
        <div className="row-gap nowrap-row">
          <div className="input-wrap grow"><input className="input mono upper" value={testGstin} maxLength={15} placeholder="A real GSTIN" onChange={(event) => setTestGstin(event.target.value.toUpperCase())} aria-label="GSTIN to test" /></div>
          <Button variant="secondary" icon={FlaskConical} onClick={runTest} loading={testing} disabled={cleanGstin(testGstin).length !== 15}>Test</Button>
        </div>
        {test && (
          <div className={cx('test-result', test.ok ? 'ok' : 'bad')}>
            <p className="test-head">{test.ok ? <CheckCircle2 size={18} /> : <XCircle size={18} />}{test.ok ? (test.data?.contactOnly ? `Contact details: ${[...(test.data.phones || []), test.data.email].filter(Boolean).join(' · ')}` : `${test.data?.legalName || test.data?.tradeName} · ${test.data?.status || ''}`) : test.message}</p>
            {test.ok && test.data?.fullAddress && <p className="muted">{test.data.fullAddress}</p>}
            {test.raw && <details><summary>Provider reply</summary><pre>{test.raw}</pre></details>}
          </div>
        )}
      </Card>
    </>
  );
}

// Who sends the links of "Forgot password?" (server lib/passwordReset.js): each business its own, or one address for
// everyone. A Super Admin has no business, so their own link needs an address chosen here.
const senderKey = (business, address) => `${business}|${address}`;

function PasswordEmails() {
  const toast = useToast();
  const [view, setView] = useState(null);
  const [picked, setPicked] = useState(''); // '': each business's own email
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const show = ({ passwordEmail }) => {
    const { chosen } = passwordEmail;
    setView(passwordEmail);
    setPicked(chosen ? senderKey(chosen.business, chosen.sender) : '');
  };
  useEffect(() => { api.platform.passwordEmail().then(show).catch((err) => setError(err.message)); }, []);
  if (!view) return error ? <Notice tone="danger">{error}</Notice> : <Spinner />;

  const { chosen, lost, choices, without } = view;
  const choice = choices.find((item) => senderKey(item.business, item.email) === picked);
  const body = choice ? { business: choice.business, sender: choice.email } : null;
  const run = async (name, work) => {
    setBusy(name);
    setError('');
    try { await work(); } catch (err) { setError(err.message); } finally { setBusy(''); }
  };
  const save = () => run('save', async () => {
    show(await api.platform.choosePasswordEmail(body));
    toast(choice ? `Saved. The links now come from ${choice.email}` : 'Saved. Each business sends its own links');
  });
  const test = () => run('test', async () => {
    const { to } = await api.platform.testPasswordEmail(body);
    toast(`Test sent to ${to}`);
  });
  const [tone, state] = chosen ? ['success', 'Works for everyone'] : choices.length ? ['warning', 'Works for some'] : ['neutral', 'Not set up'];

  return (
    <Card title="Password emails" subtitle="“Forgot password?” on the sign-in page emails a link to choose a new password. It works once, for 30 minutes."
      actions={<Badge tone={tone} dot>{state}</Badge>}>
      {!choices.length ? (
        <Notice title="No business can send email yet">
          Open one under Businesses → Open workspace, then connect Brevo in Settings → Email. Until then the sign-in page tells people to ask their Business Admin for a new password.
        </Notice>
      ) : (
        <>
          {!chosen && (
            <Notice tone="warning" title={lost ? 'The address you chose cannot send any more' : 'Some people get no link yet'}>
              {lost && 'Its email was disconnected or switched off. '}
              Until you choose {lost ? 'another address' : 'an address'}, no link goes to Super Admins{without.length > 0 && ` or to the people of ${namesText(without)}`}.
            </Notice>
          )}
          <Select label="Send the links from" value={picked} onChange={(event) => { setPicked(event.target.value); setError(''); }}
            hint={choice ? 'It sends the link for everyone, you included. Use your own company’s address: whoever can open its Brevo account can read the links.' : 'People get the link from the email their own business has connected.'}
            options={[{ value: '', label: 'Each business’s own email' }, ...choices.map((item) => ({ value: senderKey(item.business, item.email), label: showSender(item), group: item.of }))]} />
          {error && <Notice tone="danger">{error}</Notice>}
          <div className="save-bar">
            <Button variant="secondary" icon={Send} onClick={test} loading={busy === 'test'} disabled={!choice || busy === 'save'}>Send me a test</Button>
            <Button onClick={save} loading={busy === 'save'} disabled={busy === 'test'}>Save</Button>
          </div>
        </>
      )}
    </Card>
  );
}

function System({ system }) {
  const { database } = system;
  const atlas = database.kind === 'atlas';
  return (
    <>
      <Card title="Database" actions={<Badge tone={database.connected ? 'success' : 'danger'} dot>{database.connected ? 'Connected' : 'Not connected'}</Badge>}>
        <dl className="kv-grid">
          <KeyValue label="Type">{atlas ? 'MongoDB Atlas (cloud)' : database.kind === 'local' ? 'Local MongoDB on this computer' : 'MongoDB server'}</KeyValue>
          <KeyValue label="Database name" mono>{database.name}</KeyValue>
          <KeyValue label="Host" mono>{database.host}</KeyValue>
          <KeyValue label="Server">{`Node ${system.node} · ${system.environment}`}</KeyValue>
        </dl>
        <div className="mini-stats">
          {Object.entries(system.counts).map(([key, value]) => <div key={key}><span className="cap">{key}</span><strong>{count(value)}</strong></div>)}
        </div>
      </Card>
      <Card title={atlas ? 'You are on MongoDB Atlas' : 'Move to a real MongoDB (Atlas)'} subtitle={atlas ? 'Backups and access are managed in the Atlas console.' : 'About 10 minutes. The connection string lives only in server/.env — never in the app.'}>
        {atlas ? (
          <p className="muted">Keep Network Access limited to your server's IP address, and turn on backups for a paid cluster.</p>
        ) : (
          <ol className="steps">
            <li><strong>Create the cluster.</strong> Sign in at cloud.mongodb.com → Create → choose a cluster (M0 is free for trying; M10 or higher for real use) in the Mumbai (ap-south-1) region.</li>
            <li><strong>Add a database user.</strong> Security → Database Access → Add user with a password and “Read and write to any database”.</li>
            <li><strong>Allow your server.</strong> Security → Network Access → Add IP address: your server's public IP (0.0.0.0/0 only while testing).</li>
            <li><strong>Copy the connection string.</strong> Database → Connect → Drivers. It looks like <code>mongodb+srv://user:password@cluster0.abcde.mongodb.net/</code></li>
            <li><strong>Put it in <code>server/.env</code></strong> as <code>MONGO_URI</code>, with the database name before the <code>?</code>: <code>…mongodb.net/flowdesk?retryWrites=true&amp;w=majority</code>. If the password has <code>@ : / ? # %</code>, write them as <code>%40 %3A %2F %3F %23 %25</code>.</li>
            <li><strong>Check it.</strong> In the project folder run <code>npm run db:check</code>, then restart the server.</li>
            <li><strong>Start fresh or bring data.</strong> A new database is empty: open the app, create the Super Admin with <code>SETUP_KEY</code>, then create ImpactVibes from the JustConnect template. To copy this database instead, run <code>mongodump --uri "mongodb://127.0.0.1:27017/{database.name}"</code>, then <code>mongorestore --uri "&lt;your Atlas string without /flowdesk&gt;"{database.name !== 'flowdesk' && <> --nsFrom "{database.name}.*" --nsTo "flowdesk.*"</>} dump</code>.</li>
          </ol>
        )}
      </Card>
    </>
  );
}

export default function PlatformSettings() {
  const { route, setPlatform } = useApp();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const tab = TABS.some((item) => item.id === route.query.tab) ? route.query.tab : 'branding';

  useEffect(() => { api.platform.get().then(setData).catch((err) => setError(err.message)); }, []);
  const saved = (platform) => {
    setData((current) => ({ ...current, platform }));
    setPlatform({ appName: platform.appName, accent: platform.accent });
  };

  return (
    <div className="platform-settings">
      <PageHeader title="Platform settings" subtitle="Branding, defaults for new businesses, GST lookup, password emails and the database" />
      <Tabs value={tab} onChange={(id) => navigate(`/admin/settings?tab=${id}`, { replace: true })} tabs={TABS} />
      {error ? <Notice tone="danger">{error}</Notice> : !data ? <Spinner /> : (
        <div className="stack">
          {tab === 'branding' && <Branding platform={data.platform} onSaved={saved} />}
          {tab === 'defaults' && <Defaults platform={data.platform} onSaved={saved} />}
          {tab === 'gst' && <GstLookup platform={data.platform} onSaved={saved} />}
          {tab === 'passwords' && <PasswordEmails />}
          {tab === 'system' && <System system={data.system} />}
        </div>
      )}
    </div>
  );
}
