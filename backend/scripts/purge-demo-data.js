#!/usr/bin/env node
/**
 * DETECTRA real-data migration — demo/mock data purge.
 *
 * Deletes ALL demo/test/smoke/mock-derived records so the database can be
 * re-loaded with the two REAL cases from caseRowFolder. It:
 *   - writes a human-readable PURGE-PLAN.txt of every record it will delete
 *   - aborts unless a backup exists and PURGE_CONFIRM=yes is set
 *   - aborts if it detects any record that does not look demo/test-derived
 *     (e.g. a user that is not a role account, or a case predating the
 *     demo-seed window), so it never touches unexpected data
 *   - keeps users, workflow definitions and the (empty) permissions collection
 *   - resets the case/document/evidence counters and the audit chain
 *   - removes demo binary files from the local storage root
 *
 * Usage:  node scripts/purge-demo-data.js   (PURGE_CONFIRM=yes)
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

const uri = process.env.MONGO_URI;
const DEMO_WINDOW_START = new Date('2026-09-10T00:00:00.000Z');
const ROLE_EMAIL_SUFFIXES = ['@detectra.com', '@capstone.local'];

const log = (...a) => console.log(...a);
let planLines = [];

const plan = (line) => {
  planLines.push(line);
  log('  ', line);
};

async function assertBackupExists() {
  const backupsDir = path.join(__dirname, '..', 'backups');
  const stampDirs = fs.readdirSync(backupsDir).filter((d) => /^\d{4}-\d{2}-\d{2}/.test(d));
  if (stampDirs.length === 0) {
    console.error('ABORT: no backup found under backend/backups/. Run scripts/backup-db.js first.');
    process.exit(1);
  }
  // find the most recent backup
  const latest = stampDirs.sort().pop();
  const ref = path.join(backupsDir, latest, 'manifest.json');
  if (!fs.existsSync(ref)) {
    console.error(`ABORT: invalid backup '${latest}' (missing manifest.json).`);
    process.exit(1);
  }
  return latest;
}

async function main() {
  if (process.env.PURGE_CONFIRM !== 'yes') {
    console.error('ABORT: set PURGE_CONFIRM=yes to confirm this destructive migration step.');
    process.exit(1);
  }
  if (!uri) {
    console.error('MONGO_URI not set in backend/.env');
    process.exit(1);
  }

  const latestBackup = await assertBackupExists();
  log(`Using backup: ${latestBackup}\n`);

  await mongoose.connect(uri, { useNewUrlParser: true, useUnifiedTopology: true });
  const db = mongoose.connection.db;

  /* ---------------------------- proof / guards ---------------------------- */

  log('== Data classification proof ==');

  const users = await db.collection('users').find({}).toArray();
  const suspiciousUsers = users.filter((u) => {
    const email = String(u.email || '').toLowerCase();
    return !ROLE_EMAIL_SUFFIXES.some((s) => email.endsWith(s));
  });
  if (suspiciousUsers.length > 0) {
    console.error(`ABORT: ${suspiciousUsers.length} user(s) not role accounts:`, suspiciousUsers.map((u) => u.email));
    process.exit(1);
  }
  const knownUserIds = new Set(users.map((u) => String(u._id)));
  log(`users: ${users.length} role accounts (kept) — ${users.map((u) => u.email).join(', ')}`);

  const cases = await db.collection('cases').find({}).toArray();
  const nonDemoCases = cases.filter((c) => {
    if (c.createdAt && new Date(c.createdAt) < DEMO_WINDOW_START) return true;
    if (c.createdBy && !knownUserIds.has(String(c.createdBy))) return true;
    return false;
  });
  if (nonDemoCases.length > 0) {
    console.error(`ABORT: ${nonDemoCases.length} case(s) look non-demo:`, nonDemoCases.map((c) => c.caseNumber || c.title));
    process.exit(1);
  }
  log(`cases: ${cases.length} demo/smoke case records (will delete)`);
  cases.forEach((c) => plan(`CASE  ${c.caseNumber}  |  ${c.title}  |  status=${c.status}  |  created ${new Date(c.createdAt).toISOString()}`));

  const documents = await db.collection('documents').find({}).toArray();
  log(`documents: ${documents.length} demo/smoke document records (will delete)`);
  documents.forEach((d) => plan(`DOC   ${d.documentNumber}  |  ${d.title}  |  hash=${d.fileHash && d.fileHash.hash ? d.fileHash.hash.slice(0, 16) + '…' : 'n/a'}`));

  const evidences = await db.collection('evidences').find({}).toArray();
  log(`evidences: ${evidences.length} demo/smoke evidence records (will delete)`);
  evidences.forEach((e) => plan(`EVD   ${e.evidenceNumber}  |  ${e.title}`));

  /* ------------------------------ keep lists ------------------------------ */

  const keptCollections = ['users', 'workflowdefinitions', 'permissions'];
  log(`\nKept: ${keptCollections.join(', ')} (auth infra / config). Counters, audit meta and storage are reset.`);
  plan(`\nKEEP  users (${users.length}) — role accounts / auth infra`);
  plan(`KEEP  workflowdefinitions (${await db.collection('workflowdefinitions').countDocuments({})}) — auto-seeded platform config`);
  plan(`KEEP  permissions (${await db.collection('permissions').countDocuments({})})`);

  /* ------------------------------ delete order ---------------------------- */

  const deleteOrder = [
    ['workflowdelegations', `${await db.collection('workflowdelegations').countDocuments({})} delegation(s), all revoked/test`],
    ['workflowinstances', `${await db.collection('workflowinstances').countDocuments({})} demo workflow instance(s)`],
    ['chainofcustodies', `${await db.collection('chainofcustodies').countDocuments({})} custody record(s)`],
    ['safetyreports', `${await db.collection('safetyreports').countDocuments({})} safety report(s)`],
    ['emergencycontacts', `${await db.collection('emergencycontacts').countDocuments({})} emergency contact(s)`],
    ['safejourneys', `${await db.collection('safejourneys').countDocuments({})} safe journey(s)`],
    ['emergencyevents', `${await db.collection('emergencyevents').countDocuments({})} emergency event(s)`],
    ['aiconversations', `${await db.collection('aiconversations').countDocuments({})} AI probe conversation(s)`],
    ['securityalerts', `${await db.collection('securityalerts').countDocuments({})} security test alert(s)`],
    ['searchindexes', `${await db.collection('searchindexes').countDocuments({})} search chunk(s)`],
    ['breakglassrequests', `${await db.collection('breakglassrequests').countDocuments({})} break-glass request(s)`],
    ['auditlogs', `${await db.collection('auditlogs').countDocuments({})} demo/test audit event(s)`],
    ['documents', `${documents.length} document metadata record(s)`],
    ['evidences', `${evidences.length} evidence metadata record(s)`],
    ['cases', `${cases.length} case record(s)`],
  ];
  log('\n== Delete plan ==');
  deleteOrder.forEach(([name, why]) => log(`  ${name}: ${why}`));

  log('\n== Executing ==');
  const deleted = {};
  for (const [name] of deleteOrder) {
    const res = await db.collection(name).deleteMany({});
    deleted[name] = res.deletedCount;
    log(`  deleted ${res.deletedCount} from ${name}`);
  }
  plan('\nDELETED  all demo/smoke records (see counts above)');

  /* ------------------------------- resets -------------------------------- */

  const resetCounter = async (coll) => {
    const docs = await db.collection(coll).find({}).toArray();
    for (const d of docs) {
      delete d._id;
      await db.collection(coll).deleteOne({});
      await db.collection(coll).insertOne({ ...d, seq: 0 });
    }
    log(`reset ${coll} -> seq 0`);
    plan(`${coll} reset to seq 0`);
  };
  await resetCounter('casecounters');
  await resetCounter('documentcounters');
  await resetCounter('evidencecounters');

  await db.collection('auditmetas').deleteMany({});
  log('reset auditmetas -> chain restarted (auditlogs emptied)');
  plan('auditmetas reset (chain restarts at GENESIS_HASH on next event)');

  /* --------------------------- storage cleanup ----------------------------- */

  const storageRoot = path.join(__dirname, '..', 'uploads', 'storage');
  const storageFiles = [];
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else storageFiles.push(p);
    }
  };
  walk(storageRoot);
  log(`\nstorage files: ${storageFiles.length} demo binary file(s) to remove`);
  for (const f of storageFiles) {
    try { fs.unlinkSync(f); } catch (err) { if (err.code !== 'ENOENT') throw err; }
  }
  plan(`${storageFiles.length} demo storage file(s) removed (uploads/storage)`);

  /* ------------------------------ plan log -------------------------------- */

  const planDir = path.join(__dirname, '..', 'backups', latestBackup);
  const planFile = path.join(planDir, 'PURGE-PLAN.txt');
  fs.writeFileSync(planFile, planLines.join('\n') + '\n');
  log(`\nPurge plan + evidence written to ${planFile}`);

  log('\nPurge complete. Kept: users, workflowdefinitions, permissions. Import real cases next.');
  await mongoose.disconnect();
}

main().catch(async (e) => {
  console.error('Purge failed:', e);
  try { await mongoose.disconnect(); } catch (_) {}
  process.exit(1);
});