/**
 * Abstract storage layer for uploaded documents.
 *
 * MongoDB stores only metadata + a secure relative reference (storageReference).
 * Binary content lives in a pluggable storage driver. The local-disk driver is
 * used for development; a future cloud/object-storage driver (e.g. S3) can be
 * added behind the same interface without changing the Document module.
 *
 * Security rules enforced here:
 *  - stored files live OUTSIDE public frontend assets and are never served statically
 *  - relative paths are validated and contained within the storage root
 *    (path traversal prevented)
 *  - file names/paths are always generated server-side, never taken from user input
 *  - streams are only exposed through authorized backend endpoints
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const gridfs = require('./gridfs.driver');
const logger = require('../utils/logger');

const STORAGE_DRIVER = process.env.STORAGE_DRIVER || 'local';
const STORAGE_ROOT = process.env.STORAGE_DIR || path.join(__dirname, '../../uploads/storage');

const SAFE_REL_PATH = /^[a-zA-Z0-9][a-zA-Z0-9/._-]*$/;

function assertSafeRelativePath(relPath) {
  if (typeof relPath !== 'string' || !relPath || !SAFE_REL_PATH.test(relPath)) {
    throw new Error('Invalid storage path.');
  }
  if (path.isAbsolute(relPath)) {
    throw new Error('Invalid storage path.');
  }
  const resolved = path.normalize(path.resolve(STORAGE_ROOT, relPath));
  const relative = path.relative(
    path.resolve(STORAGE_ROOT), resolved
  );
  if (!relative || relative === '..' ||
      relative.startsWith('..' + path.sep) ||
      path.isAbsolute(relative) ||
      relPath.split('/').some(
        part => part === '..' || part === '.' || !part
      )) {
    throw new Error('Invalid storage path.');
  }
  return resolved;
}

/* --------------------------- local disk driver --------------------------- */

async function saveToLocal(relPath, buffer) {
  const absolute = assertSafeRelativePath(relPath);
  await fs.promises.mkdir(path.dirname(absolute), { recursive: true });
  await fs.promises.writeFile(absolute, buffer);
  return relPath;
}

function createReadStreamLocal(relPath) {
  const absolute = assertSafeRelativePath(relPath);
  return fs.createReadStream(absolute);
}

function createHashStreamLocal(relPath) {
  const absolute = assertSafeRelativePath(relPath);
  return fs.createReadStream(absolute);
}

async function deleteLocal(relPath) {
  const absolute = assertSafeRelativePath(relPath);
  try {
    await fs.promises.unlink(absolute);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

async function existsLocal(relPath) {
  const absolute = assertSafeRelativePath(relPath);
  try {
    await fs.promises.access(absolute, fs.constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

async function sizeLocal(relPath) {
  const absolute = assertSafeRelativePath(relPath);
  const stat = await fs.promises.stat(absolute);
  return stat.size;
}

/* ------------------------------ driver switch ---------------------------- */

function save(relPath, buffer) {
  switch (STORAGE_DRIVER) {
    case 'local':
      return saveToLocal(relPath, buffer);
    case 'gridfs':
      assertSafeRelativePath(relPath);
      return gridfs.save(relPath, buffer);
    case 's3':
      // TODO(cloud): implement object-store driver with the same interface
      throw new Error('S3 storage driver not implemented yet.');
    default:
      throw new Error(`Unknown storage driver: ${STORAGE_DRIVER}`);
  }
}

function createReadStream(relPath) {
  switch (STORAGE_DRIVER) {
    case 'local':
      return createReadStreamLocal(relPath);
    case 'gridfs':
      assertSafeRelativePath(relPath);
      return gridfs.createReadStream(relPath);
    default:
      throw new Error(`Unknown storage driver: ${STORAGE_DRIVER}`);
  }
}

function createHashStream(relPath) {
  switch (STORAGE_DRIVER) {
    case 'local':
      return createHashStreamLocal(relPath);
    case 'gridfs':
      assertSafeRelativePath(relPath);
      return gridfs.createReadStream(relPath);
    default:
      throw new Error(`Unknown storage driver: ${STORAGE_DRIVER}`);
  }
}

function remove(relPath) {
  switch (STORAGE_DRIVER) {
    case 'local':
      return deleteLocal(relPath);
    case 'gridfs':
      assertSafeRelativePath(relPath);
      return gridfs.remove(relPath);
    default:
      throw new Error(`Unknown storage driver: ${STORAGE_DRIVER}`);
  }
}

function exists(relPath) {
  switch (STORAGE_DRIVER) {
    case 'local':
      return existsLocal(relPath);
    case 'gridfs':
      assertSafeRelativePath(relPath);
      return gridfs.exists(relPath);
    default:
      return Promise.resolve(false);
  }
}

function size(relPath) {
  switch (STORAGE_DRIVER) {
    case 'local':
      return sizeLocal(relPath);
    case 'gridfs':
      assertSafeRelativePath(relPath);
      return gridfs.size(relPath);
    default:
      return Promise.resolve(null);
  }
}

function hashStream(stream) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

// Generate a safe, collision-free relative storage path (server-side only).
function buildStoragePath(extension) {
  const now = new Date();
  const safeExt = extension && extension.startsWith('.') && /^\.[a-zA-Z0-9]{1,8}$/.test(extension)
    ? extension.toLowerCase()
    : '.bin';
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const name = crypto.randomBytes(16).toString('hex');
  return `documents/${yyyy}/${mm}/${name}${safeExt}`;
}

module.exports = {
  driver: STORAGE_DRIVER,
  root: STORAGE_ROOT,
  save,
  createReadStream,
  createHashStream,
  remove,
  exists,
  size,
  hashStream,
  buildStoragePath,
  assertSafeRelativePath,
};

logger.info(`Storage driver: ${STORAGE_DRIVER} (root: ${STORAGE_ROOT})`);