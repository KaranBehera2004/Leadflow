import { CheckCircle2, Clock3, FilePen, RotateCcw } from 'lucide-react';

// Quotations on the screens: their statuses, numbers and who may do what.
// The server decides (server/src/routes/quotations.js); these only choose what to show.

export const QUOTATION_STATUS = {
  draft: { label: 'Draft', tone: 'neutral', icon: FilePen },
  pending: { label: 'Waiting for approval', short: 'Waiting', tone: 'warning', icon: Clock3 },
  changes: { label: 'Changes requested', short: 'Changes', tone: 'danger', icon: RotateCcw },
  approved: { label: 'Approved', tone: 'success', icon: CheckCircle2 },
};

/** QT-0007, or QT-0007-R2 from the second revision on. */
export function quotationNumber(business, quotation) {
  if (!quotation) return '';
  const prefix = business?.quotationSettings?.numberPrefix ?? 'QT-';
  return `${prefix}${String(quotation.number || 0).padStart(4, '0')}${quotation.revision ? `-R${quotation.revision}` : ''}`;
}

/** The newest approved version, which is what Download gives. */
export const latestVersion = (quotation) => quotation?.versions?.at?.(-1) || null;

/** What happened, in words, for the history list. */
export const HISTORY_TEXT = {
  created: 'Started the quotation',
  submitted: 'Sent it for approval',
  approved: 'Approved it',
  changes: 'Sent it back for changes',
  withdrawn: 'Withdrew it from approval',
  revised: 'Started a new revision',
  reset: 'Back to draft: the quote lines changed',
};

/** Placeholders the introduction can use, filled in on the PDF. */
export const INTRO_PLACEHOLDERS = ['{contact}', '{customer}', '{subject}', '{business}'];
