const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/projectSupportRequestController');
const authMiddleware = require('../middleware/auth');
const { requireManager } = require('../middleware/roleMiddleware');
const employeeAuth = require('../middleware/employeeAuth');
const { requirePM } = require('../controllers/reviewFlow');
const { requireConsultant } = require('../controllers/consultationController');

// Manager pending queue (mounted BEFORE the auth-any routes so the
// role gate applies).
router.get('/pending', authMiddleware, requireManager, ctrl.listPending);

// Access code the public form asks for (declared before /:id).
router.get('/access-code', authMiddleware, requireManager, ctrl.getAccessCode);
router.put('/access-code', authMiddleware, requireManager, ctrl.updateAccessCode);

// How many requests a person may send a year (one by default) — manager only.
router.get('/quota',  authMiddleware, requireManager, ctrl.getQuota);
router.put('/quota',  authMiddleware, requireManager, ctrl.setQuota);
router.get('/quotas', authMiddleware, requireManager, ctrl.listQuotas);

// The consultation engineer (employee login) reviews first: list,
// detail, files, accept / reject — then the manager confirms.
router.get('/engineer/flow',                       employeeAuth, requireConsultant, ctrl.flowInfo);
router.get('/engineer/requests',                   employeeAuth, requireConsultant, ctrl.list);
router.get('/engineer/requests/:id',               employeeAuth, requireConsultant, ctrl.get);
router.get('/engineer/requests/:id/files/:index',  employeeAuth, requireConsultant, ctrl.downloadFile);
router.post('/engineer/requests/:id/respond',      employeeAuth, requireConsultant, ctrl.engineerRespond);

// Project manager (employee login): list, detail, files, accept / reject.
router.get('/pm/flow',                       employeeAuth, requirePM, ctrl.flowInfo);
router.get('/pm/requests',                   employeeAuth, requirePM, ctrl.list);
router.get('/pm/requests/:id',               employeeAuth, requirePM, ctrl.get);
router.get('/pm/requests/:id/files/:index',  employeeAuth, requirePM, ctrl.downloadFile);
router.post('/pm/requests/:id/respond',      employeeAuth, requirePM, ctrl.pmRespond);

// Admin (any authed user) — list, detail, per-file download, delete
router.use(authMiddleware);
router.get('/flow',                      ctrl.flowInfo);
router.get('/',                          ctrl.list);
router.get('/:id',                       ctrl.get);
router.get('/:id/files/:index',          ctrl.downloadFile);
router.delete('/:id',                    requireManager, ctrl.remove);

// Send-for-approval + manual notify (manager-role admins)
router.post('/:id/send-for-approval',    requireManager, ctrl.sendForApproval);
router.post('/:id/manager-approve',      requireManager, ctrl.managerApprove);
router.post('/:id/manager-reject',       requireManager, ctrl.managerReject);
// The manager confirms (or reverses) the consultation engineer's decision.
router.post('/:id/confirm',              requireManager, ctrl.managerConfirm);
router.post('/:id/notify-user',          requireManager, ctrl.notifyUser);
// Admin decides + emails the user directly (no manager loop).
router.post('/:id/admin-respond',        ctrl.adminRespond);

module.exports = router;
