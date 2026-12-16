const multer = require('multer');
const { ALLOWED_FILE_TYPES, MAX_FILE_SIZE } = require('../utils/constants');

// In-memory buffering: the service computes the SHA-256 and then writes the
// buffer to the secure storage layer. Files are never dropped into a public or
// temp directory on the web server.
const storage = multer.memoryStorage();

const fileFilter = (req, file, cb) => {
  if (ALLOWED_FILE_TYPES.includes(file.mimetype)) {
    cb(null, true);
  } else {
    const error = new Error(`File type ${file.mimetype} is not allowed`);
    error.statusCode = 400;
    cb(error, false);
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: MAX_FILE_SIZE,
    files: 1,
  },
});

// Retained for backwards compatibility with any legacy consumers.
const cleanupTempFiles = (filePaths = []) => {
  filePaths.forEach((filePath) => {
    try {
      if (filePath) require('fs').unlinkSync(filePath);
    } catch (error) {
      // Silently fail cleanup
    }
  });
};

module.exports = { upload, cleanupTempFiles };