const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/apiAccessController');
const authMiddleware = require('../middleware/auth');
const { requireManager } = require('../middleware/roleMiddleware');

// «ربط المنصات (API)» — manager (and admin) only.
router.use(authMiddleware, requireManager);
router.get('/', ctrl.list);
router.get('/datasets', ctrl.datasetList);
router.get('/docs', ctrl.docs);
router.get('/logs', ctrl.logs);
router.post('/', ctrl.create);
router.put('/:id', ctrl.update);
router.post('/:id/rotate', ctrl.rotate);
router.post('/:id/revoke', ctrl.revoke);
router.get('/:id/logs', ctrl.logs);

module.exports = router;
