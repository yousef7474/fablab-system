const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/platformYearController');
const authMiddleware = require('../middleware/auth');
const { requireManager } = require('../middleware/roleMiddleware');

// «العام والأرشيف» — manager (and admin) only.
router.use(authMiddleware, requireManager);
router.get('/status', ctrl.status);
router.get('/', ctrl.list);
router.post('/start', ctrl.start);
router.post('/undo', ctrl.undo);
router.put('/:year', ctrl.update);
router.post('/:year/refresh', ctrl.refresh);
router.get('/:year/report', ctrl.report);

module.exports = router;
