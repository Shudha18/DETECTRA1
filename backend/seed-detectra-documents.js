#!/usr/bin/env node
/**
 * Provisions demo case documents for the DETECTRA development environment.
 *
 * - Creates real binary files (PDF / PNG) through the storage service so
 *   preview, download and SHA-256 integrity verification work end-to-end.
 * - Documents are linked to existing demo cases (by title). Case access and
 *   sensitivity clearance are still enforced by the backend at request time.
 * - Idempotent: existing documents are detected by (caseId + title) and never
 *   duplicated. No documents are deleted.
 * - AI results are NEVER fabricated: `aiResults` stays null and `aiStatus` is
 *   set only to status enums that reflect the stored lifecycle fields.
 *
 * Run:   node seed-detectra-documents.js   (from backend/)
 * Requires: MONGO_URI with /DETECTRA in .env
 */
require('dotenv').config();
const crypto = require('crypto');
const connectDB = require('./src/config/db');
const User = require('./src/models/User');
const Case = require('./src/models/Case');
const Document = require('./src/models/Document');
const DocumentCounter = require('./src/models/DocumentCounter');
const storage = require('./src/storage/storage.service');
const {
  ROLES,
  DOCUMENT_TYPES,
  DOCUMENT_STATUSES,
  AI_STATUSES,
  VERIFICATION_STATUSES,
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

async function generateDocumentNumber() {
  const year = new Date().getFullYear();
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const counter = await DocumentCounter.findOneAndUpdate(
      { year },
      { $inc: { seq: 1 } },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    const candidate = `DOC-${year}-${String(counter.seq).padStart(6, '0')}`;
    const exists = await Document.findOne({ documentNumber: candidate }).select('_id');
    if (!exists) return candidate;
  }
  throw new Error('Could not generate a unique demo document number.');
}

async function persist(spec, caseDoc, users) {
  const superAdmin = users[ROLES.SUPER_ADMIN];
  const seniorOfficer = users[ROLES.SENIOR_OFFICER];
  const forensic = users[ROLES.FORENSIC_OFFICER];
  const legal = users[ROLES.LEGAL_OFFICER];

  const existing = await Document.findOne({ title: spec.title, caseId: caseDoc._id }).select('_id');
  if (existing) {
    console.log(`  [Doc] Exists (skip): ${spec.title}`);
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
    console.error(`  [Doc] Storage write failed for ${spec.title}: ${error.message}`);
    throw error;
  }

  const documentNumber = await generateDocumentNumber();
  const uploadedAt = daysAgo(spec.uploadedDaysAgo);

  const doc = await Document.create({
    documentNumber,
    caseId: caseDoc._id,
    title: spec.title,
    description: spec.description || undefined,
    documentType: spec.documentType,
    category: spec.category || undefined,
    originalFileName: spec.fileName,
    storedFileName: crypto.randomBytes(16).toString('hex') + extension,
    storageReference,
    mimeType,
    fileSize: buffer.length,
    fileHash: { algorithm: 'SHA-256', hash: sha256, timestamp: uploadedAt, uploadedBy: superAdmin._id },
    uploadedBy: spec.uploadedBy || superAdmin._id,
    uploadedAt,
    status: spec.status,
    sensitivity: spec.sensitivity,
    version: spec.version || 1,
    currentVersion: spec.currentVersion !== false,
    parentDocumentId: spec.parentDocumentId || null,
    versionRootId: null,
    aiStatus: spec.aiStatus || AI_STATUSES.NOT_STARTED,
    tags: spec.tags || [],
    verificationStatus: spec.verificationStatus || null,
    verifiedBy: spec.verifiedBy || null,
    verifiedAt: spec.verifiedAt || null,
    rejectionReason: spec.rejectionReason || null,
    verificationHistory: spec.verificationHistory || [],
    integrityStatus: spec.integrityStatus || 'INTACT',
    isActive: true,
  });

  doc.versionRootId = spec.versionRootId || doc._id;
  await doc.save();

  await Document.updateOne({ _id: doc._id }, { $set: { createdAt: uploadedAt, updatedAt: uploadedAt } }).exec();

  console.log(`  [Doc] Created: ${doc.documentNumber} — ${spec.title} (${doc.status})`);
  return doc;
}

async function seedDemoDocuments() {
  console.log(`\n${'='.repeat(60)}`);
  console.log('Demo Documents');
  console.log(`${'='.repeat(60)}`);

  const users = {};
  for (const role of Object.values(ROLES)) {
    const email = ROLES_EMAILS[role];
    if (!email) continue;
    const u = await User.findOne({ email });
    if (u) users[role] = u;
    else console.log('  [DEBUG] no user for', role, email);
  }
  const superAdmin = users[ROLES.SUPER_ADMIN];
  if (!superAdmin) {
    console.log('  [Documents] SUPER_ADMIN user missing — skipping document seeding.');
    return;
  }

  const byTitle = async (title) => Case.findOne({ title }).lean();
  const caseBanking = await byTitle('Banking Fraud Ring — Phishing Campaign');
  const caseMissing = await byTitle('Missing Person — Aman Verma');
  const caseWorkplace = await byTitle('Women Safety — Workplace Harassment Complaint');
  const caseRansom = await byTitle('Cyber Crime — Ransomware on Municipal Server');
  const caseDomestic = await byTitle('Domestic Violence — Emergency Call');
  const caseTheft = await byTitle('Organized Vehicle Theft Syndicate');
  const caseEspionage = await byTitle('Corporate Espionage — Data Theft');
  const caseAccident = await byTitle('Road Accident — Fatal Hit and Run');
  const caseBoundary = await byTitle('Rejected Preliminary Inquiry — Boundary Dispute');
  const caseTip = await byTitle('Draft — Anonymous Tip Assessment');
  const caseArson = await byTitle('Legacy Case — Archived Arson Investigation');

  const specs = [
    // --- Banking Fraud Ring (CRITICAL / NORMAL) ---
    {
      case: caseBanking,
      title: 'FIR — Banking Fraud Ring Phishing Campaign',
      description: 'Digitally captured FIR reference for the phishing investigation.',
      documentType: DOCUMENT_TYPES.FIR,
      category: 'FIR',
      fileName: 'FIR_BankingFraud_2026.pdf',
      status: DOCUMENT_STATUSES.VERIFIED,
      sensitivity: SENSITIVITY_LEVELS.NORMAL,
      aiStatus: AI_STATUSES.COMPLETED,
      verificationStatus: VERIFICATION_STATUSES.VERIFIED,
      verifiedBy: superAdmin._id,
      verifiedAt: daysAgo(8),
      integrityStatus: 'INTACT',
      verificationHistory: [
        { action: 'VERIFY', performedBy: superAdmin._id, timestamp: daysAgo(8), notes: 'FIR matches physical copy on record.' },
      ],
      tags: ['fir', 'phishing'],
      body: ['Reference FIR filed. Suspects identified from cloned login portals.'],
      uploadedDaysAgo: 12,
    },
    {
      case: caseBanking,
      title: 'Customer complaint log — phishing takeover',
      description: 'Compiled complaints from affected account holders.',
      documentType: DOCUMENT_TYPES.COMPLAINT,
      category: 'Complaints',
      fileName: 'ComplaintLog_BankingFraud.pdf',
      status: DOCUMENT_STATUSES.PENDING_REVIEW,
      sensitivity: SENSITIVITY_LEVELS.NORMAL,
      verificationStatus: VERIFICATION_STATUSES.PENDING_REVIEW,
      tags: ['complaint', 'phishing'],
      body: ['14 affected customers. Coordinates with bank fraud unit in progress.'],
      uploadedDaysAgo: 10,
    },
    {
      case: caseBanking,
      title: 'Forensic report — cloned portal infrastructure',
      description: 'Imaging and analysis of the cloned login portals used by suspects.',
      documentType: DOCUMENT_TYPES.FORENSIC_REPORT,
      category: 'Forensic',
      fileName: 'ForensicReport_ClonedPortal.pdf',
      status: DOCUMENT_STATUSES.VERIFIED,
      sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL,
      aiStatus: AI_STATUSES.COMPLETED,
      verificationStatus: VERIFICATION_STATUSES.VERIFIED,
      verifiedBy: users[ROLES.FORENSIC_OFFICER] ? users[ROLES.FORENSIC_OFFICER]._id : superAdmin._id,
      verifiedAt: daysAgo(7),
      integrityStatus: 'INTACT',
      verificationHistory: [
        { action: 'VERIFY', performedBy: users[ROLES.FORENSIC_OFFICER] ? users[ROLES.FORENSIC_OFFICER]._id : superAdmin._id, timestamp: daysAgo(7), notes: 'Hash chained in evidence ledger.' },
      ],
      tags: ['forensic', 'phishing'],
      body: ['Four cloned domains recovered. C2 infrastructure shared across campaigns.'],
      uploadedDaysAgo: 9,
    },

    // --- Missing Person — Aman Verma (HIGH / CONFIDENTIAL) ---
    {
      case: caseMissing,
      title: 'Investigation report — movement timeline',
      description: 'Compiled timeline of district surveillance and contact attempts.',
      documentType: DOCUMENT_TYPES.INVESTIGATION_REPORT,
      category: 'Investigation',
      fileName: 'Timeline_Investigation_Report.pdf',
      status: DOCUMENT_STATUSES.UPLOADED,
      sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL,
      tags: ['missing-person', 'timeline'],
      body: ['Last ping near Sector V. Toll records under verification.'],
      uploadedDaysAgo: 3,
    },
    {
      case: caseMissing,
      title: 'CCTV frame — Sector V junction',
      description: 'Extracted frame from the junction camera on the day of disappearance.',
      documentType: DOCUMENT_TYPES.OTHER,
      category: 'CCTV',
      fileName: 'CCTV_SectorV_junction.png',
      kind: 'png',
      status: DOCUMENT_STATUSES.PENDING_REVIEW,
      sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL,
      verificationStatus: VERIFICATION_STATUSES.PENDING_REVIEW,
      tags: ['cctv', 'sector-v'],
      uploadedDaysAgo: 3,
    },
    {
      case: caseMissing,
      title: 'Identity document — Aman Verma',
      description: 'Reference scan used for verification and family reporting.',
      documentType: DOCUMENT_TYPES.IDENTITY_DOCUMENT,
      category: 'Identity',
      fileName: 'AmanVerma_Identity.png',
      kind: 'png',
      status: DOCUMENT_STATUSES.VERIFIED,
      sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL,
      aiStatus: AI_STATUSES.COMPLETED,
      verificationStatus: VERIFICATION_STATUSES.VERIFIED,
      verifiedBy: superAdmin._id,
      verifiedAt: daysAgo(2),
      integrityStatus: 'INTACT',
      verificationHistory: [
        { action: 'VERIFY', performedBy: superAdmin._id, timestamp: daysAgo(2), notes: 'Matches registered records.' },
      ],
      tags: ['identity'],
      uploadedDaysAgo: 3,
    },

    // --- Women Safety — Workplace Harassment (SENSITIVE) ---
    {
      case: caseWorkplace,
      title: 'Complaint — workplace harassment (women safety)',
      description: 'Complaint submitted through the DETECTRA women safety channel.',
      documentType: DOCUMENT_TYPES.COMPLAINT,
      category: 'Complaint',
      fileName: 'WorkplaceHarassment_Complaint.pdf',
      status: DOCUMENT_STATUSES.PENDING_REVIEW,
      sensitivity: SENSITIVITY_LEVELS.SENSITIVE,
      verificationStatus: VERIFICATION_STATUSES.PENDING_REVIEW,
      tags: ['women-safety', 'workplace', 'complaint'],
      body: ['Confidential complaint. Internal inquiry requested before escalation.'],
      uploadedDaysAgo: 3,
    },
    {
      case: caseWorkplace,
      title: 'Preliminary inquiry draft',
      description: 'Draft inquiry findings — returned for correction by senior officer.',
      documentType: DOCUMENT_TYPES.INVESTIGATION_REPORT,
      category: 'Inquiry',
      fileName: 'Preliminary_Inquiry_Draft.pdf',
      status: DOCUMENT_STATUSES.CORRECTION_REQUIRED,
      sensitivity: SENSITIVITY_LEVELS.SENSITIVE,
      verificationStatus: VERIFICATION_STATUSES.CORRECTION_REQUIRED,
      rejectionReason: 'Include exact dates of the reported incidents and witness identifiers.',
      verificationHistory: [
        { action: 'CORRECTION_REQUIRED', performedBy: users[ROLES.SENIOR_OFFICER] ? users[ROLES.SENIOR_OFFICER]._id : superAdmin._id, timestamp: daysAgo(1), notes: 'Include exact dates of the reported incidents and witness identifiers.' },
      ],
      aiStatus: AI_STATUSES.FAILED,
      tags: ['inquiry', 'draft'],
      body: ['Preliminary findings. Awaiting correction from the reporting officer.'],
      uploadedDaysAgo: 2,
    },
    {
      case: caseWorkplace,
      title: 'Medical report — victim consultation',
      description: 'Consultation report supporting the complaint.',
      documentType: DOCUMENT_TYPES.MEDICAL_REPORT,
      category: 'Medical',
      fileName: 'Medical_Report_Consultation.pdf',
      status: DOCUMENT_STATUSES.VERIFIED,
      sensitivity: SENSITIVITY_LEVELS.SENSITIVE,
      aiStatus: AI_STATUSES.COMPLETED,
      verificationStatus: VERIFICATION_STATUSES.VERIFIED,
      verifiedBy: superAdmin._id,
      verifiedAt: daysAgo(1),
      integrityStatus: 'INTACT',
      verificationHistory: [
        { action: 'VERIFY', performedBy: superAdmin._id, timestamp: daysAgo(1), notes: 'Obtained with consent.' },
      ],
      tags: ['medical'],
      body: ['Structured report recorded without disclosing sensitive clinical detail.'],
      uploadedDaysAgo: 2,
    },

    // --- Ransomware on Municipal Server (SENSITIVE) ---
    {
      case: caseRansom,
      title: 'Ransom note analysis',
      description: 'Decrypted copy of the ransom note extracted from the sample.',
      documentType: DOCUMENT_TYPES.EVIDENCE_REPORT,
      category: 'Ransomware',
      fileName: 'RansomNote_Analysis.pdf',
      status: DOCUMENT_STATUSES.UPLOADED,
      sensitivity: SENSITIVITY_LEVELS.SENSITIVE,
      tags: ['ransomware', 'note'],
      body: ['Payment instructions preserved. Wallet address forwarded to intel feed.'],
      uploadedDaysAgo: 5,
    },
    {
      case: caseRansom,
      title: 'Sample inventory — encrypted municipal files',
      description: 'Segregated sample manifest for forensic examination.',
      documentType: DOCUMENT_TYPES.OTHER,
      category: 'Forensic',
      fileName: 'Encrypted_Samples_Inventory.pdf',
      status: DOCUMENT_STATUSES.CORRECTION_REQUIRED,
      sensitivity: SENSITIVITY_LEVELS.SENSITIVE,
      verificationStatus: VERIFICATION_STATUSES.CORRECTION_REQUIRED,
      rejectionReason: 'Reconciliation with evidence ledger pending.',
      verificationHistory: [
        { action: 'CORRECTION_REQUIRED', performedBy: users[ROLES.FORENSIC_OFFICER] ? users[ROLES.FORENSIC_OFFICER]._id : superAdmin._id, timestamp: daysAgo(4), notes: 'Reconciliation with evidence ledger pending.' },
      ],
      tags: ['ransomware', 'inventory'],
      body: ['87 sample files segregated. Hash manifest produced.'],
      uploadedDaysAgo: 5,
    },
    {
      case: caseRansom,
      title: 'Forensic report — server image triage',
      description: 'Preliminary triage of the municipal server image.',
      documentType: DOCUMENT_TYPES.FORENSIC_REPORT,
      category: 'Forensic',
      fileName: 'ForensicReport_ServerTriage.pdf',
      status: DOCUMENT_STATUSES.PENDING_REVIEW,
      sensitivity: SENSITIVITY_LEVELS.SENSITIVE,
      verificationStatus: VERIFICATION_STATUSES.PENDING_REVIEW,
      tags: ['forensic', 'ransomware'],
      body: ['Encryption signature identified. Restoration blocked pending evidence preservation.'],
      uploadedDaysAgo: 4,
    },

    // --- Domestic Violence — Emergency Call (CONFIDENTIAL) ---
    {
      case: caseDomestic,
      title: 'Emergency transcript — SOS call',
      description: 'Transcribed emergency call that triggered the SOS.',
      documentType: DOCUMENT_TYPES.STATEMENT,
      category: 'Emergency',
      fileName: 'SOS_Call_Transcript.pdf',
      status: DOCUMENT_STATUSES.VERIFIED,
      sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL,
      aiStatus: AI_STATUSES.COMPLETED,
      verificationStatus: VERIFICATION_STATUSES.VERIFIED,
      verifiedBy: superAdmin._id,
      verifiedAt: daysAgo(15),
      integrityStatus: 'INTACT',
      verificationHistory: [
        { action: 'VERIFY', performedBy: superAdmin._id, timestamp: daysAgo(15), notes: 'Transcript verified against call recording.' },
      ],
      tags: ['women-safety', 'sos'],
      body: ['Dispatcher transcript. Victim safety coordinated with shelter.'],
      uploadedDaysAgo: 18,
    },
    {
      case: caseDomestic,
      title: 'Protection order draft — legal review',
      description: 'Draft protection order prepared by the legal officer.',
      documentType: DOCUMENT_TYPES.LEGAL_DOCUMENT,
      category: 'Legal',
      fileName: 'ProtectionOrder_Draft.pdf',
      status: DOCUMENT_STATUSES.PENDING_REVIEW,
      sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL,
      verificationStatus: VERIFICATION_STATUSES.PENDING_REVIEW,
      tags: ['legal', 'protection-order'],
      body: ['Reviewed for filing with the court.'],
      uploadedDaysAgo: 4,
    },

    // --- Organized Vehicle Theft Syndicate (CLOSED / NORMAL) ---
    {
      case: caseTheft,
      title: 'Chop-shop search memo',
      description: 'Original search memo from the recovery operation.',
      documentType: DOCUMENT_TYPES.INVESTIGATION_REPORT,
      category: 'Search',
      fileName: 'ChopShop_Search_Memo_v1.pdf',
      status: DOCUMENT_STATUSES.AI_PROCESSED,
      sensitivity: SENSITIVITY_LEVELS.NORMAL,
      aiStatus: AI_STATUSES.COMPLETED,
      version: 1,
      currentVersion: false,
      tags: ['theft', 'search'],
      body: ['Search conducted. Four vehicles recovered.'],
      uploadedDaysAgo: 30,
    },
    {
      case: caseTheft,
      title: 'Chop-shop search memo (corrected)',
      description: 'Corrected search memo superseding version 1.',
      documentType: DOCUMENT_TYPES.INVESTIGATION_REPORT,
      category: 'Search',
      fileName: 'ChopShop_Search_Memo_v2.pdf',
      status: DOCUMENT_STATUSES.VERIFIED,
      sensitivity: SENSITIVITY_LEVELS.NORMAL,
      aiStatus: AI_STATUSES.COMPLETED,
      version: 2,
      currentVersion: true,
      verifiedBy: superAdmin._id,
      verifiedAt: daysAgo(20),
      integrityStatus: 'INTACT',
      verificationHistory: [
        { action: 'VERIFY', performedBy: superAdmin._id, timestamp: daysAgo(20), notes: 'Recovery log reconciled.' },
      ],
      tags: ['theft', 'search'],
      body: ['Corrected vehicle registry for four recovered units.'],
      uploadedDaysAgo: 20,
    },

    // --- Corporate Espionage — Data Theft (ON HOLD / SENSITIVE) ---
    {
      case: caseEspionage,
      title: 'Exfiltration audit report',
      description: 'Prepared audit data awaiting legal opinion on seizure scope.',
      documentType: DOCUMENT_TYPES.INVESTIGATION_REPORT,
      category: 'Audit',
      fileName: 'Exfiltration_Audit_Report.pdf',
      status: DOCUMENT_STATUSES.UPLOADED,
      sensitivity: SENSITIVITY_LEVELS.SENSITIVE,
      tags: ['espionage', 'audit'],
      body: ['Source code exfiltration timeline reconstructed from endpoint telemetry.'],
      uploadedDaysAgo: 20,
    },

    // --- Road Accident — Fatal Hit and Run (PENDING_REVIEW / NORMAL) ---
    {
      case: caseAccident,
      title: 'Traffic camera frame — southern bypass',
      description: 'Extracted frame showing the suspect vehicle before the incident.',
      documentType: DOCUMENT_TYPES.OTHER,
      category: 'CCTV',
      fileName: 'Camera_Frame_SouthernBypass.png',
      kind: 'png',
      status: DOCUMENT_STATUSES.PENDING_REVIEW,
      sensitivity: SENSITIVITY_LEVELS.NORMAL,
      verificationStatus: VERIFICATION_STATUSES.PENDING_REVIEW,
      tags: ['accident', 'cctv'],
      uploadedDaysAgo: 8,
    },
    {
      case: caseAccident,
      title: 'Vehicle identification — toll data',
      description: 'Suspect vehicle identified from toll plaza records.',
      documentType: DOCUMENT_TYPES.INVESTIGATION_REPORT,
      category: 'Investigation',
      fileName: 'Toll_Vehicle_Identification.pdf',
      status: DOCUMENT_STATUSES.VERIFIED,
      sensitivity: SENSITIVITY_LEVELS.NORMAL,
      aiStatus: AI_STATUSES.COMPLETED,
      verificationStatus: VERIFICATION_STATUSES.VERIFIED,
      verifiedBy: superAdmin._id,
      verifiedAt: daysAgo(1),
      integrityStatus: 'INTACT',
      verificationHistory: [
        { action: 'VERIFY', performedBy: superAdmin._id, timestamp: daysAgo(1), notes: 'Matches plate captured at bypass.' },
      ],
      tags: ['accident', 'vehicle'],
      body: ['Plate and owner details matched to case.'],
      uploadedDaysAgo: 2,
    },

    // --- Rejected Preliminary Inquiry (REJECTED / NORMAL) ---
    {
      case: caseBoundary,
      title: 'Boundary inquiry notes',
      description: 'Inquiry notes — no criminal intent established.',
      documentType: DOCUMENT_TYPES.OTHER,
      category: 'Inquiry',
      fileName: 'Boundary_Inquiry_Notes.pdf',
      status: DOCUMENT_STATUSES.REJECTED,
      sensitivity: SENSITIVITY_LEVELS.NORMAL,
      verificationStatus: VERIFICATION_STATUSES.REJECTED,
      rejectionReason: 'No evidence of criminal act; parties advised civil remedies.',
      verificationHistory: [
        { action: 'REJECT', performedBy: users[ROLES.SENIOR_OFFICER] ? users[ROLES.SENIOR_OFFICER]._id : superAdmin._id, timestamp: daysAgo(30), notes: 'No evidence of criminal act; parties advised civil remedies.' },
      ],
      aiStatus: AI_STATUSES.COMPLETED,
      tags: ['dispute', 'inquiry'],
      body: ['Site visits documented. Both parties submitted statements.'],
      uploadedDaysAgo: 40,
    },

    // --- Draft — Anonymous Tip Assessment (DRAFT / NORMAL) ---
    {
      case: caseTip,
      title: 'Anonymous tip summary',
      description: 'Summarized procurement irregularity tip under assessment.',
      documentType: DOCUMENT_TYPES.COMPLAINT,
      category: 'Tip',
      fileName: 'Anonymous_Tip_Summary.pdf',
      status: DOCUMENT_STATUSES.UPLOADED,
      sensitivity: SENSITIVITY_LEVELS.NORMAL,
      tags: ['tip', 'procurement'],
      body: ['Redacted for preliminary assessment.'],
      uploadedDaysAgo: 1,
    },

    // --- Archived Arson Investigation (ARCHIVED / CONFIDENTIAL) ---
    {
      case: caseArson,
      title: 'Arson case file — closed prosecution records',
      description: 'Historic case file retained under retention policy.',
      documentType: DOCUMENT_TYPES.COURT_DOCUMENT,
      category: 'Archive',
      fileName: 'Arson_CaseFile.pdf',
      status: DOCUMENT_STATUSES.ARCHIVED,
      sensitivity: SENSITIVITY_LEVELS.CONFIDENTIAL,
      verificationStatus: VERIFICATION_STATUSES.VERIFIED,
      verifiedBy: users[ROLES.SUPER_OFFICER] ? users[ROLES.SUPER_OFFICER]._id : superAdmin._id,
      verifiedAt: daysAgo(300),
      integrityStatus: 'INTACT',
      verificationHistory: [
        { action: 'VERIFY', performedBy: users[ROLES.SUPER_OFFICER] ? users[ROLES.SUPER_OFFICER]._id : superAdmin._id, timestamp: daysAgo(300), notes: 'Archived after retention review.' },
      ],
      tags: ['archived', 'arson'],
      body: ['Prosecution complete. Retained for statutory period.'],
      uploadedDaysAgo: 320,
    },
  ];

  let created = 0;
  let skipped = 0;

  // Resolve the version chain: v2 references v1 as parent after v1 is created.
  const versionChain = {
    carriedParentId: null,
  };

  const mapped = specs.filter((s) => {
    if (!s.case) {
      console.log(`  [Doc] Skipped (case not found): ${s.title}`);
      skipped += 1;
      return false;
    }
    return true;
  });

  for (const spec of mapped) {
    if (spec.title.includes('Chop-shop search memo (corrected)')) {
      spec.versionRootId = versionChain.carriedParentId;
      spec.parentDocumentId = versionChain.carriedParentId;
    }
    const doc = await persist(spec, spec.case, users);
    if (doc) {
      created += 1;
      if (spec.title === 'Chop-shop search memo') versionChain.carriedParentId = doc._id;
    } else {
      skipped += 1;
    }
  }

  console.log(`\n  Demo documents: ${created} created, ${skipped} already existed`);
}

async function main() {
  await connectDB();
  console.log(`\nDatabase: DETECTRA (MongoDB Atlas)\n`);
  await seedDemoDocuments();
  console.log(`${'='.repeat(60)}\nSeed complete.\n`);
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });