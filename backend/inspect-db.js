#!/usr/bin/env node
/**
 * READ-ONLY inspection of the DETECTRA MongoDB.
 * Lists collections, counts, and representative samples so we can classify
 * production vs demo/mock data BEFORE any migration or cleanup.
 * Performs NO writes, NO deletes.
 */
require('dotenv').config();
const mongoose = require('mongoose');

const uri = process.env.MONGO_URI;

(async () => {
  if (!uri) {
    console.error('MONGO_URI not set in backend/.env');
    process.exit(1);
  }
  await mongoose.connect(uri, { useNewUrlParser: true, useUnifiedTopology: true });
  console.log('Connected (read-only intent).\n');

  const db = mongoose.connection.db;
  const collections = (await db.listCollections().toArray()).map((c) => c.name).sort();
  console.log(`Collections (${collections.length}):`);
  collections.forEach((c) => console.log('  -', c));

  const SAMPLE_LIMIT = 3;
  const PROJECT = {};

  for (const name of collections) {
    const col = db.collection(name);
    const count = await col.countDocuments({});
    console.log(`\n=== ${name}  (count: ${count}) ===`);
    if (count === 0) continue;
    const sample = await col.find({}).limit(SAMPLE_LIMIT).toArray();
    sample.forEach((doc) => {
      const out = Object.keys(doc).reduce((acc, k) => {
        const v = doc[k];
        if (v === undefined || v === null) return acc;
        if (k === '_id') return acc;
        if (Array.isArray(v) && v.length > 5) acc[k] = `Array(${v.length})`;
        else if (Array.isArray(v)) acc[k] = v.map((i) => (i && i._id ? i._id.toString() : i));
        else if (typeof v === 'object' && v instanceof Date) acc[k] = v.toISOString();
        else if (typeof v === 'object') acc[k] = JSON.stringify(v).slice(0, 120);
        else if (String(v).length > 80) acc[k] = String(v).slice(0, 80) + '…';
        else acc[k] = v;
        return acc;
      }, {});
      console.log(' -', JSON.stringify(out));
    });
  }

  await mongoose.disconnect();
  console.log('\nInspection complete. No data was modified.');
})().catch(async (e) => {
  console.error('Inspection failed:', e.message);
  try { await mongoose.disconnect(); } catch (_) {}
  process.exit(1);
});