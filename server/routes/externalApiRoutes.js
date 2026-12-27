const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/externalApiController');
const { apiKeyAuth } = require('../middleware/apiKeyAuth');

// The external read-only API — API key only (see apiKeyAuth), GET only.
router.use(apiKeyAuth);
router.get('/', ctrl.index);
router.get('/openapi.json', ctrl.openapi);
router.get('/datasets', ctrl.list);
router.get('/changes', ctrl.changes);
router.get('/datasets/:name', ctrl.rows);
router.get('/datasets/:name/ids', ctrl.ids);
router.get('/datasets/:name/:id', ctrl.one);
router.use(ctrl.notFound);

module.exports = router;
