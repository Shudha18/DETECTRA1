/**
 * Safe workflow condition evaluation.
 *
 * Workflow definitions and step rules are stored as plain JSON condition
 * trees and are evaluated by this module. Arbitrary code is NEVER evaluated
 * from the database — only a fixed set of comparison operators on whitelisted
 * field paths are supported.
 *
 * Condition tree node shapes (validated by validateConditionTree):
 *   { field: 'a.b', op: 'eq',      value: 'X' }    leaf comparison
 *   { all: [ ...nodes ] }                           every child must be true
 *   { any: [ ...nodes ] }                           at least one child true
 *   { not: { ...node } }                            negation of a child
 *
 * Supported operators:
 *   eq / neq        strict equality (strings, numbers, booleans, null)
 *   in / notIn      value is (not) one of the provided array
 *   gt / gte / lt / lte   numeric or date (ISO string) comparison
 *   contains        array field includes the value, or string includes substring
 *   exists / notExists    field is (not) present and non-null
 *   truthy / falsy  boolean presence
 */

const ALLOWED_OPS = new Set([
  'eq', 'neq', 'in', 'notIn', 'gt', 'gte', 'lt', 'lte',
  'contains', 'exists', 'notExists', 'truthy', 'falsy',
]);

function getField(context, path) {
  if (!path) return undefined;
  const parts = String(path).split('.').filter(Boolean);
  let current = context;
  for (const part of parts) {
    if (current == null) return undefined;
    if (typeof current !== 'object') return undefined;
    current = current[part];
  }
  return current;
}

function normalizeVal(value) {
  if (value instanceof Date) return value.toISOString();
  if (value && typeof value === 'object' && value._id) return String(value._id);
  return value;
}

function compareEquals(a, b) {
  const left = normalizeVal(a);
  const right = normalizeVal(b);
  if (typeof left === 'number' && typeof right === 'number') return left === right;
  return String(left) === String(right);
}

function compareLeaf(actual, op, expected) {
  switch (op) {
    case 'eq':
      return compareEquals(actual, expected);
    case 'neq':
      return !compareEquals(actual, expected);
    case 'in':
      return Array.isArray(expected) && expected.some((v) => compareEquals(actual, v));
    case 'notIn':
      return !(Array.isArray(expected) && expected.some((v) => compareEquals(actual, v)));
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      if (actual == null || expected == null) return false;
      const aNum = Number(actual);
      const eNum = Number(expected);
      const aTime = Date.parse(actual);
      const eTime = Date.parse(expected);
      if (!Number.isNaN(aNum) && !Number.isNaN(eNum)) {
        switch (op) {
          case 'gt': return aNum > eNum;
          case 'gte': return aNum >= eNum;
          case 'lt': return aNum < eNum;
          case 'lte': return aNum <= eNum;
          /* istanbul ignore next */
          default: return false;
        }
      }
      if (!Number.isNaN(aTime) && !Number.isNaN(eTime)) {
        switch (op) {
          case 'gt': return aTime > eTime;
          case 'gte': return aTime >= eTime;
          case 'lt': return aTime < eTime;
          case 'lte': return aTime <= eTime;
          /* istanbul ignore next */
          default: return false;
        }
      }
      return false;
    }
    case 'contains': {
      if (actual == null) return false;
      if (Array.isArray(actual)) return actual.some((v) => compareEquals(v, expected));
      return String(actual).includes(String(expected));
    }
    case 'exists':
      return actual !== undefined && actual !== null;
    case 'notExists':
      return actual === undefined || actual === null;
    case 'truthy':
      return Boolean(actual);
    case 'falsy':
      return !actual;
    default:
      return false;
  }
}

function evaluateNode(node, context) {
  if (!node || typeof node !== 'object') return false;

  if (Array.isArray(node.all)) {
    return node.all.length > 0 && node.all.every((child) => evaluateNode(child, context));
  }
  if (Array.isArray(node.any)) {
    return node.any.some((child) => evaluateNode(child, context));
  }
  if (node.not && typeof node.not === 'object') {
    return !evaluateNode(node.not, context);
  }
  if (typeof node.field === 'string' && typeof node.op === 'string') {
    if (!ALLOWED_OPS.has(node.op)) return false;
    const actual = getField(context, node.field);
    return compareLeaf(actual, node.op, node.value);
  }
  return false;
}

function validateConditionTree(node, fieldPath = 'conditions') {
  if (!node || typeof node !== 'object') {
    return { valid: false, error: `${fieldPath} must be a condition object` };
  }
  if (Array.isArray(node.all)) {
    for (let i = 0; i < node.all.length; i += 1) {
      const res = validateConditionTree(node.all[i], `${fieldPath}.all[${i}]`);
      if (!res.valid) return res;
    }
    return { valid: true };
  }
  if (Array.isArray(node.any)) {
    for (let i = 0; i < node.any.length; i += 1) {
      const res = validateConditionTree(node.any[i], `${fieldPath}.any[${i}]`);
      if (!res.valid) return res;
    }
    return { valid: true };
  }
  if (node.not && typeof node.not === 'object') {
    return validateConditionTree(node.not, `${fieldPath}.not`);
  }
  if (typeof node.field === 'string' && typeof node.op === 'string') {
    if (!ALLOWED_OPS.has(node.op)) {
      return { valid: false, error: `${fieldPath}: operator "${node.op}" is not allowed` };
    }
    return { valid: true };
  }
  return { valid: false, error: `${fieldPath}: invalid condition node` };
}

module.exports = {
  ALLOWED_OPS,
  getField,
  evaluateNode,
  evaluateConditions: evaluateNode,
  validateConditionTree,
};