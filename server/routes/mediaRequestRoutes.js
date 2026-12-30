const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/mediaRequestController');
const employeeAuth = require('../middleware/employeeAuth');
const adminAuth = require('../middleware/auth');
const { requireManager } = require('../middleware/roleMiddleware');

// Files (ad images, design deliverables) come as the raw request body.
const rawFile = express.raw({ type: () => true, limit: '26mb' });

// ── Employee: own design requests ──
router.get('/mine',                            employeeAuth, ctrl.myList);
router.post('/mine',                           employeeAuth, ctrl.myCreate);
router.post('/mine/from-plan',                 employeeAuth, ctrl.myFromPlan);
router.get('/mine/files/:fileId',              employeeAuth, ctrl.myFile);
router.get('/mine/:id',                        employeeAuth, ctrl.myGet);
router.put('/mine/:id',                        employeeAuth, ctrl.mySave);
router.delete('/mine/:id',                     employeeAuth, ctrl.myDelete);
router.post('/mine/:id/files',                 employeeAuth, rawFile, ctrl.myUpload);
router.delete('/mine/:id/files/:fileId',       employeeAuth, ctrl.myDeleteFile);
router.post('/mine/:id/submit',                employeeAuth, ctrl.mySubmit);
router.post('/mine/:id/check',                 employeeAuth, ctrl.myCheck);
router.get('/mine/:id/document',               employeeAuth, ctrl.myDocument);

// ── Admin page (طلبات التصميم) — any admin dashboard account ──
router.get('/design/settings',                 adminAuth, ctrl.designSettings);
router.put('/design/settings',                 adminAuth, ctrl.designSaveSettings);
router.get('/design/requests',                 adminAuth, ctrl.designList);
router.get('/design/files/:fileId',            adminAuth, ctrl.reviewFile);
router.get('/design/requests/:id',             adminAuth, ctrl.reviewGet);
router.post('/design/requests/:id/files',      adminAuth, rawFile, ctrl.designUpload);
router.delete('/design/requests/:id/files/:fileId', adminAuth, ctrl.designDeleteFile);
router.post('/design/requests/:id/deliver',    adminAuth, ctrl.designDeliver);
router.post('/design/requests/:id/forward',    adminAuth, ctrl.designForward);
router.post('/design/requests/:id/return',     adminAuth, ctrl.designReturn);
router.post('/design/requests/:id/remind',     adminAuth, ctrl.designRemind);
router.post('/design/requests/:id/check',      adminAuth, ctrl.designCheck);
router.get('/design/requests/:id/document',    adminAuth, ctrl.reviewDocument);
// The admin page deletes old requests (soft delete, as the manager's).
router.delete('/design/requests/:id',          adminAuth, ctrl.adminDelete);

// ── Project manager (مسؤول إدارة المشاريع) — an employee login ──
router.get('/pm/requests',                     employeeAuth, ctrl.requirePM, ctrl.pmList);
router.get('/pm/files/:fileId',                employeeAuth, ctrl.requirePM, ctrl.reviewFile);
router.get('/pm/requests/:id',                 employeeAuth, ctrl.requirePM, ctrl.reviewGet);
router.post('/pm/requests/:id/decide',         employeeAuth, ctrl.requirePM, ctrl.pmDecide);
router.get('/pm/requests/:id/document',        employeeAuth, ctrl.requirePM, ctrl.reviewDocument);

// ── Manager board ──
router.get('/admin/requests',                  adminAuth, requireManager, ctrl.adminList);
router.get('/admin/files/:fileId',             adminAuth, requireManager, ctrl.reviewFile);
router.get('/admin/requests/:id',              adminAuth, requireManager, ctrl.reviewGet);
router.post('/admin/requests/:id/decide',      adminAuth, requireManager, ctrl.adminDecide);
router.get('/admin/requests/:id/document',     adminAuth, requireManager, ctrl.reviewDocument);
router.delete('/admin/requests/:id',           adminAuth, requireManager, ctrl.adminDelete);

// ── Media supervisor (المشرف العام على الإعلام) — his link, no login ──
router.get('/desk/:token',                          ctrl.deskAuth, ctrl.deskList);
router.get('/desk/:token/files/:fileId',            ctrl.deskAuth, ctrl.deskFile);
router.get('/desk/:token/requests/:id',             ctrl.deskAuth, ctrl.deskGet);
router.get('/desk/:token/requests/:id/document',    ctrl.deskAuth, ctrl.deskDocument);
router.post('/desk/:token/requests/:id/files',      ctrl.deskAuth, rawFile, ctrl.deskUpload);
router.delete('/desk/:token/requests/:id/files/:fileId', ctrl.deskAuth, ctrl.deskDeleteFile);
router.post('/desk/:token/requests/:id/deliver',    ctrl.deskAuth, ctrl.deskDeliver);

module.exports = router;
