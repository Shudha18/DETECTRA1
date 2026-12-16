const evidenceService = require('../services/evidence.service');
const { sendSuccess } = require('../utils/response');

function safeFilename(name) {
  return encodeURIComponent(String(name || 'evidence').replace(/[";]/g, ''));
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

exports.registerEvidence = async (req, res, next) => {
  try {
    const data = await evidenceService.registerEvidence(req.body, req.file, req.user, req);
    return sendSuccess(res, data, 'Evidence registered successfully', 201);
  } catch (error) {
    next(error);
  }
};

exports.listEvidence = async (req, res, next) => {
  try {
    const data = await evidenceService.listEvidence(req.query, req.query, req.user, req);
    return sendSuccess(res, data, 'Evidence retrieved successfully');
  } catch (error) {
    next(error);
  }
};

exports.getEvidenceById = async (req, res, next) => {
  try {
    const data = await evidenceService.getEvidenceById(req.params.id, req.user, req);
    return sendSuccess(res, data, 'Evidence retrieved successfully');
  } catch (error) {
    next(error);
  }
};

exports.getCustody = async (req, res, next) => {
  try {
    const data = await evidenceService.getCustody(req.params.id, req.user, req, req.query);
    return sendSuccess(res, data, 'Chain of custody retrieved successfully');
  } catch (error) {
    next(error);
  }
};

exports.getActivity = async (req, res, next) => {
  try {
    const data = await evidenceService.getActivity(req.params.id, req.user, req);
    return sendSuccess(res, data, 'Evidence activity retrieved successfully');
  } catch (error) {
    next(error);
  }
};

exports.updateEvidence = async (req, res, next) => {
  try {
    const data = await evidenceService.updateEvidence(req.params.id, req.body, req.user, req);
    return sendSuccess(res, data, 'Evidence updated successfully');
  } catch (error) {
    next(error);
  }
};

exports.downloadEvidence = async (req, res, next) => {
  try {
    const { stream, meta } = await evidenceService.downloadEvidence(req.params.id, req.user, req);
    streamResponse(res, stream, meta, { download: true });
  } catch (error) {
    next(error);
  }
};

exports.previewEvidence = async (req, res, next) => {
  try {
    const { stream, meta } = await evidenceService.previewEvidence(req.params.id, req.user, req);
    streamResponse(res, stream, meta, { download: false });
  } catch (error) {
    next(error);
  }
};

exports.transferEvidence = async (req, res, next) => {
  try {
    const data = await evidenceService.transferEvidence(req.params.id, req.body, req.user, req);
    return sendSuccess(res, data, 'Custody transfer initiated');
  } catch (error) {
    next(error);
  }
};

exports.acceptTransfer = async (req, res, next) => {
  try {
    const data = await evidenceService.acceptTransfer(req.params.id, req.body, req.user, req);
    return sendSuccess(res, data, 'Custody transfer accepted');
  } catch (error) {
    next(error);
  }
};

exports.releaseEvidence = async (req, res, next) => {
  try {
    const data = await evidenceService.releaseEvidence(req.params.id, req.body, req.user, req);
    return sendSuccess(res, data, 'Evidence released');
  } catch (error) {
    next(error);
  }
};

exports.returnEvidence = async (req, res, next) => {
  try {
    const data = await evidenceService.returnEvidence(req.params.id, req.body, req.user, req);
    return sendSuccess(res, data, 'Evidence returned');
  } catch (error) {
    next(error);
  }
};

exports.startExamination = async (req, res, next) => {
  try {
    const data = await evidenceService.startExamination(req.params.id, req.body, req.user, req);
    return sendSuccess(res, data, 'Examination started');
  } catch (error) {
    next(error);
  }
};

exports.completeExamination = async (req, res, next) => {
  try {
    const data = await evidenceService.completeExamination(req.params.id, req.body, req.user, req);
    return sendSuccess(res, data, 'Examination completed');
  } catch (error) {
    next(error);
  }
};

exports.sealEvidence = async (req, res, next) => {
  try {
    const data = await evidenceService.sealEvidence(req.params.id, req.body, req.user, req);
    return sendSuccess(res, data, 'Evidence sealed');
  } catch (error) {
    next(error);
  }
};

exports.unsealEvidence = async (req, res, next) => {
  try {
    const data = await evidenceService.unsealEvidence(req.params.id, req.body, req.user, req);
    return sendSuccess(res, data, 'Evidence unsealed');
  } catch (error) {
    next(error);
  }
};

exports.verifyEvidenceIntegrity = async (req, res, next) => {
  try {
    const data = await evidenceService.verifyEvidenceIntegrity(req.params.id, req.user, req);
    return sendSuccess(res, data, 'Evidence integrity verification completed');
  } catch (error) {
    next(error);
  }
};

exports.verifyEvidenceChain = async (req, res, next) => {
  try {
    const data = await evidenceService.verifyEvidenceChain(req.params.id, req.user, req);
    return sendSuccess(res, data, 'Chain of custody verification completed');
  } catch (error) {
    next(error);
  }
};

exports.archiveEvidence = async (req, res, next) => {
  try {
    const data = await evidenceService.archiveEvidence(req.params.id, req.body, req.user, req);
    return sendSuccess(res, data, 'Evidence archived successfully');
  } catch (error) {
    next(error);
  }
};

exports.deleteEvidence = async (req, res, next) => {
  try {
    const data = await evidenceService.deleteEvidence(req.params.id, req.user, req);
    return sendSuccess(res, data, 'Evidence deleted successfully');
  } catch (error) {
    next(error);
  }
};

exports.getDashboard = async (req, res, next) => {
  try {
    const data = await evidenceService.getDashboard(req.user, req);
    return sendSuccess(res, data, 'Evidence dashboard retrieved successfully');
  } catch (error) {
    next(error);
  }
};