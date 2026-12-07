const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/planProgressController');
const { requirePM } = require('../controllers/reviewFlow');
const employeeAuth = require('../middleware/employeeAuth');
const adminAuth = require('../middleware/auth');
const { requireManager } = require('../middleware/roleMiddleware');

const rawFile = express.raw({ type: () => true, limit: '26mb' });

// ── Employee: own month board, disruptions, plan sessions, monthly report ──
router.get('/mine/month',                    employeeAuth, ctrl.myMonth);
router.post('/mine/sessions/check',          employeeAuth, ctrl.checkSessions);
router.post('/mine/sessions/suggest',        employeeAuth, ctrl.suggestSessions);
router.post('/mine/disruptions',             employeeAuth, ctrl.createDisruption);
router.put('/mine/disruptions/:id',          employeeAuth, ctrl.updateDisruption);
router.delete('/mine/disruptions/:id',       employeeAuth, ctrl.deleteDisruption);
router.put('/mine/report',                   employeeAuth, ctrl.saveReport);
router.post('/mine/report/submit',           employeeAuth, ctrl.submitReport);
router.post('/mine/report/files',            employeeAuth, rawFile, ctrl.uploadReportFile);
router.get('/mine/report/files/:fileId',     employeeAuth, ctrl.myReportFile);
router.delete('/mine/report/files/:fileId',  employeeAuth, ctrl.deleteReportFile);

// ── Project manager ──
router.get('/pm/employees',                  employeeAuth, requirePM, ctrl.reviewEmployees);
router.get('/pm/month',                      employeeAuth, requirePM, ctrl.reviewMonth);
router.get('/pm/report/files/:fileId',       employeeAuth, requirePM, ctrl.reviewReportFile);

// ── Manager ──
router.get('/admin/employees',               adminAuth, requireManager, ctrl.reviewEmployees);
router.get('/admin/month',                   adminAuth, requireManager, ctrl.reviewMonth);
router.get('/admin/report/files/:fileId',    adminAuth, requireManager, ctrl.reviewReportFile);

module.exports = router;
