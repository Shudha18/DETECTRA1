#!/usr/bin/env node
/**
 * Seeds one test user per role into MongoDB for manual dashboard testing.
 * Run:   node seed-test-users.js   (from backend/)
 * Idempotent — skips roles that already exist.
 * Password for every user: TestPass@123
 */
require('dotenv').config();
const connectDB = require('./src/config/db');
const User = require('./src/models/User');
const { ROLES, ROLE_PERMISSIONS } = require('./src/utils/constants');

const DEFAULT_PASSWORD = 'TestPass@123';

const ROLE_LABELS = {
  SUPER_ADMIN:            'Admin User',
  INVESTIGATION_OFFICER:  'Investigator User',
  SENIOR_OFFICER:         'Senior Officer User',
  SUPER_OFFICER:          'Super Officer User',
  FORENSIC_OFFICER:       'Forensic Officer User',
  LEGAL_OFFICER:          'Legal Officer User',
  COURT_USER:             'Court User',
  AUDITOR:                'Auditor User',
  SAFETY_RESPONDER:       'Safety Responder User',
  WOMEN_USER:             'Women Safety User',
  READ_ONLY_OFFICER:      'Read Only User',
};

const EMAIL_DOMAIN = 'capstone.local';

async function main() {
  await connectDB();
  let created = 0;
  let skipped = 0;

  for (const role of Object.values(ROLES)) {
    const email = `${role.toLowerCase().replace(/_/g, '.')}@${EMAIL_DOMAIN}`;
    const existing = await User.findOne({ email });
    if (existing) {
      skipped++;
      continue;
    }
    await User.create({
      name: ROLE_LABELS[role] || role,
      email,
      password: DEFAULT_PASSWORD,
      role,
      permissions: ROLE_PERMISSIONS[role] || [],
      isActive: true,
    });
    created++;
  }

  console.log(`\nSeed complete: ${created} created, ${skipped} skipped (already exist)`);
  console.log(`\nCredentials — every user:  password = ${DEFAULT_PASSWORD}\n`);
  console.log('Role                                Email');
  console.log('─'.repeat(70));
  for (const role of Object.values(ROLES)) {
    const email = `${role.toLowerCase().replace(/_/g, '.')}@${EMAIL_DOMAIN}`;
    console.log(`${(ROLE_LABELS[role] || role).padEnd(36)} ${email}`);
  }
  process.exit(0);
}

main().catch((err) => { console.error(err); process.exit(1); });
