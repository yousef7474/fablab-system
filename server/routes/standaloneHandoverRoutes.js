// «نماذج الاستلام المستقلة» — /api/handovers. A standalone handover form
// (no project or product request behind it): listing, creating, its subject
// and files are standaloneHandoverController; the form itself (fill, sign,
// paper copy, reopen, the manager's signature, print) is the shared
// projectHandoverController, told the parent is the form (req.execKind).
const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/standaloneHandoverController');
const hand = require('../controllers/projectHandoverController');
const employeeAuth = require('../middleware/employeeAuth');
const adminAuth = require('../middleware/auth');
const { requireManager } = require('../middleware/roleMiddleware');

const rawFile = express.raw({ type: () => true, limit: '26mb' });
router.use((req, _res, next) => { req.execKind = 'standalone'; next(); });

// ── Employee ──
router.get('/mine',                          employeeAuth, ctrl.myList);
router.post('/mine',                         employeeAuth, ctrl.myCreate);
router.get('/mine/blank',                    employeeAuth, ctrl.blank);
router.get('/mine/files/:fileId',            employeeAuth, ctrl.myFile);
router.get('/mine/:id/subject',              employeeAuth, ctrl.myGetSubject);
router.put('/mine/:id/subject',              employeeAuth, ctrl.mySaveSubject);
router.delete('/mine/:id',                   employeeAuth, ctrl.myDelete);
router.post('/mine/:id/files',               employeeAuth, rawFile, ctrl.myUpload);
router.get('/mine/:id/handover',             employeeAuth, hand.myGet);
router.put('/mine/:id/handover',             employeeAuth, hand.mySave);
router.post('/mine/:id/handover/sign',       employeeAuth, hand.mySign);
router.post('/mine/:id/handover/signed',     employeeAuth, hand.mySigned);
router.get('/mine/:id/handover/document',    employeeAuth, hand.myDocument);

// ── The manager ──
router.get('/admin',                         adminAuth, requireManager, ctrl.adminList);
router.get('/admin/counts',                  adminAuth, requireManager, ctrl.adminCounts);
router.get('/admin/blank',                   adminAuth, requireManager, ctrl.blank);
router.get('/admin/files/:fileId',           adminAuth, requireManager, ctrl.adminFile);
router.get('/admin/:id/subject',             adminAuth, requireManager, ctrl.adminGetSubject);
router.post('/admin/:id/files',              adminAuth, requireManager, rawFile, ctrl.adminUpload);
router.get('/admin/:id/handover',            adminAuth, requireManager, hand.adminGet);
router.post('/admin/:id/handover/signed',    adminAuth, requireManager, hand.adminSigned);
router.post('/admin/:id/handover/reopen',    adminAuth, requireManager, hand.adminReopen);
router.post('/admin/:id/handover/manager-sign', adminAuth, requireManager, hand.adminManagerSign);
router.get('/admin/:id/handover/document',   adminAuth, requireManager, hand.adminDocument);

module.exports = router;
