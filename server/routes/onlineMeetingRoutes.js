const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/onlineMeetingController');
const employeeAuth = require('../middleware/employeeAuth');
const adminAuth = require('../middleware/auth');

// Online meetings (الاجتماعات الأونلاين) — see onlineMeetingController.
// Recordings come in raw pieces of up to 12 MB (the client sends 8 MB).
const rawChunk = express.raw({ type: () => true, limit: '12mb' });

// The same handlers for the host (employee) and the admin.
const mount = (base, auth) => {
  router.get(`${base}`,                               auth, ctrl.list);
  router.post(`${base}`,                              auth, ctrl.create);
  router.get(`${base}/sources/registrations`,         auth, ctrl.sourceRegistrations);
  router.get(`${base}/:id`,                           auth, ctrl.get);
  router.put(`${base}/:id`,                           auth, ctrl.update);
  router.delete(`${base}/:id`,                        auth, ctrl.remove);
  router.post(`${base}/:id/end`,                      auth, ctrl.end);
  router.post(`${base}/:id/cancel`,                   auth, ctrl.cancel);
  router.post(`${base}/:id/guests`,                   auth, ctrl.addGuests);
  router.put(`${base}/:id/guests/:gid`,               auth, ctrl.updateGuest);
  router.delete(`${base}/:id/guests/:gid`,            auth, ctrl.removeGuest);
  router.post(`${base}/:id/guests/:gid/whatsapp`,     auth, ctrl.logWhatsApp);
  router.post(`${base}/:id/email`,                    auth, ctrl.email);
  router.post(`${base}/:id/recording/chunk`,          auth, rawChunk, ctrl.uploadChunk);
  router.get(`${base}/:id/recording`,                 auth, ctrl.recording);
  router.post(`${base}/:id/recording/link`,           auth, ctrl.recordingLink);
  router.delete(`${base}/:id/recording`,              auth, ctrl.removeRecording);
};

// Admin-only lists (declared before the shared /admin/:id routes).
router.get('/admin/hosts',                    adminAuth, ctrl.hosts);
router.get('/admin/sources/forms',            adminAuth, ctrl.sourceForms);
router.get('/admin/sources/forms/:formId',    adminAuth, ctrl.sourceFormPeople);
mount('/mine', employeeAuth);
mount('/admin', adminAuth);

// A recording through a signed 15-minute link (from …/recording/link).
router.get('/file/:id',                       ctrl.signedRecording);

// The beneficiary's page (/meet/:token) — no sign-in, the token is the key.
router.get('/guest/:token',                   ctrl.guestInfo);
router.post('/guest/:token/join',             ctrl.guestJoin);
router.post('/guest/:token/rate',             ctrl.guestRate);
router.get('/guest/:token/recording',         ctrl.guestRecording);

module.exports = router;
