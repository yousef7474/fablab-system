const express = require('express');
const ctrl = require('../controllers/executiveMessageController');
const authMiddleware = require('../middleware/auth');
const { requireManager } = require('../middleware/roleMiddleware');

// «رسائل المدير الأعلى» in the manager page (the overview page's side is in
// publicRoutes: /api/public/overview/:token/messages).
const router = express.Router();
router.use(authMiddleware, requireManager);
router.get('/', ctrl.list);
router.get('/count', ctrl.count);
router.get('/files/:fileId', ctrl.file);
router.post('/:id/read', ctrl.markRead);
router.post('/:id/reply', ctrl.reply);
router.post('/:id/status', ctrl.setStatus);
module.exports = router;
