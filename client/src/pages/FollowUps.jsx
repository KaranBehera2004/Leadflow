import { useEffect, useState } from 'react';
import { AlarmClock, CalendarCheck2, CalendarClock, CalendarOff, CalendarRange, CheckCheck, Mail, MessageCircle, Phone } from 'lucide-react';
import { api } from '../lib/api';
import { useApp, useToast } from '../lib/context';
import { count, customerName, followUpState, followUpText, inr, leadNo, personName, relative, showNumber } from '../lib/format';
import { emailReady } from '../lib/email';
import { navigate } from '../lib/router';
import { ActivityComposer } from '../components/Activity';
import EmailSend from '../components/EmailSend';
import WhatsAppCall from '../components/WhatsAppCall';
import WhatsAppSend, { whatsappReady } from '../components/WhatsAppSend';
import { Avatar, Button, EmptyState, Modal, Notice, PageHeader, PriorityBadge, Segmented, Spinner, StagePill, cx } from '../components/ui';
import LeadDetail from './LeadDetail';

const BUCKETS = [
  { id: 'overdue', label: 'Overdue', icon: AlarmClock, empty: 'Nothing overdue. Nice work.' },
  { id: 'today', label: 'Today', icon: CalendarClock, empty: 'No follow-ups left for today.' },
  { id: 'upcoming', label: 'Upcoming', icon: CalendarRange, empty: 'Nothing planned yet. Schedule follow-ups from a lead.' },
  { id: 'none', label: 'Not scheduled', icon: CalendarOff, empty: 'Every open lead has a follow-up.' },
];

const waLink = (phone) => `https://wa.me/${String(phone || '').replace(/\D/g, '').replace(/^(\d{10})$/, '91$1')}`;

function DoneModal({ lead, onClose, onSaved }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const submit = async (body) => {
    setBusy(true);
    try {
      await api.leads.log(lead._id, { ...body, nextFollowUpAt: body.nextFollowUpAt ?? null, followUpNote: body.followUpNote ?? '' });
      toast(body.nextFollowUpAt ? 'Saved — next follow-up scheduled' : 'Saved — follow-up done');
      onSaved();
      onClose();
      return true;
    } catch (err) {
      toast(err.message, 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={`Follow-up with ${customerName(lead.customer)}`} subtitle={`${leadNo(lead.number)} · ${lead.title}`} onClose={onClose} size="md">
      {lead.followUpNote && <Notice tone="info" title="Planned">{lead.followUpNote}</Notice>}
      <ActivityComposer onSubmit={submit} busy={busy} autoFocus nextLabel="Plan the next follow-up" submitLabel="Save" />
      <p className="field-hint">Saving without a next follow-up clears it — the lead then shows under “Not scheduled”.</p>
    </Modal>
  );
}

export default function FollowUps() {
  const { business, permissions, route, dataVersion, bumpData, stageOf } = useApp();
  const [bucket, setBucket] = useState('overdue');
  const [scope, setScope] = useState(permissions.isManager ? '' : 'me');
  const [lists, setLists] = useState(null);
  const [error, setError] = useState('');
  const [doing, setDoing] = useState(null);
  // The phone button calls on WhatsApp from this browser when WhatsApp is connected (components/WhatsAppCall.jsx).
  const [calling, setCalling] = useState(null);
  const [messaging, setMessaging] = useState(null);
  const canCall = whatsappReady(business, permissions);
  const canEmail = emailReady(business, permissions);
  const [emailing, setEmailing] = useState(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all(BUCKETS.map((item) => api.leads.list({ follow: item.id, sort: item.id === 'none' ? 'updated' : 'followup', limit: 100, assignedTo: scope })))
      .then((results) => {
        if (cancelled) return;
        const next = Object.fromEntries(BUCKETS.map((item, index) => [item.id, results[index]]));
        setLists(next);
        setError('');
        setBucket((current) => (lists ? current : BUCKETS.find((item) => next[item.id].total > 0)?.id || 'today'));
      })
      .catch((err) => { if (!cancelled) setError(err.message); });
    return () => { cancelled = true; };
  }, [dataVersion, scope]); // eslint-disable-line react-hooks/exhaustive-deps

  const current = lists?.[bucket];
  const info = BUCKETS.find((item) => item.id === bucket);

  return (
    <div className="followups-page">
      <PageHeader
        title="Follow-ups"
        subtitle="Open leads by when they need your attention"
        actions={permissions.isManager && (
          <Segmented size="sm" value={scope} onChange={setScope} options={[{ value: '', label: 'Everyone' }, { value: 'me', label: 'Mine' }]} />
        )}
      />
      {error && <Notice tone="danger" title="Follow-ups could not load">{error}</Notice>}
      {!lists ? <Spinner /> : (
        <>
          <div className="bucket-row" role="tablist">
            {BUCKETS.map((item) => (
              <button key={item.id} type="button" role="tab" aria-selected={bucket === item.id} className={cx('bucket', `bucket-${item.id}`, bucket === item.id && 'active')} onClick={() => setBucket(item.id)}>
                <item.icon size={18} />
                <span>{item.label}</span>
                <strong>{count(lists[item.id].total)}</strong>
              </button>
            ))}
          </div>

          {current.leads.length ? (
            <ul className="follow-list">
              {current.leads.map((lead) => {
                const state = followUpState(lead.nextFollowUpAt);
                const phone = lead.customer?.phone;
                return (
                  <li key={lead._id} className={cx('follow-item', state)}>
                    <div className="fi-when">
                      {lead.nextFollowUpAt ? (
                        <>
                          <strong>{followUpText(lead.nextFollowUpAt)}</strong>
                          <small>{relative(lead.nextFollowUpAt)}</small>
                        </>
                      ) : <><strong>Not scheduled</strong><small>updated {relative(lead.updatedAt)}</small></>}
                    </div>
                    <button type="button" className="fi-main" onClick={() => navigate(`/followups/${lead._id}`)}>
                      <span className="fi-cust">{customerName(lead.customer)}{lead.customer?.companyName && lead.customer?.contactName ? <small> · {lead.customer.contactName}</small> : null}</span>
                      <span className="fi-title"><span className="lead-no">{leadNo(lead.number)}</span>{lead.title}</span>
                      {lead.followUpNote && <span className="fi-note">{lead.followUpNote}</span>}
                    </button>
                    <div className="fi-meta">
                      <StagePill stage={stageOf(lead.stage)} size="sm" />
                      {lead.priority === 'hot' && <PriorityBadge priority="hot" />}
                      {lead.value > 0 && <span className="fi-value">{inr(lead.value)}</span>}
                      {permissions.isManager && lead.assignedTo && <Avatar name={personName(lead.assignedTo)} photo={lead.assignedTo.photo} size="xs" />}
                    </div>
                    <div className="fi-actions">
                      {phone && (canCall
                        ? <button type="button" className="icon-btn" onClick={() => setCalling(lead)} title={`WhatsApp call ${showNumber(lead.customer.whatsapp || phone)}`} aria-label={`Call ${customerName(lead.customer)} on WhatsApp`}><Phone size={16} /></button>
                        : <a className="icon-btn" href={`tel:${phone}`} title={`Call ${phone}`} aria-label={`Call ${phone}`}><Phone size={16} /></a>)}
                      {phone && <a className="icon-btn icon-btn-wa" href={waLink(lead.customer.whatsapp || phone)} target="_blank" rel="noreferrer" title="WhatsApp" aria-label="Open WhatsApp"><MessageCircle size={16} /></a>}
                      {canEmail && lead.customer?.email && <button type="button" className="icon-btn" onClick={() => setEmailing(lead)} title={`Email ${lead.customer.email}`} aria-label={`Email ${customerName(lead.customer)}`}><Mail size={16} /></button>}
                      <Button size="sm" variant="secondary" icon={CheckCheck} onClick={() => setDoing(lead)}>Log &amp; plan next</Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="card"><EmptyState icon={bucket === 'overdue' ? CalendarCheck2 : info.icon} title={info.empty} /></div>
          )}
          {current.total > current.leads.length && <p className="muted small">Showing the first {current.leads.length} of {count(current.total)}.</p>}
        </>
      )}
      {doing && <DoneModal lead={doing} onClose={() => setDoing(null)} onSaved={bumpData} />}
      {calling && (
        <WhatsAppCall kind="lead" id={calling._id} customer={calling.customer} to={calling.customer?.whatsapp || calling.customer?.phone}
          onClose={() => setCalling(null)} onEnded={bumpData}
          onWhatsApp={() => { setMessaging(calling); setCalling(null); }}
          onLog={() => { setDoing(calling); setCalling(null); }} />
      )}
      {messaging && <WhatsAppSend lead={messaging} onClose={() => setMessaging(null)} onSent={bumpData} />}
      {emailing && <EmailSend lead={emailing} onClose={() => setEmailing(null)} onSent={bumpData} />}
      {route.page === 'followups' && route.id && <LeadDetail id={route.id} onClose={() => navigate('/followups')} onChanged={bumpData} />}
    </div>
  );
}
