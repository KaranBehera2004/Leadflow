import { useState } from 'react';
import { Check, RotateCcw, X } from 'lucide-react';
import { api } from '../lib/api';
import { useApp, useToast } from '../lib/context';
import { dateTime, personName } from '../lib/format';
import { hasDiscount } from '../lib/quote';
import { Badge, Button, Modal, TextArea } from './ui';

export const discountBlocked = (lead) => hasDiscount(lead.items, lead.discount) && lead.discountApproval?.status !== 'approved';
const STATUS = { pending: ['warning', 'Discount approval pending'], approved: ['success', 'Discount approved'], rejected: ['danger', 'Discount rejected'], not_required: ['warning', 'Discount approval required'] };

export function DiscountApproval({ lead, canEdit = false, onSaved }) {
  const { user, permissions, bumpData } = useApp();
  const toast = useToast();
  const [action, setAction] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!hasDiscount(lead.items, lead.discount)) return null;
  const approval = lead.discountApproval || {};
  const status = approval.status || 'not_required';
  const [tone, label] = STATUS[status] || STATUS.not_required;
  const requester = approval.requestedBy;
  const canReview = permissions.isOwner || user.role === 'operational_manager'
    && String(requester?.reportsTo?._id || requester?.reportsTo) === user._id && requester?._id !== user._id;
  const submit = async (chosen) => {
    setBusy(true); setError('');
    try {
      const result = await api.discounts.review(lead._id, chosen, note);
      onSaved?.(result); bumpData(); setAction(''); setNote('');
      toast(chosen === 'approve' ? 'Discount approved. The lead can proceed to quotation.' : chosen === 'reject' ? 'Discount rejected. Quotation remains blocked.' : 'Discount submitted for approval.');
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  return <>
    <section className={`discount-approval approval-${tone}`} aria-label="Discount approval">
      <div className="discount-approval-copy">
        <Badge tone={tone} dot>{label}</Badge>
        <p>{status === 'approved' ? `Authorised by ${personName(approval.reviewedBy) || 'Business Admin'}. Ready for quotation.`
          : status === 'rejected' ? 'Update the pricing or resubmit the request. Quotation remains blocked.'
            : 'Waiting for the member’s Operational Manager or Business Admin. Quotation is blocked until approval.'}</p>
        {requester && <small>Requested by {personName(requester)}{approval.requestedAt ? ` · ${dateTime(approval.requestedAt)}` : ''}</small>}
        {approval.reviewNote && <p className="approval-note">{approval.reviewNote}</p>}
      </div>
      <div className="discount-approval-actions">
        {status === 'pending' && canReview && <><Button size="sm" variant="secondary" icon={X} onClick={() => { setAction('reject'); setNote(''); setError(''); }}>Reject</Button><Button size="sm" icon={Check} onClick={() => { setAction('approve'); setNote(''); setError(''); }}>Approve discount</Button></>}
        {['rejected', 'not_required'].includes(status) && canEdit && <Button size="sm" variant="secondary" icon={RotateCcw} loading={busy} onClick={() => submit('submit')}>Submit for approval</Button>}
      </div>
      {error && !action && <p className="form-error">{error}</p>}
    </section>
    {action && <Modal title={action === 'approve' ? 'Approve discount' : 'Reject discount'} size="sm" onClose={() => !busy && setAction('')}
      subtitle={action === 'approve' ? 'Approve the current prices and discounts for quotation.' : 'Tell the member what needs to change.'}
      footer={<><Button variant="secondary" disabled={busy} onClick={() => setAction('')}>Cancel</Button><Button loading={busy} disabled={action === 'reject' && !note.trim()} onClick={() => submit(action)}>{action === 'approve' ? 'Approve discount' : 'Reject discount'}</Button></>}>
      <TextArea label={action === 'reject' ? 'Reason' : 'Approval note (optional)'} required={action === 'reject'} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />
      {error && <p className="form-error">{error}</p>}
    </Modal>}
  </>;
}
