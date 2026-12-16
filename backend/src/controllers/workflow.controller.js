const workflowService = require('../services/workflow.service');
const { sendSuccess } = require('../utils/response');

/* ------------------------------- definitions ------------------------------- */

exports.listDefinitions = async (req, res, next) => {
  try {
    const data = await workflowService.listDefinitions(
      req.query,
      { page: req.query.page, limit: req.query.limit },
      req.user,
      req
    );
    return sendSuccess(res, data, 'Workflow definitions fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.getDefinition = async (req, res, next) => {
  try {
    const data = await workflowService.getDefinition(req.params.id, req.user, req);
    return sendSuccess(res, data, 'Workflow definition fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.createDefinition = async (req, res, next) => {
  try {
    const data = await workflowService.createDefinition(req.body, req.user, req);
    return sendSuccess(res, data, 'Workflow definition created successfully', 201);
  } catch (error) {
    next(error);
  }
};

exports.updateDefinition = async (req, res, next) => {
  try {
    const data = await workflowService.updateDefinition(req.params.id, req.body, req.user, req);
    return sendSuccess(res, data, 'Workflow definition updated successfully');
  } catch (error) {
    next(error);
  }
};

exports.deactivateDefinition = async (req, res, next) => {
  try {
    const data = await workflowService.deactivateDefinition(req.params.id, req.user, req);
    return sendSuccess(res, data, 'Workflow definition deactivated successfully');
  } catch (error) {
    next(error);
  }
};

exports.resolveDefinitions = async (req, res, next) => {
  try {
    const data = await workflowService.resolveDefinitions(req.body.entityType, req.body, req.user, req);
    return sendSuccess(res, data, 'Workflow definitions resolved successfully');
  } catch (error) {
    next(error);
  }
};

/* -------------------------------- instances -------------------------------- */

exports.startWorkflow = async (req, res, next) => {
  try {
    const data = await workflowService.startWorkflow({ ...req.body, user: req.user, req });
    return sendSuccess(res, data, 'Workflow started successfully', 201);
  } catch (error) {
    next(error);
  }
};

exports.getInstance = async (req, res, next) => {
  try {
    const data = await workflowService.getInstance(req.params.id, req.user, req);
    return sendSuccess(res, data, 'Workflow fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.getInstanceByEntity = async (req, res, next) => {
  try {
    const data = await workflowService.getInstanceByEntity(req.params.entityType, req.params.entityId, req.user, req);
    return sendSuccess(res, data, 'Workflow fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.listInstances = async (req, res, next) => {
  try {
    const data = await workflowService.listInstances(
      req.query,
      { page: req.query.page, limit: req.query.limit },
      req.user,
      req
    );
    return sendSuccess(res, data, 'Workflows fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.listPending = async (req, res, next) => {
  try {
    const data = await workflowService.listPending(
      { page: req.query.page, limit: req.query.limit },
      req.user,
      req
    );
    return sendSuccess(res, data, 'Pending workflows fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.listStartable = async (req, res, next) => {
  try {
    const data = await workflowService.listStartable(
      {
        entityType: req.query.entityType,
        search: req.query.search,
        page: req.query.page,
        limit: req.query.limit,
      },
      req.user,
      req
    );
    return sendSuccess(res, data, 'Startable entities fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.getStats = async (req, res, next) => {
  try {
    const data = await workflowService.getStats(req.user, req);
    return sendSuccess(res, data, 'Workflow statistics fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.getHistory = async (req, res, next) => {
  try {
    const data = await workflowService.getHistory(req.params.id, req.user, req);
    return sendSuccess(res, data, 'Workflow history fetched successfully');
  } catch (error) {
    next(error);
  }
};

exports.performAction = async (req, res, next) => {
  try {
    const data = await workflowService.performAction(req.params.id, req.body.action, req.body, req.user, req);
    return sendSuccess(res, data, 'Workflow action performed successfully');
  } catch (error) {
    next(error);
  }
};

/* ------------------------------- delegation ------------------------------- */

exports.delegateWorkflow = async (req, res, next) => {
  try {
    const data = await workflowService.delegateWorkflow(req.body, req.user, req);
    return sendSuccess(res, data, 'Workflow authority delegated successfully', 201);
  } catch (error) {
    next(error);
  }
};

exports.revokeDelegation = async (req, res, next) => {
  try {
    const data = await workflowService.revokeDelegation(req.params.id, req.user, req);
    return sendSuccess(res, data, 'Delegation revoked successfully');
  } catch (error) {
    next(error);
  }
};

exports.listDelegations = async (req, res, next) => {
  try {
    const data = await workflowService.listDelegations(req.user, req);
    return sendSuccess(res, data, 'Delegations fetched successfully');
  } catch (error) {
    next(error);
  }
};