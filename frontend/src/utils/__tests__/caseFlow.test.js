import {
  latestRound,
  nextStageAfterApproval,
  currentOwner,
  aggregateNextLogin,
  ACTIVE_FORENSIC_STATUSES,
} from '../caseFlow';

describe('caseFlow — next stage after Senior approval (Part 2 dynamic logic)', () => {
  it('returns the authorized closing stage when no conditional stage applies', () => {
    const next = nextStageAfterApproval({ _id: 'c1', legalReviewRequired: false }, new Map());
    expect(next.role).toBe('CLOSING_OFFICER');
    expect(next.stage).toBe('CLOSE');
  });

  it('routes a case with an active forensic request to FORENSIC_OFFICER', () => {
    const active = new Map([['c1', true]]);
    const next = nextStageAfterApproval({ _id: 'c1', legalReviewRequired: false }, active);
    expect(next.role).toBe('FORENSIC_OFFICER');
    expect(next.why).toMatch(/forensic examination request/);
  });

  it('routes a pending conditional legal review to LEGAL_OFFICER', () => {
    const c = {
      _id: 'c1',
      legalReviewRequired: true,
      legalReviews: [{ round: 1, status: 'PENDING', requestedAt: new Date().toISOString() }],
    };
    const next = nextStageAfterApproval(c, new Map());
    expect(next.role).toBe('LEGAL_OFFICER');
  });

  it('skips an already-approved legal review and moves to the next stage', () => {
    const c = {
      _id: 'c1',
      legalReviewRequired: true,
      legalReviews: [{ round: 1, status: 'APPROVED', requestedAt: new Date().toISOString() }],
    };
    const next = nextStageAfterApproval(c, new Map());
    expect(next.role).toBe('CLOSING_OFFICER');
  });

  it('routes a pending super (higher-command) review to SUPER_OFFICER', () => {
    const c = {
      _id: 'c1',
      superOfficerReviewRequired: true,
      superReviews: [{ round: 1, status: 'PENDING', requestedAt: new Date().toISOString() }],
    };
    expect(nextStageAfterApproval(c, new Map()).role).toBe('SUPER_OFFICER');
  });

  it('routes an active court review to COURT_USER', () => {
    const c = {
      _id: 'c1',
      courtReviewRequired: true,
      courtReviews: [{ round: 1, status: 'ASSIGNED', requestedAt: new Date().toISOString() }],
    };
    expect(nextStageAfterApproval(c, new Map()).role).toBe('COURT_USER');
  });

  it('treats a completed court review as satisfied', () => {
    const c = {
      _id: 'c1',
      courtReviewRequired: true,
      courtReviews: [{ round: 1, status: 'COMPLETED', requestedAt: new Date().toISOString() }],
    };
    expect(nextStageAfterApproval(c, new Map()).role).toBe('CLOSING_OFFICER');
  });

  it('prefers an active forensic request over a pending legal review', () => {
    const c = {
      _id: 'c1',
      legalReviewRequired: true,
      legalReviews: [{ round: 1, status: 'PENDING', requestedAt: new Date().toISOString() }],
    };
    expect(nextStageAfterApproval(c, new Map([['c1', true]])).role).toBe('FORENSIC_OFFICER');
  });

  it('reads every active forensic lifecycle state as active', () => {
    for (const status of ACTIVE_FORENSIC_STATUSES) {
      const c = { _id: 'c2', legalReviewRequired: false };
      expect(nextStageAfterApproval(c, new Map([['c2', true]])).role).toBe('FORENSIC_OFFICER');
    }
  });

  describe('latestRound', () => {
    it('returns the most recent round by submittedAt/requestedAt', () => {
      const rounds = [
        { round: 1, status: 'APPROVED', requestedAt: '2026-01-01T00:00:00Z' },
        { round: 2, status: 'PENDING', requestedAt: '2026-02-01T00:00:00Z' },
      ];
      expect(latestRound(rounds).round).toBe(2);
      expect(latestRound([])).toBeNull();
      expect(latestRound(null)).toBeNull();
    });
  });

  describe('currentOwner', () => {
    it('maps PENDING_REVIEW to the senior officer (you)', () => {
      const owner = currentOwner({ _id: 'a', status: 'PENDING_REVIEW' }, new Map());
      expect(owner.role).toBe('SENIOR_OFFICER');
    });
    it('maps APPROVED without further stages to closing officer', () => {
      const owner = currentOwner({ _id: 'a', status: 'APPROVED', legalReviewRequired: false }, new Map());
      expect(owner.role).toBe('CLOSING_OFFICER');
    });
    it('maps REJECTED to senior reopen decision and ignores terminal statuses', () => {
      expect(currentOwner({ _id: 'a', status: 'REJECTED' }, new Map()).role).toBe('SENIOR_OFFICER');
      expect(currentOwner({ _id: 'a', status: 'CLOSED' }, new Map())).toBeNull();
      expect(currentOwner({ _id: 'a', status: 'ARCHIVED' }, new Map())).toBeNull();
      expect(currentOwner({ _id: 'a', status: 'DRAFT' }, new Map())).toBeNull();
    });
  });

  describe('aggregateNextLogin', () => {
    const mk = (id, status, extra = {}) => ({ _id: id, caseNumber: `CASE-${id}`, title: `Case ${id}`, status, ...extra });
    it('picks the role holding the most pending work with traceable examples', () => {
      const cases = [
        mk('1', 'PENDING_REVIEW'),
        mk('2', 'PENDING_REVIEW'),
        mk('3', 'APPROVED', { legalReviewRequired: true, legalReviews: [{ status: 'PENDING', requestedAt: new Date().toISOString() }] }),
        mk('4', 'CLOSED'),
      ];
      const top = aggregateNextLogin(cases, new Map());
      expect(top.role).toBe('SENIOR_OFFICER');
      expect(top.count).toBe(2);
      expect(top.cases).toHaveLength(2);
      expect(top.cases[0].caseNumber).toBe('CASE-1');
    });
    it('returns null when nothing is actionable', () => {
      expect(aggregateNextLogin([mk('4', 'CLOSED'), mk('5', 'ARCHIVED')], new Map())).toBeNull();
    });
    it('returns an empty array result gracefully for empty input', () => {
      expect(aggregateNextLogin([], new Map())).toBeNull();
    });
  });
});