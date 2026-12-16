#!/usr/bin/env node
/**
 * Drive the REAL AI pipeline for the two real DETECTRA documents.
 *
 * Uses the genuine backend AI queue (ai.queue.enqueue -> ai.service.runPipeline
 * -> ai.service.confirmProcessing). The Python AI service (:5001) must be up.
 * Results are REAL (OCR + classification + quality + similarity + anomaly from
 * the PaddleOCR model) — nothing is fabricated.
 *
 * Usage:  node scripts/ai-process-real.js
 */
require('dotenv').config();
const connectDB = require('../src/config/db');
require('../src/models');
const Document = require('../src/models/Document');
const aiQueue = require('../src/services/ai.queue');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TERMINAL = new Set(['COMPLETED', 'FAILED']);

(async () => {
  await connectDB();
  const docs = await Document.find({ isActive: true }).select('_id documentNumber title aiStatus');
  console.log(`[ai-real] documents to process: ${docs.length}`);
  for (const d of docs) {
    const res = await aiQueue.enqueue(String(d._id));
    console.log(`[ai-real] enqueued ${d.documentNumber} (${d.title}): queued=${res.queued} job=${res.jobId}`);
  }

  const deadline = Date.now() + 5 * 60 * 1000;
  let pending = docs.length;
  while (pending > 0 && Date.now() < deadline) {
    await sleep(2000);
    const cur = await Document.find({ isActive: true }).select('_id documentNumber title aiStatus aiProcessedAt');
    pending = cur.filter((c) => !TERMINAL.has(c.aiStatus)).length;
    console.log(`[ai-real] pending=${pending}  statuses=${cur.map((c) => `${c.documentNumber}:${c.aiStatus}`).join(', ')}`);
  }

  console.log('\n[ai-real] final states:');
  const final = await Document.find({ isActive: true })
    .select('_id documentNumber title aiStatus ocrStatus aiProcessedAt aiProcessing');
  for (const d of final) {
    console.log(` - ${d.documentNumber} (${d.title}): aiStatus=${d.aiStatus} ocrStatus=${d.ocrStatus} completed=${d.aiProcessedAt || '-'} model=${d.aiProcessing && d.aiProcessing.modelVersion || '-'}`);
  }
  await (require('mongoose')).disconnect();
})().catch(async (e) => {
  console.error('[ai-real] FAILED:', e);
  try { await (require('mongoose')).disconnect(); } catch (_) {}
  process.exit(1);
});