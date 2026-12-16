const documentService = require('../services/document.service');
const { sendSuccess } = require('../utils/response');

function safeFilename(name) {
  return encodeURIComponent(String(name || 'document').replace(/[";]/g, ''));
}

function streamResponse(res, stream, meta, { download }) {
  res.setHeader('Content-Type', meta.mimeType);
  res.setHeader('Content-Length', meta.fileSize);
  if (download) {
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${safeFilename(meta.originalFileName)}`
    );
  } else {
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('X-Content-Type-Options', 'nosniff');
  }
  stream.on('error', (err) => res.destroy(err));
  stream.pipe(res);
}

exports.uploadDocument = async (req, res, next) => {
  try {
    const data = await documentService.uploadDocument(req.body, req.file, req.user, req);
    return sendSuccess(res, data, 'Document uploaded successfully', 201);
  } catch (error) {
    next(error);
  }
};

exports.getDocuments = async (req, res, next) => {
  try {
    const data = await documentService.listDocuments(req.query, req.query, req.user, req);
    return sendSuccess(res, data, 'Documents retrieved successfully');
  } catch (error) {
    next(error);
  }
};

exports.getDocumentById = async (req, res, next) => {
  try {
    const data = await documentService.getDocumentById(req.params.id, req.user, req);
    return sendSuccess(res, data, 'Document retrieved successfully');
  } catch (error) {
    next(error);
  }
};

exports.downloadDocument = async (req, res, next) => {
  try {
    const { stream, meta } = await documentService.downloadDocument(req.params.id, req.user, req);
    streamResponse(res, stream, meta, { download: true });
  } catch (error) {
    next(error);
  }
};

exports.previewDocument = async (req, res, next) => {
  try {
    const { stream, meta } = await documentService.previewDocument(req.params.id, req.user, req);
    streamResponse(res, stream, meta, { download: false });
  } catch (error) {
    next(error);
  }
};

exports.updateDocument = async (req, res, next) => {
  try {
    const data = await documentService.updateDocument(req.params.id, req.body, req.user, req);
    return sendSuccess(res, data, 'Document updated successfully');
  } catch (error) {
    next(error);
  }
};

exports.createVersion = async (req, res, next) => {
  try {
    const data = await documentService.createVersion(req.params.id, req.body, req.file, req.user, req);
    return sendSuccess(res, data, 'New document version created', 201);
  } catch (error) {
    next(error);
  }
};

exports.listVersions = async (req, res, next) => {
  try {
    const data = await documentService.listVersions(req.params.id, req.user, req);
    return sendSuccess(res, data, 'Document versions retrieved successfully');
  } catch (error) {
    next(error);
  }
};

exports.verifyDocument = async (req, res, next) => {
  try {
    const { action, notes } = req.body;
    const data = await documentService.verifyDocument(req.params.id, action, notes, req.user, req);
    return sendSuccess(res, data, 'Document verification state updated');
  } catch (error) {
    next(error);
  }
};

exports.rejectDocument = async (req, res, next) => {
  try {
    const data = await documentService.verifyDocument(req.params.id, 'REJECT', req.body.notes, req.user, req);
    return sendSuccess(res, data, 'Document rejected');
  } catch (error) {
    next(error);
  }
};

exports.archiveDocument = async (req, res, next) => {
  try {
    const data = await documentService.archiveDocument(req.params.id, req.user, req);
    return sendSuccess(res, data, 'Document archived successfully');
  } catch (error) {
    next(error);
  }
};

exports.verifyIntegrity = async (req, res, next) => {
  try {
    const data = await documentService.verifyIntegrity(req.params.id, req.user, req);
    return sendSuccess(res, data, 'Document integrity verified');
  } catch (error) {
    next(error);
  }
};

exports.getActivity = async (req, res, next) => {
  try {
    const data = await documentService.getActivity(req.params.id, req.user, req);
    return sendSuccess(res, data, 'Document activity retrieved successfully');
  } catch (error) {
    next(error);
  }
};

exports.deleteDocument = async (req, res, next) => {
  try {
    const data = await documentService.deleteDocument(req.params.id, req.user, req);
    return sendSuccess(res, data, 'Document deleted successfully');
  } catch (error) {
    next(error);
  }
};