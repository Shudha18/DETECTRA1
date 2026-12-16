#!/usr/bin/env node
/**
 * Provisions ONE demo account per role using @detectra.com.
 * Creates users in BOTH Firebase Auth AND MongoDB (DETECTRA database).
 * All credential movements are stored in MongoDB audit trail.
 * Credentials written ONLY to docs/demo-credentials.local.md (gitignored).
 *
 * Run:   node seed-detectra-demo.js   (from backend/)
 * Requires: FIREBASE_SERVICE_ACCOUNT in .env + MONGO_URI with /DETECTRA
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const connectDB = require('./src/config/db');
const User = require('./src/models/User');
const Case = require('./src/models/Case');
const CaseCounter = require('./src/models/CaseCounter');
const {
  ROLES,
  ROLE_PERMISSIONS,
  CASE_TYPES,
  CASE_STATUSES,
  CASE_PRIORITIES,
  SENSITIVITY_LEVELS,
} = require('./src/utils/constants');
const { initializeFirebase } = require('./src/config/firebase');

const DEMO_PASS = 'Detectra@123';

const ROLE_LABELS = {
  SUPER_ADMIN: 'Super Administrator', INVESTIGATION_OFFICER: 'Investigation Officer',
  SENIOR_OFFICER: 'Senior Officer', SUPER_OFFICER: 'Super Officer',
  FORENSIC_OFFICER: 'Forensic Officer', LEGAL_OFFICER: 'Legal Officer',
  COURT_USER: 'Court User', AUDITOR: 'Auditor', SAFETY_RESPONDER: 'Safety Responder',
  WOMEN_USER: 'Women Safety User', READ_ONLY_OFFICER: 'Read-Only Officer',
};

const ROLE_EMAILS = {
  SUPER_ADMIN: 'superadmin@detectra.com', INVESTIGATION_OFFICER: 'investigation.officer@detectra.com',
  SENIOR_OFFICER: 'senior.officer@detectra.com', SUPER_OFFICER: 'super.officer@detectra.com',
  FORENSIC_OFFICER: 'forensic.officer@detectra.com', LEGAL_OFFICER: 'legal.officer@detectra.com',
  COURT_USER: 'court.user@detectra.com', AUDITOR: 'auditor@detectra.com',
  SAFETY_RESPONDER: 'safety.responder@detectra.com', WOMEN_USER: 'women.user@detectra.com',
  READ_ONLY_OFFICER: 'readonly.officer@detectra.com',
};

async function createFirebaseUser(email, password, displayName) {
  const { getFirebaseApp } = require('./src/config/firebase');
  if (!getFirebaseApp()) {
    console.log('  [Firebase] Not configured — skipping Firebase user creation');
    return null;
  }
  const { getAuth } = require('firebase-admin/auth');
  try {
    const fbUser = await getAuth().createUser({ email, password, displayName, disabled: false });
    console.log(`  [Firebase] Created: ${email} (${fbUser.uid})`);
    return fbUser.uid;
  } catch (err) {
    if (err.code === 'auth/email-already-exists') {
      const existing = await getAuth().getUserByEmail(email);
      await getAuth().updateUser(existing.uid, { password });
      console.log(`  [Firebase] Already existed, password updated: ${email}`);
      return existing.uid;
    }
    console.warn(`  [Firebase] Failed for ${email}: ${err.message}`);
    return null;
  }
}

async function generateCaseNumber() {
  const year = new Date().getFullYear();
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const counter = await CaseCounter.findOneAndUpdate(
      { year },
      { $inc: { seq: 1 } },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    const candidate = `CASE-${year}-${String(counter.seq).padStart(6, '0')}`;
    const exists = await Case.findOne({ caseNumber: candidate }).select('_id');
    if (!exists) return candidate;
  }
  throw new Error('Could not generate a unique demo case number.');
}

async function seedDemoCases(roleEmails) {
  console.log(`\n${'='.repeat(60)}`);
  console.log('Demo Cases');
  console.log(`${'='.repeat(60)}`);

  const userByRole = {};
  for (const { role, email } of roleEmails) {
    const u = await User.findOne({ email });
    if (u) userByRole[role] = u;
  }

  const superAdmin = userByRole[ROLES.SUPER_ADMIN];
  const invOfficer = userByRole[ROLES.INVESTIGATION_OFFICER];
  const seniorOfficer = userByRole[ROLES.SENIOR_OFFICER];
  const superOfficer = userByRole[ROLES.SUPER_OFFICER];
  const forensic = userByRole[ROLES.FORENSIC_OFFICER];
  const legal = userByRole[ROLES.LEGAL_OFFICER];

  if (!superAdmin) {
    console.log('  [Cases] SUPER_ADMIN user missing — skipping case seeding.');
    return;
  }

  const daysAgo = (n) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);

  const specs = [
    {
      title: 'Banking Fraud Ring — Phishing Campaign',
      description: 'Coordinated phishing campaign targeting local bank customers. Suspects used cloned login portals and social engineering to collect credentials. Digital trails point to a shared infrastructure.',
      type: CASE_TYPES.FRAUD,
      category: 'Financial Fraud',
      status: CASE_STATUSES.UNDER_INVESTIGATION,
      priority: CASE_PRIORITIES.CRITICAL,
      sensitivity: SENSITIVITY_LEVELS.NORMAL,
      location: 'Kolkata, West Bengal',
      incidentDate: daysAgo(12),
      tags: ['phishing', 'banking', 'cyber-crime-unit'],
      officers: [invOfficer, forensic],
      investigators: [invOfficer],
      senior: seniorOfficer,
      createdDaysAgo: 14,
      notes: [
        { text: 'Affected account list obtained from the bank. Cross-referencing with IP logs.', authorRole: ROLES.INVESTIGATION_OFFICER, days: 10 },
        { text: 'Forensic imaging of the cloned portals completed; hash chained in evidence ledger.', authorRole: ROLES.FORENSIC_OFFICER, days: 8 },
      ],
    },
    {
      title: 'Missing Person — Aman Verma',
      description: 'Aman Verma (34) last seen leaving his office in Sector V. No financial activity since disappearance. Family reported him missing; social media inactive since departure.',
      type: CASE_TYPES.MISSING_PERSON,
      category: 'Missing Person',
      status: CASE_STATUSES.OPEN,
      priority: CASE_PRIORITIES.HIGH,
      sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL,
      location: 'Salt Lake, Kolkata',
      incidentDate: daysAgo(5),
      tags: ['missing-person', 'sector-v'],
      officers: [invOfficer],
      investigators: [invOfficer],
      createdDaysAgo: 4,
      notes: [
        { text: 'CCTV coverage from Sector V junction collected for review.', authorRole: ROLES.INVESTIGATION_OFFICER, days: 3 },
      ],
    },
    {
      title: 'Women Safety — Workplace Harassment Complaint',
      description: 'Anonymous complaint under DETECTRA Women Safety channel regarding repeated harassment at a corporate workplace. Escalated to investigation unit for discreet preliminary inquiry.',
      type: CASE_TYPES.WOMEN_SAFETY,
      category: 'Workplace Harassment',
      status: CASE_STATUSES.PENDING_REVIEW,
      priority: CASE_PRIORITIES.HIGH,
      sensitivity: SENSITIVITY_LEVELS.SENSITIVE,
      location: 'New Town, Kolkata',
      incidentDate: daysAgo(3),
      tags: ['women-safety', 'workplace'],
      officers: [invOfficer, seniorOfficer],
      investigators: [invOfficer],
      senior: seniorOfficer,
      createdDaysAgo: 3,
      notes: [
        { text: 'Preliminary inquiry report drafted; senior officer review in progress.', authorRole: ROLES.SENIOR_OFFICER, days: 2 },
      ],
    },
    {
      title: 'Cyber Crime — Ransomware on Municipal Server',
      description: 'Municipal data server encrypted by ransomware. Ransom note demands crypto payment. Investigators working with forensic unit to trace command-and-control and preserve evidence before restoration.',
      type: CASE_TYPES.CYBER_CRIME,
      category: 'Ransomware',
      status: CASE_STATUSES.UNDER_INVESTIGATION,
      priority: CASE_PRIORITIES.CRITICAL,
      sensitivity: SENSITIVITY_LEVELS.SENSITIVE,
      location: 'Mumbai, Maharashtra',
      incidentDate: daysAgo(6),
      tags: ['ransomware', 'municipal'],
      officers: [invOfficer, forensic],
      investigators: [invOfficer],
      senior: seniorOfficer,
      createdDaysAgo: 7,
      notes: [
        { text: 'Sample of encrypted files segregated. Payload hash submitted to threat intel feed.', authorRole: ROLES.FORENSIC_OFFICER, days: 5 },
      ],
    },
    {
      title: 'Domestic Violence — Emergency Call',
      description: 'Emergency SOS triggered from a Women Safety app. On-ground responder confirmed incident and victim is in temporary shelter. Case opened to coordinate protection and legal follow-through.',
      type: CASE_TYPES.DOMESTIC_VIOLENCE,
      category: 'Domestic Violence',
      status: CASE_STATUSES.APPROVED,
      priority: CASE_PRIORITIES.HIGH,
      sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL,
      location: 'Delhi, NCR',
      incidentDate: daysAgo(20),
      tags: ['women-safety', 'sos', 'shelter'],
      officers: [invOfficer, legal],
      investigators: [invOfficer],
      senior: seniorOfficer,
      createdDaysAgo: 19,
      notes: [
        { text: 'Protection order drafted by legal officer; approved for filing.', authorRole: ROLES.LEGAL_OFFICER, days: 4 },
      ],
    },
    {
      title: 'Organized Vehicle Theft Syndicate',
      description: 'Series of two-wheeler thefts across the district linked to a single syndicate. Recovery of a stolen vehicle yielded leads on a chop-shop location.',
      type: CASE_TYPES.THEFT,
      category: 'Vehicle Theft',
      status: CASE_STATUSES.CLOSED,
      priority: CASE_PRIORITIES.MEDIUM,
      sensitivity: SENSITIVITY_LEVELS.NORMAL,
      location: 'Chennai, Tamil Nadu',
      incidentDate: daysAgo(60),
      tags: ['theft', 'syndicate'],
      officers: [invOfficer],
      investigators: [invOfficer],
      createdDaysAgo: 58,
      closedSummary: 'Three suspects arrested, stolen vehicles recovered, syndicate dismantled. Case closed after prosecution documents filed.',
      notes: [
        { text: 'Search conducted at suspected chop-shop; recovered four stolen vehicles.', authorRole: ROLES.INVESTIGATION_OFFICER, days: 30 },
        { text: 'Prosecution file submitted with court.', authorRole: ROLES.LEGAL_OFFICER, days: 6 },
      ],
    },
    {
      title: 'Corporate Espionage — Data Theft',
      description: 'Suspected exfiltration of proprietary source code by a former employee. IT audit data preserved; forensic imaging of endpoints ordered.',
      type: CASE_TYPES.CRIMINAL_INVESTIGATION,
      category: 'Corporate Espionage',
      status: CASE_STATUSES.ON_HOLD,
      priority: CASE_PRIORITIES.HIGH,
      sensitivity: SENSITIVITY_LEVELS.SENSITIVE,
      location: 'Bengaluru, Karnataka',
      incidentDate: daysAgo(25),
      tags: ['espionage', 'corporate'],
      officers: [invOfficer, forensic],
      investigators: [invOfficer],
      createdDaysAgo: 24,
      notes: [
        { text: 'Hold placed pending legal opinion on data seizure scope.', authorRole: ROLES.INVESTIGATION_OFFICER, days: 10 },
      ],
    },
    {
      title: 'Road Accident — Fatal Hit and Run',
      description: 'Fatal hit-and-run near the southern bypass. Traffic camera footage collected; vehicle identification in progress.',
      type: CASE_TYPES.ACCIDENT,
      category: 'Road Accident',
      status: CASE_STATUSES.PENDING_REVIEW,
      priority: CASE_PRIORITIES.MEDIUM,
      sensitivity: SENSITIVITY_LEVELS.NORMAL,
      location: 'Hyderabad, Telangana',
      incidentDate: daysAgo(9),
      tags: ['accident', 'hit-and-run'],
      officers: [invOfficer],
      investigators: [invOfficer],
      senior: seniorOfficer,
      createdDaysAgo: 8,
      notes: [
        { text: 'Suspect vehicle identified from toll data; arrest warrant being drafted.', authorRole: ROLES.INVESTIGATION_OFFICER, days: 2 },
      ],
    },
    {
      title: 'Rejected Preliminary Inquiry — Boundary Dispute',
      description: 'Inquiry into neighborhood boundary dispute found no criminal intent. Marked rejected after senior review.',
      type: CASE_TYPES.CRIMINAL_INVESTIGATION,
      category: 'Boundary Dispute',
      status: CASE_STATUSES.REJECTED,
      priority: CASE_PRIORITIES.LOW,
      sensitivity: SENSITIVITY_LEVELS.NORMAL,
      location: 'Pune, Maharashtra',
      incidentDate: daysAgo(70),
      tags: ['dispute'],
      officers: [invOfficer],
      investigators: [invOfficer],
      createdDaysAgo: 68,
      notes: [
        { text: 'No evidence of criminal act; both parties advised civil remedies.', authorRole: ROLES.INVESTIGATION_OFFICER, days: 40 },
      ],
    },
    {
      title: 'Draft — Anonymous Tip Assessment',
      description: 'Anonymous tip about alleged procurement irregularities. Under preliminary assessment; no formal decision yet.',
      type: CASE_TYPES.CRIMINAL_INVESTIGATION,
      category: 'Procurement',
      status: CASE_STATUSES.DRAFT,
      priority: CASE_PRIORITIES.LOW,
      sensitivity: SENSITIVITY_LEVELS.NORMAL,
      location: 'Kolkata, West Bengal',
      incidentDate: daysAgo(1),
      tags: ['draft', 'preliminary'],
      officers: [],
      investigators: [],
      createdDaysAgo: 1,
      notes: [
        { text: 'Awaiting supervisory decision to open or reject preliminary inquiry.', authorRole: ROLES.INVESTIGATION_OFFICER, days: 1 },
      ],
    },
    {
      title: 'Legacy Case — Archived Arson Investigation',
      description: 'Historic arson investigation from the previous year. All prosecutions complete; case archived under retention policy.',
      type: CASE_TYPES.CRIMINAL_INVESTIGATION,
      category: 'Arson',
      status: CASE_STATUSES.ARCHIVED,
      priority: CASE_PRIORITIES.MEDIUM,
      sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL,
      location: 'Kolkata, West Bengal',
      incidentDate: daysAgo(400),
      tags: ['archived', 'arson'],
      officers: [superOfficer],
      investigators: [invOfficer],
      senior: seniorOfficer,
      super: superOfficer,
      createdDaysAgo: 380,
      notes: [
        { text: 'Archived after retention period review; accessible only to senior authority.', authorRole: ROLES.SUPER_OFFICER, days: 300 },
      ],
    },
  ];

  let createdCases = 0;
  for (const spec of specs) {
    const existing = await Case.findOne({ title: spec.title }).select('_id').lean();
    if (existing) {
      console.log(`  [Case] Exists (skip): ${spec.title}`);
      continue;
    }

    const caseNumber = await generateCaseNumber();
    const createdBy = spec.createdBy || superAdmin;
    const senior = spec.senior || spec.super || null;
    const superOfficerRef = spec.super || null;

    const doc = await Case.create({
      caseNumber,
      title: spec.title,
      description: spec.description,
      type: spec.type,
      category: spec.category || undefined,
      status: spec.status,
      priority: spec.priority,
      sensitivity: spec.sensitivity,
      location: spec.location || undefined,
      incidentDate: spec.incidentDate,
      reportedDate: daysAgo(spec.createdDaysAgo),
      tags: spec.tags || [],
      createdBy: createdBy._id,
      assignedOfficers: (spec.officers || []).filter(Boolean).map((o) => ({
        userId: o._id,
        role: o.role,
        assignedAt: daysAgo(spec.createdDaysAgo - 1),
        assignedBy: superAdmin._id,
      })),
      investigators: (spec.investigators || []).filter(Boolean).map((o) => o._id),
      seniorOfficer: senior ? senior._id : undefined,
      superOfficer: superOfficerRef ? superOfficerRef._id : undefined,
      closedAt: spec.status === CASE_STATUSES.CLOSED ? daysAgo(5) : undefined,
      archivedAt: spec.status === CASE_STATUSES.ARCHIVED ? daysAgo(300) : undefined,
      closingSummary: spec.closedSummary,
      timeline: [
        {
          type: 'CASE_CREATED',
          description: 'Case created',
          performedBy: createdBy._id,
          timestamp: daysAgo(spec.createdDaysAgo),
          metadata: { caseNumber },
        },
        {
          type: 'CASE_STATUS_CHANGED',
          description: `Status set to ${spec.status}`,
          performedBy: superAdmin._id,
          timestamp: daysAgo(spec.createdDaysAgo - 1),
          metadata: { from: CASE_STATUSES.DRAFT, to: spec.status },
        },
      ],
      notes: (spec.notes || []).map((n) => ({
        text: n.text,
        author: userByRole[n.authorRole]._id,
        timestamp: daysAgo(n.days),
      })),
    });

    console.log(`  [Case] Created: ${doc.caseNumber} — ${spec.title}`);
    await Case.updateOne(
      { _id: doc._id },
      {
        $set: {
          createdAt: daysAgo(spec.createdDaysAgo),
          updatedAt: spec.createdDaysAgo - 1 > 0 ? daysAgo(spec.createdDaysAgo - 1) : new Date(),
        },
      }
    ).exec();
    createdCases++;
  }

  console.log(`  Demo cases: ${createdCases} created, ${specs.length - createdCases} already existed`);
}

async function main() {
  initializeFirebase();
  await connectDB();
  console.log(`\nDatabase: DETECTRA (MongoDB Atlas)\n`);

  const rows = [];
  let created = 0;

  for (const role of Object.values(ROLES)) {
    const email = ROLE_EMAILS[role];
    const label = ROLE_LABELS[role];
    console.log(`\nProvisioning: ${label} (${email})`);

    // 1. Create in Firebase Auth
    const firebaseUid = await createFirebaseUser(email, DEMO_PASS, label);

    // 2. Create or update in MongoDB
    let user = await User.findOne({ email });
    if (!user) {
      user = await User.create({
        name: label, email, password: DEMO_PASS, firebaseUid, role,
        permissions: ROLE_PERMISSIONS[role] || [], isActive: true,
      });
      created++;
      console.log(`  [MongoDB] Created: ${email} (${role})`);
    } else {
      if (firebaseUid && !user.firebaseUid) {
        user.firebaseUid = firebaseUid;
      }
      // Authoritative role/permission sync: the demo users must always match
      // the current ROLES/SOLE_PERMISSIONS definitions. Previously-provisioned
      // accounts (e.g. a stale READ_ONLY account created before the role
      // existed) can drift and silently gain inverse privileges, so re-seeding
      // repairs that drift instead of only stitching Firebase identity.
      const intendedPerms = ROLE_PERMISSIONS[role] || [];
      const storedPerms = Array.isArray(user.permissions) ? user.permissions : [];
      const permsChanged = JSON.stringify([...storedPerms].sort()) !== JSON.stringify([...intendedPerms].sort());
      if (user.role !== role || permsChanged) {
        user.role = role;
        user.permissions = intendedPerms;
        console.log(`  [MongoDB] Re-synced role/permissions drift: ${email} (${role})`);
      }
      await user.save({ validateBeforeSave: false });
      console.log(`  [MongoDB] Already exists: ${email}`);
    }
    rows.push({ label, email, role, password: DEMO_PASS, firebaseUid: firebaseUid || 'N/A' });
  }

  await seedDemoCases(rows.map((r) => ({ role: r.role, email: r.email })));

  // Write credentials file (gitignored)
  const docPath = path.join(__dirname, '..', 'docs', 'demo-credentials.local.md');
  fs.mkdirSync(path.dirname(docPath), { recursive: true });
  fs.writeFileSync(docPath, [
    '# Detectra Demo Credentials (LOCAL DEVELOPMENT ONLY)', '',
    '> Auto-generated. DO NOT COMMIT. This file is gitignored.',
    '> Firebase Auth + MongoDB (DETECTRA database).',
    '',
    '## Demo accounts — @detectra.com', '',
    `Common dev password: \`${DEMO_PASS}\``, '',
    '| Role | Email | Firebase UID |', '|------|-------|--------------|',
    ...rows.map((r) => `| ${r.label} | \`${r.email}\` | \`${r.firebaseUid}\` |`),
    '',
  ].join('\n'));

  console.log(`\n${'='.repeat(60)}`);
  console.log(`SEED COMPLETE: ${created} new, ${rows.length - created} already existed`);
  console.log(`Database: DETECTRA (MongoDB Atlas)`);
  console.log(`Firebase Auth: ${rows[0]?.firebaseUid !== 'N/A' ? 'Connected' : 'Not configured'}`);
  console.log(`Dev password: ${DEMO_PASS}`);
  console.log(`Credentials: docs/demo-credentials.local.md`);
  console.log(`${'='.repeat(60)}\n`);
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });