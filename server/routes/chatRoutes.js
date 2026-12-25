const express = require('express');
const ctrl = require('../controllers/chatController');
const chatAuth = require('../middleware/chatAuth');

// «المحادثات» — employee chat (private + groups, files, export).
const router = express.Router();
const rawFile = express.raw({ type: () => true, limit: '50mb' });
const rawThumb = express.raw({ type: () => true, limit: '512kb' });

router.use(chatAuth); // employees and the manager
router.get('/people', ctrl.people);
router.get('/unread', ctrl.unread);
router.get('/conversations', ctrl.list);
router.post('/conversations/direct', ctrl.openDirect);
router.post('/conversations/group', ctrl.createGroup);
router.get('/conversations/:id', ctrl.get);
router.patch('/conversations/:id', ctrl.rename);
router.post('/conversations/:id/members', ctrl.addMembers);
router.delete('/conversations/:id/members/:employeeId', ctrl.removeMember);
router.post('/conversations/:id/admins/:employeeId', ctrl.makeAdmin);
router.get('/conversations/:id/messages', ctrl.messages);
router.post('/conversations/:id/messages', ctrl.send);
router.post('/conversations/:id/files', rawFile, ctrl.upload);
router.get('/conversations/:id/files', ctrl.files);
router.post('/conversations/:id/read', ctrl.read);
router.post('/conversations/:id/mute', ctrl.mute);
router.get('/conversations/:id/export', ctrl.exportChat);
router.delete('/messages/:id', ctrl.removeMessage);
router.post('/files/:fileId/thumb', rawThumb, ctrl.thumb);
router.get('/files/:fileId', ctrl.file);

module.exports = router;
