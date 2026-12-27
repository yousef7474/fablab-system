const express = require('express');
const ctrl = require('../controllers/decisionLogController');
const authMiddleware = require('../middleware/auth');
const { requireManager } = require('../middleware/roleMiddleware');
const employeeAuth = require('../middleware/employeeAuth');
const { requirePM } = require('../controllers/reviewFlow');

// Read-only log of registrations + consultations with their decisions.
const router = express.Router();
router.get('/admin', authMiddleware, requireManager, ctrl.list); // المدير / الأدمن
router.get('/pm', employeeAuth, requirePM, ctrl.list);           // إدارة المشاريع
module.exports = router;
