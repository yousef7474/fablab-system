const express = require('express');
const ctrl = require('../controllers/pushController');

const router = express.Router();

router.get('/config', ctrl.config);
router.post('/subscribe', ctrl.pushAuth, ctrl.subscribe);
router.post('/unsubscribe', ctrl.pushAuth, ctrl.unsubscribe);
router.get('/mine', ctrl.pushAuth, ctrl.mine);
router.post('/test', ctrl.pushAuth, ctrl.test);

module.exports = router;
