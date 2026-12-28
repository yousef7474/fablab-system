const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/serviceAssignmentController');
const employeeAuth = require('../middleware/employeeAuth');
const adminAuth = require('../middleware/auth');
const { requireManager } = require('../middleware/roleMiddleware');

// Proof files come as the raw request body.
const rawFile = express.raw({ type: () => true, limit: '26mb' });

// ── Employee: store orders / 3D printing requests assigned to me ──
router.get('/mine',                   employeeAuth, ctrl.myList);
router.get('/mine/count',             employeeAuth, ctrl.myCount);
router.get('/mine/files/:fileId',     employeeAuth, ctrl.myFile);
router.get('/mine/:id',               employeeAuth, ctrl.myGet);
router.get('/mine/:id/model/:index',  employeeAuth, ctrl.myModel);
router.post('/mine/:id/respond',      employeeAuth, ctrl.myRespond);
router.post('/mine/:id/files',        employeeAuth, rawFile, ctrl.myUpload);
router.post('/mine/:id/done',         employeeAuth, ctrl.myDone);
router.get('/mine/:id/rates',         employeeAuth, ctrl.myRates);
router.post('/mine/:id/quote',        employeeAuth, ctrl.myQuote);
router.post('/mine/:id/coupon',       employeeAuth, ctrl.myCoupon);
router.post('/mine/:id/status',       employeeAuth, ctrl.myStatus);
router.post('/mine/:id/paid',         employeeAuth, ctrl.myPaid);
router.post('/mine/:id/delivered',    employeeAuth, ctrl.myDelivered);

// ── Manager: assign (الاعتمادات والطلبات ← المتجر والطباعة) ──
router.get('/admin',                  adminAuth, requireManager, ctrl.adminList);
router.get('/admin/counts',           adminAuth, requireManager, ctrl.adminCounts);
router.get('/admin/employees',        adminAuth, requireManager, ctrl.adminEmployees);
router.put('/admin/defaults',         adminAuth, requireManager, ctrl.adminSetDefaults);
router.get('/admin/files/:fileId',    adminAuth, requireManager, ctrl.adminFile);
router.get('/admin/:kind/:id',        adminAuth, requireManager, ctrl.adminGet);
router.post('/admin/:kind/:id/assign', adminAuth, requireManager, ctrl.adminAssign);

module.exports = router;
