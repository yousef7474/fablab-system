const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/projectFollowUpController');
const employeeAuth = require('../middleware/employeeAuth');
const adminAuth = require('../middleware/auth');
const { requireManager } = require('../middleware/roleMiddleware');

// Follow-up files come as the raw request body (no base64 overhead).
const rawFile = express.raw({ type: () => true, limit: '26mb' });

// ── Employee: the accepted projects assigned to me ──
router.get('/mine',                          employeeAuth, ctrl.myList);
router.get('/mine/count',                    employeeAuth, ctrl.myCount);
router.get('/mine/files/:fileId',            employeeAuth, ctrl.myFile);
router.get('/mine/:id',                      employeeAuth, ctrl.myGet);
router.get('/mine/:id/request-files/:index', employeeAuth, ctrl.myRequestFile);
router.post('/mine/:id/files',               employeeAuth, rawFile, ctrl.myUpload);
router.put('/mine/:id/plan',                 employeeAuth, ctrl.mySavePlan);
router.post('/mine/:id/plan/submit',         employeeAuth, ctrl.mySubmitPlan);
router.post('/mine/:id/entries',             employeeAuth, ctrl.myAddStep);
router.delete('/mine/:id/entries/:entryId',  employeeAuth, ctrl.myDeleteEntry);
router.post('/mine/:id/complete',            employeeAuth, ctrl.myComplete);

// ── Manager: follow-ups and success stories (قصص النجاح) ──
router.get('/admin',                 adminAuth, requireManager, ctrl.adminList);
router.get('/admin/counts',          adminAuth, requireManager, ctrl.adminCounts);
router.get('/admin/employees',       adminAuth, requireManager, ctrl.adminEmployees);
router.get('/admin/files/:fileId',   adminAuth, requireManager, ctrl.adminFile);
router.get('/admin/:id',             adminAuth, requireManager, ctrl.adminGet);
router.post('/admin/:id/assign',     adminAuth, requireManager, ctrl.adminAssign);
router.post('/admin/:id/plan/approve', adminAuth, requireManager, ctrl.adminPlanApprove);
router.post('/admin/:id/plan/return',  adminAuth, requireManager, ctrl.adminPlanReturn);
router.post('/admin/:id/success',    adminAuth, requireManager, ctrl.adminSuccess);
router.post('/admin/:id/return',     adminAuth, requireManager, ctrl.adminReturn);
router.post('/admin/:id/close',      adminAuth, requireManager, ctrl.adminClose);
router.post('/admin/:id/reopen',     adminAuth, requireManager, ctrl.adminReopen);

module.exports = router;
