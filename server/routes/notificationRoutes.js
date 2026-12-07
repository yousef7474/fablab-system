const express = require('express');
const router = express.Router();
const adminAuth = require('../middleware/auth');
const employeeAuth = require('../middleware/employeeAuth');
const { requireManager } = require('../middleware/roleMiddleware');
const { requirePM } = require('../controllers/reviewFlow');
const ctrl = require('../controllers/notificationController');

// Manager dashboard › الإشعارات
router.get('/manager',        adminAuth, requireManager, ctrl.manager.list);
router.get('/manager/count',  adminAuth, requireManager, ctrl.manager.count);
router.post('/manager/read',  adminAuth, requireManager, ctrl.manager.read);

// لوحة إدارة المشاريع › الإشعارات
router.get('/pm',             employeeAuth, requirePM, ctrl.pm.list);
router.get('/pm/count',       employeeAuth, requirePM, ctrl.pm.count);
router.post('/pm/read',       employeeAuth, requirePM, ctrl.pm.read);

module.exports = router;
