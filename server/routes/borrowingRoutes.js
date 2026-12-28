const express = require('express');
const ctrl = require('../controllers/borrowingController');
const adminAuth = require('../middleware/auth');
const employeeAuth = require('../middleware/employeeAuth');
const { requireRole, requireManager } = require('../middleware/roleMiddleware');

// «الاستعارة»: the public form, then section → manager → admin.
const router = express.Router();
const rawFile = express.raw({ type: () => true, limit: '16mb' });

// Public
router.post('/check-user', ctrl.checkUser);
router.get('/sections', ctrl.sections);
router.post('/create', ctrl.createBorrowing);
router.get('/user/:identifier', ctrl.getMyBorrowings);

// The section's employees: review, forward to another section, approve
// preliminarily or reject.
const section = express.Router();
section.use(employeeAuth);
section.get('/', ctrl.sectionList);
section.get('/counts', ctrl.sectionCounts);
section.get('/files/:fileId', ctrl.file);
section.get('/:id', ctrl.get);
section.get('/:id/legacy-photo', ctrl.legacyPhoto);
section.post('/:id/forward', ctrl.sectionForward);
section.post('/:id/approve', ctrl.sectionApprove);
section.post('/:id/reject', ctrl.sectionReject);
router.use('/section', section);

// The manager: final approval.
const manager = express.Router();
manager.use(adminAuth, requireRole('manager'));
manager.post('/:id/approve', ctrl.managerApprove);
manager.post('/:id/reject', ctrl.managerReject);
router.use('/manager', manager);

// The admin page (admins and managers): hand-over with the printed and
// signed form, then the documented return.
const admin = express.Router();
admin.use(adminAuth, requireManager);
admin.get('/', ctrl.list);
admin.get('/counts', ctrl.adminCounts);
admin.get('/files/:fileId', ctrl.file);
admin.get('/:id', ctrl.get);
admin.get('/:id/legacy-photo', ctrl.legacyPhoto);
admin.get('/:id/document', ctrl.document);
admin.post('/:id/files', rawFile, ctrl.upload);
admin.delete('/:id/files/:fileId', ctrl.removeFile);
admin.post('/:id/handover', ctrl.handover);
admin.post('/:id/return', ctrl.recordReturn);
admin.post('/:id/cancel', ctrl.cancel);
router.use('/', admin);

module.exports = router;
