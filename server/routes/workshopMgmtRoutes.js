const express = require('express');
const router = express.Router();
const controller = require('../controllers/workshopController');
const reports = require('../controllers/workshopReportsController');
const adminAuth = require('../middleware/auth');
const employeeAuth = require('../middleware/employeeAuth');
const { requireManager } = require('../middleware/roleMiddleware');

// Public routes
router.get('/lookup-student', controller.lookupStudent);
router.get('/check-duplicate', controller.checkDuplicate);

// Admin email & attendance ID routes
router.get('/:id/export-csv', adminAuth, controller.exportStudentsCSV);
router.post('/:id/email-all', adminAuth, controller.emailAllStudents);
router.post('/students/:id/email', adminAuth, controller.emailOneStudent);
router.post('/students/:id/send-attendance-id', adminAuth, controller.sendAttendanceId);
router.post('/students/:id/send-certificate', adminAuth, controller.sendCertificate);
router.post('/students/:id/send-survey', adminAuth, controller.sendSurveyOne);
router.get('/:id/survey-results', adminAuth, controller.getSurveyResults);
router.post('/:id/send-surveys', adminAuth, controller.sendSurveys);
router.get('/students/:id/certificate-pdf', adminAuth, controller.downloadCertificatePdf);
router.get('/students/:id/certificate-html', adminAuth, controller.certificateHtml);
router.put('/:id/certificate-design', adminAuth, controller.setCertificateDesign);
router.get('/students/:id/invoice-pdf', adminAuth, controller.downloadInvoicePdf);
router.get('/students/:id/attendance-id', adminAuth, controller.getAttendanceIdHtml);

// Unified attendance station — same shape as volunteer/staff scan.
// Literal-path routes BEFORE any parameterized routes below.
router.post('/students/attendance/scan', adminAuth, controller.scanWorkshopAttendance);
router.get('/students/attendance/today', adminAuth, controller.workshopAttendanceToday);
router.delete('/students/attendance/today', adminAuth, requireManager, controller.clearWorkshopAttendanceToday);
// Manual check-out override — admin sets the leaving time for a
// student who forgot to scan. Placed here (BEFORE the parameterised
// /students/:id routes below) so Express matches the literal path.
router.patch('/students/:id/attendance-checkout', adminAuth, controller.setWorkshopCheckout);

router.post('/register', controller.registerStudent);
router.get('/active', controller.getActiveWorkshops);

// Public education-workshop lookup (single workshop by ID, only if
// isEducation=true). Used by the shareable /workshop/:id URL.
router.get('/edu/:id', controller.getEducationWorkshop);
// Teachers / instructors register through the same education link.
router.post('/edu/:id/teachers', controller.registerEducationTeacher);
// Admin toggle for the registrationEnabled flag (bulk route first so
// "bulk" isn't captured as an :id).
router.patch('/bulk/registration-enabled', adminAuth, requireManager, controller.bulkToggleRegistration);
router.patch('/:id/registration-enabled', adminAuth, requireManager, controller.toggleRegistration);

// Public payment-settings lookup + invoice viewer (no login).
router.get('/public/:id/payment-settings', controller.getPublicPaymentSettings);
router.get('/students/:id/invoice-html',   controller.getInvoiceHtml);
router.get('/public/terms',                controller.getPublicTerms);
router.get('/public/coupons/validate',     controller.validateCouponPublic);
// Read birth date from a National ID / Iqama photo (age verification).
router.post('/public/read-id',             controller.readIdPublic);
// Post-workshop survey (signed per-student link; gates the certificate).
router.get('/public/survey/:token',        controller.getPublicSurvey);
router.post('/public/survey/:token',       controller.submitPublicSurvey);

// Admin payment endpoints
router.get('/students/:id/payment-proof', adminAuth, controller.downloadPaymentProof);
router.get('/students/:id/id-photo', adminAuth, controller.downloadIdPhoto);
router.get('/admin/payment-settings',  adminAuth, controller.getAdminPaymentSettings);
router.put('/admin/payment-settings',  adminAuth, requireManager, controller.updateAdminPaymentSettings);
router.get('/admin/terms',             adminAuth, controller.getAdminTerms);
router.put('/admin/terms',             adminAuth, requireManager, controller.updateAdminTerms);
router.get('/admin/survey',            adminAuth, controller.getSurveyQuestions);
router.get('/admin/edu-teachers',      adminAuth, controller.listEducationTeachers);
router.get('/teachers/:id/file',       adminAuth, controller.downloadTeacherFile);
router.delete('/teachers/:id',         adminAuth, controller.deleteEducationTeacher);
router.put('/admin/survey',            adminAuth, requireManager, controller.updateSurveyQuestions);

// Admin coupons CRUD (manager-only for writes; any admin can list).
router.get('/admin/coupons',          adminAuth, controller.listCoupons);
router.post('/admin/coupons',         adminAuth, requireManager, controller.createCoupon);
router.patch('/admin/coupons/:code',  adminAuth, requireManager, controller.updateCoupon);
router.delete('/admin/coupons/:code', adminAuth, requireManager, controller.deleteCoupon);

// Employee routes (must be before /:id to avoid conflicts)
router.get('/employee/my-workshops', employeeAuth, controller.getMyWorkshops);
// Measuring the workshops' objectives: مسؤول إدارة المشاريع (here) and the
// manager (below) only.
router.get('/pm/objectives-board', employeeAuth, reports.pmObjectivesBoard);
router.get('/pm/:id/objectives', employeeAuth, reports.pmObjectives);
router.put('/pm/:id/objectives', employeeAuth, reports.pmSaveObjectives);
router.get('/pm/:id/objectives/report', employeeAuth, reports.pmObjectivesReport);
router.patch('/employee/students/:id/attendance', employeeAuth, controller.markAttendanceEmployee);
router.patch('/employee/students/:id/rate', employeeAuth, controller.rateStudentEmployee);

// Admin: selected workshops as an Excel workbook; measuring objectives.
router.post('/export-xlsx', adminAuth, reports.exportXlsx);
router.get('/objectives-board', adminAuth, reports.adminObjectivesBoard);
router.get('/:id/objectives', adminAuth, reports.adminObjectives);
router.put('/:id/objectives', adminAuth, reports.adminSaveObjectives);
router.get('/:id/objectives/report', adminAuth, reports.adminObjectivesReport);
router.post('/:id/objectives/approve', adminAuth, reports.adminApproveObjectives);
router.delete('/:id/objectives/approve', adminAuth, reports.adminRevokeObjectives);

// Admin routes
router.get('/:id/photo', controller.workshopPhoto); // public, cached (the cover photo of the list)
router.get('/', adminAuth, controller.getAllWorkshops);
router.post('/', adminAuth, requireManager, controller.createWorkshop);
router.get('/:id', adminAuth, controller.getWorkshopById);
router.put('/:id', adminAuth, requireManager, controller.updateWorkshop);
router.delete('/:id', adminAuth, requireManager, controller.deleteWorkshop);
router.post('/:id/students', adminAuth, controller.adminAddStudent);
router.patch('/students/:id/verify', adminAuth, controller.verifyPayment);
router.delete('/students/:id', adminAuth, controller.deleteStudent);
router.put('/students/:id', adminAuth, controller.updateStudent);
router.patch('/students/:id/attendance', adminAuth, controller.markAttendance);
router.patch('/students/:id/rate', adminAuth, controller.rateStudent);

module.exports = router;
