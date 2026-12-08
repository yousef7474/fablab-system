const express = require('express');
const ctrl = require('../controllers/staffMessageController');
const adminAuth = require('../middleware/auth');
const { requireManager } = require('../middleware/roleMiddleware');

// «مراسلة الموظفين» on the manager dashboard.
const router = express.Router();
// The download link in the e-mail: no login, the long random token is the key.
router.get('/f/:token', ctrl.publicFile);

router.use(adminAuth, requireManager);
router.get('/recipients', ctrl.recipients);
router.get('/', ctrl.list);
router.post('/', ctrl.send);
router.post('/files', express.raw({ type: () => true, limit: '50mb' }), ctrl.upload);
router.get('/files/:fileId', ctrl.file);
router.delete('/files/:fileId', ctrl.removeDraft);

module.exports = router;
