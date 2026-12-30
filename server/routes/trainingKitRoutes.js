const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/trainingKitController');
const employeeAuth = require('../middleware/employeeAuth');
const adminAuth = require('../middleware/auth');
const { requireManager } = require('../middleware/roleMiddleware');

// Kit files come as the raw request body (no base64 overhead).
const rawFile = express.raw({ type: () => true, limit: '26mb' });

// ── Employee: own kits ──
router.get('/mine',                        employeeAuth, ctrl.myList);
router.post('/mine',                       employeeAuth, ctrl.myCreate);
router.get('/mine/trash',                  employeeAuth, ctrl.myTrash);
router.get('/mine/activity-count',         employeeAuth, ctrl.myActivityCount);
// An attachment hosted online: does the link open for anyone?
router.post('/mine/check-link',            employeeAuth, ctrl.checkLink);
router.get('/mine/files/:fileId',          employeeAuth, ctrl.myFile);
router.get('/mine/:id',                    employeeAuth, ctrl.myGet);
router.put('/mine/:id',                    employeeAuth, ctrl.mySave);
router.delete('/mine/:id',                 employeeAuth, ctrl.myDelete);
router.post('/mine/:id/restore',           employeeAuth, ctrl.myRestore);
router.post('/mine/:id/files',             employeeAuth, rawFile, ctrl.myUpload);
router.delete('/mine/:id/files/:fileId',   employeeAuth, ctrl.myDeleteFile);
router.post('/mine/:id/submit',            employeeAuth, ctrl.mySubmit);
router.post('/mine/:id/marketing-check',   employeeAuth, ctrl.myMarketingCheck);
// A level's topic / name (levels: models/TrainingKit.js).
router.patch('/mine/:id/level',            employeeAuth, ctrl.myLevel);
router.post('/mine/:id/activity-seen',     employeeAuth, ctrl.myActivitySeen);
router.post('/mine/:id/withdrawal-seen',   employeeAuth, ctrl.myWithdrawalSeen);
router.get('/mine/:id/document',           employeeAuth, ctrl.myDocument);
router.get('/mine/:id/zip',                employeeAuth, ctrl.myZip);

// ── AI help in the kit editor (Gemini) — see kitAiController.js ──
const ai = require('../controllers/kitAiController');
router.get('/ai/status',                   employeeAuth, ai.status);
router.get('/ai/jobs/:jobId',              employeeAuth, ai.job);
router.post('/mine/:id/ai',                employeeAuth, ai.start);

// ── Project manager (مسؤول إدارة المشاريع) — an employee login ──
router.get('/pm/status',                   employeeAuth, ctrl.pmStatus);
router.get('/pm/kits',                     employeeAuth, ctrl.requirePM, ctrl.pmList);
router.get('/pm/files/:fileId',            employeeAuth, ctrl.requirePM, ctrl.pmFile);
router.get('/pm/kits/:id',                 employeeAuth, ctrl.requirePM, ctrl.pmGet);
router.post('/pm/kits/:id/decide',         employeeAuth, ctrl.requirePM, ctrl.pmDecide);
router.post('/pm/kits/:id/claim',          employeeAuth, ctrl.requirePM, ctrl.pmClaim);
router.post('/pm/kits/:id/release',        employeeAuth, ctrl.requirePM, ctrl.pmRelease);
// Convert to an activity kit (حقيبة أنشطة) while reviewing — { reason, changes? }
router.post('/pm/kits/:id/activity',       employeeAuth, ctrl.requirePM, ctrl.pmActivity);
router.get('/pm/kits/:id/document',        employeeAuth, ctrl.requirePM, ctrl.reviewDocument);
router.get('/pm/kits/:id/marketing-check', employeeAuth, ctrl.requirePM, ctrl.reviewMarketingCheck);
router.get('/pm/kits/:id/zip',             employeeAuth, ctrl.requirePM, ctrl.reviewZip);

// ── Manager board ──
router.get('/admin/settings',              adminAuth, requireManager, ctrl.adminSettings);
router.put('/admin/settings',              adminAuth, requireManager, ctrl.adminSaveSettings);
// Temporary edit window: employees may edit and resend kits already sent / approved.
router.get('/admin/edit-window',           adminAuth, requireManager, ctrl.adminEditWindow);
router.put('/admin/edit-window',           adminAuth, requireManager, ctrl.adminSaveEditWindow);
router.get('/admin/kits',                  adminAuth, requireManager, ctrl.adminList);
router.get('/admin/files/:fileId',         adminAuth, requireManager, ctrl.adminFile);
router.get('/admin/kits/:id',              adminAuth, requireManager, ctrl.adminGet);
router.post('/admin/kits/:id/decide',      adminAuth, requireManager, ctrl.adminDecide);
// «سحب الاعتماد» of an approved kit — { comment } (the notes to address).
router.post('/admin/kits/:id/withdraw',    adminAuth, requireManager, ctrl.adminWithdraw);
// The manager fills the kit finance form's pricing / funding (and may edit its human resources) while reviewing.
router.put('/admin/kits/:id/data',         adminAuth, requireManager, ctrl.adminEdit);
router.post('/admin/kits/:id/claim',       adminAuth, requireManager, ctrl.adminClaim);
router.post('/admin/kits/:id/release',     adminAuth, requireManager, ctrl.adminRelease);
router.post('/admin/kits/:id/activity',    adminAuth, requireManager, ctrl.adminActivity);
router.get('/admin/kits/:id/document',     adminAuth, requireManager, ctrl.reviewDocument);
router.get('/admin/kits/:id/marketing-check', adminAuth, requireManager, ctrl.reviewMarketingCheck);
router.get('/admin/kits/:id/zip',          adminAuth, requireManager, ctrl.reviewZip);
router.delete('/admin/kits/:id',           adminAuth, requireManager, ctrl.adminDelete);

module.exports = router;
