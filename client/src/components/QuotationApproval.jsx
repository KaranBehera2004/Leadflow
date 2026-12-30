import { useEffect, useState } from 'react';
import { ShieldCheck, ShieldOff } from 'lucide-react';
import { api } from '../lib/api';
import { useApp, useToast } from '../lib/context';
import { cx } from './ui';

// The switch for quotation approval, for the Business Admin: on the Quotations page, in Quotation design and in
// Settings. On, the team's quotations wait for the Business Admin; off, whoever prepares a quotation finalises it.
// It works at once, for everyone. Discounts have an approval of their own, which this never changes.

const WHO = [
  { value: 'all', label: 'Agents and Operational Managers', text: 'Everyone sends their quotations to the Business Admin.' },
  { value: 'agents', label: 'Agents only', text: 'Agents send their quotations to the Business Admin. Operational Managers finalise their own.' },
];

export default function QuotationApproval() {
  const { business, permissions, refreshWorkspace, bumpData, dataVersion } = useApp();
  const toast = useToast();
  const [saving, setSaving] = useState(''); // the choice on its way to the server, shown already
  const [waiting, setWaiting] = useState(0);
  const settings = business.quotationSettings || {};
  const approval = saving || settings.approval || 'agents';
  const on = approval !== 'none';
  const allowed = Boolean(permissions?.canApproveQuotations);

  // Quotations sent before it was switched off are still there to approve or finalise.
  useEffect(() => {
    if (on || !allowed) return undefined;
    let live = true;
    api.quotations.summary().then((summary) => { if (live) setWaiting(summary.toApprove); }).catch(() => {});
    return () => { live = false; };
  }, [on, allowed, business._id, dataVersion]);

  if (!allowed) return null;
  const save = async (next) => {
    if (next === approval) return;
    setSaving(next);
    try {
      await api.settings.update({ quotationSettings: { approval: next } });
      await refreshWorkspace();
      bumpData();
      toast(next === 'none' ? 'Quotation approval is off. Discounts still need approval.' : `Quotation approval is on for ${next === 'all' ? 'Agents and Operational Managers' : 'Agents'}.`);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setSaving('');
    }
  };

  return (
    <section className={cx('qa', on ? 'is-on' : 'is-off')} aria-label="Quotation approval">
      <span className="qa-icon" aria-hidden="true">{on ? <ShieldCheck size={20} /> : <ShieldOff size={20} />}</span>
      <div className="qa-text">
        <strong>Quotation approval is {on ? 'on' : 'off'}</strong>
        <p>{on ? `${WHO.find((who) => who.value === approval)?.text} Only approved ones can be downloaded and sent.` : 'Agents and Operational Managers finalise their own quotations, without waiting. Discounts still need approval.'}</p>
        {on && (
          <div className="bi-choices" role="radiogroup" aria-label="Whose quotations need approval">
            {WHO.map((who) => (
              <button key={who.value} type="button" role="radio" aria-checked={approval === who.value} className={cx(approval === who.value && 'on')} disabled={Boolean(saving)} onClick={() => save(who.value)}>{who.label}</button>
            ))}
          </div>
        )}
        {!on && waiting > 0 && <p className="qa-waiting">{waiting === 1 ? '1 quotation is' : `${waiting} quotations are`} still waiting. You can approve {waiting === 1 ? 'it' : 'them'}, or whoever sent {waiting === 1 ? 'it' : 'them'} can finalise {waiting === 1 ? 'it' : 'them'} now.</p>}
      </div>
      <button type="button" role="switch" aria-checked={on} aria-label="Quotation approval" className="qa-switch" disabled={Boolean(saving)} onClick={() => save(on ? 'none' : settings.approvalFor || 'agents')}>
        <span>{on ? 'On' : 'Off'}</span>
        <span className={cx('switch', on && 'on')} aria-hidden="true"><span /></span>
      </button>
    </section>
  );
}
