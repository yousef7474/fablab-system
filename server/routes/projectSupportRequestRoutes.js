const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/projectSupportRequestController');
const authMiddleware = require('../middleware/auth');
const { requireManager } = require('../middleware/roleMiddleware');
const employeeAuth = require('../middleware/employeeAuth');
const { requirePM } = require('../controllers/reviewFlow');

// Manager pending queue (mounted BEFORE the auth-any routes so the
// role gate applies).
router.get('/pending', authMiddleware, requireManager, ctrl.listPending);

// Access code the public form asks for (declared before /:id).
router.get('/access-code', authMiddleware, requireManager, ctrl.getAccessCode);
router.put('/access-code', authMiddleware, requireManager, ctrl.updateAccessCode);

// Project manager (employee login): list, detail, files, accept / reject.
router.get('/pm/requests',                   employeeAuth, requirePM, ctrl.list);
router.get('/pm/requests/:id',               employeeAuth, requirePM, ctrl.get);
router.get('/pm/requests/:id/files/:index',  employeeAuth, requirePM, ctrl.downloadFile);
router.post('/pm/requests/:id/respond',      employeeAuth, requirePM, ctrl.pmRespond);

// Admin (any authed user) — list, detail, per-file download, delete
router.use(authMiddleware);
router.get('/',                          ctrl.list);
router.get('/:id',                       ctrl.get);
router.get('/:id/files/:index',          ctrl.downloadFile);
router.delete('/:id',                    requireManager, ctrl.remove);

// Send-for-approval + manual notify (manager-role admins)
router.post('/:id/send-for-approval',    requireManager, ctrl.sendForApproval);
router.post('/:id/manager-approve',      requireManager, ctrl.managerApprove);
router.post('/:id/manager-reject',       requireManager, ctrl.managerReject);
router.post('/:id/notify-user',          requireManager, ctrl.notifyUser);
// Admin decides + emails the user directly (no manager loop).
router.post('/:id/admin-respond',        ctrl.adminRespond);

module.exports = router;
