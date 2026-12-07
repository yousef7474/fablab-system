const express = require('express');
const ctrl = require('../controllers/staffMessageController');
const adminAuth = require('../middleware/auth');
const { requireManager } = require('../middleware/roleMiddleware');

// «مراسلة الموظفين» on the manager dashboard.
const router = express.Router();
router.use(adminAuth, requireManager);
router.get('/recipients', ctrl.recipients);
router.get('/', ctrl.list);
router.post('/', ctrl.send);

module.exports = router;
