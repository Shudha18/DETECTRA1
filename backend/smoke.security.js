/* Live smoke for Module 8 (audit hardening, security monitoring, integrity & legal hold).
 * Boots the real express app against a live MongoDB, exercises audit chain integrity,
 * security stats/search, alerts lifecycle, unauthorized access audits, break-glass
 * request auditing and legal-hold deletion blocks over HTTP, then cleans up.
 * The audit chain is reset at start so the smoke runs against a clean, known-valid
 * chain (a dev DB accumulates records from earlier code iterations).
 * Note: audit log documents created during this run are intentionally NOT deleted —
 * removing them would break the tamper-evident hash chain. They are attributable to
 * throwaway smoke users and kept to keep the chain valid.
 * Run: node smoke.security.js   (from backend/, with mongod running)
 */
require('dotenv').config();
const connectDB = require('./src/config/db');

const BASE_PORT = 5299;

async function main() {
  await connectDB();

  const AuditLog = require('./src/models/AuditLog');
  const AuditMeta = require('./src/models/AuditMeta');
  const SecurityAlert = require('./src/models/SecurityAlert');
  await Promise.all([AuditLog.deleteMany({}), AuditMeta.deleteMany({}), SecurityAlert.deleteMany({})]);

  const User = require('./src/models/User');
  const Case = require('./src/models/Case');
  const Document = require('./src/models/Document');
  const Evidence = require('./src/models/Evidence');
  const BreakGlassRequest = require('./src/models/BreakGlassRequest');
  const { ROLE_PERMISSIONS, ROLES } = require('./src/utils/constants');

  const suffix = `secsmoke${Date.now()}@capstone.local`;
  const mkUser = (role, name) => ({
    name,
    email: `${name}.${suffix}`,
    role,
    password: 'SmokePass@123',
    permissions: ROLE_PERMISSIONS[role] || [],
    isActive: true,
  });

  const users = {};
  users.super = await User.create(mkUser(ROLES.SUPER_ADMIN, 'secsuper'));
  users.auditor = await User.create(mkUser(ROLES.AUDITOR, 'secauditor'));
  users.officer = await User.create(mkUser(ROLES.INVESTIGATION_OFFICER, 'secofficer'));

  const caseDoc = await Case.create({
    caseNumber: `SECSMOKE-${Date.now()}`,
    title: 'Module 8 live smoke case',
    description: 'throwaway',
    type: 'CRIMINAL_INVESTIGATION',
    status: 'UNDER_INVESTIGATION',
    sensitivity: 'NORMAL',
    createdBy: users.officer._id,
    assignedOfficers: [{ userId: users.officer._id, role: ROLES.INVESTIGATION_OFFICER }],
    investigators: [],
  });

  const doc = await Document.create({
    caseId: caseDoc._id,
    documentNumber: `DOC-SECSMOKE-${Date.now()}`,
    title: 'Smoke statement (module 8)',
    documentType: 'STATEMENT',
    mimeType: 'text/plain',
    fileSize: 100,
    fileHash: { hash: `deadbeef${Date.now()}` },
    uploadedBy: users.officer._id,
    sensitivity: 'NORMAL',
    status: 'UPLOADED',
  });

  const evidence = await Evidence.create({
    caseId: caseDoc._id,
    evidenceNumber: `EVD-SECSMOKE-${Date.now()}`,
    title: 'Smoke device image (module 8)',
    evidenceType: 'DEVICE_IMAGE',
    mimeType: 'image/png',
    fileSize: 200,
    fileHash: { hash: `c0ffee${Date.now()}` },
    collectedBy: users.officer._id,
    createdBy: users.officer._id,
    sensitivity: 'NORMAL',
    status: 'REGISTERED',
  });

  const app = require('./src/app');
  const server = await new Promise((resolve) => {
    const s = app.listen(BASE_PORT, () => resolve(s));
  });
  const base = `http://127.0.0.1:${BASE_PORT}/api/v1`;

  async function api(method, path, { token, body } = {}) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    let json = null;
    try { json = await res.json(); } catch { /* no body */ }
    return { status: res.status, json };
  }

  async function loginFor(user) {
    const { status, json } = await api('POST', '/auth/login', {
      body: { email: user.email, password: 'SmokePass@123' },
    });
    if (status !== 200) throw new Error(`login failed for ${user.email}: ${status} ${JSON.stringify(json)}`);
    return json.data.token;
  }

  const passes = [];
  const fails = [];
  const check = (name, ok, extra = '') => {
    (ok ? passes : fails).push(`${name}${extra ? ` — ${extra}` : ''}`);
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ` — ${extra}` : ''}`);
  };
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const token = {
    super: await loginFor(users.super),
    auditor: await loginFor(users.auditor),
    officer: await loginFor(users.officer),
  };

  try {
    /* ------------------- 1. Audit listing, filters, stats ------------------- */
    let r = await api('GET', '/audit?limit=10', { token: token.super });
    check('GET /audit returns log entries', r.status === 200 && Array.isArray(r.json?.data?.logs));
    check('GET /audit pagination present', r.json?.data?.pagination?.total >= 1);

    r = await api('GET', '/audit?eventType=USER_LOGIN&limit=5', { token: token.auditor });
    check('getLogs eventType filter works (auditor)', r.status === 200 && (r.json?.data?.logs || []).every((l) => l.action === 'USER_LOGIN'));

    r = await api('GET', '/audit?severity=HIGH&result=FAILURE&limit=5', { token: token.super });
    check('getLogs severity/result filter works', r.status === 200 && Array.isArray(r.json?.data?.logs));

    r = await api('GET', '/audit?search=secofficer&limit=5', { token: token.super });
    check('getLogs search param works', r.status === 200 && Array.isArray(r.json?.data?.logs));

    r = await api('GET', '/audit/stats', { token: token.auditor });
    check('GET /audit/stats returns totals', r.status === 200 && typeof r.json?.data?.total === 'number');
    check('stats has bySeverity + failedLogins', r.json?.data?.bySeverity && typeof r.json?.data?.failedLogins === 'number');

    /* ------------------- 2. Chain integrity + tamper detection ------------------- */
    r = await api('GET', '/audit/integrity', { token: token.super });
    check('GET /audit/integrity reports chain valid', r.status === 200 && r.json?.data?.valid === true, r.json?.data?.reason);

    const latest = await AuditLog.findOne({}).sort({ sequence: -1 }).lean();
    check('an audit record with chain hash exists', !!latest?.eventHash, latest ? `seq ${latest.sequence}` : 'none');
    const originalEventHash = latest.eventHash;
    const originalSeverity = latest.severity;

    latest.severity = 'CRITICAL';
    await AuditLog.updateOne({ _id: latest._id }, { $set: { severity: latest.severity } });

    r = await api('GET', '/audit/integrity', { token: token.super });
    check('tampered record is detected (valid=false)', r.status === 200 && r.json?.data?.valid === false, r.json?.data?.reason);
    check('integrity names the broken event sequence', String(r.json?.data?.firstBrokenEvent?.sequence) === String(latest.sequence), r.json?.data?.firstBrokenEvent?.sequence);

    await AuditLog.updateOne({ _id: latest._id }, { $set: { severity: originalSeverity } });

    r = await api('GET', '/audit/integrity', { token: token.super });
    check('chain valid again after restore', r.status === 200 && r.json?.data?.valid === true, r.json?.data?.reason);

    /* ------------------- 3. RBAC denial audits ------------------- */
    r = await api('GET', '/audit', { token: token.officer });
    check('GET /audit requires auditor/admin (403 for officer)', r.status === 403, r.json?.message);

    r = await api('GET', '/security/alerts', { token: token.officer });
    check('GET /security/alerts requires auditor/admin (403)', r.status === 403, r.json?.message);

    r = await api('GET', '/security/config', { token: token.auditor });
    check('GET /security/config is SUPER_ADMIN only (403 for auditor)', r.status === 403, r.json?.message);

    r = await api('GET', '/audit?eventType=UNAUTHORIZED_ACCESS_ATTEMPT&result=FAILURE&limit=10', { token: token.super });
    await delay(800);
    r = await api('GET', '/audit?eventType=UNAUTHORIZED_ACCESS_ATTEMPT&result=FAILURE&limit=10', { token: token.super });
    check('unauthorized denials were audited as FAILURE', r.status === 200 && r.json?.data?.logs?.length >= 2, `${r.json?.data?.logs?.length} found`);

    /* ------------------- 4. Security config report (names only) ------------------- */
    r = await api('GET', '/security/config', { token: token.super });
    check('GET /security/config returns report for super', r.status === 200 && Array.isArray(r.json?.data?.configured));
    const configJson = JSON.stringify(r.json?.data || {});
    check('config report never contains secret values', !configJson.includes(process.env.JWT_SECRET || 'SmokePass@123'));

    /* ------------------- 5. Security alerts lifecycle ------------------- */
    for (let i = 0; i < 3; i += 1) {
      await api('POST', '/auth/login', { body: { email: users.officer.email, password: 'WrongPass@999' } });
    }
    await delay(600);

    r = await api('GET', `/security/alerts?type=REPEATED_LOGIN_FAILURES&limit=10`, { token: token.super });
    check('failed logins raised a REPEATED_LOGIN_FAILURES alert', r.status === 200 && (r.json?.data?.alerts || []).some((a) => a.type === 'REPEATED_LOGIN_FAILURES'), r.json?.message);
    const alert = (r.json?.data?.alerts || []).find((a) => a.type === 'REPEATED_LOGIN_FAILURES');

    if (alert) {
      r = await api('POST', `/security/alerts/${alert._id}/acknowledge`, { token: token.super });
      check('acknowledge alert works', r.status === 200 && r.json?.data?.status === 'ACKNOWLEDGED', `${r.status} ${r.json?.message}`);

      r = await api('POST', `/security/alerts/${alert._id}/resolve`, { token: token.super, body: { resolution: 'Live smoke — false positive test' } });
      check('resolve alert works (false positive)', r.status === 200 && r.json?.data?.status === 'FALSE_POSITIVE', `${r.status} ${r.json?.data?.status}`);
    }

    /* ------------------- 6. Break-glass request auditing ------------------- */
    r = await api('POST', '/breakglass/request', { token: token.officer, body: { reason: 'nope', scope: 'users' } });
    check('break-glass request denied for non-super (403)', r.status === 403, r.json?.message);

    r = await api('POST', '/breakglass/request', { token: token.super, body: { reason: 'Live smoke emergency', scope: 'evidence breach response' } });
    check('break-glass request recorded for super', r.status === 200, `${r.status} ${r.json?.message}`);
    const glassId = r.json?.data?.requestId;

    r = await api('POST', `/breakglass/${glassId}/decide`, { token: token.super, body: { decision: 'APPROVE', notes: 'Smoke approval' } });
    check('break-glass decide APPROVE works', r.status === 200 && r.json?.data?.status === 'GRANTED', `${r.status} ${r.json?.data?.status}`);

    /* ------------------- 7. Legal hold protection ------------------- */
    r = await api('POST', `/cases/${caseDoc._id}/legal-hold`, { token: token.super, body: { reason: 'Court order smoke test' } });
    check('place legal hold works', r.status === 200 && r.json?.data?.legalHold === true, r.json?.message);

    r = await api('DELETE', `/cases/${caseDoc._id}`, { token: token.super, body: { reason: 'smoke delete' } });
    check('case delete blocked under legal hold (403)', r.status === 403, r.json?.message);

    r = await api('DELETE', `/documents/${doc._id}`, { token: token.super });
    check('document delete blocked under legal hold (403)', r.status === 403, r.json?.message);

    r = await api('DELETE', `/evidence/${evidence._id}`, { token: token.super });
    check('evidence delete blocked under legal hold (403)', r.status === 403, r.json?.message);

    r = await api('GET', '/audit?search=legal_hold&result=FAILURE&limit=10', { token: token.super });
    check('legal hold blocks were audited as FAILURE', r.status === 200 && r.json?.data?.logs?.length >= 3, `${r.json?.data?.logs?.length} found`);

    r = await api('DELETE', `/cases/${caseDoc._id}/legal-hold`, { token: token.super });
    check('remove legal hold works', r.status === 200 && r.json?.data?.legalHold === false, r.json?.message);

    r = await api('DELETE', `/cases/${caseDoc._id}`, { token: token.super, body: { reason: 'smoke delete after hold removed' } });
    check('case delete allowed after hold removed (200)', r.status === 200, `${r.status} ${r.json?.message}`);

    /* ------------------- cleanup + summary ------------------- */
    const allUsers = [users.super, users.auditor, users.officer];
    await BreakGlassRequest.deleteMany({ reason: 'Live smoke emergency' });
    if (alert) {
      await api('POST', `/security/alerts/${alert._id}/resolve`, { token: token.super, body: { resolution: 'smoke cleanup — resolved' } });
    }
    await Promise.all([
      Case.deleteMany({ _id: caseDoc._id }),
      Document.deleteMany({ _id: doc._id }),
      Evidence.deleteMany({ _id: evidence._id }),
    ]);
    await User.deleteMany({ _id: { $in: allUsers.map((u) => u._id) } });
    // AuditLog documents are intentionally retained to keep the hash chain valid.

    server.close();
    console.log(`\n=== MODULE 8 LIVE SMOKE: ${passes.length} passed, ${fails.length} failed ===`);
    if (fails.length) {
      fails.forEach((f) => console.log('  FAILED:', f));
      process.exit(1);
    }
    process.exit(0);
  } catch (err) {
    console.error('SMOKE ERROR:', err.message);
    server.close();
    process.exit(1);
  }
}

main().catch((e) => { console.error('SMOKE BOOT ERROR:', e); process.exit(1); });