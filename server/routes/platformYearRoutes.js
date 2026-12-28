const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/platformYearController');
const authMiddleware = require('../middleware/auth');
const { requireManager, requireRole } = require('../middleware/roleMiddleware');
// Starting / undoing a year: the manager's page only (not the admin board).
const managerOnly = requireRole('manager');

// The active year — read by every board (admin, employee, PM, manager) so
// their numbers start from zero in a new year. Not sensitive: no auth.
router.get('/active', ctrl.active);

// «العام والأرشيف» — manager (and admin) only.
router.use(authMiddleware, requireManager);
router.get('/status', ctrl.status);
router.get('/', ctrl.list);
router.post('/start', managerOnly, ctrl.start);
router.post('/undo', managerOnly, ctrl.undo);
router.put('/:year', ctrl.update);
router.post('/:year/refresh', ctrl.refresh);
router.get('/:year/report', ctrl.report);

module.exports = router;
