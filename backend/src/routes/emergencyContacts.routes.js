const express = require('express');
const router = express.Router();
const emergencyController = require('../controllers/emergency.controller');
const { authenticate } = require('../middleware/auth');
const { validate } = require('../middleware/validator');
const { contactCreateSchema, contactUpdateSchema, contactParamSchema } = require('../utils/validators');

router.get('/', authenticate, emergencyController.listContacts);
router.post('/', authenticate, validate(contactCreateSchema), emergencyController.createContact);
router.put('/:contactId', authenticate, validate(contactUpdateSchema), emergencyController.updateContact);
router.delete('/:contactId', authenticate, validate(contactParamSchema), emergencyController.removeContact);

module.exports = router;