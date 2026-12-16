export const ACTIVE_FORENSIC_STATUSES = ['REQUESTED', 'ASSIGNED', 'IN_EXAMINATION', 'FINDINGS_RECORDED'];

export function latestRound(rounds) {
  if (!Array.isArray(rounds) || rounds.length === 0) return null;
  return rounds
    .slice()
    .sort(
      (a, b) =>
        new Date(b.submittedAt || b.requestedAt || 0) -
        new Date(a.submittedAt || a.requestedAt || 0)
    )[0];
}

export function hasActiveForensicRequest(activeByCase, caseId) {
  if (!caseId) return false;
  return Boolean(activeByCase && activeByCase.get && activeByCase.get(String(caseId)));
}

/**
 * Determine the next responsible role/authorized stage for a case after the
 * mandatory Senior Officer (supervisory) approval moves it to APPROVED.
 *
 * Derived from the real, implementation-backed conditional stages — forensic
 * examination requests (outside the case document itself), and the legal /
 * higher-command / court-side review flags that are only ever set by an
 * explicit audited request. When none apply, the actual next authorized stage
 * is the final decision & closure (readiness-gated, human-only).
 */
export function nextStageAfterApproval(caseDoc, activeByCase) {
  if (hasActiveForensicRequest(activeByCase, caseDoc._id || caseDoc.caseId)) {
    return {
      role: 'FORENSIC_OFFICER',
      stage: 'FORENSIC',
      why: 'A forensic examination request is active for this case.',
    };
  }
  if (caseDoc.legalReviewRequired && latestRound(caseDoc.legalReviews)?.status !== 'APPROVED') {
    return {
      role: 'LEGAL_OFFICER',
      stage: 'LEGAL',
      why: 'Legal review was requested and has not been approved.',
    };
  }
  if (
    caseDoc.superOfficerReviewRequired &&
    latestRound(caseDoc.superReviews)?.status !== 'APPROVED'
  ) {
    return {
      role: 'SUPER_OFFICER',
      stage: 'SUPER',
      why: 'Higher-command review was escalated and is not yet approved.',
    };
  }
  if (caseDoc.courtReviewRequired && latestRound(caseDoc.courtReviews)?.status !== 'COMPLETED') {
    return {
      role: 'COURT_USER',
      stage: 'COURT',
      why: 'Court-side review is active and not yet completed.',
    };
  }
  return {
    role: 'CLOSING_OFFICER',
    stage: 'CLOSE',
    why: 'No further specialist review is required — the next authorized stage is the final decision and closure.',
  };
}

/**
 * Who actually owns the current work for a case right now, based on its live
 * status and conditional review/forensic state (not hardcoded).
 */
export function currentOwner(caseDoc, activeByCase) {
  const meta = { caseNumber: caseDoc.caseNumber, caseTitle: caseDoc.title, caseId: caseDoc._id };
  switch (caseDoc.status) {
    case 'PENDING_REVIEW':
      return { role: 'SENIOR_OFFICER', stage: 'SENIOR', why: 'An investigation submission is awaiting senior approval.', ...meta };
    case 'UNDER_INVESTIGATION':
      return { role: 'INVESTIGATION_OFFICER', stage: 'INVESTIGATE', why: 'Further investigation is being conducted before resubmission.', ...meta };
    case 'APPROVED': {
      const next = nextStageAfterApproval(caseDoc, activeByCase);
      return { ...next, ...meta };
    }
    case 'REJECTED':
      return { role: 'SENIOR_OFFICER', stage: 'REOPEN', why: 'The submission was rejected — reopening requires a senior or command role with a recorded reason.', ...meta };
    case 'ON_HOLD':
      return { role: 'SENIOR_OFFICER', stage: 'HOLD', why: 'A held case needs a senior/command decision to proceed.', ...meta };
    case 'OPEN':
      return { role: 'INVESTIGATION_OFFICER', stage: 'OPEN', why: 'An open case is ready for investigation action.', ...meta };
    default:
      return null;
  }
}

/**
 * Dashboard-wide "who should login next": aggregate the current owner of every
 * case in scope and return the role holding the most pending work, with up to
 * three exemplar cases so the answer is traceable to real case state.
 */
export function aggregateNextLogin(cases, activeByCase) {
  const tally = new Map();
  for (const c of cases || []) {
    const owner = currentOwner(c, activeByCase);
    if (!owner) continue;
    const entry = tally.get(owner.role) || { role: owner.role, count: 0, why: owner.why, cases: [] };
    entry.count += 1;
    if (entry.cases.length < 3) entry.cases.push(c);
    tally.set(owner.role, entry);
  }
  const ranked = Array.from(tally.values())
    .map((e) => ({ ...e, cases: e.cases.slice(0, 3) }))
    .sort((a, b) => b.count - a.count);
  return ranked.length ? ranked[0] : null;
}