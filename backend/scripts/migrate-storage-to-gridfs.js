require('dotenv').config();

const mongoose = require('mongoose');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');

const Document = require('../src/models/Document');
const Evidence = require('../src/models/Evidence');

const storage = require('../src/storage/storage.service');
const gridfs = require('../src/storage/gridfs.driver');

function sha256(buffer) {
    return crypto.createHash('sha256')
        .update(buffer)
        .digest('hex');
}

async function migrate() {
    let migrated = 0;
    let skipped = 0;
    let failed = 0;

    try {
        await mongoose.connect(process.env.MONGO_URI, {
            autoIndex: false,
            autoCreate: false
        });

        console.log('Database connected:', mongoose.connection.name);

        for (const Model of [Document, Evidence]) {
            const records = await Model.find()
                .select('storageReference fileHash')
                .lean();

            console.log('\nMigrating:', Model.modelName);

            for (const record of records) {
                const ref = record.storageReference;

                try {
                    const localPath =
                        storage.assertSafeRelativePath(ref);

                    const buffer = await fs.readFile(localPath);
                    const originalHash = sha256(buffer);

                    if (originalHash !== record.fileHash?.hash) {
                        throw new Error('Original hash mismatch');
                    }

                    const alreadyExists = await gridfs.exists(ref);

                    if (!alreadyExists) {
                        await gridfs.save(ref, buffer);
                    }

                    const migratedHash = await storage.hashStream(
                        gridfs.createReadStream(ref)
                    );

                    if (migratedHash !== originalHash) {
                        throw new Error('GridFS hash mismatch');
                    }

                    if (alreadyExists) {
                        skipped++;
                        console.log('VERIFIED EXISTING:', ref);
                    } else {
                        migrated++;
                        console.log('MIGRATED:', ref);
                    }

                } catch (error) {
                    failed++;
                    console.error('FAILED:', ref, error.message);
                }
            }
        }

        console.log('\n===== MIGRATION SUMMARY =====');
        console.log('Migrated:', migrated);
        console.log('Already migrated and verified:', skipped);
        console.log('Failed:', failed);
        console.log('Total verified:', migrated + skipped);

        if (failed > 0) {
            process.exitCode = 1;
        }

    } finally {
        await mongoose.disconnect();
    }
}

migrate().catch(error => {
    console.error(error);
    process.exitCode = 1;
});