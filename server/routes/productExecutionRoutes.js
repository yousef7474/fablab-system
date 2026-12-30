// تنفيذ المنتجات المعتمدة — /api/product-executions. Steps and files are
// productExecutionController; finance requests, invoices, the handover form
// and the final file are the shared execution controllers of «دعم تنفيذ
// المشاريع», told the parent is a product (req.execKind).
const express = require('express');
const router = express.Router();
const ctrl = require('../controllers/productExecutionController');
const fin = require('../controllers/projectFinanceController');
const hand = require('../controllers/projectHandoverController');
const employeeAuth = require('../middleware/employeeAuth');
const adminAuth = require('../middleware/auth');
const { requireManager } = require('../middleware/roleMiddleware');

const rawFile = express.raw({ type: () => true, limit: '26mb' });
router.use((req, _res, next) => { req.execKind = 'product'; next(); });

// ── Employee: my approved products ──
router.get('/mine',                                  employeeAuth, ctrl.myList);
router.get('/mine/count',                            employeeAuth, ctrl.myCount);
router.get('/mine/files/:fileId',                    employeeAuth, ctrl.myFile);
router.get('/mine/:id',                              employeeAuth, ctrl.myGet);
router.post('/mine/:id/files',                       employeeAuth, rawFile, ctrl.myUpload);
router.put('/mine/:id/beneficiary',                  employeeAuth, ctrl.mySaveBeneficiary);
router.post('/mine/:id/entries',                     employeeAuth, ctrl.myAddStep);
router.delete('/mine/:id/entries/:entryId',          employeeAuth, ctrl.myDeleteEntry);
router.post('/mine/:id/complete',                    employeeAuth, ctrl.myComplete);
router.get('/mine/:id/finance',                      employeeAuth, fin.myGet);
router.post('/mine/:id/finance',                     employeeAuth, fin.myCreate);
router.put('/mine/:id/finance/:fid',                 employeeAuth, fin.myUpdate);
router.delete('/mine/:id/finance/:fid',              employeeAuth, fin.myDelete);
router.post('/mine/:id/finance/:fid/ordered',        employeeAuth, fin.myOrdered);
router.post('/mine/:id/finance/:fid/signed',         employeeAuth, fin.mySigned);
router.get('/mine/:id/finance/:fid/document',        employeeAuth, fin.myFinanceDocument);
router.post('/mine/:id/invoices',                    employeeAuth, fin.myAddInvoice);
router.post('/mine/:id/invoices/extract',            employeeAuth, fin.myExtractInvoice);
router.get('/mine/:id/invoices/extract/:jobId',      employeeAuth, fin.myExtractJob);
router.delete('/mine/:id/invoices/:iid',             employeeAuth, fin.myDeleteInvoice);
router.get('/mine/:id/report',                       employeeAuth, fin.myReport);
router.get('/mine/:id/handover',                     employeeAuth, hand.myGet);
router.put('/mine/:id/handover',                     employeeAuth, hand.mySave);
router.post('/mine/:id/handover/sign',               employeeAuth, hand.mySign);
router.post('/mine/:id/handover/signed',             employeeAuth, hand.mySigned);
router.get('/mine/:id/handover/document',            employeeAuth, hand.myDocument);

// ── Manager ──
router.get('/admin',                                 adminAuth, requireManager, ctrl.adminList);
router.get('/admin/counts',                          adminAuth, requireManager, ctrl.adminCounts);
router.get('/admin/files/:fileId',                   adminAuth, requireManager, ctrl.adminFile);
router.get('/admin/:id',                             adminAuth, requireManager, ctrl.adminGet);
router.post('/admin/:id/accept',                     adminAuth, requireManager, ctrl.adminAccept);
router.post('/admin/:id/return',                     adminAuth, requireManager, ctrl.adminReturn);
router.get('/admin/:id/finance',                     adminAuth, requireManager, fin.adminGet);
router.post('/admin/:id/finance/:fid/decide',        adminAuth, requireManager, fin.adminDecide);
router.post('/admin/:id/finance/:fid/signed',        adminAuth, requireManager, fin.adminSigned);
router.get('/admin/:id/finance/:fid/document',       adminAuth, requireManager, fin.adminFinanceDocument);
router.post('/admin/:id/files',                      adminAuth, requireManager, rawFile, fin.adminUpload);
router.get('/admin/:id/report',                      adminAuth, requireManager, fin.adminReport);
router.get('/admin/:id/handover',                    adminAuth, requireManager, hand.adminGet);
router.post('/admin/:id/handover/signed',            adminAuth, requireManager, hand.adminSigned);
router.post('/admin/:id/handover/reopen',            adminAuth, requireManager, hand.adminReopen);
router.post('/admin/:id/handover/manager-sign',      adminAuth, requireManager, hand.adminManagerSign);
router.get('/admin/:id/handover/document',           adminAuth, requireManager, hand.adminDocument);

module.exports = router;
