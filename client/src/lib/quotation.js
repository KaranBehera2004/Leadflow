import { CheckCircle2, Clock3, FilePen, RotateCcw } from 'lucide-react';

// Quotations on the screens: their statuses, numbers and who may do what.
// The server decides (server/src/routes/quotations.js); these only choose what to show.

/** Whether the Business Admin has switched quotation approval off (components/QuotationApproval.jsx). */
export const approvalOff = (business) => business?.quotationSettings?.approval === 'none';

export const QUOTATION_STATUS = {
  draft: { label: 'Draft', tone: 'neutral', icon: FilePen },
  pending: { label: 'Waiting for approval', short: 'Waiting', tone: 'warning', icon: Clock3 },
  changes: { label: 'Changes requested', short: 'Changes', tone: 'danger', icon: RotateCcw },
  approved: { label: 'Approved', tone: 'success', icon: CheckCircle2 },
};

const idOf = (user) => String(user?._id || user || '');
/** How a quotation's status is shown. A final one nobody had to approve is "Finalised", by whoever finalised it. */
export function statusOf(quotation) {
  const status = QUOTATION_STATUS[quotation.status] || QUOTATION_STATUS.draft;
  const alone = quotation.status === 'approved' && idOf(quotation.submittedBy) && idOf(quotation.submittedBy) === idOf(quotation.reviewedBy);
  return alone ? { ...status, label: 'Finalised' } : status;
}

/** QT-0007, or QT-0007-R2 from the second revision on. */
export function quotationNumber(business, quotation) {
  if (!quotation) return '';
  const prefix = business?.quotationSettings?.numberPrefix ?? 'QT-';
  return `${prefix}${String(quotation.number || 0).padStart(4, '0')}${quotation.revision ? `-R${quotation.revision}` : ''}`;
}

/** The newest approved version, which is what Download gives. */
export const latestVersion = (quotation) => quotation?.versions?.at?.(-1) || null;

const HISTORY_TEXT = {
  created: 'Started the quotation',
  submitted: 'Sent it for approval',
  approved: 'Approved it',
  changes: 'Sent it back for changes',
  withdrawn: 'Withdrew it from approval',
  revised: 'Started a new revision',
  reset: 'Back to draft: the quote lines changed',
};

// A quotation is approved only straight after it was sent for approval. Final any other way, it was finalised.
const approvedAt = (history, index) => history[index]?.action === 'approved' && history[index - 1]?.action === 'submitted';
/** What happened at one step of the history, in words. */
export const historyText = (history, index) => (history[index].action === 'approved' && !approvedAt(history, index)
  ? 'Finalised it' : HISTORY_TEXT[history[index].action] || history[index].action);
/** How one of the final versions came about: "Approved" or "Finalised". */
export function versionWord(quotation, version) {
  const history = quotation.history || [];
  const index = history.findIndex((event) => event.action === 'approved' && event.revision === version.revision);
  return index < 0 || approvedAt(history, index) ? 'Approved' : 'Finalised';
}

/** What saving new lines does to a quotation that is waiting or final. needsApproval: this person's quotations do. */
export function afterNewLines(quotation, needsApproval) {
  if (quotation.status !== 'approved') return needsApproval ? 'It is waiting for approval and will need to be sent again.' : 'It is waiting for approval, and goes back to draft.';
  return needsApproval
    ? 'Its next revision starts, which needs approval again. The approved one stays downloadable.'
    : 'Its next revision starts, to be finalised again. The one there is now stays downloadable.';
}

/** Placeholders the introduction can use, filled in on the PDF. */
export const INTRO_PLACEHOLDERS = ['{contact}', '{customer}', '{subject}', '{business}'];
