const express = require('express');
const ctrl = require('../controllers/managerReviewController');
const adminAuth = require('../middleware/auth');
const { requireManager } = require('../middleware/roleMiddleware');

// «المراجعة» — the manager's overview of what is new or waiting.
const router = express.Router();
router.get('/', adminAuth, requireManager, ctrl.summary);

module.exports = router;
