const mongoose = require('mongoose');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const BUCKET_NAME = 'detectra_storage';

function getBucket() {
    if (mongoose.connection.readyState !== 1) {
        throw new Error('MongoDB is not connected.');
    }

    return new mongoose.mongo.GridFSBucket(
        mongoose.connection.db,
        { bucketName: BUCKET_NAME }
    );
}

async function findFile(relPath) {
    return getBucket()
        .find({ _id: relPath })
        .limit(1)
        .next();
}

async function save(relPath, buffer) {
    const bucket = getBucket();

    const stream = bucket.openUploadStreamWithId(
        relPath,
        relPath
    );

    await pipeline(
        Readable.from([buffer]),
        stream
    );

    return relPath;
}

function createReadStream(relPath) {
    return getBucket().openDownloadStream(relPath);
}

async function remove(relPath) {
    const file = await findFile(relPath);

    if (file) {
        await getBucket().delete(file._id);
    }
}

async function exists(relPath) {
    return Boolean(await findFile(relPath));
}

async function size(relPath) {
    const file = await findFile(relPath);

    if (!file) {
        throw new Error('Stored file not found.');
    }

    return file.length;
}

module.exports = {
    save,
    createReadStream,
    remove,
    exists,
    size
};