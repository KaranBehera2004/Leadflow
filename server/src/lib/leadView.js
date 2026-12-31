// A lead as the screens get it: its customer, owner, creator, activity people and quotation people filled in.
export const PEOPLE = 'firstName lastName role reportsTo photo';

export async function populateLead(lead) {
  await lead.populate([
    { path: 'customer' },
    { path: 'assignedTo', select: `${PEOPLE} email phone` },
    { path: 'createdBy', select: PEOPLE },
    { path: 'discountApproval.requestedBy', select: PEOPLE },
    { path: 'discountApproval.reviewedBy', select: PEOPLE },
    { path: 'activities.actor', select: PEOPLE },
    { path: 'quotation.createdBy', select: PEOPLE },
    { path: 'quotation.submittedBy', select: PEOPLE },
    { path: 'quotation.reviewedBy', select: PEOPLE },
    { path: 'quotation.history.by', select: PEOPLE },
    { path: 'quotation.versions.approvedBy', select: PEOPLE },
  ]);
  return lead;
}
