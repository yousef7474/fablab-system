const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/managerSessionController');
const adminAuth = require('../middleware/auth');
const { requireManager, requireRole } = require('../middleware/roleMiddleware');

// «جلسات مع المدير»

// Public: the private booking link and the beneficiary's page.
router.get('/public/link/:key', ctrl.publicInfo);
router.post('/public/link/:key', ctrl.publicCreate);
router.get('/public/request/:token', ctrl.publicStatus);

// Attendance station: the QR code in the approval email.
router.post('/attendance/scan', adminAuth, ctrl.scan);

// The admin page and the manager: the schedule, the requests.
router.get('/admin', adminAuth, ctrl.list);
router.get('/admin/counts', adminAuth, ctrl.counts);
// The manager's days and hours (the system admin may help).
router.put('/admin/schedule', adminAuth, requireManager, ctrl.saveSchedule);
router.put('/admin/settings', adminAuth, ctrl.saveSettingsReq);
router.post('/admin/busy', adminAuth, ctrl.addBusy);
router.delete('/admin/busy/:id', adminAuth, ctrl.removeBusy);
router.post('/admin/:id/preapprove', adminAuth, ctrl.preapprove);
// The final approval is the manager's own (the admin page approves preliminarily).
router.post('/admin/:id/approve', adminAuth, requireRole('manager'), ctrl.approve);
router.post('/admin/:id/reject', adminAuth, ctrl.reject);
router.post('/admin/:id/cancel', adminAuth, ctrl.cancel);
router.post('/admin/:id/email', adminAuth, ctrl.resendEmail);
// A reminder or a message to the beneficiary by hand (email / WhatsApp).
router.post('/admin/:id/message', adminAuth, ctrl.message);

module.exports = router;
