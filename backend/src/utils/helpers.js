const { v4: uuidv4 } = require('uuid');

const generateId = () => uuidv4();

const formatDate = (date) => {
  return new Date(date).toISOString();
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const paginate = (query, page = 1, limit = 20) => {
  const skip = (page - 1) * limit;
  return query.skip(skip).limit(limit);
};

module.exports = { generateId, formatDate, sleep, paginate };
