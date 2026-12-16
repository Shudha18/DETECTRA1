const sendSuccess = (res, data = null, message = 'Success', statusCode = 200) => {
  const body = {
    success: true,
    message,
    data,
  };
  if (res && res.locals && res.locals.requestId) body.requestId = res.locals.requestId;
  return res.status(statusCode).json(body);
};

const sendError = (res, message = 'Internal Server Error', statusCode = 500, errors = null) => {
  const body = {
    success: false,
    message,
  };
  if (errors) body.errors = errors;
  if (res && res.locals && res.locals.requestId) body.requestId = res.locals.requestId;
  return res.status(statusCode).json(body);
};

module.exports = { sendSuccess, sendError };