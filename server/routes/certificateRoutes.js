const express = require('express');
const ctrl = require('../controllers/certificateController');
const adminAuth = require('../middleware/auth');

// Admin «الشهادات»: certificates for any workshop or meeting, and the
// certificate designs. Any admin.
const router = express.Router();
const rawFile = express.raw({ type: () => true, limit: '16mb' });
router.use(adminAuth);

router.get('/meta', ctrl.meta);
router.post('/render', ctrl.render);

router.get('/templates', ctrl.listTemplates);
router.post('/templates', rawFile, ctrl.createTemplate);
router.get('/templates/:id/art', ctrl.templateArt);
router.get('/templates/:id/fonts/:weight', ctrl.templateFont);
router.put('/templates/:id', ctrl.updateTemplate);
router.put('/templates/:id/art', rawFile, ctrl.replaceArt);
router.put('/templates/:id/fonts/:weight', rawFile, ctrl.uploadFont);
router.delete('/templates/:id/fonts/:weight', ctrl.deleteFont);
router.post('/templates/:id/copy', ctrl.copyTemplate);
router.delete('/templates/:id', ctrl.deleteTemplate);

router.get('/sources', ctrl.sources);
router.get('/sources/:type/:id', ctrl.sourcePeople);

router.get('/batches', ctrl.listBatches);
router.post('/batches', ctrl.createBatch);
router.get('/batches/:id', ctrl.getBatch);
router.put('/batches/:id', ctrl.updateBatch);
router.delete('/batches/:id', ctrl.deleteBatch);

module.exports = router;
