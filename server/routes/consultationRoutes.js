const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/consultationController');
const employeeAuth = require('../middleware/employeeAuth');
const adminAuth = require('../middleware/auth');
const { requireManager } = require('../middleware/roleMiddleware');

// استشارات براءات الاختراع وأصالة الفكرة
const rawImage = express.raw({ type: () => true, limit: '4mb' });

// Public: the booking page, its photo, the beneficiary's page.
router.get('/public/info', ctrl.publicInfo);
router.get('/public/photo', ctrl.publicPhoto);
router.post('/public', ctrl.publicCreate);
router.get('/public/request/:token', ctrl.publicStatus);

// Employee dashboard: is this employee the consultation engineer?
router.get('/consultant/status', employeeAuth, ctrl.consultantStatus);

// Manager: who the consultation engineer is.
router.get('/admin/settings', adminAuth, ctrl.adminSettings);
router.put('/admin/settings', adminAuth, requireManager, ctrl.adminSaveSettings);

// Attendance station: the consultation card.
router.post('/attendance/scan', adminAuth, ctrl.scan);
router.get('/attendance/today', adminAuth, ctrl.today);
router.delete('/attendance/today', adminAuth, requireManager, ctrl.clearToday);

// The engineer's desk (/desk) and the admin's view of every consultation.
const mount = (base, auth) => {
  router.get(base, auth, ctrl.list);
  router.put(`${base}/schedule`, auth, ctrl.saveSchedule);
  router.put(`${base}/photo`, auth, rawImage, ctrl.savePhoto);
  router.delete(`${base}/photo`, auth, ctrl.removePhoto);
  router.post(`${base}/:id/accept`, auth, ctrl.accept);
  router.post(`${base}/:id/reject`, auth, ctrl.reject);
  router.post(`${base}/:id/cancel`, auth, ctrl.cancel);
  router.post(`${base}/:id/email`, auth, ctrl.resendEmail);
  router.post(`${base}/:id/whatsapp`, auth, ctrl.logWhatsApp);
};
mount('/desk', [employeeAuth, ctrl.requireConsultant]);
// After the consultation: the engineer turns the idea into a project to execute.
router.post('/desk/:id/to-project', employeeAuth, ctrl.requireConsultant, ctrl.toProject);
mount('/admin', [adminAuth]);

module.exports = router;
