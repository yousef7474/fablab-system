const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/recentlyDeletedController');
const adminAuth = require('../middleware/auth');
const { requireManager } = require('../middleware/roleMiddleware');

// «المحذوف مؤخرًا» — the manager only.
router.get('/', adminAuth, requireManager, ctrl.list);
router.post('/:type/:id/restore', adminAuth, requireManager, ctrl.restore);

module.exports = router;
