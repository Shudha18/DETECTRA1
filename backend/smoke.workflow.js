/* Live smoke for Module 7 (dynamic multi-level workflow & approval engine).
 * Boots the real express app, seeds throwaway users/case/document/evidence,
 * drives full approval flows over HTTP, then cleans up everything it created.
 * Run: node smoke.workflow.js   (from backend/)
 */
require('dotenv').config();
const connectDB = require('./src/config/db');

const BASE_PORT = 5199;

async function main() {
  await connectDB();

  const User = require('./src/models/User');
  const Case = require('./src/models/Case');
  const Document = require('./src/models/Document');
  const Evidence = require('./src/models/Evidence');
  const WorkflowInstance = require('./src/models/WorkflowInstance');
  const WorkflowDelegation = require('./src/models/WorkflowDelegation');
  const WorkflowDefinition = require('./src/models/WorkflowDefinition');
  const { ROLE_PERMISSIONS, ROLES } = require('./src/utils/constants');

  const suffix = `smoke${Date.now()}@capstone.local`;
  const mkUser = (role, name) => ({
    name, email: `${name}.${suffix}`, role,
    password: 'SmokePass@123',
    permissions: ROLE_PERMISSIONS[role] || [],
    isActive: true,
  });

  const users = {};
  users.super = await User.create(mkUser(ROLES.SUPER_ADMIN, 'super'));
  users.officer = await User.create(mkUser(ROLES.INVESTIGATION_OFFICER, 'officer'));
  users.senior = await User.create(mkUser(ROLES.SENIOR_OFFICER, 'senior'));
  users.super2 = await User.create(mkUser(ROLES.SUPER_OFFICER, 'super2'));
  users.senior2 = await User.create(mkUser(ROLES.SENIOR_OFFICER, 'senior2'));
  users.forensic = await User.create(mkUser(ROLES.FORENSIC_OFFICER, 'forensic'));

  const caseDoc = await Case.create({
    caseNumber: `SMOKE-${Date.now()}`,
    title: 'Module 7 live smoke case',
    description: 'throwaway',
    type: 'CRIMINAL_INVESTIGATION',
    status: 'UNDER_INVESTIGATION',
    sensitivity: 'NORMAL',
    createdBy: users.officer._id,
    assignedOfficers: [{ userId: users.officer._id, role: ROLES.INVESTIGATION_OFFICER }],
    investigators: [users.forensic._id, users.senior._id],
  });

  const doc = await Document.create({
    caseId: caseDoc._id,
    documentNumber: `DOC-SMOKE-${Date.now()}`,
    title: 'Smoke statement',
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
    evidenceNumber: `EVD-SMOKE-${Date.now()}`,
    title: 'Smoke device image',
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

  const token = {
    super: await loginFor(users.super),
    officer: await loginFor(users.officer),
    senior: await loginFor(users.senior),
    super2: await loginFor(users.super2),
    senior2: await loginFor(users.senior2),
    forensic: await loginFor(users.forensic),
  };

  try {
    /* ------------------- Flow A — standard document approval ------------------- */
    let r = await api('POST', '/workflow/start', { token: token.officer, body: { entityType: 'DOCUMENT', entityId: doc._id.toString() } });
    check('start DOCUMENT workflow returns 201', r.status === 201, JSON.stringify(r.json?.message));
    const docInstance = r.json?.data;
    check('definition selected is DOCUMENT_STANDARD', docInstance?.definitionKey === 'DOCUMENT_STANDARD', docInstance?.definitionKey);
    check('initial status NOT_STARTED + SUBMIT available', docInstance?.status === 'NOT_STARTED' && docInstance?.actionsAllowed.includes('SUBMIT'), docInstance?.status);

    const instId = docInstance._id;
    r = await api('POST', `/workflow/instances/${instId}/action`, { token: token.officer, body: { action: 'SUBMIT', notes: 'Live smoke submit' } });
    check('officer SUBMIT succeeds', r.status === 200, r.json?.message);
    check('after SUBMIT status WAITING_APPROVAL step 2', r.json?.data?.status === 'WAITING_APPROVAL' && r.json?.data?.currentStepNumber === 2, r.json?.data?.status);

    r = await api('POST', `/workflow/instances/${instId}/action`, { token: token.senior, body: { action: 'APPROVE' } });
    check('senior APPROVE succeeds', r.status === 200, r.json?.message);
    check('after senior step 3 (super)', r.json?.data?.currentStepNumber === 3, `step ${r.json?.data?.currentStepNumber}`);

    r = await api('GET', `/workflow/instances/entity/DOCUMENT/${doc._id.toString()}`, { token: token.super });
    check('getInstanceByEntity exposes step3 for super', r.status === 200 && r.json?.data?.status === 'WAITING_APPROVAL', r.json?.data?.status);

    r = await api('POST', `/workflow/instances/${instId}/action`, { token: token.super, body: { action: 'APPROVE' } });
    check('super APPROVE completes flow', r.status === 200, r.json?.message);
    check('final status APPROVED', ['APPROVED', 'COMPLETED'].includes(r.json?.data?.status), r.json?.data?.status);
    check('history has 3 immutable entries', r.json?.data?.history?.length === 3, `history ${r.json?.data?.history?.length}`);
    check('no actions remain when settled', (r.json?.data?.actionsAllowed || []).length === 0);

    /* ------------------- Flow B — forensic evidence (FORWARD) ------------------- */
    r = await api('POST', '/workflow/start', { token: token.officer, body: { entityType: 'EVIDENCE', entityId: evidence._id.toString() } });
    check('start EVIDENCE workflow 201', r.status === 201);
    check('evidence picks EVIDENCE_FORENSIC def', r.json?.data?.definitionKey === 'EVIDENCE_FORENSIC', r.json?.data?.definitionKey);
    const evId = r.json?.data?._id;

    r = await api('POST', `/workflow/instances/${evId}/action`, { token: token.officer, body: { action: 'SUBMIT' } });
    check('evidence SUBMIT ok', r.status === 200);

    r = await api('POST', `/workflow/instances/${evId}/action`, { token: token.forensic, body: { action: 'FORWARD', notes: 'Examined, no anomalies' } });
    check('forensic FORWARD succeeds', r.status === 200, r.json?.data?.status);
    check('after FORWARD waiting at step 3', r.json?.data?.status === 'WAITING_APPROVAL' && r.json?.data?.currentStepNumber === 3, `${r.json?.data?.status}/${r.json?.data?.currentStepNumber}`);

    /* ------------------- Flow C — rejection requires a reason ------------------- */
    r = await api('POST', '/workflow/start', { token: token.officer, body: { entityType: 'EVIDENCE', entityId: evidence._id.toString() } });
    check('duplicate active instance rejected (409)', r.status === 409, `${r.status} ${r.json?.message}`);

    const evidence2 = await Evidence.create({
      caseId: caseDoc._id, evidenceNumber: `EVD-SMOKE2-${Date.now()}`,
      title: 'Smoke second item', evidenceType: 'DEVICE_IMAGE', mimeType: 'image/png',
      fileSize: 300, fileHash: { hash: `c0ffee2${Date.now()}` }, collectedBy: users.officer._id,
      createdBy: users.officer._id, sensitivity: 'NORMAL', status: 'REGISTERED',
    });
    r = await api('POST', '/workflow/start', { token: token.officer, body: { entityType: 'EVIDENCE', entityId: evidence2._id.toString() } });
    const ev2Id = r.json?.data?._id;
    await api('POST', `/workflow/instances/${ev2Id}/action`, { token: token.officer, body: { action: 'SUBMIT' } });
    r = await api('POST', `/workflow/instances/${ev2Id}/action`, { token: token.forensic, body: { action: 'FORWARD' } });
    check('forensic FORWARD on reject-target ok', r.status === 200, r.json?.data?.status);

    r = await api('POST', `/workflow/instances/${ev2Id}/action`, { token: token.senior, body: { action: 'REJECT' } });
    check('REJECT without reason rejected (400)', r.status === 400, r.json?.message);
    r = await api('POST', `/workflow/instances/${ev2Id}/action`, { token: token.senior, body: { action: 'REJECT', notes: 'n', reason: 'Insufficient chain documentation' } });
    check('REJECT with reason succeeds', r.status === 200);
    check('evidence2 final status REJECTED', r.json?.data?.status === 'REJECTED', r.json?.data?.status);

    /* ------------------- Flow D — delegation + scope enforce ------------------- */
    // evidence is now at step 4 (SUPER_OFFICER). A second senior holds WORKFLOW_APPROVE
    // but cannot naturally cover a SUPER_OFFICER step, so delegation to senior2 proves:
    // in-scope approve works, out-of-scope (another entity) is 403, and revoke
    // immediately removes coverage.
    const evidence3 = await Evidence.create({
      caseId: caseDoc._id, evidenceNumber: `EVD-SMOKE3-${Date.now()}`,
      title: 'Smoke third item', evidenceType: 'DEVICE_IMAGE', mimeType: 'image/png',
      fileSize: 400, fileHash: { hash: `c0ffee3${Date.now()}` }, collectedBy: users.officer._id,
      createdBy: users.officer._id, sensitivity: 'NORMAL', status: 'REGISTERED',
    });
    r = await api('POST', '/workflow/start', { token: token.officer, body: { entityType: 'EVIDENCE', entityId: evidence3._id.toString() } });
    const ev3Id = r.json?.data?._id;
    await api('POST', `/workflow/instances/${ev3Id}/action`, { token: token.officer, body: { action: 'SUBMIT' } });
    await api('POST', `/workflow/instances/${ev3Id}/action`, { token: token.forensic, body: { action: 'FORWARD' } });
    await api('POST', `/workflow/instances/${ev3Id}/action`, { token: token.senior, body: { action: 'APPROVE' } });
    r = await api('GET', `/workflow/instances/${ev3Id}`, { token: token.senior });
    check('evidence3 waiting at step 4', r.status === 200 && r.json?.data?.currentStepNumber === 4, `step ${r.json?.data?.currentStepNumber}`);

    r = await api('POST', `/workflow/instances/${evId}/action`, { token: token.senior, body: { action: 'APPROVE' } });
    check('senior approves evidence step 3', r.status === 200, r.json?.data?.status);

    r = await api('POST', '/workflow/delegations', {
      token: token.super2,
      body: { toUser: users.senior2._id.toString(), entityType: 'EVIDENCE', entityId: evidence._id.toString(), actions: ['APPROVE'], reason: 'live smoke delegation' },
    });
    check('create delegation succeeds', r.status === 201, r.json?.message);
    const delId = r.json?.data?._id;

    r = await api('GET', '/workflow/delegations', { token: token.senior2 });
    check('delegate sees delegation in list', r.status === 200 && (r.json?.data || []).some((d) => String(d._id) === String(delId)));

    r = await api('POST', `/workflow/instances/${evId}/action`, { token: token.senior2, body: { action: 'APPROVE' } });
    check('delegate approves in-scope step 4', r.status === 200 && ['APPROVED', 'COMPLETED'].includes(r.json?.data?.status), `HTTP ${r.status} ${JSON.stringify(r.json?.message)} status=${r.json?.data?.status}`);
    check('delegatedFrom recorded', r.json?.data?.history?.some((h) => h.delegatedFrom), 'history has delegatedFrom');

    r = await api('POST', `/workflow/instances/${ev3Id}/action`, { token: token.senior2, body: { action: 'APPROVE' } });
    check('delegate blocked out-of-scope (403)', r.status === 403, r.json?.message);

    r = await api('POST', `/workflow/delegations/${delId}/revoke`, { token: token.super2 });
    check('revoke delegation succeeds', r.status === 200, r.json?.message);

    r = await api('POST', `/workflow/instances/${ev3Id}/action`, { token: token.senior2, body: { action: 'APPROVE' } });
    check('delegate blocked after revoke (403)', r.status === 403, r.json?.message);

    r = await api('POST', `/workflow/instances/${ev3Id}/action`, { token: token.super2, body: { action: 'APPROVE' } });
    check('super2 completes evidence3 flow', r.status === 200 && ['APPROVED', 'COMPLETED'].includes(r.json?.data?.status), r.json?.data?.status);

    r = await api('GET', '/workflow/instances/pending', { token: token.senior });
    check('pending list loads for senior', r.status === 200 && Array.isArray(r.json?.data?.instances));

    /* ------------------- cleanup + summary ------------------- */
    const defsToRemove = await WorkflowDefinition.find({ createdAt: { $gte: new Date(Date.now() - 120000) } });
    const allUsers = [users.super, users.officer, users.senior, users.super2, users.senior2, users.forensic];
    const allEntities = [caseDoc, doc, evidence, evidence2, evidence3];
    await WorkflowInstance.deleteMany({ caseId: caseDoc._id });
    await WorkflowDelegation.deleteMany({ $or: [{ fromUser: { $in: allUsers.map((u) => u._id) } }, { toUser: { $in: allUsers.map((u) => u._id) } }] });
    await WorkflowDefinition.deleteMany({ _id: { $in: defsToRemove.map((d) => d._id) } });
    await Promise.all([
      Case.deleteMany({ _id: caseDoc._id }),
      Document.deleteMany({ _id: doc._id }),
      Evidence.deleteMany({ _id: { $in: [evidence._id, evidence2._id, evidence3._id] } }),
    ]);
    await User.deleteMany({ _id: { $in: allUsers.map((u) => u._id) } });
    const AuditLog = require('./src/models/AuditLog');
    await AuditLog.deleteMany({ 'metadata.userId': { $in: allUsers.map((u) => String(u._id)) } });

    server.close();
    console.log(`\n=== MODULE 7 LIVE SMOKE: ${passes.length} passed, ${fails.length} failed ===`);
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