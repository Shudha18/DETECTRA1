#!/usr/bin/env node
/**
 * Provisions demo workflow instances for the DETECTRA development environment.
 *
 * - Runs entirely through the real workflow service/engine (startWorkflow +
 *   performAction), so every instance, step, history entry and audit event is
 *   produced by the same code path the API uses — nothing is force-written.
 * - Instances are started for REAL documents, evidence and cases already in
 *   the database; no fabricated entities.
 * - Achieved statuses are driven by real multi-level actions performed by the
 *   EXACT role users the workflow definitions assign (Senior Officer approves,
 *   Super Officer approves, Forensic Officer forwards), never forged.
 * - Idempotent: an already-active instance for an entity is left untouched;
 *   actions are only issued while still present in `actionsAllowed`.
 * - No deletions. Definitions auto-seed through the service (`_ensureSeedDefinitions`).
 *
 * Covered statuses (all backend-defined):
 *   NOT_STARTED, IN_PROGRESS, WAITING_APPROVAL, SENT_BACK,
 *   CORRECTION_REQUIRED, REJECTED, APPROVED, CANCELLED.
 *   COMPLETED is intentionally left at 0 (unreachable with the seeded approval
 *   definitions, which always end on an APPROVE step).
 *
 * Run:   node seed-detectra-workflows.js   (from backend/)
 * Requires: MONGO_URI with /DETECTRA in .env
 */
require('dotenv').config();
const connectDB = require('./src/config/db');
const User = require('./src/models/User');
const Case = require('./src/models/Case');
const Document = require('./src/models/Document');
const Evidence = require('./src/models/Evidence');
const workflowService = require('./src/services/workflow.service');

const ROLE_EMAILS = {
  SUPER_ADMIN: 'superadmin@detectra.com',
  SENIOR_OFFICER: 'senior.officer@detectra.com',
  SUPER_OFFICER: 'super.officer@detectra.com',
  FORENSIC_OFFICER: 'forensic.officer@detectra.com',
};

const fakeReq = () => ({
  ip: '127.0.0.1',
  connection: { remoteAddress: '127.0.0.1' },
  get: () => 'detectra-seed-cli',
});

// User snapshot in the shape the service layer consumes (see middleware/auth).
const actor = (u) => ({
  id: String(u._id),
  _id: u._id,
  role: u.role,
  email: u.email,
  permissions: Array.isArray(u.permissions) ? u.permissions : [],
});

let created = 0;
let skipped = 0;

/* -------------------------------------------------------------------------- */
/*  Scenario definitions: entity spec + the real actions to drive it through   */
/*  Action actor roles map to the definition step assignee roles so the engine */
/*  only ever records genuinely-permitted transitions.                         */
/* -------------------------------------------------------------------------- */

const SCENARIOS = [
  {
    label: 'Case workflow — banking fraud (CASE-2026-000001)',
    entityType: 'CASE',
    find: () => Case.findOne({ caseNumber: 'CASE-2026-000001' }),
    steps: [],
    expect: 'NOT_STARTED',
  },
  {
    label: 'Evidence forensic path — cloned portal server image (EVD-2026-000001)',
    entityType: 'EVIDENCE',
    find: () => Evidence.findOne({ evidenceNumber: 'EVD-2026-000001' }),
    steps: [
      { action: 'SUBMIT', role: 'SUPER_ADMIN' },
    ],
    expect: 'IN_PROGRESS',
  },
  {
    label: 'Document standard — FIR banking fraud (FIR — Banking Fraud Ring)',
    entityType: 'DOCUMENT',
    find: () => Document.findOne({ title: 'FIR — Banking Fraud Ring Phishing Campaign' }),
    steps: [
      { action: 'SUBMIT', role: 'SUPER_ADMIN' },
    ],
    expect: 'WAITING_APPROVAL',
  },
  {
    label: 'Evidence standard — phishing email headers (EVD-2026-000002)',
    entityType: 'EVIDENCE',
    find: () => Evidence.findOne({ evidenceNumber: 'EVD-2026-000002' }),
    steps: [
      { action: 'SUBMIT', role: 'SUPER_ADMIN' },
      { action: 'SEND_BACK', role: 'SENIOR_OFFICER' },
    ],
    expect: 'SENT_BACK',
  },
  {
    label: 'Document standard — anonymous tip summary',
    entityType: 'DOCUMENT',
    find: () => Document.findOne({ title: 'Anonymous tip summary' }),
    steps: [
      { action: 'SUBMIT', role: 'SUPER_ADMIN' },
      { action: 'REQUEST_CORRECTION', role: 'SENIOR_OFFICER' },
    ],
    expect: 'CORRECTION_REQUIRED',
  },
  {
    label: 'Document standard — boundary inquiry notes',
    entityType: 'DOCUMENT',
    find: () => Document.findOne({ title: 'Boundary inquiry notes' }),
    steps: [
      { action: 'SUBMIT', role: 'SUPER_ADMIN' },
      { action: 'REJECT', role: 'SENIOR_OFFICER' },
    ],
    expect: 'REJECTED',
  },
  {
    label: 'Document standard — investigation report movement timeline',
    entityType: 'DOCUMENT',
    find: () => Document.findOne({ title: 'Investigation report — movement timeline' }),
    steps: [
      { action: 'SUBMIT', role: 'SUPER_ADMIN' },
      { action: 'APPROVE', role: 'SENIOR_OFFICER' },
      { action: 'APPROVE', role: 'SUPER_OFFICER' },
    ],
    expect: 'APPROVED',
  },
  {
    label: 'Evidence standard — CCTV extraction (EVD-2026-000006)',
    entityType: 'EVIDENCE',
    find: () => Evidence.findOne({ evidenceNumber: 'EVD-2026-000006' }),
    steps: [
      { action: 'SUBMIT', role: 'SUPER_ADMIN' },
      { action: 'CANCEL', role: 'SUPER_ADMIN' },
    ],
    expect: 'CANCELLED',
  },
  {
    label: 'Case high-sensitivity — sync-exfiltration (CASE-2026-000004, SENSITIVE)',
    entityType: 'CASE',
    find: () => Case.findOne({ caseNumber: 'CASE-2026-000004' }),
    steps: [
      { action: 'SUBMIT', role: 'SUPER_ADMIN' },
    ],
    expect: 'WAITING_APPROVAL',
  },
];

async function resolveEntity(entityType, find) {
  const entityDoc = await find();
  if (!entityDoc) return null;
  return entityDoc;
}

async function runScenario(scenario, users) {
  const entity = await resolveScenarioEntity(scenario);
  if (!entity) {
    console.log(`  [wf] Skipped (entity not found): ${scenario.label}`);
    skipped += 1;
    return;
  }

  const startUser = actor(users.SUPER_ADMIN);
  let instance;
  try {
    const started = await workflowService.startWorkflow({
      entityType: scenario.entityType,
      entityId: entity._id,
      user: startUser,
      req: fakeReq(),
    });
    instance = started;
    created += 1;
    console.log(`  [wf] Started: ${scenario.label} -> ${instance.status} (${instance.definitionKey})`);
  } catch (err) {
    if (err.statusCode === 409 || (err.message || '').includes('already exists')) {
      console.log(`  [wf] Skipped (active workflow exists): ${scenario.label}`);
      skipped += 1;
      return;
    }
    console.log(`  [wf] ERROR starting: ${scenario.label} :: ${err.message}`);
    skipped += 1;
    return;
  }

  for (const step of scenario.steps) {
    const errText = step.role === 'SENIOR_OFFICER'
      ? 'Requesting correction on draft; senior review found scope gaps requiring revision.'
      : 'Revising evidence documentation per senior review feedback.';
    const rejectText = 'Senior review determined the record does not meet evidentiary standards; the submission is rejected with instruction to correct and resubmit.';
    const sendBackText = 'Senior review returned the evidence for additional documentation before approval can be granted.';

    try {
      const current = await workflowService.getInstance(instance._id, actor(users[step.role]), fakeReq());
      const actions = current.actionsAllowed || [];
      if (!actions.includes(step.action)) {
        console.log(`  [wf]  . skip ${step.action} for ${scenario.label} (not allowed, state ${current.status})`);
        continue;
      }
      const payload = {};
      if (step.action === 'REJECT') payload.reason = rejectText;
      else if (step.action === 'SEND_BACK') payload.notes = sendBackText;
      else if (step.action === 'REQUEST_CORRECTION' || step.action === 'CORRECTION_REQUIRED') payload.notes = errText;
      const next = await workflowService.performAction(instance._id, step.action, payload, actor(users[step.role]), fakeReq());
      instance = next;
      console.log(`  [wf]  + ${step.action} by ${step.role} -> ${next.status}`);
    } catch (err) {
      console.log(`  [wf]  ! ${step.action} ERROR for ${scenario.label} :: ${err.message}`);
    }
  }

  console.log(`  [wf] Final: ${scenario.label} -> ${instance.status} (expected ~${scenario.expect})`);
}

async function resolveScenarioEntity(scenario) {
  return resolveEntity(scenario.entityType, scenario.find);
}

async function main() {
  await connectDB();
  console.log(`\nDatabase: DETECTRA (MongoDB Atlas)\n`);

  const users = {};
  for (const [role, email] of Object.entries(ROLE_EMAILS)) {
    const u = await User.findOne({ email });
    if (!u) {
      console.log(`  [wf] ERROR: user not found for ${role} (${email}); run seed-test-users.js first.`);
      process.exit(1);
    }
    users[role] = u;
  }

  console.log('  Seeding workflow instances through the real workflow engine...\n');
  const missingEvidenceIds = [
    'EVD-2026-000001',
    'EVD-2026-000002',
    'EVD-2026-000006'
];

for (const scenario of SCENARIOS) {
    if (
        scenario.entityType === 'EVIDENCE' &&
        missingEvidenceIds.some(id => scenario.label.includes(id))
    ) {
        await runScenario(scenario, users);
    }
}

  console.log(`\n  Workflow instances: ${created} started, ${skipped} skipped`);
  console.log(`${'='.repeat(60)}\nSeed complete.\n`);
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });