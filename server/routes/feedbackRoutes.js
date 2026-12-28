const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/feedbackController');
const adminAuth = require('../middleware/auth');
const { requireManager } = require('../middleware/roleMiddleware');

// «الشكاوى والاستفسارات والاقتراحات» — see feedbackController.
router.post('/', ctrl.submit);
router.get('/admin', adminAuth, ctrl.list);
router.get('/admin/counts', adminAuth, ctrl.counts);
router.put('/admin/:id', adminAuth, ctrl.update);
router.delete('/admin/:id', adminAuth, requireManager, ctrl.remove);

module.exports = router;
