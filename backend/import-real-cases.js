#!/usr/bin/env node
/**
 * DETECTRA real-data migration — importer for the two REAL case files.
 *
 * Reads the two real JPEG case records from caseRowFolder and imports them
 * through the REAL application pipeline (caseService.createCase +
 * documentService.uploadDocument) so every audit event, SHA-256 hash, search
 * index chunk and storage write is produced by the same code path the running
 * backend uses. The original bytes are preserved 1:1 (source SHA-256 must equal
 * the stored SHA-256 after import).
 *
 * Investigator ownership (PART 2 — Case Creation & Ownership):
 *   - The importer REQUIRES an explicit INVESTIGATION_OFFICER to be selected
 *     via --investigator <email> (or DETECTRA_IMPORT_INVESTIGATOR env). It never
 *     defaults to SUPER_ADMIN. New real cases are created with the selected
 *     INVESTIGATION_OFFICER as createdBy AND investigator of record, matching
 *     the live createCase pipeline.
 *   - Existing real cases (e.g. the two legacy cases that were created by
 *     SUPER_ADMIN during the earlier migration) are NEVER silently reassigned.
 *     If a matching case already exists and is owned by somebody else, the
 *     importer logs an explicit warning and leaves ownership untouched — a
 *     deliberate reassignment is an administrative CASES_ASSIGN action and is
 *     audited separately.
 *
 * Honesty rules honoured:
 *   - NO invented case/document metadata. Titles and descriptions are derived
 *     only from the provided file names; all other fields use platform defaults
 *     or are left empty ("No description provided.").
 *   - AI results are never fabricated: aiStatus stays NOT_STARTED because the
 *     AI service (:5001) is offline. enqueueForProcessing still fires, exactly
 *     like the real upload route.
 *
 * Idempotent + hash-aware:
 *   - A source file whose SHA-256 already exists on an active Document is a
 *     no-op (skipped), regardless of how many times the script is run.
 *   - Cases are matched by exact title so re-runs reuse the existing case.
 *   - No documents/cases are ever deleted; no collection is dropped.
 *
 * Usage:  node import-real-cases.js --investigator officer@detectra.com   (from backend/)
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const connectDB = require('./src/config/db');
const User = require('./src/models/User');
const Case = require('./src/models/Case');
const Document = require('./src/models/Document');
const caseService = require('./src/services/case.service');
const documentService = require('./src/services/document.service');
const searchService = require('./src/services/search.service');
const storage = require('./src/storage/storage.service');
const { ROLES } = require('./src/utils/constants');

const CASE_ROW_FOLDER = path.join(__dirname, '..', 'caseRowFolder');

// Exactly the two real files. Nothing else is imported.
const REAL_FILES = ['images.jpeg', 'kkk.jpeg'];

function parseArgv(argv) {
  let investigator = null;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--investigator') {
      investigator = argv[i + 1];
    }
  }
  return {
    investigator: investigator || process.env.DETECTRA_IMPORT_INVESTIGATOR || null,
  };
}

/**
 * Resolve the INVESTIGATION_OFFICER who will own newly imported real cases.
 * Deterministic: exact email match (case-insensitive), no defaulting to
 * SUPER_ADMIN, no fabricated investigator.
 */
async function resolveInvestigator(email) {
  if (!email || !String(email).trim()) {
    throw new Error(
      'No investigator selected. Pass --investigator <email> (or set DETECTRA_IMPORT_INVESTIGATOR) to the INVESTIGATION_OFFICER who will own the imported real cases.'
    );
  }
  const identifier = String(email).trim();
  const officer = await User.findOne({ email: identifier.toLowerCase() })
    .select('_id name email role isActive')
    .lean();
  if (!officer) {
    throw new Error(`No investigation officer found with email "${identifier}". Exact email required (deterministic import).`);
  }
  if (officer.role !== ROLES.INVESTIGATION_OFFICER) {
    throw new Error(`User "${identifier}" has role ${officer.role}, not INVESTIGATION_OFFICER. Refusing to import real cases under a non-investigator.`);
  }
  if (!officer.isActive) {
    throw new Error(`Investigation officer "${identifier}" is inactive. Refusing to import real cases under an inactive account.`);
  }
  return officer;
}

const fakeReq = () => ({
  ip: '127.0.0.1',
  connection: { remoteAddress: '127.0.0.1' },
  headers: {},
  get: () => 'detectra-import-cli',
});

const actor = (u) => ({
  id: String(u._id),
  _id: u._id,
  role: u.role,
  email: u.email,
  permissions: Array.isArray(u.permissions) ? u.permissions : [],
});

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

async function ensureRealFiles() {
  const results = [];
  for (const name of REAL_FILES) {
    const abs = path.join(CASE_ROW_FOLDER, name);
    if (!fs.existsSync(abs)) {
      throw new Error(`Real case file missing: ${abs}`);
    }
    const buffer = fs.readFileSync(abs);
    const mimeInfo = { buffer, originalname: name, mimetype: 'image/jpeg', size: buffer.length };
    results.push({
      name,
      abs,
      buffer,
      hash: sha256(buffer),
      mimeInfo,
      file: {
        originalName: name,
        size: buffer.length,
        sha256: sha256(buffer),
      },
    });
  }
  return results;
}

(async () => {
  await connectDB();

  const { investigator: investigatorEmail } = parseArgv(process.argv.slice(2));
  const officer = await resolveInvestigator(investigatorEmail);
  const officerCtx = actor(officer);
  const officerReq = fakeReq();
  officerReq.user = officerCtx;

  console.log(`[import] investigator of record for new real cases: ${officer.name} <${officer.email}> (${officer.role})`);

  const files = await ensureRealFiles();
  console.log(`[import] ${files.length} real case file(s) located in caseRowFolder:\n`);
  files.forEach((f) => console.log(`  - ${f.name}  (${f.file.size} bytes, sha256 ${f.file.sha256})`));

  const summary = { files: [], skipped: [], created: [], reusedCases: [] };

  for (const f of files) {
    console.log(`\n[import] processing ${f.name} ...`);

    // 1) Idempotency gate: is this exact file (by SHA-256) already imported?
    const existingDoc = await Document.findOne({
      'fileHash.hash': f.file.sha256,
      isActive: true,
    }).select('documentNumber title caseId fileHash storageReference');

    if (existingDoc) {
      console.log(`[import] SKIP ${f.name}: identical file (sha256 ${f.file.sha256.slice(0, 16)}…) already imported as ${existingDoc.documentNumber}`);
      // Still verify the stored bytes are byte-identical to the source file.
      const storedHash = await storage.hashStream(storage.createHashStream(existingDoc.storageReference));
      const ok = storedHash === f.file.sha256;
      console.log(`[import] integrity (existing) ${ok ? 'OK' : 'FAILED'} — source ${f.file.sha256} / stored ${storedHash}`);
      if (!ok) {
        throw new Error(`Integrity check failed for ${f.name}: stored bytes differ from source bytes.`);
      }
      summary.skipped.push({ file: f.name, documentNumber: existingDoc.documentNumber, storedSha256: storedHash });
      continue;
    }

    // 2) Reuse an existing real case with this exact title, else create one via
    //    the real createCase pipeline — owned by the selected investigator.
    let caseDoc = await Case.findOne({ title: f.name, 'deleted.isDeleted': { $ne: true } }).select('_id title caseNumber createdBy investigators');
    if (!caseDoc) {
      caseDoc = await caseService.createCase(
        {
          title: f.name,
          description: 'No description provided.',
          type: 'OTHER',
          category: undefined,
          priority: undefined,
          sensitivity: 'NORMAL',
          location: undefined,
          incidentDate: undefined,
          reportedDate: new Date(),
          tags: [],
        },
        officerCtx,
        officerReq
      );
      console.log(`[import] created real case ${caseDoc.caseNumber} ("${caseDoc.title}") via caseService.createCase (owner ${officer.email})`);
      summary.created.push({ type: 'CASE', ref: caseDoc.caseNumber, owner: officer.email });
    } else {
      // Ownership is preserved — never silently reassigned (PART 2 / BR7).
      const caseOwner = await User.findById(caseDoc.createdBy).select('_id email role').lean();
      if (caseOwner && String(caseOwner._id) !== String(officer._id)) {
        console.warn(
          `[import] WARN reuse case ${caseDoc.caseNumber} ("${caseDoc.title}"): ownership preserved for ${caseOwner.email} (${caseOwner.role}). No silent reassignment. Use the assignment API for a deliberate, audited ownership change.`
        );
      } else {
        console.log(`[import] reuse existing case ${caseDoc.caseNumber} ("${caseDoc.title}") owned by selected investigator ${officer.email}`);
      }
      summary.reusedCases.push({ ref: caseDoc.caseNumber, ownedBy: caseOwner ? caseOwner.email : null });
    }

    // 3) Upload the REAL bytes through the real document pipeline. The multer
    //    route only places the file into memory; we build the same in-memory
    //    file shape and call the exact service used by the live upload route.
    const doc = await documentService.uploadDocument(
      {
        caseId: String(caseDoc._id),
        title: f.name,
        description: 'No description provided.',
        documentType: 'OTHER',
        category: undefined,
        sensitivity: 'NORMAL',
        tags: [],
      },
      f.mimeInfo,
      officerCtx,
      officerReq
    );
    console.log(`[import] uploaded real document ${doc.documentNumber} ("${doc.title}") via documentService.uploadDocument`);
    summary.created.push({ type: 'DOCUMENT', ref: doc.documentNumber });

    // 4) Confirm search indexing (createCase/uploadDocument index fire-and-forget).
    const indexed = await searchService.indexCase(caseDoc);
    const indexedDoc = await searchService.indexDocument(doc);
    console.log(`[import] search index: case chunks=${indexed.length}, document chunks=${indexedDoc.length}`);

    // 5) Integrity gate: stored bytes must hash to the EXACT source SHA-256.
    const storedDoc = await Document.findById(doc._id)
      .select('storageReference fileHash storedFileName');
    if (!storedDoc || !storedDoc.storageReference) {
      throw new Error(`Integrity check failed for ${f.name}: document record missing storageReference.`);
    }
    const storedHash = await storage.hashStream(storage.createHashStream(storedDoc.storageReference));
    const ok = storedHash === f.file.sha256;
    const hashDocOk = storedDoc.fileHash && storedDoc.fileHash.hash === f.file.sha256;
    console.log(`[import] integrity ${ok && hashDocOk ? 'OK' : 'FAILED'} — source ${f.file.sha256} / stored ${storedHash} / doc.hash ${storedDoc.fileHash ? storedDoc.fileHash.hash : 'n/a'}`);
    if (!ok || !hashDocOk) {
      throw new Error(`Integrity check failed for ${f.name}: stored bytes or metadata differ from source bytes.`);
    }

    summary.files.push({
      file: f.name,
      sourceSha256: f.file.sha256,
      storedSha256: storedHash,
      size: f.file.size,
      caseNumber: caseDoc.caseNumber,
      documentNumber: doc.documentNumber,
      storageReference: storedDoc.storageReference,
    });
  }

  console.log('\n[import] summary:\n' + JSON.stringify(summary, null, 2));

  const mongoose = require('mongoose');
  await mongoose.disconnect();
  console.log('\n[import] complete.');
})().catch(async (e) => {
  console.error('[import] FAILED:', e);
  try { const mongoose = require('mongoose'); await mongoose.disconnect(); } catch (_) {}
  process.exit(1);
});