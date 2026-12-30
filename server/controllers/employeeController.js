const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { Employee, Task, Rating, Admin, Registration, User } = require('../models');
const { Op } = require('sequelize');

// Generate a random password (8 chars, letters + digits)
const generatePassword = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let password = '';
  for (let i = 0; i < 8; i++) {
    password += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return password;
};

// Login
exports.login = async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const employee = await Employee.findOne({ where: { email: email.toLowerCase().trim() } });

    if (!employee) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    if (!employee.isActive) {
      return res.status(401).json({ message: 'Account is inactive. Contact your manager.' });
    }

    if (!employee.password) {
      return res.status(401).json({ message: 'Account not set up. Contact your manager to generate credentials.' });
    }

    const isMatch = await employee.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    const token = jwt.sign(
      { employeeId: employee.employeeId },
      process.env.JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.json({
      token,
      employee: {
        employeeId: employee.employeeId,
        name: employee.name,
        email: employee.email,
        section: employee.section,
        isCustomSection: employee.isCustomSection,
        mustChangePassword: employee.mustChangePassword
      }
    });
  } catch (error) {
    console.error('Employee login error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// Change password
exports.changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const employee = req.employee;

    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ message: 'New password must be at least 6 characters' });
    }

    // If mustChangePassword (first login), currentPassword is the generated one
    if (!employee.mustChangePassword) {
      if (!currentPassword) {
        return res.status(400).json({ message: 'Current password is required' });
      }
      const isMatch = await employee.comparePassword(currentPassword);
      if (!isMatch) {
        return res.status(401).json({ message: 'Current password is incorrect' });
      }
    }

    employee.password = newPassword;
    employee.mustChangePassword = false;
    await employee.save();

    res.json({ message: 'Password changed successfully' });
  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// Get own profile
exports.getProfile = async (req, res) => {
  try {
    const employee = req.employee;
    // Points and finished tasks count the platform's active year (they start
    // from zero when the manager starts a new year); open tasks always show.
    const PY = require('../utils/platformYear');
    const AY = await PY.activeRange();

    // Get total ratings
    const ratings = await Rating.findAll({
      where: { employeeId: employee.employeeId },
      include: [{ model: Admin, as: 'ratedBy', attributes: ['fullName'] }],
      order: [['ratingDate', 'DESC'], ['createdAt', 'DESC']]
    });

    const yearRatings = ratings.filter(r => PY.within(r.ratingDate, AY));
    const totalAwards = yearRatings.filter(r => r.type === 'award').reduce((sum, r) => sum + r.points, 0);
    const totalDeductions = yearRatings.filter(r => r.type === 'deduction').reduce((sum, r) => sum + r.points, 0);
    const netPoints = totalAwards - totalDeductions;

    // Get task stats
    const OPEN = ['pending', 'in_progress', 'overdue'];
    const tasks = (await Task.findAll({
      where: { employeeId: employee.employeeId }
    })).filter(t => t.acceptance !== 'rejected')
      .filter(t => OPEN.includes(t.status) || t.acceptance === 'awaiting' || PY.within(t.dueDate || t.createdAt, AY));
    const taskStats = {
      total: tasks.length,
      awaiting: tasks.filter(t => t.acceptance === 'awaiting').length,
      overdue: tasks.filter(t => t.status === 'overdue').length,
      pending: tasks.filter(t => t.status === 'pending').length,
      in_progress: tasks.filter(t => t.status === 'in_progress').length,
      completed: tasks.filter(t => t.status === 'completed').length,
      uncompleted: tasks.filter(t => t.status === 'uncompleted').length,
      cancelled: tasks.filter(t => t.status === 'cancelled').length
    };

    res.json({
      employee: {
        employeeId: employee.employeeId,
        name: employee.name,
        email: employee.email,
        section: employee.section,
        isCustomSection: employee.isCustomSection,
        isActive: employee.isActive,
        createdAt: employee.createdAt
      },
      year: AY.year,
      netPoints,
      totalAwards,
      totalDeductions,
      taskStats,
      recentRatings: ratings.slice(0, 10)
    });
  } catch (error) {
    console.error('Get profile error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// Own tasks: controllers/employeeTaskController.js

// Get own evaluations
exports.getMyEvaluations = async (req, res) => {
  try {
    const { EmployeeEvaluation } = require('../models');
    const evaluations = await EmployeeEvaluation.findAll({
      where: { employeeId: req.employee.employeeId },
      include: [
        { model: Admin, as: 'evaluator', attributes: ['fullName', 'role'] }
      ],
      order: [['evaluationDate', 'DESC']]
    });

    // The summary counts the platform's active year; the list keeps them all.
    const PY = require('../utils/platformYear');
    const AY = await PY.activeRange();
    const yearEvals = evaluations.filter(e => PY.within(e.evaluationDate, AY));
    let avgGrade = 0, avgScore = 0, totalBonus = 0;
    if (yearEvals.length > 0) {
      avgScore = yearEvals.reduce((s, e) => s + Math.min(e.totalScore, 100), 0) / yearEvals.length;
      avgGrade = yearEvals.reduce((s, e) => s + e.grade, 0) / yearEvals.length;
      totalBonus = yearEvals.reduce((s, e) => s + e.bonusPoints, 0);
    }

    res.json({
      evaluations,
      year: AY.year,
      summary: {
        count: yearEvals.length,
        avgScore: parseFloat(avgScore.toFixed(2)),
        avgGrade: parseFloat(avgGrade.toFixed(2)),
        totalBonus: parseFloat(totalBonus.toFixed(2))
      }
    });
  } catch (error) {
    console.error('Get my evaluations error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// Get own ratings history
exports.getMyRatings = async (req, res) => {
  try {
    const ratings = await Rating.findAll({
      where: { employeeId: req.employee.employeeId },
      include: [{ model: Admin, as: 'ratedBy', attributes: ['fullName', 'role'] }],
      order: [['ratingDate', 'DESC'], ['createdAt', 'DESC']]
    });

    // Totals count the platform's active year; the history keeps them all.
    const PY = require('../utils/platformYear');
    const AY = await PY.activeRange();
    const yearRatings = ratings.filter(r => PY.within(r.ratingDate, AY));
    const totalAwards = yearRatings.filter(r => r.type === 'award').reduce((sum, r) => sum + r.points, 0);
    const totalDeductions = yearRatings.filter(r => r.type === 'deduction').reduce((sum, r) => sum + r.points, 0);

    res.json({
      ratings,
      year: AY.year,
      totalAwards,
      totalDeductions,
      netPoints: totalAwards - totalDeductions
    });
  } catch (error) {
    console.error('Get my ratings error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// Get own schedule (tasks + section appointments)
exports.getMySchedule = async (req, res) => {
  try {
    const employee = req.employee;

    // 1. Get employee's tasks
    const tasks = await Task.findAll({
      where: {
        employeeId: employee.employeeId,
        status: { [Op.notIn]: ['cancelled'] },
        acceptance: { [Op.ne]: 'rejected' }
      },
      include: [
        { model: Admin, as: 'creator', attributes: ['fullName'] },
        { model: Employee, as: 'employeeCreator', attributes: ['name'] }
      ],
      order: [['dueDate', 'ASC']]
    });

    const { taskDays } = require('../utils/taskFlow');
    const taskEvents = tasks.map(task => {
      const checks = task.dayChecks || {};
      return {
        id: task.taskId,
        title: task.title,
        date: task.dueDate,
        endDate: task.dueDateEnd || task.dueDate,
        startTime: task.dueTime,
        endTime: task.dueTimeEnd,
        type: 'task',
        priority: task.priority,
        status: task.status,
        section: task.section,
        description: task.description,
        creatorName: task.creator?.fullName || (task.createdByEmployeeId !== employee.employeeId ? task.employeeCreator?.name : null),
        createdById: task.createdById,
        createdByEmployeeId: task.createdByEmployeeId,
        selfCreated: task.createdByEmployeeId === employee.employeeId,
        acceptance: task.acceptance || 'accepted',
        employeeCanChangeStatus: task.employeeCanChangeStatus !== false,
        days: taskDays(task).map(d => ({ date: d, done: !!checks[d]?.done }))
      };
    });

    // 2. Get all approved appointments (same schedule as admin/manager)
    const registrations = await Registration.findAll({
      where: {
        status: 'approved',
        [Op.or]: [
          { appointmentDate: { [Op.not]: null } },
          { visitDate: { [Op.not]: null } },
          { startDate: { [Op.not]: null } }
        ]
      },
      include: [{
        model: User,
        as: 'user',
        attributes: ['firstName', 'lastName', 'name', 'phoneNumber', 'email', 'applicationType',
          'currentJob', 'entityName', 'visitingEntity', 'personInCharge']
      }],
      order: [['appointmentDate', 'ASC'], ['appointmentTime', 'ASC']]
    });

    const appointmentEvents = registrations.map(reg => {
      const date = reg.appointmentDate || reg.visitDate || reg.startDate;
      const time = reg.appointmentTime || reg.visitStartTime || reg.startTime;
      const endTime = reg.visitEndTime || reg.endTime;
      const userName = reg.user.firstName && reg.user.lastName
        ? `${reg.user.firstName} ${reg.user.lastName}`
        : reg.user.name;

      // Calculate duration
      let duration = reg.appointmentDuration;
      if (!duration && time && endTime) {
        const [sH, sM] = time.split(':').map(Number);
        const [eH, eM] = endTime.split(':').map(Number);
        const d = (eH * 60 + eM) - (sH * 60 + sM);
        if (d > 0) duration = d;
      }

      return {
        id: reg.registrationId,
        title: userName,
        date,
        endDate: date,
        startTime: time,
        endTime,
        duration,
        section: reg.fablabSection,
        services: reg.requiredServices,
        applicationType: reg.user.applicationType,
        phone: reg.user.phoneNumber,
        email: reg.user.email,
        // Shown in the appointment summary pop-up on the employee
        // dashboard's schedule tab.
        currentJob: reg.user.currentJob,
        entityName: reg.user.entityName,
        visitingEntity: reg.user.visitingEntity,
        personInCharge: reg.user.personInCharge,
        serviceDetails: reg.serviceDetails,
        otherServiceDetails: reg.otherServiceDetails,
        type: 'appointment'
      };
    });

    // 3. The employee's approved execution plan (sessions, all-day phases, extra work).
    let planEvents = [];
    try {
      planEvents = await require('../utils/planSchedule').planScheduleItems({ mode: 'daily', employeeId: employee.employeeId });
    } catch (e) { console.error('plan schedule items failed:', e.message); }

    // 4. FabLab visits the employee is responsible for (set by the admin on the visit slot).
    let visitEvents = [];
    try {
      visitEvents = await require('./fablabVisitController').responsibleVisitItems({ employeeId: employee.employeeId });
    } catch (e) { console.error('visit schedule items failed:', e.message); }

    res.json([...taskEvents, ...appointmentEvents, ...planEvents, ...visitEvents]);
  } catch (error) {
    console.error('Get my schedule error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// Generate credentials for employee (called by manager/admin)
exports.generateCredentials = async (req, res) => {
  try {
    const { employeeId } = req.params;

    const employee = await Employee.findByPk(employeeId);
    if (!employee) {
      return res.status(404).json({ message: 'Employee not found' });
    }

    const plainPassword = generatePassword();
    employee.password = plainPassword;
    employee.mustChangePassword = true;
    await employee.save();

    res.json({
      message: 'Credentials generated successfully',
      credentials: {
        email: employee.email,
        password: plainPassword,
        name: employee.name
      }
    });
  } catch (error) {
    console.error('Generate credentials error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// ─────────────── Registrations (section-scoped) ───────────────
//
// Employees see registration requests only for the FabLab sections
// they're assigned to. Same underlying rows the admin panel shows —
// employee actions update the same status so the admin view stays
// authoritative but reflects whoever acted first. Emails to the
// beneficiary reuse the admin's sendStatusUpdateEmail template.

// Resolve the section list for an employee — new `sections[]` array
// wins, but fall back to the legacy `section` string.
const _employeeSections = (emp) => {
  if (Array.isArray(emp?.sections) && emp.sections.length > 0) return emp.sections;
  return emp?.section ? [emp.section] : [];
};

// GET /employee/my-registrations?status=pending|approved|rejected|on-hold|all
exports.getMyRegistrations = async (req, res) => {
  try {
    const employee = req.employee;
    // Employee sections can include roles that aren't registration
    // sections (e.g. "مديرة البرامج والمشاريع"); Postgres rejects the whole
    // query on an unknown ENUM value, so keep only real ones.
    const valid = Registration.rawAttributes.fablabSection.values || [];
    const sections = _employeeSections(employee).filter(s => valid.includes(s));
    if (sections.length === 0) {
      return res.json([]);
    }

    const where = { fablabSection: { [Op.in]: sections } };
    const statusFilter = String(req.query.status || 'all').toLowerCase();
    if (['pending', 'approved', 'rejected', 'on-hold'].includes(statusFilter)) {
      where.status = statusFilter;
    }

    const rows = await Registration.findAll({
      where,
      // profilePicture is a base64 blob and the Registrations tab only
      // shows name / email / phone — up to 500 rows made this heavy.
      include: [{ model: User, as: 'user', attributes: { exclude: ['profilePicture'] } }],
      order: [['createdAt', 'DESC']],
      limit: 500
    });

    // A pending one shows when the platform accepts it on its own
    // (utils/autoAccept.js — the 3-day review window).
    const { windowOf, regStart } = require('../utils/autoAccept');
    res.json(rows.map(r => {
      const j = r.toJSON();
      if (r.status === 'pending') {
        const w = windowOf(r.createdAt, regStart(r));
        j.autoAcceptAt = w.start && w.start <= new Date() ? null : w.deadline;
      }
      return j;
    }));
  } catch (error) {
    console.error('getMyRegistrations:', error);
    res.status(500).json({ message: 'Server error', detail: error.message });
  }
};

// PATCH /employee/my-registrations/:id/status
//   body: { status, rejectionReason, approvalReason, adminMessage, sendMessageInEmail }
exports.updateMyRegistrationStatus = async (req, res) => {
  try {
    const employee = req.employee;
    const sections = _employeeSections(employee);
    const { id } = req.params;
    const { status, rejectionReason, approvalReason, adminMessage, sendMessageInEmail } = req.body;

    if (!['approved', 'rejected', 'on-hold', 'pending'].includes(status)) {
      return res.status(400).json({ message: 'Invalid status' });
    }

    // Accepting needs its reason (it is printed on the registration form).
    const approvalText = String(approvalReason || '').trim().slice(0, 2000);
    if (status === 'approved' && !approvalText) {
      return res.status(400).json({ message: 'Approval reason is required', messageAr: 'اكتب سبب القبول — يظهر في نموذج الطلب المطبوع' });
    }

    const registration = await Registration.findByPk(id, {
      include: [{ model: User, as: 'user' }]
    });
    if (!registration) {
      return res.status(404).json({ message: 'Registration not found' });
    }
    // Section gate — employee can only touch registrations from their
    // own sections. Admin still bypasses via /admin/registrations/*.
    if (!sections.includes(registration.fablabSection)) {
      return res.status(403).json({
        message: 'This registration is not in one of your sections',
        messageAr: 'هذا الطلب لا يتبع أقسامك'
      });
    }

    const previousStatus = registration.status;
    registration.status = status;
    registration.rejectionReason = rejectionReason || null;
    registration.approvalReason = status === 'approved' ? approvalText : null;
    registration.adminNotes = adminMessage || null;
    if (status === 'approved') {
      registration.approvedBy = employee.name || 'Employee';
      registration.approvedAt = new Date();
    }
    if (status !== previousStatus) {
      registration.decidedBy = ['approved', 'rejected'].includes(status) ? (employee.name || 'Employee') : null;
      registration.decidedAt = ['approved', 'rejected'].includes(status) ? new Date() : null;
    }
    await registration.save();
    // An online consultation's meeting follows the decision (cancelled / invited).
    require('../utils/registrationMeeting').syncStatus(registration)
      .catch(err => console.error('registration meeting sync:', err.message));

    // Fire the same email the admin flow sends — beneficiary sees no
    // difference whether admin or the section employee acted.
    const { sendStatusUpdateEmail, describeEmailError } = require('../utils/emailService');
    let emailSent = false;
    let emailError = null;
    try {
      if (!registration.user?.email) {
        emailError = 'no-email';
      } else {
        const userName = registration.user.firstName && registration.user.lastName
          ? `${registration.user.firstName} ${registration.user.lastName}`
          : registration.user.name || 'User';
        const appointmentDate = registration.appointmentDate || registration.visitDate || registration.startDate;
        const appointmentTime = registration.appointmentTime || registration.visitStartTime || registration.startTime;
        await sendStatusUpdateEmail(
          registration.user.email,
          userName,
          registration.registrationId,
          status,
          {
            rejectionReason: rejectionReason || null,
            adminMessage: adminMessage || null,
            sendMessage: sendMessageInEmail || false,
            appointmentDate,
            appointmentTime,
            appointmentDuration: registration.appointmentDuration,
            fablabSection: registration.fablabSection,
            isStatusChange: previousStatus !== status,
            previousStatus,
            requiredServices: registration.requiredServices,
            otherServiceDetails: registration.otherServiceDetails
          }
        );
        emailSent = true;
      }
    } catch (emailErr) {
      emailError = describeEmailError(emailErr);
    }

    res.json({
      message: 'Registration status updated',
      messageAr: 'تم تحديث حالة الطلب',
      registration,
      emailSent,
      emailError
    });
  } catch (error) {
    console.error('updateMyRegistrationStatus:', error);
    res.status(500).json({ message: 'Server error', detail: error.message });
  }
};

// GET /employee/tab-counts — the numbers beside the dashboard's tabs:
// what is still open (not finally closed) in each.
exports.getMyTabCounts = async (req, res) => {
  try {
    const { Op } = require('sequelize');
    const m = require('../models');
    const me = req.employee.employeeId;
    const sections = _employeeSections(req.employee);
    const safe = (p) => p.catch(() => 0);
    const notApproved = (Model) => (Model ? safe(Model.count({ where: { employeeId: me, status: { [Op.ne]: 'approved' } } })) : Promise.resolve(0));
    const now = Date.now();
    const [tasks, registrations, overtime, meetings, plans, products, workshopReq, financeReq, meetingReq, mediaReq] = await Promise.all([
      safe(m.Task.count({ where: { employeeId: me, status: { [Op.in]: ['pending', 'in_progress', 'overdue', 'pending_review'] }, acceptance: { [Op.ne]: 'rejected' } } })),
      sections.length ? safe(m.Registration.count({ where: { fablabSection: { [Op.in]: sections }, status: { [Op.in]: ['pending', 'on-hold'] } } })) : 0,
      safe(m.OvertimeRequest.count({ where: { createdByEmployeeId: me, approvalStatus: { [Op.in]: ['draft', 'pending'] } } })),
      safe(m.OnlineMeeting.findAll({
        where: { [Op.or]: [{ hostEmployeeId: me }, { createdByType: 'employee', createdById: me }], status: { [Op.ne]: 'cancelled' }, endedAt: null, startsAt: { [Op.gt]: new Date(now - 24 * 3600e3) } },
        attributes: ['startsAt', 'durationMin']
      }).then(rows => rows.filter(x => new Date(x.startsAt).getTime() + (x.durationMin || 60) * 60e3 > now).length)),
      notApproved(m.ExecutionPlan), notApproved(m.ProductRequest),
      notApproved(m.WorkshopRequest), notApproved(m.FinancialRequest), notApproved(m.MeetingRequest), notApproved(m.MediaRequest)
    ]);
    res.json({ tasks, registrations, overtime, meetings, plans, products, requests: workshopReq + financeReq + meetingReq + mediaReq });
  } catch (error) {
    console.error('getMyTabCounts:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// ─────────────── Overtime — employee-owned rows ───────────────
//
// Employees create their own overtime requests from the dashboard.
// The row lives in the same `overtime_requests` table admin uses;
// createdByEmployeeId scopes what "my overtime" returns. Once sent
// for approval, it flows through the manager's Approvals hub
// identically to admin-created rows.

const { OvertimeRequest } = require('../models');

const _scrubOvertimeInput = (body, employee) => {
  const days = Array.isArray(body?.days) ? body.days : [];
  return {
    employeeName: (body?.employeeName || employee?.name || '').trim(),
    nationalId:   body?.nationalId   ? String(body.nationalId).trim()   : null,
    phone:        body?.phone        ? String(body.phone).trim()        : null,
    email:        body?.email        ? String(body.email).trim()        : (employee?.email || null),
    position:     body?.position     ? String(body.position).trim()     : (employee?.section || null),
    periodStart:  body?.periodStart  || null,
    periodEnd:    body?.periodEnd    || null,
    approvedBy:   body?.approvedBy   ? String(body.approvedBy).trim()   : null,
    note:         body?.note         ? String(body.note).trim()         : null,
    sanadDetails: body?.sanadDetails ? String(body.sanadDetails).trim() : null,
    days
  };
};

// GET /employee/my-overtime
// Returns not only the requests the employee submitted themselves
// (createdByEmployeeId match) but also any legacy rows an admin
// created on their behalf — matched by email or by name so history
// doesn't disappear once employees start owning the flow themselves.
exports.getMyOvertime = async (req, res) => {
  try {
    const employee = req.employee;
    const orClauses = [{ createdByEmployeeId: employee.employeeId }];
    if (employee.email) orClauses.push({ email: employee.email });
    if (employee.name)  orClauses.push({ employeeName: employee.name });
    const rows = await OvertimeRequest.findAll({
      where: { [Op.or]: orClauses },
      order: [['createdAt', 'DESC']]
    });
    res.json(rows);
  } catch (error) {
    console.error('getMyOvertime:', error);
    res.status(500).json({ message: 'Server error', detail: error.message });
  }
};

// Helper: find the FabLab-staff row that matches this employee, so
// the QR-scan attendance / auto-overtime records can be surfaced.
//
// Match progressively looser: exact email → normalized email
// (trim+lower, both sides) → normalized name (whitespace collapsed).
// A stray leading space or capitalization used to leave employees
// unlinked with no explanation.
async function _findLinkedStaff(employee) {
  const { FablabStaff } = require('../models');
  const { sequelize } = require('../config/database');
  if (!employee) return null;

  const norm = (v) => String(v || '').trim().replace(/\s+/g, ' ');
  const email = norm(employee.email).toLowerCase();
  const name  = norm(employee.name);

  let row = null;
  if (email) {
    // Exact match first (fast index hit).
    row = await FablabStaff.findOne({ where: { email: employee.email } });
    if (!row) {
      // Case + whitespace insensitive.
      row = await FablabStaff.findOne({
        where: sequelize.where(
          sequelize.fn('LOWER', sequelize.fn('TRIM', sequelize.col('email'))),
          email
        )
      });
    }
  }
  if (!row && name) {
    row = await FablabStaff.findOne({ where: { name: employee.name } });
    if (!row) {
      row = await FablabStaff.findOne({
        where: sequelize.where(
          sequelize.fn(
            'REGEXP_REPLACE',
            sequelize.fn('TRIM', sequelize.col('name')),
            '\\s+', ' ', 'g'
          ),
          name
        )
      });
    }
  }
  return row;
}

// GET /employee/my-staff-overtime — auto-computed overtime rows the
// employee can import into their overtime request form. Mirrors the
// admin path /fablab-staff/:id/overtime but scoped to the caller.
exports.getMyStaffOvertime = async (req, res) => {
  try {
    const employee = req.employee;
    const staff = await _findLinkedStaff(employee);
    if (!staff) {
      return res.json({
        linked: false,
        rows: [],
        totals: { count: 0, overtimeMin: 0 },
        message: 'No linked FabLab staff record found',
        messageAr: 'لا يوجد ربط بين حسابك وسجل حضور فاب لاب'
      });
    }
    // Delegate to the FablabStaff controller's shape helper by
    // hitting its logic — we replicate rather than import to avoid
    // Express req/res coupling.
    const { FablabStaffAttendance } = require('../models');
    const fablabStaffCtrl = require('./fablabStaffController');
    const OFFICIAL_HOURS = fablabStaffCtrl.OFFICIAL_HOURS || null;
    const shape = fablabStaffCtrl._shapeOvertimeRow;
    const records = await FablabStaffAttendance.findAll({
      where: { staffId: staff.staffId },
      order: [['date', 'DESC'], ['checkInAt', 'DESC']]
    });
    let rows;
    if (typeof shape === 'function') {
      rows = records
        .map(r => shape({ ...r.toJSON(), staff }))
        .filter(r => r && r.overtimeMinutes > 0);
    } else {
      // Fallback shape (matches the admin endpoint's contract) if
      // the helper isn't exported yet.
      rows = records
        .filter(r => r.checkInAt && r.checkOutAt)
        .map(r => {
          const inMs  = new Date(r.checkInAt).getTime();
          const outMs = new Date(r.checkOutAt).getTime();
          const diffMin = Math.max(0, Math.round((outMs - inMs) / 60000));
          // Everyone accrues overtime beyond 8h (480m); tune here if needed.
          const overtimeMinutes = Math.max(0, diffMin - 480);
          return {
            attendanceId: r.attendanceId,
            date: r.date,
            checkInAt: r.checkInAt,
            checkOutAt: r.checkOutAt,
            overtimeMinutes,
            reason: r.reason || null
          };
        })
        .filter(r => r.overtimeMinutes > 0);
    }
    const totals = rows.reduce((acc, r) => {
      acc.count += 1;
      acc.overtimeMin += r.overtimeMinutes;
      return acc;
    }, { count: 0, overtimeMin: 0 });
    res.json({ linked: true, staff, rows, totals, officialHours: OFFICIAL_HOURS });
  } catch (error) {
    console.error('getMyStaffOvertime:', error);
    res.status(500).json({ message: 'Server error', detail: error.message });
  }
};

// GET /employee/staff-link-diagnose — tell the caller EXACTLY what
// we're matching on and what's close in the DB. Used to debug why
// an employee looks unlinked when they shouldn't be.
exports.diagnoseStaffLink = async (req, res) => {
  try {
    const employee = req.employee;
    const { FablabStaff } = require('../models');
    const norm = (v) => String(v || '').trim().replace(/\s+/g, ' ');
    const email = norm(employee.email).toLowerCase();
    const name  = norm(employee.name);
    const linked = await _findLinkedStaff(employee);

    // Also grab up to 5 name-similar candidates so we can eyeball
    // near-misses (leading space, punctuation, honorifics, etc.).
    let candidates = [];
    if (name) {
      const firstToken = name.split(' ')[0];
      const rows = await FablabStaff.findAll({
        where: { name: { [Op.iLike]: `%${firstToken}%` } },
        attributes: ['staffId', 'name', 'email', 'phone'],
        limit: 5
      });
      candidates = rows.map(r => r.toJSON());
    }

    res.json({
      employee: {
        employeeId: employee.employeeId,
        name: employee.name,
        email: employee.email,
        normalized: { email, name }
      },
      linked: linked ? {
        staffId: linked.staffId,
        name: linked.name,
        email: linked.email,
        phone: linked.phone
      } : null,
      candidates
    });
  } catch (error) {
    console.error('diagnoseStaffLink:', error);
    res.status(500).json({ message: 'Server error', detail: error.message });
  }
};

// GET /employee/my-attendance — the employee's own QR-scan
// attendance history. Same shape the admin sees under
// /fablab-staff/:id/attendance.
exports.getMyAttendance = async (req, res) => {
  try {
    const employee = req.employee;
    const staff = await _findLinkedStaff(employee);
    if (!staff) {
      return res.json({
        linked: false,
        records: [],
        message: 'No linked FabLab staff record found',
        messageAr: 'لا يوجد ربط بين حسابك وسجل حضور فاب لاب'
      });
    }
    const { FablabStaffAttendance } = require('../models');
    const records = await FablabStaffAttendance.findAll({
      where: { staffId: staff.staffId },
      order: [['date', 'DESC'], ['checkInAt', 'DESC']],
      limit: 400
    });
    res.json({ linked: true, staff, records });
  } catch (error) {
    console.error('getMyAttendance:', error);
    res.status(500).json({ message: 'Server error', detail: error.message });
  }
};

// POST /employee/my-overtime
exports.createMyOvertime = async (req, res) => {
  try {
    const employee = req.employee;
    const overtimeCtrl = require('./overtimeController');
    const clean = _scrubOvertimeInput(req.body, employee);
    if (!clean.employeeName) {
      return res.status(400).json({ message: 'Employee name required', messageAr: 'اسم الموظف مطلوب' });
    }
    const totalHours = Number(req.body?.totalHours) > 0
      ? Number(req.body.totalHours)
      : overtimeCtrl._sumDayHours(clean.days);

    const row = await OvertimeRequest.create({
      ...clean,
      totalHours,
      approvalStatus: 'draft',
      createdByEmployeeId: employee.employeeId
    });
    res.status(201).json(row);
  } catch (error) {
    console.error('createMyOvertime:', error);
    res.status(500).json({ message: 'Server error', detail: error.message });
  }
};

// PUT /employee/my-overtime/:id
exports.updateMyOvertime = async (req, res) => {
  try {
    const employee = req.employee;
    const overtimeCtrl = require('./overtimeController');
    const row = await OvertimeRequest.findByPk(req.params.id);
    if (!row) return res.status(404).json({ message: 'Not found' });
    if (row.createdByEmployeeId !== employee.employeeId) {
      return res.status(403).json({ message: 'Not your request' });
    }
    // Same rule as admin path: block edits while out for approval.
    if (row.approvalStatus === 'pending') {
      return res.status(409).json({
        message: 'Out for approval — cannot edit',
        messageAr: 'الطلب قيد الاعتماد — لا يمكن التعديل الآن'
      });
    }
    // Once approved, employees can't reopen (audit trail). Rejected
    // rows are editable so they can fix and re-submit.
    if (row.approvalStatus === 'approved') {
      return res.status(409).json({
        message: 'Already approved — cannot edit',
        messageAr: 'الطلب معتمد — لا يمكن التعديل'
      });
    }

    const clean = _scrubOvertimeInput(req.body, employee);
    const totalHours = Number(req.body?.totalHours) > 0
      ? Number(req.body.totalHours)
      : overtimeCtrl._sumDayHours(clean.days);
    await row.update({ ...clean, totalHours });
    res.json(row);
  } catch (error) {
    console.error('updateMyOvertime:', error);
    res.status(500).json({ message: 'Server error', detail: error.message });
  }
};

// DELETE /employee/my-overtime/:id
exports.deleteMyOvertime = async (req, res) => {
  try {
    const employee = req.employee;
    const row = await OvertimeRequest.findByPk(req.params.id);
    if (!row) return res.status(404).json({ message: 'Not found' });
    if (row.createdByEmployeeId !== employee.employeeId) {
      return res.status(403).json({ message: 'Not your request' });
    }
    // Only draft or rejected requests can be deleted by the employee.
    if (!['draft', 'rejected'].includes(row.approvalStatus)) {
      return res.status(409).json({
        message: 'Cannot delete a pending or approved request',
        messageAr: 'لا يمكن حذف طلب قيد الاعتماد أو معتمد'
      });
    }
    await row.destroy();
    res.json({ message: 'Deleted' });
  } catch (error) {
    console.error('deleteMyOvertime:', error);
    res.status(500).json({ message: 'Server error', detail: error.message });
  }
};

// POST /employee/my-overtime/:id/send-for-approval
// body: { managerEmail }
exports.sendMyOvertimeForApproval = async (req, res) => {
  try {
    const employee = req.employee;
    const overtimeCtrl = require('./overtimeController');
    const row = await OvertimeRequest.findByPk(req.params.id);
    if (!row) return res.status(404).json({ message: 'Not found' });
    if (row.createdByEmployeeId !== employee.employeeId) {
      return res.status(403).json({ message: 'Not your request' });
    }
    if (row.approvalStatus === 'approved') {
      return res.status(409).json({ message: 'Already approved', messageAr: 'الطلب معتمد مسبقاً' });
    }

    const managerEmail = String(req.body?.managerEmail || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(managerEmail)) {
      return res.status(400).json({ message: 'Valid manager email required', messageAr: 'بريد المدير مطلوب' });
    }

    const { row: updated, emailFailed } = await overtimeCtrl._dispatchOvertimeForApproval({
      row,
      managerEmail,
      sentById: null // employee-side; no admin id
    });

    if (emailFailed) {
      return res.json({
        message: 'Marked pending — email delivery failed, try resending',
        messageAr: 'تم إرسال الطلب — فشل تسليم البريد، حاول إعادة الإرسال',
        row: updated,
        emailFailed: true
      });
    }
    res.json({ message: 'Sent for approval', messageAr: 'تم إرسال الطلب للاعتماد', row: updated });
  } catch (error) {
    console.error('sendMyOvertimeForApproval:', error);
    res.status(500).json({ message: 'Server error', detail: error.message });
  }
};

module.exports = exports;
