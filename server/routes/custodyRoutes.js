const express = require('express');
const ctrl = require('../controllers/custodyController');
const { requirePM } = require('../controllers/reviewFlow');
const adminAuth = require('../middleware/auth');
const employeeAuth = require('../middleware/employeeAuth');
const { requireManager } = require('../middleware/roleMiddleware');

// «العهد» — the admin page (admins and managers) at /api/custody and the
// project manager's board at /api/custody/pm: the same actions for both.
const rawFile = express.raw({ type: () => true, limit: '16mb' });

const build = () => {
  const r = express.Router();
  r.get('/', ctrl.list);
  r.get('/lookup/users', ctrl.lookupUsers);
  r.get('/lookup/workspaces', ctrl.lookupWorkspaces);
  r.get('/files/:fileId', ctrl.file);
  r.post('/pdf', ctrl.bundlePdf);
  r.post('/', ctrl.create);
  r.get('/:id', ctrl.get);
  r.put('/:id', ctrl.update);
  r.delete('/:id', ctrl.remove);
  r.get('/:id/document', ctrl.document);
  r.get('/:id/pdf', ctrl.pdf);
  r.post('/:id/files', rawFile, ctrl.upload);
  r.delete('/:id/files/:fileId', ctrl.removeFile);
  r.post('/:id/exit', ctrl.requestExit);
  r.post('/:id/exit/cancel', ctrl.cancelExit);
  r.post('/:id/decide', ctrl.decide);
  return r;
};

const router = express.Router();
router.use('/pm', employeeAuth, requirePM, build());
router.use('/', adminAuth, requireManager, build());

module.exports = router;
