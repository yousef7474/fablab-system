const express = require('express');
const router = express.Router();
const volunteerController = require('../controllers/volunteerController');
const overtimeController = require('../controllers/overtimeController');
const fablabVisitController = require('../controllers/fablabVisitController');
const storeItemController = require('../controllers/storeItemController');
const storeOrderController = require('../controllers/storeOrderController');
const discountCouponController = require('../controllers/discountCouponController');
const storeCustomerController = require('../controllers/storeCustomerController');
const print3DController = require('../controllers/print3DController');
const vorController = require('../controllers/volunteerOpportunityRequestController');
const psrController = require('../controllers/projectSupportRequestController');
const customerAuth = require('../middleware/customerAuth');

// PUBLIC — no auth middleware, no login required.
// Access is gated by opaque UUID tokens generated on the admin side:
//   - Per-volunteer token → single volunteer's data
//   - Master token → all share-enabled volunteers' data
// A volunteer must also have shareEnabled=true for their token to work.

router.get('/volunteer/:token', volunteerController.publicGetVolunteerByToken);
router.get('/attendance-report/:masterToken', volunteerController.publicGetMasterReport);

// Manager overview — read-only page of everything going on in the
// system, opened through a secret link the admin shares.
const overviewController = require('../controllers/overviewController');
router.get('/overview/:token',                    overviewController.requireToken, overviewController.getOverview);
router.get('/overview/:token/calendar/events',    overviewController.requireToken, overviewController.calendarEvents);
router.get('/overview/:token/calendar/holidays',  overviewController.requireToken, overviewController.calendarHolidays);
router.get('/overview/:token/calendar/schedule',  overviewController.requireToken, overviewController.calendarSchedule);
// «مراسلة المسؤول التنفيذي» from the overview page.
const executiveMessages = require('../controllers/executiveMessageController');
router.get('/overview/:token/messages',                 overviewController.requireToken, executiveMessages.publicList);
router.post('/overview/:token/messages',                overviewController.requireToken, executiveMessages.publicSend);
router.get('/overview/:token/messages/files/:fileId',   overviewController.requireToken, executiveMessages.publicFile);
// The year archive (أرشيف الأعوام) for the higher management.
router.get('/overview/:token/years',                    overviewController.requireToken, require('../controllers/platformYearController').publicList);
router.get('/overview/:token/years/:year/report',       overviewController.requireToken, require('../controllers/platformYearController').publicReport);

// Overtime approval — email-link flow. Manager clicks the link in
// the notification, previews the request, and hits approve/reject
// without needing to log in.
router.get('/overtime/:token', overtimeController.publicGetByToken);
router.post('/overtime/:token/decide', overtimeController.publicDecide);

// FABLAB Visit — public submission (from the /fablab-visit form) and
// manager approval flow (same shape as overtime).
router.post('/fablab-visit/submit', fablabVisitController.publicCreate);
// Open slots the visit form offers (literal path before /:token).
router.get('/fablab-visit/slots', fablabVisitController.publicSlots);
router.get('/fablab-visit/:token', fablabVisitController.publicGetByToken);
router.post('/fablab-visit/:token/decide', fablabVisitController.publicDecide);

// Store — public browse + place order + view own order confirmation
router.get('/store/items',           storeItemController.publicList);
router.get('/store/items/:id',       storeItemController.publicGet);
router.post('/store/orders',         storeOrderController.publicCreate);
router.get('/store/orders/:id',      storeOrderController.publicGet);
router.get('/store/orders/:id/invoice', storeOrderController.publicInvoiceHtml);
router.post('/store/coupon/validate', discountCouponController.publicValidate);
router.get('/store/payment-settings',  storeOrderController.publicPaymentSettings);

// Customer accounts (public — password-based)
router.post('/store/customer/register', storeCustomerController.register);
router.post('/store/customer/login',    storeCustomerController.login);
router.get('/store/customer/me',        customerAuth, storeCustomerController.me);
router.put('/store/customer/me',        customerAuth, storeCustomerController.updateMe);
router.get('/store/customer/orders',    customerAuth, storeCustomerController.myOrders);

// 3D printing service — public form submit, quote-token page, accept/reject,
// and printable invoice HTML.
router.post('/print3d',                    print3DController.publicCreate);
router.get('/print3d/options',             print3DController.publicOptions);
router.get('/print3d/quote/:token',        print3DController.publicGetByToken);
router.post('/print3d/quote/:token/decide', print3DController.publicDecide);
// 3D printing discount codes: check on the request form, add on the quote page.
router.post('/print3d/coupon/check',      require('../controllers/print3DCouponController').publicCheck);
router.post('/print3d/quote/:token/coupon', require('../controllers/print3DCouponController').publicApply);
router.get('/print3d/:id/invoice',         print3DController.publicInvoiceHtml);

// Volunteer opportunity request — manager approval via emailed link.
router.get('/volunteer-opportunity/:token',        vorController.publicGetByToken);
router.post('/volunteer-opportunity/:token/decide', vorController.publicDecide);

// Project Support Request — public submit + manager approval via
// emailed token. Also a per-file download route so the manager can
// pull attached files from the review page without pre-loading them.
router.post('/project-support/access',                     psrController.publicAccess);
router.post('/project-support/lookup',                     psrController.publicLookup);
router.post('/project-support/submit',                     psrController.publicCreate);
router.get('/project-support/:token',                      psrController.publicGetByToken);
router.get('/project-support/:token/file/:index',          psrController.publicDownloadFile);
router.post('/project-support/:token/decide',              psrController.publicDecide);

module.exports = router;
