const express = require('express');
const cors = require('cors');
const path = require('path');
// Load .env with an ABSOLUTE path so it works regardless of what
// cwd pm2 (or `node index.js`) was launched from. Without the
// explicit path, dotenv reads from process.cwd() which silently
// misses server/.env if the process was started from the repo root.
require('dotenv').config({ path: path.join(__dirname, '.env') });
// Every e-mail to a team account also goes to that account's app (Web Push).
require('./utils/webPush').installMailMirror();

const { testConnection, syncDatabase } = require('./models');
// …and every bell notification of the manager board / the project manager's
// board to their app.
require('./utils/webPush').installBellMirror();
const registrationRoutes = require('./routes/registrationRoutes');
const adminRoutes = require('./routes/adminRoutes');
const authRoutes = require('./routes/authRoutes');
const taskRoutes = require('./routes/taskRoutes');
const ratingRoutes = require('./routes/ratingRoutes');
const volunteerRoutes = require('./routes/volunteerRoutes');
const workerRoutes = require('./routes/workerRoutes');
const internRoutes = require('./routes/internRoutes');
const managerTodoRoutes = require('./routes/managerTodoRoutes');
const workspaceRoutes = require('./routes/workspaceRoutes');
const sectionAvailabilityRoutes = require('./routes/sectionAvailabilityRoutes');
const eliteRoutes = require('./routes/eliteRoutes');
const settingsRoutes = require('./routes/settingsRoutes');
const workingHoursOverrideRoutes = require('./routes/workingHoursOverrideRoutes');
const borrowingRoutes = require('./routes/borrowingRoutes');
const educationRoutes = require('./routes/educationRoutes');
const employeeRoutes = require('./routes/employeeRoutes');
const evaluationRoutes = require('./routes/evaluationRoutes');
const workshopMgmtRoutes = require('./routes/workshopMgmtRoutes');
const userHistoryRoutes = require('./routes/userHistoryRoutes');
const beneficiaryAttendanceRoutes = require('./routes/beneficiaryAttendanceRoutes');
const registrationClosureRoutes = require('./routes/registrationClosureRoutes');
const summerRoutes = require('./routes/summerRoutes');
const mawhbaRoutes = require('./routes/mawhbaRoutes');
const fablabStaffRoutes = require('./routes/fablabStaffRoutes');
const overtimeRoutes = require('./routes/overtimeRoutes');
const fablabVisitRoutes = require('./routes/fablabVisitRoutes');
const siteRoutes = require('./routes/siteRoutes');
const siteAdminRoutes = require('./routes/siteAdminRoutes');
const { publicRouter: payRoutes, adminRouter: paymentPageAdminRoutes } = require('./routes/paymentPageRoutes');
const { publicRouter: fabFormPublicRoutes, adminRouter: fabFormAdminRoutes } = require('./routes/fabFormRoutes');
const { seedFabForms } = require('./controllers/fabFormController');
const { publicRouter: workspacePublicRoutes, adminRouter: workspaceRequestRoutes } = require('./routes/workspaceRequestRoutes');
const calendarEventRoutes = require('./routes/calendarEventRoutes');
const storeRoutes = require('./routes/storeRoutes');
const print3DRoutes = require('./routes/print3DRoutes');
const institutionSupportRoutes = require('./routes/institutionSupportRoutes');
const aiRoutes = require('./routes/aiRoutes');
const volunteerOpportunityRequestRoutes = require('./routes/volunteerOpportunityRequestRoutes');
const approvalArchiveRoutes = require('./routes/approvalArchiveRoutes');
const recentlyDeletedRoutes = require('./routes/recentlyDeletedRoutes');
const standaloneHandoverRoutes = require('./routes/standaloneHandoverRoutes');
const projectSupportRequestRoutes = require('./routes/projectSupportRequestRoutes');
const trainerAssistantRoutes = require('./routes/trainerAssistantRoutes');
const customerRoutes = require('./routes/customerRoutes');
const contractRoutes = require('./routes/contractRoutes');
const publicRoutes = require('./routes/publicRoutes');
const attendanceReportRoutes = require('./routes/attendanceReportRoutes');
const { startBorrowingScheduler } = require('./utils/borrowingScheduler');
const { seedInitialCustomers } = require('./utils/seedCustomers');
const { backfillApprovalArchive } = require('./utils/backfillApprovalArchive');
const { startTaskReminderScheduler } = require('./utils/taskReminderScheduler');
const { startAutoAcceptScheduler } = require('./utils/autoAccept');
const { startEliteCourseScheduler } = require('./utils/eliteCourseScheduler');
const { startFabFormReminderScheduler } = require('./utils/fabFormReminders');
const { processWeeklyCredits, reconcileEvaluationCriterion } = require('./controllers/activityController');

const app = express();

// CORS configuration
const corsOptions = {
  origin: process.env.NODE_ENV === 'production'
    ? ['https://fablabsahsa.com', 'https://www.fablabsahsa.com']
    : ['http://localhost:3000', 'http://127.0.0.1:3000'],
  credentials: true
};

// Middleware
app.use(cors(corsOptions));
// 50mb ceiling accommodates 3D-print files (STL/OBJ/3MF) base64-encoded
// alongside the existing base64 image uploads.
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Routes
app.use('/api/registration', registrationRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/tasks', taskRoutes);
app.use('/api/notifications', require('./routes/notificationRoutes'));
app.use('/api/ratings', ratingRoutes);
app.use('/api/volunteers', volunteerRoutes);
app.use('/api/workers', workerRoutes);
app.use('/api/interns', internRoutes);
app.use('/api/manager-todos', managerTodoRoutes);
app.use('/api/workspaces', workspaceRoutes);
app.use('/api/sections', sectionAvailabilityRoutes);
app.use('/api/closures', registrationClosureRoutes);
app.use('/api/summer', summerRoutes);
app.use('/api/mawhba', mawhbaRoutes);
app.use('/api/fablab-staff', fablabStaffRoutes);
app.use('/api/overtime', overtimeRoutes);
app.use('/api/fablab-visits', fablabVisitRoutes);
app.use('/api/visit-schedule', require('./routes/visitScheduleRoutes'));
// Public website (replaces main.fablabsahsa.com) + its admin.
app.use('/api/site', siteRoutes);
app.use('/api/feedback', require('./routes/feedbackRoutes'));
app.use('/api/site-admin', siteAdminRoutes);
// Payment pages: public /pay/:slug checkout + the admin "صفحات الدفع" tab.
app.use('/api/pay', payRoutes);
app.use('/api/payment-pages', paymentPageAdminRoutes);
// FabLab forms: public /forms/:slug + the admin "نماذج فاب لاب" tab.
app.use('/api/forms', fabFormPublicRoutes);
app.use('/api/fablab-forms', fabFormAdminRoutes);
// Admin «الشهادات»: certificates for any workshop or meeting + the certificate designs.
app.use('/api/certificates', require('./routes/certificateRoutes'));
// Workspace registration: public /workspace page + admin/manager review.
app.use('/api/public/workspace', workspacePublicRoutes);
app.use('/api/workspace-requests', workspaceRequestRoutes);
app.use('/api/training-kits', require('./routes/trainingKitRoutes'));
app.use('/api/execution-plans', require('./routes/executionPlanRoutes'));
app.use('/api/plan-progress', require('./routes/planProgressRoutes'));
app.use('/api/financial-requests', require('./routes/financialRequestRoutes'));
app.use('/api/product-requests', require('./routes/productRequestRoutes'));
// Execution of the approved products (steps, finance, handover, final file).
app.use('/api/product-executions', require('./routes/productExecutionRoutes'));
app.use('/api/meeting-requests', require('./routes/meetingRequestRoutes'));
app.use('/api/online-meetings', require('./routes/onlineMeetingRoutes'));
app.use('/api/consultations', require('./routes/consultationRoutes'));
app.use('/api/manager-sessions', require('./routes/managerSessionRoutes'));
app.use('/api/decision-log', require('./routes/decisionLogRoutes'));
app.use('/api/custody', require('./routes/custodyRoutes'));
app.use('/api/staff-messages', require('./routes/staffMessageRoutes'));
app.use('/api/executive-messages', require('./routes/executiveMessageRoutes'));
app.use('/api/platform-years', require('./routes/platformYearRoutes'));
// «ربط المنصات»: the external read-only data API (API key) and its management.
app.use('/api/v1/external', require('./routes/externalApiRoutes'));
app.use('/api/api-access', require('./routes/apiAccessRoutes'));
app.use('/api/manager-review', require('./routes/managerReviewRoutes'));
app.use('/api/chat', require('./routes/chatRoutes'));
app.use('/api/workshop-requests', require('./routes/workshopRequestRoutes'));
app.use('/api/media-requests', require('./routes/mediaRequestRoutes'));
app.use('/api/calendar-events', calendarEventRoutes);
app.use('/api/store', storeRoutes);
app.use('/api/print3d', print3DRoutes);
app.use('/api/institution-support', institutionSupportRoutes);
// AI-facing read-only API — protected by a long-lived AI_API_KEY.
// Give the key to your AI model; it can then read (but never mutate)
// every resource in the system to answer questions.
app.use('/api/ai', aiRoutes);
app.use('/api/volunteer-opportunity-requests', volunteerOpportunityRequestRoutes);
app.use('/api/approval-archive', approvalArchiveRoutes);
app.use('/api/recently-deleted', recentlyDeletedRoutes);
app.use('/api/handovers', standaloneHandoverRoutes);
app.use('/api/project-support', projectSupportRequestRoutes);
// Accepted projects: the staff member's follow-up and the success stories.
app.use('/api/project-followups', require('./routes/projectFollowUpRoutes'));
// Store orders / 3D printing requests: the manager assigns, the employee executes.
app.use('/api/service-assignments', require('./routes/serviceAssignmentRoutes'));
app.use('/api/push', require('./routes/pushRoutes'));
app.use('/api/trainer-assistants', trainerAssistantRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/contracts', contractRoutes);
app.use('/api/elite', eliteRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/settings/working-hours-overrides', workingHoursOverrideRoutes);
app.use('/api/borrowing', borrowingRoutes);
app.use('/api/education', educationRoutes);
app.use('/api/employee', employeeRoutes);
app.use('/api/evaluations', evaluationRoutes);
app.use('/api/workshops', workshopMgmtRoutes);
app.use('/api/user-history', userHistoryRoutes);
// Beneficiary card scans at the unified attendance station
app.use('/api/beneficiaries', beneficiaryAttendanceRoutes);
// Public, no-auth endpoints for external volunteer report share links.
// Anything under /api/public/* is unauthenticated — protect the tokens.
app.use('/api/public', publicRoutes);
// Unified attendance export — aggregates every attendance source
// (volunteers, staff, trainers, interns, mawhba, summer, workshops)
// for a date range and streams as an Excel-friendly TSV.
app.use('/api/attendance', attendanceReportRoutes);

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', message: 'FABLAB Registration System API is running' });
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('Error:', err.message);
  console.error(err.stack);

  // Handle specific error types with bilingual messages
  let message = 'Something went wrong';
  let messageAr = 'حدث خطأ ما';
  let statusCode = 500;

  if (err.type === 'entity.too.large') {
    statusCode = 413;
    message = 'File size is too large. Maximum allowed is 5MB.';
    messageAr = 'حجم الملف كبير جداً. الحد الأقصى المسموح به هو 5 ميجابايت.';
  } else if (err.name === 'SequelizeValidationError') {
    statusCode = 400;
    message = 'Invalid data provided: ' + err.errors.map(e => e.message).join(', ');
    messageAr = 'بيانات غير صالحة: ' + err.errors.map(e => e.message).join(', ');
  } else if (err.name === 'SequelizeUniqueConstraintError') {
    statusCode = 409;
    message = 'This record already exists.';
    messageAr = 'هذا السجل موجود بالفعل.';
  } else if (err.name === 'SequelizeDatabaseError') {
    statusCode = 500;
    message = 'Database error occurred. Please try again.';
    messageAr = 'حدث خطأ في قاعدة البيانات. يرجى المحاولة مرة أخرى.';
  } else if (err.message) {
    message = err.message;
    messageAr = err.messageAr || err.message;
  }

  res.status(statusCode).json({
    message,
    messageAr,
    error: process.env.NODE_ENV === 'development' ? err.message : undefined
  });
});

// Start server
const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    // Test database connection
    await testConnection();

    // Sync database
    await syncDatabase();

    // Seed initial mailing-list customers (idempotent — no-op if table
    // already has rows). Runs after sync so the customers table exists.
    await seedInitialCustomers();

    // The first FabLab form (the لقاء registration), created once.
    await seedFabForms();
    await require('./controllers/planProgressController').backfillPlanSessions();

    // Store / 3D printing requests from now on are assigned by the manager.
    try { await require('./controllers/serviceAssignmentController').ensureSince(); } catch (err) { console.log('service assignments since skipped:', err.message); }
    // Web Push for the team's app: keys ready, and every e-mail to a team
    // account is mirrored to that account's devices.
    try { await require('./utils/webPush').ensureKeys(); } catch (err) { console.log('web push keys skipped:', err.message); }
    // «استشارة عن بعد» registrations → online meetings (the upcoming ones
    // registered before this existed), and the 15-minute meeting reminders.
    try { await require('./utils/registrationMeeting').backfill(); } catch (err) { console.log('registration meetings backfill skipped:', err.message); }
    require('./utils/meetingReminders').startReminders();
    // «جلسات مع المدير»: the manager's reminders, a day and an hour before.
    require('./utils/managerSessionReminders').startReminders();

    // Once: remove the kit finance forms issued before their workshop
    // request was approved (see workshopRequestController).
    try {
      await require('./controllers/workshopRequestController').removeEarlyFinance();
    } catch (err) {
      console.log('removeEarlyFinance skipped:', err.message);
    }

    // Backfill the approval archive from historical rows (idempotent —
    // skips anything already archived). Existing pending / approved /
    // rejected volunteer opportunity + overtime requests get an
    // archive entry so the manager's Archive tab shows history from
    // before the archive feature existed.
    try {
      await backfillApprovalArchive();
    } catch (err) {
      console.log('backfillApprovalArchive skipped:', err.message);
    }

    // Start schedulers
    startBorrowingScheduler();
    startTaskReminderScheduler();
    startAutoAcceptScheduler();
    startEliteCourseScheduler();
    startFabFormReminderScheduler();

    // Boot-time catch-up: award any missed weekly credits (server may
    // have been down over a Sunday) and reconcile the cat9_c1
    // evaluation criterion against actual credit counts. Both are
    // idempotent so running on every boot is safe.
    setTimeout(async () => {
      try {
        const credited = await processWeeklyCredits({ weeksBack: 6 });
        const reconciled = await reconcileEvaluationCriterion();
        console.log(`📊 Boot weekly-credit catch-up: ${credited} awarded, ${reconciled} evaluations reconciled`);
      } catch (e) {
        console.warn('Boot weekly-credit catch-up skipped:', e.message);
      }
    }, 15_000);

    // Weekly activity credit scheduler - runs every Sunday at 23:00.
    // processWeeklyCredits looks 4 weeks back on each call, so a
    // single missed run gets caught up on the next tick.
    const scheduleWeeklyCredits = () => {
      const now = new Date();
      const nextSunday = new Date(now);
      nextSunday.setDate(now.getDate() + (7 - now.getDay()));
      nextSunday.setHours(23, 0, 0, 0);
      if (nextSunday <= now) nextSunday.setDate(nextSunday.getDate() + 7);
      const delay = nextSunday - now;
      setTimeout(() => {
        processWeeklyCredits();
        setInterval(processWeeklyCredits, 7 * 24 * 60 * 60 * 1000);
      }, delay);
      console.log(`📊 Weekly activity credit scheduler set for Sunday 23:00`);
    };
    scheduleWeeklyCredits();

    // Project follow-up uploads never attached to a saved step.
    const { sweepOrphans: sweepFollowUpFiles } = require('./controllers/projectFollowUpController');
    setInterval(sweepFollowUpFiles, 6 * 60 * 60 * 1000);
    setInterval(require('./controllers/serviceAssignmentController').sweepOrphans, 6 * 60 * 60 * 1000);

    // Start listening
    app.listen(PORT, () => {
      console.log(`🚀 Server is running on port ${PORT}`);
      console.log(`📍 API: http://localhost:${PORT}/api`);
      // Announce whether the AI read-only API is armed. This makes it
      // obvious in pm2 logs after a restart whether the AI_API_KEY
      // env var was picked up successfully.
      const aiKey = process.env.AI_API_KEY;
      if (aiKey && String(aiKey).length >= 8) {
        console.log(`🤖 AI API armed — /api/ai/* (key length ${String(aiKey).length})`);
      } else {
        console.log(`🤖 AI API DISABLED — set AI_API_KEY (>=8 chars) in .env and restart to enable /api/ai/*`);
      }

      // SendGrid readiness — critical for every approval-email flow
      // (visits, overtime, volunteer opportunities, task assignment,
      // 3d quotes, etc.). If this line says DISABLED, the manager
      // won't receive ANY notification emails until it's configured.
      const sgKey = process.env.SENDGRID_API_KEY;
      const sgFrom = process.env.SENDGRID_FROM_EMAIL;
      if (sgKey && sgFrom) {
        console.log(`✉️  SendGrid ARMED — from: ${sgFrom} (key len ${String(sgKey).length})`);
      } else {
        console.log(`✉️  SendGrid DISABLED — set SENDGRID_API_KEY + SENDGRID_FROM_EMAIL in server/.env`);
        console.log(`    Every approval / notification email will silently no-op until fixed.`);
      }
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
};

startServer();

module.exports = app;
