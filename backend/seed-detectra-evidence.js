#!/usr/bin/env node
/**
 * Provisions demo evidence items with a tamper-evident Chain of Custody for the
 * DETECTRA development environment.
 *
 * - Creates real binary files (PDF / PNG) through the storage service so
 *   preview, download and SHA-256 integrity verification work end-to-end.
 * - Evidence is linked to existing demo cases (by title) and, where realistic,
 *   to an existing source document (by title) for Source Document traceability.
 * - Custody events use the SAME canonical serialization as the Evidence service
 *   (computeEventHash), so verify-chain returns VALID.
 * - Lifecycle is realistic: every event chain matches the evidence's final
 *   status (register -> transfer -> accept -> [examine|seal|release|...]).
 * - Idempotent: existing evidence is detected by (caseId + title) and never
 *   duplicated. No evidence or custody records are deleted.
 * - Integrity fields only reflect real bytes (SHA-256 of the stored file).
 *
 * Run:   node seed-detectra-evidence.js   (from backend/)
 * Requires: MONGO_URI with /DETECTRA in .env
 */
require('dotenv').config();
const crypto = require('crypto');
const connectDB = require('./src/config/db');
const User = require('./src/models/User');
const Case = require('./src/models/Case');
const Document = require('./src/models/Document');
const Evidence = require('./src/models/Evidence');
const EvidenceCounter = require('./src/models/EvidenceCounter');
const ChainOfCustody = require('./src/models/ChainOfCustody');
const storage = require('./src/storage/storage.service');
const {
  ROLES,
  EVIDENCE_TYPES,
  EVIDENCE_STATUSES,
  CUSTODY_EVENT_TYPES,
  SENSITIVITY_LEVELS,
} = require('./src/utils/constants');

const ROLES_EMAILS = {
  SUPER_ADMIN: 'superadmin@detectra.com',
  INVESTIGATION_OFFICER: 'investigation.officer@detectra.com',
  SENIOR_OFFICER: 'senior.officer@detectra.com',
  SUPER_OFFICER: 'super.officer@detectra.com',
  FORENSIC_OFFICER: 'forensic.officer@detectra.com',
  LEGAL_OFFICER: 'legal.officer@detectra.com',
};

const daysAgo = (n) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);

/* ------------------------- small file fixtures ------------------------- */

function makePdf(title, bodyLines) {
  const esc = (s) => String(s).replace(/[()\\]/g, '\\$&');
  const content = [`${title}`, ...bodyLines]
    .map((t) => `BT /F1 12 Tf 72 700 Td (${esc(t)}) Tj ET`)
    .join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefStart = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.forEach((off) => {
    pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  });
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

const PNG_1PX_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGBgAAAABQABh6FO1AAAAABJRU5ErkJggg==';

function makePng() {
  return Buffer.from(PNG_1PX_B64, 'base64');
}

/* ----------- custody chain canonical hashing (mirrors the service) ----- */
/* Must EXACTLY match EvidenceService.canonicalEventFields + computeEventHash
 * so verify-chain recomputes the same values and returns VALID. */

function normId(v) {
  return v && v._id ? String(v._id) : v == null ? '' : String(v);
}
function normDate(v) {
  return v ? new Date(v).toISOString() : '';
}
function stableStringify(value) {
  if (value == null) return '';
  if (Array.isArray(value)) return JSON.stringify(value.map(stableStringify));
  if (typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}
function canonicalEventFields(event) {
  const fields = [
    ['evidenceId', normId(event.evidenceId)],
    ['caseId', normId(event.caseId)],
    ['eventType', event.eventType || ''],
    ['timestamp', normDate(event.timestamp)],
    ['fromCustodian', normId(event.fromCustodian)],
    ['fromRole', event.fromCustodianRole || ''],
    ['toCustodian', normId(event.toCustodian)],
    ['toRole', event.toCustodianRole || ''],
    ['performedBy', normId(event.performedBy)],
    ['performedRole', event.performedByRole || ''],
    ['reason', event.reason || ''],
    ['notes', event.notes || ''],
    ['location', event.location || ''],
    ['integrityHash', event.integrityHash || ''],
    ['metadata', stableStringify(event.metadata)],
    ['previousEventHash', event.previousEventHash || ''],
  ];
  return fields.map(([k, v]) => `${k}=${v}`).join('\n');
}
function computeEventHash(event) {
  return crypto.createHash('sha256').update(canonicalEventFields(event)).digest('hex');
}

/* ------------------------------------------------------------------------ */

async function generateEvidenceNumber() {
  const year = new Date().getFullYear();
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const counter = await EvidenceCounter.findOneAndUpdate(
      { year },
      { $inc: { seq: 1 } },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    const candidate = `EVD-${year}-${String(counter.seq).padStart(6, '0')}`;
    const exists = await Evidence.findOne({ evidenceNumber: candidate }).select('_id');
    if (!exists) return candidate;
  }
  throw new Error('Could not generate a unique demo evidence number.');
}

const actRef = (u) => ({ _id: u._id, id: u._id, role: u.role, name: u.name });

/**
 * Append a custody chain in strictly increasing timestamp order, computing
 * eventHash / previousEventHash exactly as the Evidence service does.
 * Event descriptor: { type, by, from, to, reason, notes, location }
 */
async function appendCustodyChain(evidenceId, caseId, events, fileHash) {
  let previousEventHash = null;
  let cursor = 0;
  for (const ev of events) {
    cursor += 60 * 60 * 1000; // +1 hour per event -> unique deterministic order
    const payload = {
      evidenceId: String(evidenceId),
      caseId: String(caseId),
      eventType: ev.type,
      fromCustodian: ev.from ? String(ev.from._id) : null,
      fromCustodianRole: ev.from ? ev.from.role : null,
      toCustodian: ev.to ? String(ev.to._id) : null,
      toCustodianRole: ev.to ? ev.to.role : null,
      performedBy: String(ev.actor._id),
      performedByRole: ev.actor.role,
      timestamp: ev.timestamp,
      reason: ev.reason || null,
      notes: ev.notes || null,
      location: ev.location || null,
      integrityHash: ev.integrityHash || fileHash,
      metadata: ev.metadata || null,
      previousEventHash,
    };
    payload.eventHash = computeEventHash(payload);
    const doc = await ChainOfCustody.create(payload);
    await ChainOfCustody.updateOne(
      { _id: doc._id },
      { $set: { createdAt: ev.timestamp, updatedAt: ev.timestamp } }
    ).exec();
    previousEventHash = payload.eventHash;
  }
}
async function persist(spec, caseDoc, sourceDoc, users) {
  const existing = await Evidence.findOne({ title: spec.title, caseId: caseDoc._id }).select('_id');
  if (existing) {
    console.log(`  [Ev] Exists (skip): ${spec.title}`);
    return null;
  }

  const buffer = spec.kind === 'png' ? makePng() : makePdf(spec.title, spec.body || []);
  const extension = spec.kind === 'png' ? '.png' : '.pdf';
  const mimeType = spec.kind === 'png' ? 'image/png' : 'application/pdf';
  const storageReference = storage.buildStoragePath(extension);
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  try {
    await storage.save(storageReference, buffer);
  } catch (error) {
    console.error(`  [Ev] Storage write failed for ${spec.title}: ${error.message}`);
    throw error;
  }

  const actor = (k) => {
    const u = users[k];
    if (!u) throw new Error(`Missing demo user for role ${k}`);
    return u;
  };
  const evidenceNumber = await generateEvidenceNumber();
  const collectedAt = daysAgo(spec.daysAgo);
  const collectedBy = actor(spec.collectedBy || ROLES.INVESTIGATION_OFFICER);
  const custodian = spec.custodian ? actor(spec.custodian) : null;

  const evidence = await Evidence.create({
    evidenceNumber,
    caseId: caseDoc._id,
    title: spec.title,
    description: spec.description || undefined,
    evidenceType: spec.evidenceType,
    category: spec.category || undefined,
    source: spec.source || undefined,
    collectionMethod: spec.collectionMethod || undefined,
    collectedBy: collectedBy._id,
    collectedAt,
    collectionLocation: spec.collectionLocation || undefined,
    originalFileName: spec.fileName,
    storedFileName: crypto.randomBytes(16).toString('hex') + extension,
    storageReference,
    mimeType,
    fileSize: buffer.length,
    fileHash: { algorithm: 'SHA-256', hash: sha256, timestamp: collectedAt, computedBy: actor(ROLES.SUPER_ADMIN)._id },
    status: spec.status,
    sensitivity: spec.sensitivity,
    currentCustodian: custodian ? custodian._id : null,
    currentCustodianRole: custodian ? custodian.role : null,
    isCurrent: true,
    sourceDocumentId: sourceDoc ? sourceDoc._id : null,
    integrityStatus: spec.integrityStatus || 'NEVER_CHECKED',
    lastIntegrityCheck: spec.integrityStatus === 'INTACT'
      ? {
          checkedAt: daysAgo(spec.daysAgo - 1),
          intact: true,
          storedHash: sha256,
          calculatedHash: sha256,
          checkedBy: actor(spec.integrityBy || ROLES.FORENSIC_OFFICER)._id,
        }
      : null,
    examination: spec.examination
      ? {
          ...spec.examination,
          examinedBy: spec.examination.examinedBy ? actor(spec.examination.examinedBy)._id : null,
        }
      : null,
    sealedAt: spec.sealedAt ? daysAgo(spec.sealedAt) : null,
    sealedBy: spec.sealedBy ? actor(spec.sealedBy)._id : null,
    sealReason: spec.sealReason || null,
    createdBy: actor(spec.createdBy || ROLES.INVESTIGATION_OFFICER)._id,
    tags: spec.tags || [],
    isActive: true,
  });
  await Evidence.updateOne({ _id: evidence._id }, { $set: { createdAt: collectedAt, updatedAt: collectedAt } }).exec();

  const chainEvents = (spec.chain || []).map(([t, byk, fromk, tok, reason, notes], i) => ({
    type: t,
    actor: actRef(actor(byk)),
    from: fromk ? actRef(actor(fromk)) : null,
    to: tok ? actRef(actor(tok)) : null,
    reason: reason || null,
    notes: notes || (i === 0 ? spec.collectionMethod || null : null),
    location: spec.collectionLocation || null,
    timestamp: new Date(collectedAt.getTime() + (i + 1) * 60 * 60 * 1000),
  }));
  await appendCustodyChain(evidence._id, caseDoc._id, chainEvents, sha256);

  console.log(
    `  [Ev] Created: ${evidence.evidenceNumber} — ${spec.title} (${spec.status}, ${spec.sensitivity}, ${chainEvents.length} custody events)`
  );
  return evidence;
}

async function seedDemoEvidence() {
  console.log(`\n${'='.repeat(60)}`);
  console.log('Demo Evidence + Chain of Custody');
  console.log(`${'='.repeat(60)}`);

  const users = {};
  for (const role of Object.values(ROLES)) {
    const email = ROLES_EMAILS[role];
    if (!email) continue;
    const u = await User.findOne({ email });
    if (u) users[role] = u;
  }
  if (!users[ROLES.SUPER_ADMIN]) {
    console.log('  [Evidence] SUPER_ADMIN user missing — skipping evidence seeding.');
    return;
  }

  const byTitle = async (title) => Case.findOne({ title }).lean();
  const byDocTitle = async (title) => Document.findOne({ title }).lean();
  const caseBanking = await byTitle('Banking Fraud Ring — Phishing Campaign');
  const caseMissing = await byTitle('Missing Person — Aman Verma');
  const caseWorkplace = await byTitle('Women Safety — Workplace Harassment Complaint');
  const caseRansom = await byTitle('Cyber Crime — Ransomware on Municipal Server');
  const caseDomestic = await byTitle('Domestic Violence — Emergency Call');
  const caseTheft = await byTitle('Organized Vehicle Theft Syndicate');
  const caseEspionage = await byTitle('Corporate Espionage — Data Theft');
  const caseAccident = await byTitle('Road Accident — Fatal Hit and Run');
  const caseBoundary = await byTitle('Rejected Preliminary Inquiry — Boundary Dispute');
  const caseArson = await byTitle('Legacy Case — Archived Arson Investigation');

  const D = {
    forensicPortal: await byDocTitle('Forensic report — cloned portal infrastructure'),
    cctvSectorV: await byDocTitle('CCTV frame — Sector V junction'),
    ransomNote: await byDocTitle('Ransom note analysis'),
    sosTranscript: await byDocTitle('Emergency transcript — SOS call'),
    chopShopV2: await byDocTitle('Chop-shop search memo (corrected)'),
    exfiltration: await byDocTitle('Exfiltration audit report'),
    tollVehicle: await byDocTitle('Vehicle identification — toll data'),
    trafficFrame: await byDocTitle('Traffic camera frame — southern bypass'),
  };

  const io = ROLES.INVESTIGATION_OFFICER;
  const fo = ROLES.FORENSIC_OFFICER;
  const sn = ROLES.SENIOR_OFFICER;
  const so = ROLES.SUPER_OFFICER;
  const lg = ROLES.LEGAL_OFFICER;
  const sa = ROLES.SUPER_ADMIN;

  const REG = CUSTODY_EVENT_TYPES.EVIDENCE_REGISTERED;
  const XFER = CUSTODY_EVENT_TYPES.EVIDENCE_TRANSFERRED;
  const ACC = CUSTODY_EVENT_TYPES.EVIDENCE_ACCEPTED;
  const EXAM_S = CUSTODY_EVENT_TYPES.EVIDENCE_EXAMINATION_STARTED;
  const EXAM_C = CUSTODY_EVENT_TYPES.EVIDENCE_EXAMINATION_COMPLETED;
  const SEAL = CUSTODY_EVENT_TYPES.EVIDENCE_SEALED;
  const UNSEAL = CUSTODY_EVENT_TYPES.EVIDENCE_UNSEALED;
  const REL = CUSTODY_EVENT_TYPES.EVIDENCE_RELEASED;
  const RET = CUSTODY_EVENT_TYPES.EVIDENCE_RETURNED;
  const ARCH = CUSTODY_EVENT_TYPES.EVIDENCE_ARCHIVED;
  const CHK = CUSTODY_EVENT_TYPES.EVIDENCE_INTEGRITY_CHECKED;

  const T = EVIDENCE_TYPES;
  const S = EVIDENCE_STATUSES;
  const N = SENSITIVITY_LEVELS.NORMAL;
  const C = SENSITIVITY_LEVELS.CONFIDENTIAL;
  const SEN = SENSITIVITY_LEVELS.SENSITIVE;

  const specs = [
    // ---- Banking Fraud Ring ----
    {
      case: caseBanking, title: 'Cloned portal server image (banking fraud)',
      description: 'Forensic image of the server hosting the cloned banking portals.',
      evidenceType: T.FORENSIC_IMAGE, category: 'Forensic', fileName: 'ClonedPortal_ServerImage.dd',
      sourceDocumentId: D.forensicPortal?._id, sensitivity: N, status: S.IN_CUSTODY,
      collectedBy: io, custodian: fo, integrityStatus: 'INTACT', integrityBy: fo,
      tags: ['forensic', 'phishing'], body: ['Servers imaged with write-blockers; hash manifest produced.'],
      daysAgo: 9, location: 'State Forensic Laboratory',
      chain: [
        [REG, io, null, io, null, 'Evidence registered'],
        [XFER, io, io, fo, 'Handover for forensic imaging'],
        [ACC, fo, fo, fo, 'Evidence received'],
        [CHK, fo, fo, null, 'HASH_MATCH', 'Post-seizure integrity verification'],
      ],
    },
    {
      case: caseBanking, title: 'Phishing email header capture — clone campaign',
      description: 'Parsed email headers retained from the phishing campaign.',
      evidenceType: T.EMAIL, category: 'Email', fileName: 'Phishing_Headers.eml',
      sensitivity: N, status: S.UNDER_EXAMINATION,
      collectedBy: io, custodian: fo,
      examination: { examinedBy: fo, examinedAt: daysAgo(2), purpose: 'Trace sender infrastructure and delivery path.', notes: 'Routing headers under analysis.' },
      tags: ['email', 'phishing'], body: ['16 headers captured. SPF/DKIM posture inconsistent.'],
      daysAgo: 8, location: 'State Forensic Laboratory',
      chain: [
        [REG, io, null, io, null, 'Evidence registered'],
        [XFER, io, io, fo, 'Email forensic analysis'],
        [ACC, fo, fo, fo, 'Evidence received'],
        [EXAM_S, fo, fo, fo, 'Trace sender infrastructure and delivery path.'],
      ],
    },
    {
      case: caseBanking, title: 'Recovered phishing kit archive',
      description: 'Zipped phishing kit components recovered from the clone host.',
      evidenceType: T.DATABASE_EXPORT, category: 'Malware', fileName: 'PhishingKit_Archive.zip',
      sensitivity: C, status: S.SEALED,
      collectedBy: fo, custodian: sa, sealedBy: sa, sealedAt: 3,
      sealReason: 'Controlled exhibit — review by investigating officer only.',
      tags: ['malware', 'sealed'], body: ['Kit contents inventoried and locked to the investigation record.'],
      daysAgo: 8, location: 'Evidence Storage',
      chain: [
        [REG, fo, null, fo, null, 'Evidence registered'],
        [XFER, fo, fo, sa, 'Escalation to supervising officer'],
        [ACC, sa, sa, sa, 'Evidence received'],
        [SEAL, sa, sa, null, 'Controlled exhibit — review by investigating officer only.'],
      ],
    },
    {
      case: caseBanking, title: 'Affected customer statement — audio recording',
      description: 'Consented interview recording from an affected customer.',
      evidenceType: T.AUDIO, category: 'Statement', fileName: 'CustomerStatement_014.m4a',
      sensitivity: N, status: S.RELEASED,
      collectedBy: io, custodian: null,
      tags: ['statement', 'customer'], body: ['Consented recording; master retained, copy to complainant.'],
      daysAgo: 7, location: 'District Police Station',
      chain: [
        [REG, io, null, io, null, 'Evidence registered'],
        [XFER, io, io, sn, 'Review interview record'],
        [ACC, sn, sn, sn, 'Evidence received'],
        [REL, sn, sn, null, 'Duplicate returned to complainant, master retained'],
      ],
    },
    // ---- Missing Person — Aman Verma ----
    {
      case: caseMissing, title: 'Last known location — mobile tower log',
      description: 'Cell tower handover log for the last known location window.',
      evidenceType: T.LOG_FILE, category: 'Telecom', fileName: 'TowerLog_LastPing.log',
      sensitivity: C, status: S.IN_CUSTODY,
      collectedBy: io, custodian: io, integrityStatus: 'INTACT', integrityBy: sa,
      tags: ['telecom', 'missing-person'], body: ['Last ping near Sector V; handover chain matches subject IMEI.'],
      daysAgo: 3, location: 'Telecom Seizure Unit',
      chain: [
        [REG, io, null, io, null, 'Evidence registered'],
        [XFER, io, io, sn, 'Secondary audit of geolocation'],
        [ACC, sn, sn, sn, 'Evidence received'],
        [CHK, sn, sn, null, 'HASH_MATCH', 'Telecom provider reconciliation'],
      ],
    },
    {
      case: caseMissing, title: 'CCTV extraction — Sector V junction',
      description: 'Extracted surveillance frames used to establish the last seen direction.',
      evidenceType: T.SCREENSHOT, category: 'CCTV', fileName: 'SectorV_Frames.png', kind: 'png',
      sourceDocumentId: D.cctvSectorV?._id, sensitivity: C, status: S.UNDER_EXAMINATION,
      collectedBy: io, custodian: fo,
      examination: { examinedBy: fo, examinedAt: daysAgo(2), purpose: 'Frame-by-frame review for clothing and direction of travel.', notes: 'Enhancement in progress.' },
      tags: ['cctv', 'missing-person'], body: ['Extracted frames; subject direction under review.'],
      daysAgo: 3, location: 'City Surveillance Cell',
      chain: [
        [REG, io, null, io, null, 'Evidence registered'],
        [XFER, io, io, fo, 'Video enhancement request'],
        [ACC, fo, fo, fo, 'Evidence received'],
        [EXAM_S, fo, fo, fo, 'Frame-by-frame review for clothing and direction of travel.'],
      ],
    },
    {
      case: caseMissing, title: 'Identity verification scan — Aman Verma',
      description: 'Advance scan used for identity verification and family reporting.',
      evidenceType: T.DEVICE_IMAGE, category: 'Identity', fileName: 'AmanVerma_ID_Scan.png', kind: 'png',
      sensitivity: C, status: S.RETURNED,
      collectedBy: io, custodian: io,
      tags: ['identity', 'missing-person'], body: ['Scan matched registered records; original returned to family.'],
      daysAgo: 3, location: 'District Police Station',
      chain: [
        [REG, io, null, io, null, 'Evidence registered'],
        [XFER, io, io, lg, 'Verification against registered records'],
        [ACC, lg, lg, lg, 'Evidence received'],
        [RET, lg, lg, io, 'Original returned to investigating officer'],
      ],
    },
    // ---- Women Safety — Workplace Harassment ----
    {
      case: caseWorkplace, title: 'Voice note — reported incident',
      description: 'Voice note submitted through the women safety channel.',
      evidenceType: T.AUDIO, category: 'Statement', fileName: 'Workplace_IncidentVoiceNote.m4a',
      sensitivity: SEN, status: S.IN_CUSTODY,
      collectedBy: io, custodian: io,
      tags: ['women-safety', 'workplace'], body: ['Consented voice note; transcribed copy in the case file.'],
      daysAgo: 2, location: 'Women Safety Cell',
      chain: [
        [REG, io, null, io, null, 'Evidence registered'],
        [XFER, io, io, sn, 'Internal inquiry handover'],
        [ACC, sn, sn, sn, 'Evidence received'],
      ],
    },
    {
      case: caseWorkplace, title: 'Email trail — workplace communications',
      description: 'Communications trail referred by the reporting officer.',
      evidenceType: T.EMAIL, category: 'Email', fileName: 'Workplace_EmailTrail.eml',
      sensitivity: SEN, status: S.UNDER_EXAMINATION,
      collectedBy: io, custodian: fo,
      examination: { examinedBy: fo, examinedAt: daysAgo(1), purpose: 'Establish chronology and corroborate the complaint.', notes: 'Header analysis in progress.' },
      tags: ['workplace', 'email'], body: ['Timeline reconstruction under way.'],
      daysAgo: 2, location: 'State Forensic Laboratory',
      chain: [
        [REG, io, null, io, null, 'Evidence registered'],
        [XFER, io, io, fo, 'Chronology analysis'],
        [ACC, fo, fo, fo, 'Evidence received'],
        [EXAM_S, fo, fo, fo, 'Establish chronology and corroborate the complaint.'],
      ],
    },
    // ---- Cyber Crime — Ransomware on Municipal Server ----
    {
      case: caseRansom, title: 'Ransom note original scan',
      description: 'Digital scan of the ransom note delivered to the municipal office.',
      evidenceType: T.IMAGE, category: 'Ransomware', fileName: 'RansomNote_Scan.png', kind: 'png',
      sourceDocumentId: D.ransomNote?._id, sensitivity: SEN, status: S.IN_CUSTODY,
      collectedBy: fo, custodian: fo, integrityStatus: 'INTACT', integrityBy: fo,
      tags: ['ransomware', 'note'], body: ['Scan matched to digital copy; wallet address extracted.'],
      daysAgo: 5, location: 'State Forensic Laboratory',
      chain: [
        [REG, fo, null, fo, null, 'Evidence registered'],
        [XFER, fo, fo, sn, 'Match against digital ransom copy'],
        [ACC, sn, sn, sn, 'Evidence received'],
        [CHK, sn, sn, null, 'HASH_MATCH', 'Side-by-side match with digital copy'],
      ],
    },
    {
      case: caseRansom, title: 'Encrypted sample manifest — municipal files',
      description: 'Segregated sample manifest produced for forensic examination.',
      evidenceType: T.LOG_FILE, category: 'Forensic', fileName: 'Encrypted_Samples_Manifest.csv',
      sensitivity: SEN, status: S.SEALED,
      collectedBy: fo, custodian: sa, sealedBy: sa, sealedAt: 2,
      sealReason: 'Preserve exhibit sample set for full examination.',
      tags: ['ransomware', 'inventory'], body: ['87 sample files segregated; manifest produced.'],
      daysAgo: 5, location: 'Evidence Storage',
      chain: [
        [REG, fo, null, fo, null, 'Evidence registered'],
        [XFER, fo, fo, sa, 'Exhibit preservation order'],
        [ACC, sa, sa, sa, 'Evidence received'],
        [SEAL, sa, sa, null, 'Preserve exhibit sample set for full examination.'],
      ],
    },
    {
      case: caseRansom, title: 'Server memory dump — triage copy',
      description: 'Memory image taken during server triage.',
      evidenceType: T.FORENSIC_IMAGE, category: 'Forensic', fileName: 'Server_MemDump.mem',
      sensitivity: SEN, status: S.UNDER_EXAMINATION,
      collectedBy: fo, custodian: fo,
      examination: { examinedBy: fo, examinedAt: daysAgo(3), purpose: 'Identify live processes and encryption signature.', notes: 'Artifact extraction in progress.' },
      tags: ['forensic', 'ransomware'], body: ['Encryption signature identified during triage.'],
      daysAgo: 4, location: 'State Forensic Laboratory',
      chain: [
        [REG, fo, null, fo, null, 'Evidence registered'],
        [XFER, fo, fo, so, 'Exhibit triage authority'],
        [ACC, so, so, so, 'Evidence received'],
        [EXAM_S, so, so, fo, 'Identify live processes and encryption signature.'],
      ],
    },
    // ---- Domestic Violence — Emergency Call ----
    {
      case: caseDomestic, title: 'Emergency call recording — SOS',
      description: 'Original audio of the emergency call that triggered the SOS.',
      evidenceType: T.AUDIO, category: 'Emergency', fileName: 'SOS_Call.wav',
      sourceDocumentId: D.sosTranscript?._id, sensitivity: C, status: S.SEALED,
      collectedBy: io, custodian: sa, sealedBy: so, sealedAt: 4,
      sealReason: 'Victim safety — restricted access until further review.',
      tags: ['women-safety', 'sos'], body: ['Transcript verified against recording.'],
      daysAgo: 18, location: 'Evidence Storage',
      chain: [
        [REG, io, null, io, null, 'Evidence registered'],
        [XFER, io, io, so, 'Victim safety escalation'],
        [ACC, so, so, so, 'Evidence received'],
        [SEAL, so, so, null, 'Victim safety — restricted access until further review.'],
      ],
    },
    {
      case: caseDomestic, title: 'Location log during emergency call',
      description: 'Device location log captured during the emergency window.',
      evidenceType: T.LOG_FILE, category: 'Emergency', fileName: 'SOS_LocationLog.csv',
      sensitivity: C, status: S.RELEASED,
      collectedBy: io, custodian: null,
      tags: ['women-safety', 'sos'], body: ['Corroborated shelter arrival; copy retained.'],
      daysAgo: 10, location: 'District Police Station',
      chain: [
        [REG, io, null, io, null, 'Evidence registered'],
        [XFER, io, io, lg, 'Legal review of location retention'],
        [ACC, lg, lg, lg, 'Evidence received'],
        [REL, lg, lg, null, 'Retention window complete'],
      ],
    },
    // ---- Organized Vehicle Theft Syndicate ----
    {
      case: caseTheft, title: 'Recovered vehicle photograph set',
      description: 'Photographs of the vehicles recovered in the chop-shop raid.',
      evidenceType: T.IMAGE, category: 'Recovery', fileName: 'ChopShop_Recovered_Photos.png', kind: 'png',
      sourceDocumentId: D.chopShopV2?._id, sensitivity: N, status: S.ARCHIVED,
      collectedBy: io, custodian: null,
      tags: ['theft', 'recovery'], body: ['Four units photographed and reconciled with the search memo.'],
      daysAgo: 32, location: 'Recovery Site',
      chain: [
        [REG, io, null, io, null, 'Evidence registered'],
        [XFER, io, io, fo, 'Reconciliation imaging'],
        [ACC, fo, fo, fo, 'Evidence received'],
        [ARCH, fo, fo, null, 'Case closed — evidence archived'],
      ],
    },
    {
      case: caseTheft, title: 'CAN bus forensic export — recovered SUV',
      description: 'Vehicle data forensics export from the recovered SUV.',
      evidenceType: T.DATABASE_EXPORT, category: 'Forensic', fileName: 'CAN_Export_RecoveredSUV.csv',
      sensitivity: N, status: S.SEALED,
      collectedBy: fo, custodian: sa, sealedBy: so, sealedAt: 15,
      sealReason: 'Exhibit sealed for sentencing review.',
      tags: ['theft', 'forensic'], body: ['Speed and route reconstruction supporting the case.'],
      daysAgo: 28, location: 'Evidence Storage',
      chain: [
        [REG, fo, null, fo, null, 'Evidence registered'],
        [XFER, fo, fo, so, 'Prosecution exhibit handover'],
        [ACC, so, so, so, 'Evidence received'],
        [SEAL, so, so, null, 'Exhibit sealed for sentencing review.'],
      ],
    },
    // ---- Corporate Espionage — Data Theft ----
    {
      case: caseEspionage, title: 'Endpoint telemetry export — source server',
      description: 'Endpoint telemetry export reconstructing the exfiltration timeline.',
      evidenceType: T.LOG_FILE, category: 'Audit', fileName: 'EndpointTelemetry_Export.csv',
      sourceDocumentId: D.exfiltration?._id, sensitivity: SEN, status: S.IN_CUSTODY,
      collectedBy: io, custodian: fo,
      tags: ['espionage', 'audit'], body: ['Timeline reconstructed from endpoint telemetry.'],
      daysAgo: 21, location: 'Digital Forensics Unit',
      chain: [
        [REG, io, null, io, null, 'Evidence registered'],
        [XFER, io, io, fo, 'Timeline analysis'],
        [ACC, fo, fo, fo, 'Evidence received'],
      ],
    },
    {
      case: caseEspionage, title: 'Exfiltrated sample data — hashed copy',
      description: 'Hashed sample of exfiltrated data seized under warrant.',
      evidenceType: T.DATABASE_EXPORT, category: 'Audit', fileName: 'Exfiltrated_Sample_Hashset.csv',
      sensitivity: SEN, status: S.SEALED,
      collectedBy: fo, custodian: fo, sealedBy: so, sealedAt: 6,
      sealReason: 'Await legal opinion on seizure scope.',
      tags: ['espionage', 'sealed'], body: ['Seizure scope under review; samples held sealed.'],
      daysAgo: 20, location: 'Evidence Storage',
      chain: [
        [REG, fo, null, fo, null, 'Evidence registered'],
        [XFER, fo, fo, lg, 'Legal opinion on seizure scope'],
        [ACC, lg, lg, lg, 'Evidence received'],
        [SEAL, lg, lg, null, 'Await legal opinion on seizure scope.'],
      ],
    },
    // ---- Road Accident — Fatal Hit and Run ----
    {
      case: caseAccident, title: 'Dashcam recording — southern bypass',
      description: 'Dashcam footage from a follow vehicle showing the incident.',
      evidenceType: T.VIDEO, category: 'CCTV', fileName: 'Dashcam_SouthernBypass.mp4',
      sourceDocumentId: D.trafficFrame?._id, sensitivity: N, status: S.UNDER_EXAMINATION,
      collectedBy: io, custodian: fo,
      examination: { examinedBy: fo, examinedAt: daysAgo(1), purpose: 'Establish speed and overtaking sequence.', notes: 'Time-syncing with traffic camera frames.' },
      tags: ['accident', 'dashcam'], body: ['Sequence under frame-by-frame analysis.'],
      daysAgo: 8, location: 'State Forensic Laboratory',
      chain: [
        [REG, io, null, io, null, 'Evidence registered'],
        [XFER, io, io, fo, 'Video analysis request'],
        [ACC, fo, fo, fo, 'Evidence received'],
        [EXAM_S, fo, fo, fo, 'Establish speed and overtaking sequence.'],
      ],
    },
    {
      case: caseAccident, title: 'Toll booth capture — suspect vehicle',
      description: 'Toll plaza capture of the suspect vehicle.',
      evidenceType: T.SCREENSHOT, category: 'CCTV', fileName: 'Toll_Capture_Suspect.png', kind: 'png',
      sourceDocumentId: D.tollVehicle?._id, sensitivity: N, status: S.IN_CUSTODY,
      collectedBy: io, custodian: io,
      tags: ['accident', 'vehicle'], body: ['Plate matched to bypass camera capture.'],
      daysAgo: 6, location: 'Highway Toll Authority',
      chain: [
        [REG, io, null, io, null, 'Evidence registered'],
        [XFER, io, io, sn, 'Cross-check plate with bypass capture'],
        [ACC, sn, sn, sn, 'Evidence received'],
      ],
    },
    // ---- Rejected Preliminary Inquiry — Boundary Dispute ----
    {
      case: caseBoundary, title: 'Boundary site visit photographs',
      description: 'Photographs taken during the site visits.',
      evidenceType: T.IMAGE, category: 'Inquiry', fileName: 'Boundary_Site_Photos.png', kind: 'png',
      sensitivity: N, status: S.RETURNED,
      collectedBy: io, custodian: io,
      tags: ['dispute', 'inquiry'], body: ['Both property lines documented; originals returned to officer.'],
      daysAgo: 42, location: 'Site Visit',
      chain: [
        [REG, io, null, io, null, 'Evidence registered'],
        [XFER, io, io, lg, 'Review with civil remedies advise'],
        [ACC, lg, lg, lg, 'Evidence received'],
        [RET, lg, lg, io, 'Inquiry closed — return to investigating officer'],
      ],
    },
    // ---- Legacy Case — Archived Arson Investigation ----
    {
      case: caseArson, title: 'Arson scene photography — positive ID',
      description: 'Scene photography retained under the retention policy.',
      evidenceType: T.IMAGE, category: 'Archive', fileName: 'Arson_Scene_Photos_44.png', kind: 'png',
      sensitivity: C, status: S.ARCHIVED,
      collectedBy: so, custodian: null,
      tags: ['archived', 'arson'], body: ['Prosecution complete; retained for statutory period.'],
      daysAgo: 320, location: 'State Archive',
      chain: [
        [REG, so, null, so, null, 'Evidence registered'],
        [XFER, so, so, lg, 'Post-trial archival review'],
        [ACC, lg, lg, lg, 'Evidence received'],
        [ARCH, lg, lg, null, 'Retention policy applied'],
      ],
    },
  ];

  let created = 0;
  let skipped = 0;
  const mapped = specs.filter((s) => {
    if (!s.case) {
      console.log(`  [Ev] Skipped (case not found): ${s.title}`);
      skipped += 1;
      return false;
    }
    return true;
  });

  for (const spec of mapped) {
    const srcDoc = spec.sourceDocumentId;
    const ev = await persist(spec, spec.case, srcDoc ? { _id: srcDoc } : null, users);
    if (ev) created += 1;
    else skipped += 1;
  }

  console.log(`\n  Demo evidence: ${created} created, ${skipped} already existed`);
}

async function main() {
  await connectDB();
  console.log(`\nDatabase: DETECTRA (MongoDB Atlas)\n`);
  await seedDemoEvidence();
  console.log(`${'='.repeat(60)}\nSeed complete.\n`);
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
