#!/usr/bin/env node
/**
 * READ-ONLY backup: dumps every collection of the DETECTRA MongoDB to
 * backend/backups/<timestamp>/ as newline-delimited JSON files.
 *
 * Performs NO writes to the live database. Used as a safety net before the
 * real-data migration purge. Restore = load the files back into the same
 * collection names.
 *
 * Usage:  node scripts/backup-db.js
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

const uri = process.env.MONGO_URI;

(async () => {
  if (!uri) {
    console.error('MONGO_URI not set in backend/.env');
    process.exit(1);
  }
  await mongoose.connect(uri, { useNewUrlParser: true, useUnifiedTopology: true });

  const db = mongoose.connection.db;
  const collections = (await db.listCollections().toArray()).map((c) => c.name).sort();

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outDir = path.join(__dirname, '..', 'backups', stamp);
  fs.mkdirSync(outDir, { recursive: true });

  let total = 0;
  for (const name of collections) {
    const col = db.collection(name);
    const count = await col.countDocuments({});
    const docs = await col.find({}).toArray();
    fs.writeFileSync(path.join(outDir, `${name}.json`), JSON.stringify(docs, null, 2));
    total += docs.length;
    console.log(`  ${name}: ${docs.length} docs (count check ${count})`);
  }

  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify({
    exportedAt: new Date().toISOString(),
    uri: uri.replace(/\/\/[^@]+@/, '//***@'),
    database: db.databaseName,
    collections,
    totalDocs: total,
  }, null, 2));

  console.log(`\nBackup complete: ${total} docs across ${collections.length} collections -> ${outDir}`);
  await mongoose.disconnect();
})().catch(async (e) => {
  console.error('Backup failed:', e);
  try { await mongoose.disconnect(); } catch (_) {}
  process.exit(1);
});