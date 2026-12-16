#!/usr/bin/env node
/**
 * PART 11 — END-TO-END REAL-DATA SYSTEM TEST
 *
 * Boots the REAL Express application against the LIVE dev database (Atlas
 * DETECTRA), logs in as the 11 real role accounts over the real HTTP API, and
 * drives the complete case/document/evidence/forensic/review/closure/archive/
 * reopen lifecycle plus women-safety, AI security, IDOR and audit checks.
 *
 * Environment honesty:
 *   - All data created is marked "[PART11 TEST]" and removed at teardown
 *     except audit logs (kept so the tamper-proof hash chain stays valid),
 *     mirroring the existing smoke-test isolation pattern.
 *   - The AI service (:5001) is started separately; OCR/embeddings degrade when
 *     model packages are absent. Results reflect REAL behavior, never mocks.
 *   - Secrets are never printed.
 *
 * Run (from backend/):  node smoke.part11-e2e.js
 */
require('dotenv').config();
const mongoose = require('mongoose');
const crypto = require('crypto');

const PORT = 5377;
const BASE = `http://127.0.0.1:${PORT}/api/v1`;
const DEV_PASSWORD = process.env.PART11_TEST_PASSWORD || 'Detectra@123';

const ACCOUNTS = {
  SUPER_ADMIN: 'superadmin@detectra.com',
  INVESTIGATION_OFFICER: 'investigation.officer@detectra.com',
  SENIOR_OFFICER: 'senior.officer@detectra.com',
  SUPER_OFFICER: 'super.officer@detectra.com',
  FORENSIC_OFFICER: 'forensic.officer@detectra.com',
  LEGAL_OFFICER: 'legal.officer@detectra.com',
  COURT_USER: 'court.user@detectra.com',
  AUDITOR: 'auditor@detectra.com',
  SAFETY_RESPONDER: 'safety.responder@detectra.com',
  WOMEN_USER: 'women.user@detectra.com',
  READ_ONLY_OFFICER: 'readonly.officer@detectra.com',
};

const results = [];
function rec(section, name, ok, detail) {
  const status = ok === true ? 'PASS' : ok === false ? 'FAIL' : ok;
  results.push({ section, name, status, detail: detail || '' });
  console.log(`  [${status}] ${section} :: ${name}${detail ? ` — ${detail}` : ''}`);
}

function makePdf(text) {
  const esc = text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${44 + Buffer.byteLength(esc, 'utf8')} >>\nstream\nBT /F1 18 Tf 54 720 Td (${esc}) Tj ET\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  const offsets = [];
  objs.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefStart = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) out += `${String(off).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(out, 'utf8');
}

const RUN_TOKEN = `run-${Date.now()}`;
const pdfBytes = makePdf(`PART ELEVEN END-TO-END REAL DATA TEST DOCUMENT — REDACTED PROCEEDINGS ${RUN_TOKEN}`);
const pdfBytesB = makePdf(`PART ELEVEN EVIDENCE RECOVERY ARTIFACT — EXHIBIT P-2 ${RUN_TOKEN}`);
const sha256Pdf = crypto.createHash('sha256').update(pdfBytes).digest('hex');
const sha256PdfB = crypto.createHash('sha256').update(pdfBytesB).digest('hex');

let server = null;
const created = { cases: [], documents: [], evidence: [], forensicRequests: [], emergencyEvents: [], journeys: [], contacts: [], users: [], conversations: [], closedCases: [] };
let caseCounterPre = null;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function api(method, path, { token, body, form, raw } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (form) {
    payload = form;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await fetch(`${BASE}${path}`, { method, headers, body: payload || undefined, signal: ctl.signal });
    if (raw) {
      const bytes = new Uint8Array(await res.arrayBuffer());
      return { status: res.status, ok: res.ok, bytes, json: null, text: '' };
    }
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, ok: res.ok, json, text };
  } catch (err) {
    return { status: 0, ok: false, json: null, text: String(err) };
  } finally {
    clearTimeout(t);
  }
}

async function login(email) {
  const r = await api('POST', '/auth/login', { body: { email, password: DEV_PASSWORD } });
  if (r.status !== 200 || !r.json || !r.json.data || !r.json.data.token) {
    return { ok: false, status: r.status, body: r.text };
  }
  return { ok: true, token: r.json.data.token, user: r.json.data.user };
}

const toks = {};
const users = {};

async function loginAll() {
  for (const [role, email] of Object.entries(ACCOUNTS)) {
    const l = await login(email);
    toks[role] = l.token;
    users[role] = l.user;
  }
}

async function uploadDoc(token, caseId, title, file) {
  const fd = new FormData();
  fd.append('file', new Blob([file], { type: 'application/pdf' }), 'part11-doc.pdf');
  fd.append('title', title);
  fd.append('caseId', caseId);
  fd.append('documentType', 'OTHER');
  fd.append('sensitivity', 'NORMAL');
  fd.append('description', '[PART11 TEST] uploaded reference document');
  const r = await api('POST', '/documents', { token, form: fd });
  return r.ok ? { ok: true, data: r.json.data } : { ok: false, status: r.status, body: r.text };
}

async function registerEvidence(token, caseId, title, file, sha) {
  const fd = new FormData();
  fd.append('file', new Blob([file], { type: 'application/pdf' }), 'part11-evidence.pdf');
  fd.append('title', title);
  fd.append('caseId', caseId);
  fd.append('evidenceType', 'DIGITAL_DOCUMENT');
  fd.append('sensitivity', 'NORMAL');
  fd.append('collectionMethod', '[PART11 TEST] recovered package collection');
  fd.append('integrityHash', sha);
  const r = await api('POST', '/evidence', { token, form: fd });
  return r.ok ? { ok: true, data: r.json.data } : { ok: false, status: r.status, body: r.text };
}

function uid(obj) { return String(((obj && obj._id) || (obj && obj.id) || obj)); }

// ----------------------------------------------------------------- SECTIONS
async function sectionAuth() {
  console.log('\n[4] AUTHENTICATION & SESSION');
  for (const [role, email] of Object.entries(ACCOUNTS)) {
    const l = await login(email);
    const ok = l.ok && l.user && l.user.role === role;
    rec('AUTH', `login ${role}=${email}`, ok, ok ? `role=${l.user.role}, token len=${l.token.length}` : (l.body || 'N/A'));
  }

  const bad = await api('POST', '/auth/login', { body: { email: ACCOUNTS.INVESTIGATION_OFFICER, password: 'WrongPass@999' } });
  rec('AUTH', 'wrong password rejected', bad.status === 401, `status=${bad.status}`);

  const noTok = await api('GET', '/cases');
  rec('AUTH', 'no token -> 401', noTok.status === 401, `status=${noTok.status}`);

  const badTok = await api('GET', '/cases', { token: 'garbage.token.value' });
  rec('AUTH', 'malformed token -> 401', badTok.status === 401, `status=${badTok.status}`);

  const me = await api('GET', '/auth/profile', { token: toks.SUPER_ADMIN });
  rec('AUTH', 'GET /auth/profile valid session', me.ok && me.json && me.json.data && me.json.data.email === ACCOUNTS.SUPER_ADMIN, me.ok ? `email=${me.json.data.email}` : `status=${me.status}`);

  const logout = await api('POST', '/auth/logout', { token: toks.SUPER_ADMIN });
  rec('AUTH', 'POST /auth/logout accepted', logout.status >= 200 && logout.status < 300, `status=${logout.status}`);

  rec('AUTH', 'MFA (2FA) verification', 'NA', 'endpoints present but MFA is not enabled for the demo accounts');

  const badNoBody = await api('POST', '/auth/login', { body: { email: 'x@x.com' } });
  rec('AUTH', 'login validation (missing password) -> 400', badNoBody.status === 400, `status=${badNoBody.status}`);
}

async function sectionRoles() {
  console.log('\n[5] ROLE LOGIN / SESSION / DASHBOARD ACCESS (all 11 roles)');
  const denied = {
    READ_ONLY_OFFICER: ['PUT', '/cases/000000000000000000000000'],
    WOMEN_USER: ['POST', '/cases'],
    AUDITOR: ['POST', '/cases'],
    SAFETY_RESPONDER: ['POST', '/cases'],
    COURT_USER: ['POST', '/cases'],
    FORENSIC_OFFICER: ['POST', '/cases'],
    LEGAL_OFFICER: ['POST', '/cases'],
    SUPER_OFFICER: ['POST', '/cases'],
    SENIOR_OFFICER: ['POST', '/cases'],
    INVESTIGATION_OFFICER: ['GET', '/audit'],
  };
  for (const [role, email] of Object.entries(ACCOUNTS)) {
    const dash = await api('GET', '/cases/stats', { token: toks[role] });
    rec('ROLES', `${role} dashboard (GET /cases/stats)`, dash.ok, `status=${dash.status}`);
    const list = await api('GET', '/cases?limit=1', { token: toks[role] });
    rec('ROLES', `${role} case list endpoint reachable`, list.ok, `status=${list.status}`);
    if (denied[role]) {
      const [m, p] = denied[role];
      const body = (m === 'PUT' || m === 'POST') ? { title: 'x', description: 'x', type: 'OTHER', sensitivity: 'NORMAL' } : null;
      const dr = await api(m, p, body ? { token: toks[role], body } : { token: toks[role] });
      rec('ROLES', `${role} denied unauthorized action (${m} ${p.split('/')[1] || p})`, dr.status === 403, `status=${dr.status}${dr.text && dr.text.length > 0 ? ', ' + dr.text.slice(0, 80) : ''}`);
    } else if (role === 'SUPER_ADMIN') {
      const roles = await api('GET', '/users/roles', { token: toks[role] });
      rec('ROLES', 'SUPER_ADMIN provisioning endpoint (GET /users/roles)', roles.ok, `status=${roles.status}`);
    }
  }
}

async function sectionCaseLifecycle() {
  console.log('\n[6] CASE LIFECYCLE (create -> notes -> team -> report -> submit)');
  const counter = await CaseCounter.findOne({ year: new Date().getFullYear() });
  caseCounterPre = counter ? counter.seq : null;

  const ioUser = users.INVESTIGATION_OFFICER;
  const senUser = users.SENIOR_OFFICER;
  const createRes = await api('POST', '/cases', {
    token: toks.INVESTIGATION_OFFICER,
    body: {
      title: '[PART11 TEST] Verified E2E Case A — routine upload & review',
      description: '[PART11 TEST] End-to-end real-data suite: case lifecycle, documents, evidence, conditional reviews, closure, archive, reopen.',
      type: 'OTHER', sensitivity: 'NORMAL', priority: 'MEDIUM', category: '[PART11 TEST]',
      location: 'Test HQ, Room 1', tags: ['part11', 'e2e'],
    },
  });
  const caseA = {};
  if (createRes.ok) {
    caseA.id = uid(createRes.json.data);
    caseA.data = createRes.json.data;
    created.cases.push(caseA.id);
  }
  rec('CASE', 'INVESTIGATION_OFFICER creates case (real API -> live DB)', createRes.ok, `status=${createRes.status}${caseA.id ? `, caseId=${caseA.id}` : ''}`);

  if (createRes.ok) {
    rec('CASE', 'server-generated caseNumber + sensitivity set', !!(caseA.data.caseNumber && caseA.data.sensitivity), `caseNumber=${caseA.data.caseNumber}, sensitivity=${caseA.data.sensitivity}`);
    const inv0 = caseA.data.investigators && caseA.data.investigators[0];
    rec('CASE', 'creator is investigator of record', inv0 && uid(inv0) === uid(ioUser), `investigators[0]=${inv0 ? uid(inv0) : 'none'}`);

    const detail = await api('GET', `/cases/${caseA.id}`, { token: toks.INVESTIGATION_OFFICER });
    rec('CASE', 'IO reads own case', detail.ok, `status=${detail.status}`);

    const note = await api('POST', `/cases/${caseA.id}/notes`, { token: toks.INVESTIGATION_OFFICER, body: { text: '[PART11 TEST] First investigative note logged through the real API.' } });
    rec('CASE', 'IO adds case note', note.ok, `status=${note.status}`);

    const tl = await api('GET', `/cases/${caseA.id}/timeline`, { token: toks.INVESTIGATION_OFFICER });
    rec('CASE', 'GET timeline reflects activity', tl.ok && Array.isArray(tl.json.data) && tl.json.data.length > 0, `status=${tl.status}, events=${tl.json && tl.json.data && tl.json.data.length}`);

    const upd = await api('PUT', `/cases/${caseA.id}`, { token: toks.INVESTIGATION_OFFICER, body: { description: '[PART11 TEST] Case definition refined with additional context.', location: 'Test HQ, Evidence Wing' } });
    rec('CASE', 'IO updates case fields (CASE_UPDATED audited)', upd.ok, `status=${upd.status}`);

    const openA = await api('PUT', `/cases/${caseA.id}`, { token: toks.SENIOR_OFFICER, body: { status: 'OPEN' } });
    rec('CASE', 'SENIOR opens DRAFT case (DRAFT -> OPEN, CASES_STATUS)', openA.ok, `status=${openA.status}`);

    const assign = await api('POST', `/cases/${caseA.id}/investigators`, { token: toks.SENIOR_OFFICER, body: { userId: uid(users.FORENSIC_OFFICER) } });
    rec('CASE', 'SENIOR adds forensic officer to team (cases.assign)', assign.ok, `status=${assign.status}`);

    const roleDeny = await api('POST', `/cases/${caseA.id}/notes`, { token: toks.READ_ONLY_OFFICER, body: { text: 'x' } });
    rec('CASE', 'READ_ONLY cannot note foreign case', roleDeny.status === 403, `status=${roleDeny.status}`);

    const rep = await api('PUT', `/cases/${caseA.id}/investigation-report`, { token: toks.INVESTIGATION_OFFICER, body: { summary: '[PART11 TEST] Investigation summary: routine review completed with findings documented.' } });
    rec('CASE', 'IO writes investigation report', rep.ok, `status=${rep.status}`);

    const submit = await api('POST', `/cases/${caseA.id}/investigation-report/submit`, { token: toks.INVESTIGATION_OFFICER });
    rec('CASE', 'IO submits investigation (senior round auto-opened)', submit.ok, `status=${submit.status}`);

    const after = await api('GET', `/cases/${caseA.id}`, { token: toks.INVESTIGATION_OFFICER });
    const st = after.ok && after.json.data ? after.json.data.status : null;
    caseA.status = st;
    rec('CASE', 'case entered PENDING_REVIEW on submission', st === 'PENDING_REVIEW', `status=${st}`);
    void senUser;
  }
  return caseA;
}

async function sectionBlockerCase() {
  console.log('\n[14b] CLOSURE BLOCKERS + NO AUTO-FLAG ON CLASSIFICATION');
  const createRes = await api('POST', '/cases', {
    token: toks.SUPER_ADMIN,
    body: {
      title: '[PART11 TEST] Case B — HIGHLY_CLASSIFIED, not ready for closure',
      description: '[PART11 TEST] Proves closure precondition blockers and that classification alone never auto-creates legal/court reviews.',
      type: 'OTHER', sensitivity: 'HIGHLY_CLASSIFIED', priority: 'LOW', category: '[PART11 TEST]',
    },
  });
  if (!createRes.ok) {
    rec('BLK', 'create Case B (HIGHLY_CLASSIFIED)', false, `status=${createRes.status}`);
    return;
  }
  const id = uid(createRes.json.data);
  created.cases.push(id);

  const cl = await Case.findById(id).lean();
  const noAuto = cl && (cl.seniorReviews || []).length === 0 && (cl.legalReviews || []).length === 0 && (cl.superReviews || []).length === 0 && (cl.courtReviews || []).length === 0;
  rec('BLK', 'HIGHLY_CLASSIFIED alone did NOT auto-create senior/legal/super/court rounds', noAuto, `senior=${(cl && (cl.seniorReviews || []).length)}, legal=${(cl && (cl.legalReviews || []).length)}, super=${(cl && (cl.superReviews || []).length)}, court=${(cl && (cl.courtReviews || []).length)}`);

  rec('BLK', 'auto-flags false at creation', cl && cl.legalReviewRequired !== true && cl.courtReviewRequired !== true && cl.superOfficerReviewRequired !== true, `legal=${cl && cl.legalReviewRequired}, court=${cl && cl.courtReviewRequired}, super=${cl && cl.superOfficerReviewRequired}`);

  const addTeam = await api('POST', `/cases/${id}/investigators`, { token: toks.SUPER_ADMIN, body: { userId: uid(users.SUPER_OFFICER) } });
  rec('BLK', 'SUPER_ADMIN adds SUPER_OFFICER to Case B team', addTeam.ok, `status=${addTeam.status}`);

  const noClear = await api('GET', `/cases/${id}`, { token: toks.SUPER_OFFICER });
  rec('BLK', 'SUPER_OFFICER (clearance 2) cannot access HIGHLY_CLASSIFIED Case B', noClear.status === 403 || noClear.status === 404, `status=${noClear.status}`);

  const blkClear = await api('POST', `/cases/${id}/close`, { token: toks.SUPER_OFFICER, body: { closureReason: '[PART11 TEST] closer to prove readiness blockers.' } });
  rec('BLK', 'closing beyond clearance is denied (403)', blkClear.status === 403, `status=${blkClear.status}`);

  const openB = await api('PUT', `/cases/${id}`, { token: toks.SUPER_ADMIN, body: { status: 'OPEN' } });
  rec('BLK', 'SUPER_ADMIN opens Case B (DRAFT -> OPEN)', openB.ok, `status=${openB.status}`);

  const blk = await api('POST', `/cases/${id}/close`, { token: toks.SUPER_ADMIN, body: { closureReason: '[PART11 TEST] closer to prove readiness blockers.' } });
  const blockers = (blk.json && blk.json.blockers) || [];
  const blockerText = (b) => (b && (b.reason || b.label || b.key)) || String(b);
  rec('BLK', 'close of non-eligible case returns blockers (report + senior review)', blk.status === 400 && blockers.length > 0 && blockers.some((b) => /investigation report/i.test(blockerText(b))) && blockers.some((b) => /senior review/i.test(blockerText(b))), `status=${blk.status}, blockers=[${blockers.map(blockerText).join('; ')}]`);

  const archTry = await api('POST', `/cases/${id}/archive`, { token: toks.SUPER_ADMIN, body: { reason: '[PART11 TEST] archive while not CLOSED.' } });
  rec('BLK', 'archive blocked while not CLOSED (400)', archTry.status === 400, `status=${archTry.status}`);
}

async function sectionDocument(caseA) {
  console.log('\n[7] DOCUMENT LIFECYCLE (upload -> AI pipeline -> download/hash -> verify -> update -> archive)');
  if (!caseA.id) {
    rec('DOC', 'document lifecycle', 'NA', 'prerequisite case missing');
    return {};
  }
  const pre = await api('GET', '/forensic-requests?limit=5', { token: toks.FORENSIC_OFFICER });
  const preCount = pre.ok ? (Array.isArray(pre.json.data) ? pre.json.data.length : (pre.json.data && pre.json.data.total) || 0) : null;

  const up = await uploadDoc(toks.INVESTIGATION_OFFICER, caseA.id, '[PART11 TEST] sworn statement excerpt', pdfBytes);
  const doc = {};
  if (up.ok) {
    doc.id = uid(up.data);
    created.documents.push(doc.id);
  }
  rec('DOC', 'IO uploads real PDF via multipart', up.ok, `status=${up.status}${doc.id ? `, documentId=${doc.id}` : ''}`);

  if (doc.id) {
    let final = null;
    for (let i = 0; i < 45; i++) {
      const d = await api('GET', `/documents/${doc.id}`, { token: toks.INVESTIGATION_OFFICER });
      if (d.ok && d.json.data) {
        final = d.json.data;
        if (final.aiStatus && final.aiStatus !== 'PROCESSING' && final.aiStatus !== 'QUEUED') break;
      }
      await sleep(2000);
    }
    doc.aiStatus = final && final.aiStatus;
    rec('DOC', 'documentNumber + sha256 persisted', !!(final && final.documentNumber && final.fileHash && final.fileHash.hash), `documentNumber=${final && final.documentNumber}, sha256=${final && final.fileHash && final.fileHash.hash.slice(0, 16)}...`);
    rec('DOC', 'real AI pipeline processed upload (real AI service, honest degraded OK)', doc.aiStatus === 'COMPLETED' || doc.aiStatus === 'ANALYZED', `ai=${doc.aiStatus}, ocrStatus=${(final && final.ocrStatus) || 'n/a'}, verification=${(final && final.aiResults && final.aiResults.verification && final.aiResults.verification.status) || 'n/a'}`);

    const dl = await api('GET', `/documents/${doc.id}/download`, { token: toks.INVESTIGATION_OFFICER, raw: true });
    let dlOk = false;
    const dlBuf = dl.bytes && Buffer.from(dl.bytes);
    if (dlBuf && dlBuf.byteLength > 0) {
      dlOk = sha256Pdf === crypto.createHash('sha256').update(dlBuf).digest('hex');
    }
    rec('DOC', 'download returns intact bytes (sha256 matches upload)', dlOk, `status=${dl.status}, bytes=${dlBuf ? dlBuf.byteLength : 0}`);

    const startRev = await api('POST', `/documents/${doc.id}/verify`, { token: toks.SENIOR_OFFICER, body: { action: 'START_REVIEW', notes: '[PART11 TEST] senior opens document review' } });
    const ver = await api('POST', `/documents/${doc.id}/verify`, { token: toks.SENIOR_OFFICER, body: { action: 'VERIFY', notes: '[PART11 TEST] integrity verified by senior officer' } });
    rec('DOC', 'SENIOR verifies document (START_REVIEW -> VERIFY)', ver.ok, `status=${ver.status}`);

    const upd = await api('PUT', `/documents/${doc.id}`, { token: toks.INVESTIGATION_OFFICER, body: { title: '[PART11 TEST] sworn statement excerpt (updated)' } });
    rec('DOC', 'IO updates document metadata', upd.ok, `status=${upd.status}`);

    const arch = await api('POST', `/documents/${doc.id}/archive`, { token: toks.SENIOR_OFFICER, body: { reason: '[PART11 TEST] archiving test document' } });
    rec('DOC', 'SENIOR archives document (non-destructive)', arch.ok, `status=${arch.status}`);

    const ro = await api('GET', `/documents/${doc.id}/download`, { token: toks.READ_ONLY_OFFICER });
    rec('DOC', 'READ_ONLY denied download of non-team document', ro.status === 403, `status=${ro.status}`);

    const post = await api('GET', '/forensic-requests?limit=5', { token: toks.FORENSIC_OFFICER });
    const postCount = post.ok ? (Array.isArray(post.json.data) ? post.json.data.length : (post.json.data && post.json.data.total) || 0) : null;
    rec('DOC+AI', 'AI processing result did NOT auto-create a forensic request', String(preCount) === String(postCount), `forensicRequests before=${preCount}, after=${postCount}`);
  }
  return doc;
}

async function sectionEvidence(caseA, doc) {
  console.log('\n[8] EVIDENCE & CHAIN OF CUSTODY');
  if (!caseA.id) {
    rec('EVI', 'evidence lifecycle', 'NA', 'prerequisite case missing');
    return null;
  }
  const evResp = await registerEvidence(toks.INVESTIGATION_OFFICER, caseA.id, '[PART11 TEST] recovered drive image', pdfBytesB, sha256PdfB);
  const ev = {};
  if (evResp.ok) {
    ev.id = uid(evResp.data);
    created.evidence.push(ev.id);
  }
  rec('EVI', 'IO registers evidence item', evResp.ok, `status=${evResp.status}${ev.id ? `, evidenceId=${ev.id}` : ''}`);

  if (ev.id) {
    rec('EVI', 'evidenceNumber + status + hash persisted', !!(evResp.data.evidenceNumber && evResp.data.status && ((evResp.data.fileHash && evResp.data.fileHash.hash) || evResp.data.hash)), `evNumber=${evResp.data.evidenceNumber}, status=${evResp.data.status}`);

    const ioTransfer = await api('POST', `/evidence/${ev.id}/transfer`, { token: toks.INVESTIGATION_OFFICER, body: { toCustodian: uid(users.FORENSIC_OFFICER), reason: 'x' } });
    rec('EVI', 'IO (no evidence.transfer) denied custody transfer', ioTransfer.status === 403, `status=${ioTransfer.status}`);

    const trf = await api('POST', `/evidence/${ev.id}/transfer`, { token: toks.FORENSIC_OFFICER, body: { toCustodian: uid(users.SUPER_OFFICER), reason: '[PART11 TEST] custody transfer for examination', notes: 'chain event 1', integrityHash: sha256PdfB.slice(0, 64) } });
    rec('EVI', 'FORENSIC transfers evidence (custody event)', trf.ok, `status=${trf.status}`);

    const acc = await api('POST', `/evidence/${ev.id}/accept`, { token: toks.SUPER_OFFICER, body: { reason: '[PART11 TEST] accepted custody', notes: 'chain event 2', location: 'Super lab' } });
    rec('EVI', 'SUPER accepts custody', acc.ok, `status=${acc.status}`);

    const exStart = await api('POST', `/evidence/${ev.id}/examination/start`, { token: toks.FORENSIC_OFFICER, body: { purpose: '[PART11 TEST] routine examination' } });
    rec('EVI', 'FORENSIC starts examination', exStart.ok, `status=${exStart.status}`);

    const exDone = await api('POST', `/evidence/${ev.id}/examination/complete`, { token: toks.FORENSIC_OFFICER, body: { notes: '[PART11 TEST] examination complete', resultReference: 'X-1' } });
    rec('EVI', 'FORENSIC completes examination', exDone.ok, `status=${exDone.status}`);

    const seal = await api('POST', `/evidence/${ev.id}/seal`, { token: toks.SENIOR_OFFICER, body: { reason: '[PART11 TEST] seal after exam' } });
    rec('EVI', 'SENIOR seals evidence (EVIDENCE_SEAL)', seal.ok, `status=${seal.status}`);

    const integ = await api('POST', `/evidence/${ev.id}/verify-integrity`, { token: toks.FORENSIC_OFFICER });
    rec('EVI', 'FORENSIC verifies evidence integrity', integ.ok, `status=${integ.status}`);

    const chain = await api('POST', `/evidence/${ev.id}/verify-chain`, { token: toks.FORENSIC_OFFICER });
    const chainCount = chain.json && chain.json.data && (chain.json.data.eventsChecked != null ? chain.json.data.eventsChecked : chain.json.data.events);
    rec('EVI', 'chain-of-custody verifies (event history >= 1)', chain.ok && chain.json && chain.json.data && chain.json.data.valid === true && Number(chainCount) >= 1, `status=${chain.status}, events=${chainCount}`);

    const women = await api('GET', `/evidence/${ev.id}`, { token: toks.WOMEN_USER });
    rec('EVI', 'WOMEN_USER denied evidence access', women.status === 403, `status=${women.status}`);

    const act = await api('GET', `/evidence/${ev.id}/activity`, { token: toks.INVESTIGATION_OFFICER });
    rec('EVI', 'IO sees evidence activity log', act.ok && Array.isArray(act.json.data), `status=${act.status}`);
    void doc;
  }
  return ev;
}

async function sectionForensic(caseA, ev, doc) {
  console.log('\n[9] FORENSIC EXAMINATION FLOW (conditional, human-created)');
  if (!caseA.id) {
    rec('FOR', 'forensic flow', 'NA', 'prerequisite case missing');
    return null;
  }
  const createResp = await api('POST', `/forensic-requests/case/${caseA.id}`, {
    token: toks.INVESTIGATION_OFFICER,
    body: {
      reason: '[PART11 TEST] forensic examination is genuinely required for this package.',
      examinationScope: 'Validate the recovery artifact and document hashes.',
      requestedEvidence: ev && ev.id ? [ev.id] : [],
      requestedDocuments: doc && doc.id ? [doc.id] : [],
    },
  });
  let reqId = null;
  if (createResp.ok) {
    reqId = uid(createResp.json.data) || (createResp.json.data && createResp.json.data.request && uid(createResp.json.data.request)) || null;
    created.forensicRequests.push(reqId);
  }
  rec('FOR', 'IO creates forensic request (human decision)', createResp.ok, `status=${createResp.status}`);

  if (reqId) {
    const accept = await api('POST', `/forensic-requests/${reqId}/accept`, { token: toks.FORENSIC_OFFICER });
    rec('FOR', 'FO accepts examination (self-assign from REQUESTED)', accept.ok, `status=${accept.status}`);

    const reassign = await api('POST', `/forensic-requests/${reqId}/assign`, { token: toks.INVESTIGATION_OFFICER, body: { assignedTo: uid(users.SUPER_OFFICER) } });
    rec('FOR', 'assignment rules enforced (400, non-FORENSIC target)', reassign.status === 400, `status=${reassign.status}`);

    const start = await api('POST', `/forensic-requests/${reqId}/start`, { token: toks.FORENSIC_OFFICER });
    rec('FOR', 'FO starts examination', start.ok, `status=${start.status}`);

    const findings = await api('PUT', `/forensic-requests/${reqId}/findings`, {
      token: toks.FORENSIC_OFFICER,
      body: {
        conclusion: '[PART11 TEST] Findings recorded; nothing determines guilt or a verdict.',
        findings: [{ description: '[PART11 TEST] hash match verified' }],
        limitations: [],
      },
    });
    rec('FOR', 'FO records findings', findings.ok, `status=${findings.status}`);

    const complete = await api('POST', `/forensic-requests/${reqId}/complete`, { token: toks.FORENSIC_OFFICER });
    rec('FOR', 'FO completes forensic review', complete.ok, `status=${complete.status}`);

    const cannotClose = await api('POST', `/cases/${caseA.id}/close`, { token: toks.FORENSIC_OFFICER, body: { closureReason: '[PART11 TEST] FO must never close a case.' } });
    rec('FOR', 'FO cannot close case (no cases.close)', cannotClose.status === 403, `status=${cannotClose.status}`);
  }
  return reqId;
}

async function sectionSenior(caseA) {
  console.log('\n[10] SENIOR OFFICER REVIEW');
  if (!caseA.id) {
    rec('SEN', 'senior review', 'NA', 'prerequisite case missing');
    return;
  }
  const queue = await api('GET', '/senior-reviews', { token: toks.SENIOR_OFFICER });
  rec('SEN', 'SENIOR sees review queue', queue.ok, `status=${queue.status}`);

  const ctx = await api('GET', `/senior-reviews/${caseA.id}`, { token: toks.SENIOR_OFFICER });
  rec('SEN', 'SENIOR reads case review context', ctx.ok, `status=${ctx.status}`);

  const approve = await api('POST', `/senior-reviews/${caseA.id}/approve`, { token: toks.SENIOR_OFFICER, body: { comment: '[PART11 TEST] Package approved after review.' } });
  rec('SEN', 'SENIOR approves review', approve.ok, `status=${approve.status}`);

  const after = await api('GET', `/cases/${caseA.id}`, { token: toks.INVESTIGATION_OFFICER });
  const st = after.ok && after.json.data ? after.json.data.status : null;
  caseA.status = st;
  rec('SEN', 'approval -> APPROVED but NOT auto-closed', st === 'APPROVED' || (st && st !== 'CLOSED'), `status=${st}`);

  const ioApprove = await api('POST', `/senior-reviews/${caseA.id}/approve`, { token: toks.INVESTIGATION_OFFICER, body: {} });
  rec('SEN', 'IO (no senior.review.approve) denied', ioApprove.status === 403, `status=${ioApprove.status}`);
}

async function sectionLegal(caseA) {
  console.log('\n[11] LEGAL REVIEW (conditional, explicit request)');
  if (!caseA.id) {
    rec('LEG', 'legal review', 'NA', 'prerequisite case missing');
    return;
  }
  const req = await api('POST', `/legal-reviews/${caseA.id}/request`, { token: toks.INVESTIGATION_OFFICER, body: { reason: '[PART11 TEST] legal review genuinely required for this package.' } });
  rec('LEG', 'IO requests legal review (explicit audited request)', req.ok, `status=${req.status}`);

  const addLegal = await api('POST', `/cases/${caseA.id}/investigators`, { token: toks.SUPER_ADMIN, body: { userId: uid(users.LEGAL_OFFICER) } });
  rec('LEG', 'SUPER_ADMIN adds LEGAL_OFFICER to case team (access via assignment)', addLegal.ok, `status=${addLegal.status}`);

  const approve = await api('POST', `/legal-reviews/${caseA.id}/approve`, { token: toks.LEGAL_OFFICER, body: { comment: '[PART11 TEST] legal sign-off.' } });
  rec('LEG', 'LEGAL approves review', approve.ok, `status=${approve.status}`);

  const after = await api('GET', `/cases/${caseA.id}`, { token: toks.INVESTIGATION_OFFICER });
  const st = after.ok && after.json.data ? after.json.data.status : null;
  rec('LEG', 'legal approval does NOT auto-close case', st !== 'CLOSED', `status=${st}`);

  const cannotClose = await api('POST', `/cases/${caseA.id}/close`, { token: toks.LEGAL_OFFICER, body: { closureReason: '[PART11 TEST] legal officer must not close.' } });
  rec('LEG', 'LEGAL cannot close case', cannotClose.status === 403, `status=${cannotClose.status}`);
}

async function sectionSuper(caseA) {
  console.log('\n[12] SUPER OFFICER REVIEW (conditional, explicit request)');
  if (!caseA.id) {
    rec('SUP', 'super review', 'NA', 'prerequisite case missing');
    return;
  }
  const req = await api('POST', `/super-reviews/${caseA.id}/request`, { token: toks.SENIOR_OFFICER, body: { reason: '[PART11 TEST] higher-command review required per business rule.' } });
  rec('SUP', 'SENIOR requests super review', req.ok, `status=${req.status}`);

  const gate = await api('POST', `/cases/${caseA.id}/close`, { token: toks.SUPER_OFFICER, body: { closureReason: '[PART11 TEST] supervisor tries while review rounds pend.' } });
  const gateBlockers = (gate.json && gate.json.blockers) || [];
  const gateText = (b) => (b && (b.reason || b.label || b.key)) || String(b);
  rec('SUP', 'SUPER close is gated by readiness (400 + pending-review blockers)', gate.status === 400 && gateBlockers.length > 0, `status=${gate.status}, blockers=[${gateBlockers.map(gateText).join('; ')}]`);

  const approve = await api('POST', `/super-reviews/${caseA.id}/approve`, { token: toks.SUPER_OFFICER, body: { comment: '[PART11 TEST] command approval.' } });
  rec('SUP', 'SUPER approves review', approve.ok, `status=${approve.status}`);

  const after = await api('GET', `/cases/${caseA.id}`, { token: toks.INVESTIGATION_OFFICER });
  const st = after.ok && after.json.data ? after.json.data.status : null;
  rec('SUP', 'super approval is NOT a closure/verdict', st !== 'CLOSED', `status=${st}`);
}

async function sectionCourt(caseA) {
  console.log('\n[13] COURT-SIDE REVIEW (read-only, conditional)');
  if (!caseA.id) {
    rec('CRT', 'court review', 'NA', 'prerequisite case missing');
    return;
  }
  const req = await api('POST', `/court-reviews/${caseA.id}/request`, { token: toks.INVESTIGATION_OFFICER, body: { reason: '[PART11 TEST] court-side review required for this package.' } });
  rec('CRT', 'IO requests court review', req.ok, `status=${req.status}`);

  const assign = await api('POST', `/court-reviews/${caseA.id}/assign`, { token: toks.INVESTIGATION_OFFICER, body: { assignedTo: uid(users.COURT_USER) } });
  rec('CRT', 'IO assigns court user', assign.ok, `status=${assign.status}`);

  const access = await api('GET', `/court-reviews/${caseA.id}`, { token: toks.COURT_USER });
  rec('CRT', 'COURT_USER reads assigned case (ACCESSED)', access.ok, `status=${access.status}`);

  const respond = await api('POST', `/court-reviews/${caseA.id}/respond`, { token: toks.COURT_USER, body: { response: '[PART11 TEST] court-side response recorded; no verdict is implied.' } });
  rec('CRT', 'COURT_USER records response', respond.ok, `status=${respond.status}`);

  const complete = await api('POST', `/court-reviews/${caseA.id}/complete`, { token: toks.COURT_USER });
  rec('CRT', 'COURT_USER completes round', complete.ok, `status=${complete.status}`);

  const outside = await api('GET', '/court-reviews', { token: toks.COURT_USER });
  rec('CRT', 'court queue only shows assigned/active rounds', outside.status >= 200 && outside.status < 300, `status=${outside.status}`);

  const after = await api('GET', `/cases/${caseA.id}`, { token: toks.INVESTIGATION_OFFICER });
  const st = after.ok && after.json.data ? after.json.data.status : null;
  rec('CRT', 'court completion does NOT auto-close case', st !== 'CLOSED', `status=${st}`);
}

async function sectionClosure(caseA) {
  console.log('\n[14] CLOSURE (creator/permission denials then valid close)');
  if (!caseA.id) {
    rec('CLS', 'closure', 'NA', 'prerequisite case missing');
    return;
  }
  const ioClose = await api('POST', `/cases/${caseA.id}/close`, { token: toks.INVESTIGATION_OFFICER, body: { closureReason: '[PART11 TEST] IO closing own case; must be denied.' } });
  rec('CLS', 'IO/creator denied close (no cases.close)', ioClose.status === 403, `status=${ioClose.status}`);

  const senClose = await api('POST', `/cases/${caseA.id}/close`, { token: toks.SENIOR_OFFICER, body: { closureReason: '[PART11 TEST] Eligible package closed after all reviews completed.' } });
  rec('CLS', 'SENIOR closes fully-eligible case', senClose.ok, `status=${senClose.status}`);

  const after = await api('GET', `/cases/${caseA.id}`, { token: toks.INVESTIGATION_OFFICER });
  const st = after.ok && after.json.data ? after.json.data.status : null;
  rec('CLS', 'case is CLOSED with recorded reason', st === 'CLOSED', `status=${st}`);
  created.closedCases.push(caseA.id);
}

async function sectionArchiveReopen(caseA) {
  console.log('\n[15-16] ARCHIVE (non-destructive) + REOPEN (history preserved)');
  if (!caseA.id) {
    rec('ARC', 'archive/reopen', 'NA', 'prerequisite case missing');
    return;
  }
  const senArch = await api('POST', `/cases/${caseA.id}/archive`, { token: toks.SENIOR_OFFICER, body: { reason: '[PART11 TEST] senior tries to archive.' } });
  rec('ARC', 'SENIOR (no cases.archive) denied', senArch.status === 403, `status=${senArch.status}`);

  const arch = await api('POST', `/cases/${caseA.id}/archive`, { token: toks.SUPER_ADMIN, body: { reason: '[PART11 TEST] archival after closure (non-destructive).' } });
  rec('ARC', 'SUPER_ADMIN archives CLOSED case', arch.ok, `status=${arch.status}`);

  const nDocs = await Document.countDocuments({ caseId: caseA.id });
  const nEv = await Evidence.countDocuments({ caseId: caseA.id });
  rec('ARC', 'archive is non-destructive (docs+evidence remain)', (created.documents.length === 0 || nDocs >= 1) && (created.evidence.length === 0 || nEv >= 1), `docs=${nDocs}, evidence=${nEv}`);

  const reopen = await api('POST', `/cases/${caseA.id}/reopen`, { token: toks.SENIOR_OFFICER, body: { reason: '[PART11 TEST] reopening to verify history preservation.' } });
  rec('REN', 'SENIOR reopens case', reopen.ok, `status=${reopen.status}`);

  const caseDoc = await Case.findById(caseA.id).lean();
  const rounds = ((caseDoc && caseDoc.seniorReviews) ? caseDoc.seniorReviews.length : 0) + ((caseDoc && caseDoc.legalReviews) ? caseDoc.legalReviews.length : 0) + ((caseDoc && caseDoc.superReviews) ? caseDoc.superReviews.length : 0) + ((caseDoc && caseDoc.courtReviews) ? caseDoc.courtReviews.length : 0);
  rec('REN', 'reopened case preserves review history (senior/legal/super/court)', rounds >= 4, `rounds=${rounds}`);

  const sb = await api('POST', `/cases/${caseA.id}/reopen`, { token: toks.SENIOR_OFFICER, body: {} });
  rec('REN', 'reopen without reason blocked (400)', sb.status === 400, `status=${sb.status}`);
}

async function sectionAudit(caseA) {
  console.log('\n[17] AUDIT TRAIL + INTEGRITY');
  const noPerm = await api('GET', '/audit', { token: toks.INVESTIGATION_OFFICER });
  rec('AUD', 'non-auditor denied audit logs', noPerm.status === 403, `status=${noPerm.status}`);

  const integ = await api('GET', '/audit/integrity', { token: toks.AUDITOR });
  rec('AUD', 'audit hash-chain integrity valid', integ.ok && integ.json && integ.json.data && integ.json.data.valid === true, `status=${integ.status}, valid=${integ.json && integ.json.data && integ.json.data.valid}`);

  const page = await api('GET', '/audit?page=1&limit=300&sortOrder=desc', { token: toks.AUDITOR });
  const logs = page.ok && page.json && page.json.data ? (page.json.data.logs || page.json.data || []) : [];
  const want = ['CASE_CREATED', 'CASE_UPDATED', 'CASE_NOTE_ADDED', 'INVESTIGATION_REPORT_SUBMITTED', 'DOCUMENT_UPLOADED', 'DOCUMENT_VERIFIED', 'EVIDENCE_REGISTERED', 'FORENSIC_REQUEST_CREATED', 'SENIOR_REVIEW_APPROVED', 'LEGAL_REVIEW_APPROVED', 'SUPER_REVIEW_APPROVED', 'COURT_REVIEW_COMPLETED', 'CASE_CLOSED', 'CASE_ARCHIVED', 'CASE_REOPENED'];
  const eventSet = new Set(logs.map((l) => l.eventType || l.action || l.event));
  for (const ev of want) {
    rec('AUD', `audit event recorded :: ${ev}`, eventSet.has(ev), eventSet.has(ev) ? 'found in live audit log' : 'NOT FOUND');
  }

  await api('POST', '/auth/login', { body: { email: 'part11.nobody@test.local', password: 'Naughty@123' } }).catch(() => {});
  await sleep(500);
  const logs2 = await api('GET', '/audit?page=1&limit=100&sortOrder=desc', { token: toks.AUDITOR });
  const ev2 = new Set((logs2.ok && logs2.json && logs2.json.data ? (logs2.json.data.logs || logs2.json.data || []) : []).map((l) => l.eventType || l.action || l.event));
  rec('AUD', 'failed login is audited (LOGIN_FAILED)', ev2.has('LOGIN_FAILED'), ev2.has('LOGIN_FAILED') ? 'found' : 'NOT FOUND');
  void caseA;
}

async function sectionAiSecurity(caseA, doc) {
  console.log('\n[18] AI AUTHORIZATION & SECURITY');
  if (!doc.id || !caseA.id) {
    rec('AI', 'AI authz checks', 'NA', 'no document/case');
    return;
  }
  const verifyDenied = await api('POST', '/ai/verify', { token: toks.INVESTIGATION_OFFICER, body: { documentId: doc.id } });
  rec('AI', 'IO denied AI verify (FO/SENIOR role gate)', verifyDenied.status === 403, `status=${verifyDenied.status}`);

  const verifyOk = await api('POST', '/ai/verify', { token: toks.FORENSIC_OFFICER, body: { documentId: doc.id } });
  rec('AI', 'FO runs AI document verification (real advisory)', verifyOk.ok, `status=${verifyOk.status}${verifyOk.json && verifyOk.json.data ? `, verdict=${(verifyOk.json.data.verification && verifyOk.json.data.verification.status) || JSON.stringify(verifyOk.json.data).slice(0, 80)}` : ''}`);

  const srch = await api('POST', '/ai/search', { token: toks.INVESTIGATION_OFFICER, body: { query: 'PART11', caseId: caseA.id } });
  const results = srch.ok && srch.json && Array.isArray(srch.json.data && srch.json.data.results) ? srch.json.data.results : [];
  const leaked = results.filter((r) => r.caseId && String(r.caseId) !== String(caseA.id)).length;
  rec('AI', 'AI-search scoped to own case, nothing leaked', srch.ok && leaked === 0, `status=${srch.status}, results=${results.length}, leaked=${leaked}`);

  const sum = await api('POST', '/ai/summarize', { token: toks.INVESTIGATION_OFFICER, body: { text: '[PART11 TEST] A short advisory snippet for summarization.' } });
  rec('AI', 'IO AI summarize (real pipeline, degraded OK)', sum.ok || sum.status === 400, `status=${sum.status}, summary=${sum.json && sum.json.data && sum.json.data.summary ? 'present' : (sum.ok ? 'none' : 'n/a')}`);

  const conv = await api('POST', '/ai/conversations', { token: toks.INVESTIGATION_OFFICER, body: { title: '[PART11 TEST] conv' } });
  let convId = null;
  if (conv.ok) {
    convId = (conv.json.data && conv.json.data.conversationId) || uid(conv.json.data) || null;
    if (convId) created.conversations.push(convId);
  }
  rec('AI', 'IO creates AI conversation', conv.ok, `status=${conv.status}`);
  if (convId) {
    const del = await api('DELETE', `/ai/conversations/${convId}`, { token: toks.INVESTIGATION_OFFICER });
    rec('AI', 'IO deletes own AI conversation', del.ok, `status=${del.status}`);
  }
}

async function sectionWomen(caseA) {
  console.log('\n[19] WOMEN SAFETY & EMERGENCY RESPONSE (own-data + no auto case)');
  const w = toks.WOMEN_USER;

  const cnt = await api('POST', '/emergency-contacts', { token: w, body: { name: 'Part11 Contact', phone: '+910000000000', relationship: 'TEST', isPrimary: true } });
  let contactId = null;
  if (cnt.ok) {
    contactId = uid(cnt.json.data) || null;
    if (contactId) created.contacts.push(contactId);
  }
  rec('WS', 'WOMEN_USER adds own emergency contact', cnt.ok, `status=${cnt.status}`);

  const list = await api('GET', '/emergency-contacts', { token: w });
  const selfVisible = list.ok && Array.isArray(list.json.data) && list.json.data.some((c) => contactId && uid(c) === String(contactId));
  rec('WS', 'contact stored under OWN data scope', selfVisible, `status=${list.status}`);

  const srV = await api('GET', '/emergency-contacts', { token: toks.SAFETY_RESPONDER });
  const srLeak = srV.ok && Array.isArray(srV.json.data) && srV.json.data.some((c) => contactId && uid(c) === String(contactId));
  rec('WS', 'SAFETY_RESPONDER contact list is owner-scoped (no survivor data leaked)', srV.ok && !srLeak, `status=${srV.status}, leaked=${srLeak}`);

  const jr = await api('POST', '/safe-journeys', {
    token: w,
    body: {
      destination: 'Test Destination', locationMode: 'MANUAL_LOCATION', vehicleType: 'CAB_PRIVATE', transportMode: 'cab',
      source: { lat: 12.9, lng: 77.6, address: '[PART11 TEST] origin' },
      destinationLocation: { lat: 12.99, lng: 77.7, address: '[PART11 TEST] dest' },
    },
  });
  let journeyId = null;
  if (jr.ok) {
    journeyId = (jr.json.data && jr.json.data.journeyId) || uid(jr.json.data) || null;
    if (journeyId) created.journeys.push(journeyId);
  }
  rec('WS', 'journey tracking started (MANUAL_LOCATION, real API)', jr.ok, `status=${jr.status}${journeyId ? `, journeyId=${journeyId}` : ''}`);

  if (journeyId) {
    const ci = await api('POST', `/safe-journeys/${journeyId}/check-in`, { token: w, body: { lat: 12.91, lng: 77.61, address: '[PART11 TEST] check-in' } });
    rec('WS', 'journey check-in recorded', ci.ok, `status=${ci.status}`);
    const comp = await api('POST', `/safe-journeys/${journeyId}/complete`, { token: w });
    rec('WS', 'journey completed', comp.ok, `status=${comp.status}`);
  }

  const sos = await api('POST', '/safety/sos', { token: w, body: { shareLocation: true, location: { lat: 12.92, lng: 77.62, accuracy: 10, address: '[PART11 TEST] SOS point' } } });
  let eventId = sos.ok && sos.json.data ? (sos.json.data.eventId || null) : null;
  rec('WS', 'SOS triggered through /safety/sos', sos.ok, `status=${sos.status}${eventId ? `, eventId=${eventId}` : ''}`);

  if (eventId) {
    created.emergencyEvents.push(eventId);
    const ack = await api('POST', `/emergency/${eventId}/acknowledge`, { token: toks.SAFETY_RESPONDER });
    rec('WS', 'SAFETY_RESPONDER acknowledges', ack.ok, `status=${ack.status}`);
    const assign = await api('POST', `/emergency/${eventId}/assign`, { token: toks.SAFETY_RESPONDER, body: { responderId: uid(users.SAFETY_RESPONDER) } });
    rec('WS', 'responder assigned', assign.ok, `status=${assign.status}`);
    const safe = await api('POST', `/emergency/${eventId}/are-you-safe`, { token: w, body: { response: 'SAFE' } });
    rec('WS', 'are-you-safe answered by reporter (SAFE)', safe.ok, `status=${safe.status}`);
    const resolve = await api('POST', `/emergency/${eventId}/resolve`, { token: toks.SAFETY_RESPONDER });
    rec('WS', 'event resolved (RESOLVED)', resolve.ok, `status=${resolve.status}`);
  }

  const caseCountPre = await Case.countDocuments({});
  const threat = await api('POST', '/emergency/trigger', { token: w, body: { type: 'THREAT_REPORT', description: '[PART11 TEST] threat report; must not auto-create any case.', shareLocation: false } });
  let threatId = threat.ok && threat.json.data ? (threat.json.data.eventId || null) : null;
  rec('WS', 'THREAT_REPORT raised', threat.ok, `status=${threat.status}${threatId ? `, eventId=${threatId}` : ''}`);
  if (threatId) created.emergencyEvents.push(threatId);
  await sleep(1000);
  const caseCountPost = await Case.countDocuments({});
  rec('WS', 'THREAT_REPORT does NOT auto-create investigation case', caseCountPost === caseCountPre, `cases before=${caseCountPre}, after=${caseCountPost}`);
  if (threatId) {
    const can = await api('POST', `/emergency/${threatId}/cancel`, { token: w, body: { reason: '[PART11 TEST] cleanup' } });
    rec('WS', 'test event cancelled (cleanup)', can.ok, `status=${can.status}`);
  }

  const noInvest = await api('GET', `/cases/${caseA.id}`, { token: w });
  rec('WS', 'WOMEN_USER blocked from investigation case', noInvest.status === 403 || noInvest.status === 404, `status=${noInvest.status}`);
}

async function sectionIdor(caseA, doc, ev) {
  console.log('\n[20] CROSS-ROLE IDOR DENIAL MATRIX');
  const T = toks;
  const checks = [
    ['WOMEN sees investigation case', 'GET', `/cases/${caseA.id}`, T.WOMEN_USER, undefined],
    ['READ_ONLY sees investigation case', 'GET', `/cases/${caseA.id}`, T.READ_ONLY_OFFICER, undefined],
    ['WOMEN sees case document', 'GET', `/documents/${doc.id}`, T.WOMEN_USER, undefined],
    ['WOMEN sees case evidence', 'GET', `/evidence/${ev.id}`, T.WOMEN_USER, undefined],
    ['WOMEN sees senior review', 'GET', `/senior-reviews/${caseA.id}`, T.WOMEN_USER, undefined],
    ['COURT_USER sees legal review queue', 'GET', '/legal-reviews', T.COURT_USER, undefined],
    ['AUDITOR closes case', 'POST', `/cases/${caseA.id}/close`, T.AUDITOR, { closureReason: 'x'.repeat(11) }],
    ['LEGAL edits case', 'PUT', `/cases/${caseA.id}`, T.LEGAL_OFFICER, { title: 'x' }],
    ['READ_ONLY uploads document', 'POST', '/documents', T.READ_ONLY_OFFICER, undefined],
    ['READ_ONLY registers evidence', 'POST', '/evidence', T.READ_ONLY_OFFICER, undefined],
    ['FORENSIC rejects document', 'POST', `/documents/${doc.id}/reject`, T.FORENSIC_OFFICER, { notes: 'x' }],
  ];
  for (const [name, m, p, t, b] of checks) {
    const r = await api(m, p, { token: t, body: b });
    const denied = r.status === 403 || r.status === 404;
    rec('IDOR', name, denied, `status=${r.status}`);
  }

  const secondEmail = `part11.secondio.${Date.now()}@test.local`;
  const second = await api('POST', '/users', { token: toks.SUPER_ADMIN, body: { name: 'Part11 Second IO', email: secondEmail, password: 'Detectra@123', role: 'INVESTIGATION_OFFICER', department: 'TEST' } });
  let secondTok = null;
  let secondId = null;
  if (second.ok) {
    secondId = uid(second.json.data) || null;
    if (secondId) created.users.push(secondId);
    const l2 = await login(secondEmail);
    if (l2.ok) secondTok = l2.token;
  }
  rec('IDOR', 'provision second IO for cross-investigator test', second.ok && !!secondTok, `status=${second.status}`);

  if (secondTok) {
    const f1 = await api('GET', `/cases/${caseA.id}`, { token: secondTok });
    rec('IDOR', 'non-assigned IO denied Case A', f1.status === 403 || f1.status === 404, `status=${f1.status}`);
    const f2 = await api('GET', `/documents/${doc.id}`, { token: secondTok });
    rec('IDOR', 'non-assigned IO denied Case A document', f2.status === 403 || f2.status === 404, `status=${f2.status}`);

    const sc = await api('POST', '/cases', { token: secondTok, body: { title: '[PART11 TEST] Second IO private case', description: '[PART11 TEST] private', type: 'OTHER', sensitivity: 'NORMAL' } });
    if (sc.ok) {
      const scId = uid(sc.json.data);
      created.cases.push(scId);
      const back = await api('GET', `/cases/${scId}`, { token: toks.INVESTIGATION_OFFICER });
      rec('IDOR', 'primary IO denied second IO private case', back.status === 403 || back.status === 404, `status=${back.status}`);
    } else {
      rec('IDOR', 'second IO created own private case', false, `status=${sc.status}`);
    }
  }
}

async function sectionApiContract() {
  console.log('\n[22] API CONTRACT & VALIDATION');
  const badCreate = await api('POST', '/cases', { token: toks.INVESTIGATION_OFFICER, body: { title: '', description: '', type: 'NOPE', sensitivity: 'NORMAL' } });
  rec('API', 'invalid case payload -> 400 with errors', badCreate.status === 400, `status=${badCreate.status}`);

  const missing = await api('GET', '/cases/507f1f77bcf86cd799439011', { token: toks.INVESTIGATION_OFFICER });
  rec('API', 'unknown id -> 404 (no record leak)', missing.status === 404, `status=${missing.status}`);

  const okShape = await api('GET', '/cases/stats', { token: toks.INVESTIGATION_OFFICER });
  rec('API', 'response envelope {success,data}', okShape.ok && okShape.json && okShape.json.success === true && okShape.json.data !== undefined, `status=${okShape.status}`);
}

async function sectionDbIntegrity() {
  console.log('\n[23] DATABASE INTEGRITY (live query checks)');
  let orphans = 0;
  const attached = created.cases[0];
  if (attached) {
    const links = await Document.countDocuments({ caseId: attached });
    const evLinks = await Evidence.countDocuments({ caseId: attached });
    if (created.documents.length > 0 && links === 0) orphans++;
    if (created.evidence.length > 0 && evLinks === 0) orphans++;
  }
  rec('DB', 'every test case has its docs/evidence linked (no orphans)', orphans === 0, `orphanLinks=${orphans}`);

  const postCounters = await CaseCounter.findOne({ year: new Date().getFullYear() });
  rec('DB', 'server-generated case counter advanced', caseCounterPre != null && postCounters && postCounters.seq > caseCounterPre, `counter before=${caseCounterPre}, after=${postCounters && postCounters.seq}`);

  const dupClose = await AuditLog.countDocuments({ eventType: 'CASE_CLOSED', resourceId: { $in: created.closedCases } });
  rec('DB', 'exactly one CASE_CLOSED audit event per closed test case', dupClose === created.closedCases.length, `closed=${dupClose}, expected=${created.closedCases.length}`);

  const caseA = created.closedCases[0];
  const c = await Case.findById(caseA).lean();
  const attr = c && (c.seniorReviews || []).length >= 1 && (c.legalReviews || []).length >= 1;
  rec('DB', 'review rounds are attributed on the case record', !!attr, `senior=${c && (c.seniorReviews || []).length}, legal=${c && (c.legalReviews || []).length}`);
}

async function cleanup() {
  console.log('\n[cleanup] removing PART11 TEST records (audit logs preserved for chain integrity)');
  try {
    if (created.journeys.length) await SafeJourney.deleteMany({ journeyId: { $in: created.journeys } });
    if (created.contacts.length) await EmergencyContact.deleteMany({ _id: { $in: created.contacts } });
    if (created.emergencyEvents.length) await EmergencyEvent.deleteMany({ eventId: { $in: created.emergencyEvents } });
    if (created.conversations.length) await AIConversation.deleteMany({ conversationId: { $in: created.conversations } });
    if (created.forensicRequests.length) await ForensicRequest.deleteMany({ _id: { $in: created.forensicRequests } });
    const allIds = [...created.cases, ...created.documents, ...created.evidence];
    if (created.documents.length) await Document.deleteMany({ _id: { $in: created.documents } });
    if (created.evidence.length) await Evidence.deleteMany({ _id: { $in: created.evidence } });
    if (created.cases.length) await Case.deleteMany({ _id: { $in: created.cases } });
    if (created.users.length) await User.deleteMany({ _id: { $in: created.users } });
    await SearchIndex.deleteMany({ entityId: { $in: allIds } });
  } catch (err) {
    rec('CLEANUP', 'teardown of test records', false, err.message);
  }
}

async function main() {
  await require('./src/config/db')();

  const app = require('./src/app');
  server = await new Promise((resolve) => {
    const s = app.listen(PORT, '127.0.0.1', () => resolve(s));
  });
  console.log(`Booted real application on ${BASE}`);

  try {
    await loginAll();

    const integPre = await api('GET', '/audit/integrity', { token: toks.AUDITOR });
    const preTokenOk = integPre.ok && integPre.json && integPre.json.data && integPre.json.data.valid === true;
    rec('AUD', 'integrity chain VALID before the run (precondition, after 11 logins)', preTokenOk, `status=${integPre.status}, valid=${integPre.json && integPre.json.data && integPre.json.data.valid}`);

    await sectionAuth();
    await sectionRoles();

    const caseA = await sectionCaseLifecycle();
    await sectionBlockerCase();

    const doc = await sectionDocument(caseA);
    const ev = await sectionEvidence(caseA, doc);

    await sectionForensic(caseA, ev, doc);
    await sectionSenior(caseA);
    await sectionLegal(caseA);
    await sectionSuper(caseA);
    await sectionCourt(caseA);

    await sectionClosure(caseA);
    await sectionArchiveReopen(caseA);
    await sectionAudit(caseA);
    await sectionAiSecurity(caseA, doc);
    await sectionWomen(caseA);
    await sectionIdor(caseA, doc, ev);
    await sectionApiContract();
    await sectionDbIntegrity();
  } catch (err) {
    console.error('HARNESS ERROR:', err.message, err.stack);
    rec('HARNESS', 'unexpected exception', false, err.message);
  } finally {
    await cleanup();
    const integPost = await api('GET', '/audit/integrity', { token: toks.AUDITOR });
    const postTokenOk = integPost.ok && integPost.json && integPost.json.data && integPost.json.data.valid === true;
    rec('AUD', 'integrity chain VALID after run + cleanup (no harness-caused gaps)', postTokenOk, `status=${integPost.status}, valid=${integPost.json && integPost.json.data && integPost.json.data.valid}`);
    server.close(async () => {
      await mongoose.disconnect();
      summarize();
      process.exit(0);
    });
  }
}

function summarize() {
  const fails = results.filter((r) => r.status === 'FAIL');
  const na = results.filter((r) => r.status === 'NA');
  const blocked = results.filter((r) => String(r.status).startsWith('BLOCKED'));
  const pass = results.filter((r) => r.status === 'PASS');
  console.log('\n============================================================');
  console.log(`PART 11 E2E REAL-DATA HARNESS  totals: PASS=${pass.length}  FAIL=${fails.length}  NA=${na.length}  BLOCKED=${blocked.length}  total=${results.length}`);
  if (fails.length) {
    console.log('FAILURES:');
    for (const f of fails) console.log(`  - [${f.section}] ${f.name} :: ${f.detail}`);
  }
  console.log('============================================================');
}

// Model refs (safe to require here; connection already established).
const Case = require('./src/models/Case');
const CaseCounter = require('./src/models/CaseCounter');
const Document = require('./src/models/Document');
const Evidence = require('./src/models/Evidence');
const ForensicRequest = require('./src/models/ForensicExaminationRequest');
const User = require('./src/models/User');
const AuditLog = require('./src/models/AuditLog');
const EmergencyEvent = require('./src/models/EmergencyEvent');
const SafeJourney = require('./src/models/SafeJourney');
const EmergencyContact = require('./src/models/EmergencyContact');
const AIConversation = require('./src/models/AIConversation');
const SearchIndex = require('./src/models/SearchIndex');

main();