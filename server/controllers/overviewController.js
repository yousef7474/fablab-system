// Manager overview — one read-only page that shows everything going on
// in the system: who is inside right now and where, registrations per
// module and per FabLab section (day / week / month / year), what every
// employee is doing right now and the rest of their day, workspaces,
// workshops, upcoming visits, things waiting for approval and the year
// calendar.
//
// The page is opened through a secret link (/public/overview/<token>),
// so no login is needed. The token lives in Settings and the admin can
// replace it from the dashboard, which kills the old link. Nothing here
// writes anything, and no phone numbers, national IDs or emails are
// sent to the page.

const crypto = require('crypto');
const { Op } = require('sequelize');
const {
  sequelize, Settings,
  Employee, Task, EmployeeActivity, Registration, User,
  FablabStaff, FablabStaffAttendance,
  Volunteer, VolunteerAttendance,
  TrainerAssistant, TrainerAssistantAttendance,
  Intern, InternAttendance,
  MawhbaStudent, MawhbaAttendance,
  SummerStudent, SummerStudentAttendance, SummerProgram,
  BeneficiaryAttendance,
  WorkspaceRequest, WorkspaceAttendance,
  Workshop, WorkshopStudent,
  FablabVisit, CalendarEvent, PlatformYear
} = require('../models');
const { UNITS } = require('../utils/workspaceBooking');
const { activeYearSafe } = require('../utils/platformYear');
const calendarEventController = require('./calendarEventController');

const TOKEN_KEY = 'manager_overview_share_token';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SECTION_AR = {
  'Electronics and Programming': 'الإلكترونيات والبرمجة',
  'CNC Laser': 'الليزر CNC',
  'CNC Wood': 'الخشب CNC',
  'CNC Metal': 'المعادن CNC',
  '3D': 'الطباعة ثلاثية الأبعاد',
  'Robotic and AI': 'الروبوتات والذكاء الاصطناعي',
  "Kid's Club": 'نادي الأطفال',
  'Vinyl Cutting': 'قطع الفينيل',
  'UV Printing and Sticker Making': 'طباعة UV والملصقات'
};
const SECTIONS = Object.keys(SECTION_AR);

const APPLICANT_AR = {
  Beneficiary: 'مستفيد', Visitor: 'زائر', Volunteer: 'متطوع',
  Talented: 'موهوب', Entity: 'جهة', 'FABLAB Visit': 'زيارة فاب لاب'
};

// Every module people register through. `pending` is the SQL condition
// for "waiting for someone to act on it", when the module has one.
const MODULES = [
  { key: 'registrations', table: 'registrations', ar: 'تسجيل المستفيدين', en: 'Beneficiary registrations', pending: `"status" = 'pending'` },
  { key: 'workshops', table: 'workshop_students', ar: 'تسجيل الورش', en: 'Workshop sign-ups', pending: `"paymentStatus" = 'pending'` },
  { key: 'workspace', table: 'workspace_requests', ar: 'طلبات مساحات العمل', en: 'Workspace requests', pending: `"status" = 'pending'` },
  { key: 'volunteers', table: 'volunteers', ar: 'المتطوعون', en: 'Volunteers' },
  { key: 'internship', table: 'internship_applications', ar: 'طلبات التدريب', en: 'Internship applications', pending: `"status" IN ('new','reviewing')` },
  { key: 'talent', table: 'talent_applications', ar: 'طلبات الموهوبين', en: 'Talent applications', pending: `"status" IN ('new','reviewing')` },
  { key: 'mawhba', table: 'mawhba_students', ar: 'طلاب موهبة', en: 'Mawhiba students' },
  { key: 'summer', table: 'summer_students', ar: 'طلاب الفاب لاب الصيفي', en: 'Summer FabLab students' },
  { key: 'education', table: 'educations', ar: 'حجوزات التعليم', en: 'Education bookings', pending: `"status" = 'pending'` },
  { key: 'educationStudents', table: 'education_students', ar: 'طلاب التعليم', en: 'Education students' },
  { key: 'visits', table: 'fablab_visits', ar: 'زيارات فاب لاب', en: 'FabLab visits', pending: `"approvalStatus" = 'pending'` },
  { key: 'elite', table: 'elite_users', ar: 'النخبة', en: 'Elite members' },
  { key: 'borrowing', table: 'borrowings', ar: 'الاستعارة', en: 'Borrowing', pending: `"status" = 'pending'` },
  { key: 'print3d', table: 'print3d_requests', ar: 'طلبات الطباعة ثلاثية الأبعاد', en: '3D print requests', pending: `"status" = 'submitted'` },
  { key: 'store', table: 'store_orders', ar: 'طلبات المتجر', en: 'Store orders', pending: `"status" = 'pending'` },
  { key: 'projectSupport', table: 'project_support_requests', ar: 'طلبات دعم المشاريع', en: 'Project support requests' }
];

// ---- time (Riyadh is UTC+3 all year) ------------------------------

const riyadh = () => new Date(Date.now() + 3 * 3600e3);
const isoOf = (d) => d.toISOString().slice(0, 10);
const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return isoOf(d);
};
const startOf = (iso) => new Date(`${iso}T00:00:00+03:00`);
const hm = (t) => (t ? String(t).slice(0, 5) : null);
const dateStr = (v) => {
  if (!v) return null;
  if (typeof v === 'string') return v.slice(0, 10);
  if (v instanceof Date && !isNaN(v)) return isoOf(new Date(v.getTime() + 3 * 3600e3));
  return null;
};

// `activeYear` — the platform's open year (PlatformYear): the year figures
// cover [Jan 1, next Jan 1) of it, even when the calendar has moved on and
// the year was not archived yet (or the next year was started in December).
const clock = (activeYear) => {
  const r = riyadh();
  const today = isoOf(r);
  const dow = r.getUTCDay(); // Sunday = 0, the Saudi week starts on Sunday
  const calendarYear = Number(today.slice(0, 4));
  const year = Number(activeYear) || calendarYear;
  return {
    today,
    now: r.toISOString().slice(11, 16),
    weekStart: addDays(today, -dow),
    monthStart: `${today.slice(0, 7)}-01`,
    yearStart: `${year}-01-01`,
    yearEnd: `${year + 1}-01-01`,
    year,
    calendarYear
  };
};

const fullName = (u) => {
  if (!u) return '';
  const n = `${u.firstName || ''} ${u.lastName || ''}`.trim();
  return n || u.name || u.entityName || u.visitingEntity || '';
};

// A failing block (missing table on an older database, bad row) must
// not take the whole page down — it just comes back empty.
const safe = async (label, fn, fallback) => {
  try { return await fn(); } catch (e) {
    console.warn(`overview: ${label} skipped:`, e.message);
    return fallback;
  }
};

// ---- token ---------------------------------------------------------

const _checkToken = async (token) => {
  if (!token || !UUID_RE.test(token)) return false;
  const row = await Settings.findOne({ where: { key: TOKEN_KEY } });
  return !!row && row.value === token;
};

// GET /api/admin/overview-share — the current link token (made on first use)
exports.getShareToken = async (req, res) => {
  try {
    let row = await Settings.findOne({ where: { key: TOKEN_KEY } });
    if (!row) row = await Settings.create({ key: TOKEN_KEY, value: crypto.randomUUID() });
    res.json({ token: row.value });
  } catch (err) {
    console.error('overview getShareToken:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// POST /api/admin/overview-share/rotate — new link; the old one stops working
exports.rotateShareToken = async (req, res) => {
  try {
    const token = crypto.randomUUID();
    const [row, created] = await Settings.findOrCreate({ where: { key: TOKEN_KEY }, defaults: { value: token } });
    if (!created) await row.update({ value: token });
    res.json({ token });
  } catch (err) {
    console.error('overview rotateShareToken:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// Route guard for the public endpoints.
exports.requireToken = async (req, res, next) => {
  try {
    if (await _checkToken(req.params.token)) return next();
    return res.status(404).json({ message: 'Not found' });
  } catch (err) {
    console.error('overview token check:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// ---- registrations -------------------------------------------------

const _periodSql = `
  COUNT(*) FILTER (WHERE "createdAt" >= :day)   AS day,
  COUNT(*) FILTER (WHERE "createdAt" >= :week)  AS week,
  COUNT(*) FILTER (WHERE "createdAt" >= :month) AS month,
  COUNT(*) FILTER (WHERE "createdAt" >= :year AND "createdAt" < :yearEnd) AS year,
  COUNT(*) AS total`;

const _num = (row, k) => Number(row?.[k] || 0);
const _periods = (row) => ({
  day: _num(row, 'day'), week: _num(row, 'week'), month: _num(row, 'month'),
  year: _num(row, 'year'), total: _num(row, 'total')
});

const _registrations = async (c) => {
  const repl = {
    day: startOf(c.today), week: startOf(c.weekStart),
    month: startOf(c.monthStart), year: startOf(c.yearStart), yearEnd: startOf(c.yearEnd)
  };
  // Daily counts from whichever is earlier: Jan 1 or 30 days ago, so
  // the page can draw both the 30-day and the by-month chart.
  const seriesFrom = c.yearStart < addDays(c.today, -29) ? c.yearStart : addDays(c.today, -29);

  const modules = await Promise.all(MODULES.map(m => safe(`module ${m.key}`, async () => {
    const [[row]] = await sequelize.query(
      `SELECT ${_periodSql}${m.pending ? `, COUNT(*) FILTER (WHERE ${m.pending}) AS pending` : ''} FROM "${m.table}"`,
      { replacements: repl }
    );
    const [daily] = await sequelize.query(
      `SELECT to_char(("createdAt" AT TIME ZONE 'Asia/Riyadh')::date, 'YYYY-MM-DD') AS d, COUNT(*) AS n
         FROM "${m.table}" WHERE "createdAt" >= :from GROUP BY 1`,
      { replacements: { from: startOf(seriesFrom) } }
    );
    return {
      key: m.key, ar: m.ar, en: m.en,
      ...(_periods(row)),
      pending: m.pending ? _num(row, 'pending') : null,
      daily: Object.fromEntries(daily.map(r => [r.d, Number(r.n)]))
    };
  }, null)));

  const sections = await safe('sections', async () => {
    const [rows] = await sequelize.query(
      `SELECT "fablabSection" AS s, ${_periodSql},
              COUNT(*) FILTER (WHERE "status" = 'pending') AS pending
         FROM "registrations" GROUP BY 1`,
      { replacements: repl }
    );
    const by = Object.fromEntries(rows.map(r => [r.s, r]));
    return SECTIONS.map(s => ({ key: s, ar: SECTION_AR[s], ..._periods(by[s]), pending: _num(by[s], 'pending') }));
  }, []);

  const applicantTypes = await safe('applicant types', async () => {
    const [rows] = await sequelize.query(
      `SELECT u."applicationType" AS t,
              COUNT(*) FILTER (WHERE r."createdAt" >= :day)   AS day,
              COUNT(*) FILTER (WHERE r."createdAt" >= :week)  AS week,
              COUNT(*) FILTER (WHERE r."createdAt" >= :month) AS month,
              COUNT(*) FILTER (WHERE r."createdAt" >= :year AND r."createdAt" < :yearEnd) AS year,
              COUNT(*) AS total
         FROM "registrations" r JOIN "users" u ON u."userId" = r."userId"
        GROUP BY 1`,
      { replacements: repl }
    );
    return rows.filter(r => r.t).map(r => ({ key: r.t, ar: APPLICANT_AR[r.t] || r.t, ..._periods(r) }))
      .sort((a, b) => b.total - a.total);
  }, []);

  return { seriesFrom, modules: modules.filter(Boolean), sections, applicantTypes };
};

// ---- who is inside right now --------------------------------------

const PEOPLE_TYPES = [
  { key: 'beneficiary', ar: 'مستفيدون', en: 'Beneficiaries' },
  { key: 'workshop', ar: 'طلاب الورش', en: 'Workshop students' },
  { key: 'workspace', ar: 'مساحات العمل', en: 'Workspace members' },
  { key: 'volunteer', ar: 'متطوعون', en: 'Volunteers' },
  { key: 'intern', ar: 'متدربون', en: 'Interns' },
  { key: 'staff', ar: 'فريق العمل', en: 'Staff' },
  { key: 'trainer', ar: 'مدربون معاونون', en: 'Trainer assistants' },
  { key: 'mawhba', ar: 'موهبة', en: 'Mawhiba' },
  { key: 'summer', ar: 'الفاب لاب الصيفي', en: 'Summer FabLab' }
];

const _visit = (type, name, where, inAt, outAt) => ({
  type, name: name || '—', where: where || '—',
  checkInAt: inAt || null, checkOutAt: outAt || null
});

const _todayVisits = async (c, activeWorkshops) => {
  const where = { date: c.today };
  const order = [['checkInAt', 'ASC']];
  const lists = await Promise.all([
    safe('beneficiaries now', async () => (await BeneficiaryAttendance.findAll({
      where, order, include: [{ model: User, as: 'user', required: false, attributes: ['firstName', 'lastName', 'name', 'entityName'] }]
    })).map(r => _visit('beneficiary', fullName(r.user) || r.userId,
      r.section ? `${SECTION_AR[r.section] || r.section}${r.appointmentTime ? ` · ${hm(r.appointmentTime)}` : ''}` : 'بدون موعد',
      r.checkInAt, r.checkOutAt)), []),
    safe('volunteers now', async () => (await VolunteerAttendance.findAll({
      where, order, include: [{ model: Volunteer, as: 'volunteer', required: false, attributes: ['name'] }]
    })).map(r => _visit('volunteer', r.volunteer?.name, 'التطوع', r.checkInAt, r.checkOutAt)), []),
    safe('staff now', async () => (await FablabStaffAttendance.findAll({
      where, order, include: [{ model: FablabStaff, as: 'staff', required: false, attributes: ['name', 'position'] }]
    })).map(r => _visit('staff', r.staff?.name, r.staff?.position || 'فريق العمل', r.checkInAt, r.checkOutAt)), []),
    safe('trainers now', async () => (await TrainerAssistantAttendance.findAll({
      where, order, include: [{ model: TrainerAssistant, as: 'trainer', required: false, attributes: ['name'] }]
    })).map(r => _visit('trainer', r.trainer?.name, 'التدريب', r.checkInAt, r.checkOutAt)), []),
    safe('interns now', async () => (await InternAttendance.findAll({
      where, order, include: [{ model: Intern, as: 'intern', required: false, attributes: ['name'] }]
    })).map(r => _visit('intern', r.intern?.name, 'التدريب الجامعي', r.checkInAt, r.checkOutAt)), []),
    safe('mawhba now', async () => (await MawhbaAttendance.findAll({
      where, order, include: [{ model: MawhbaStudent, as: 'student', required: false, attributes: ['nameAr', 'courseName'] }]
    })).map(r => _visit('mawhba', r.student?.nameAr, r.student?.courseName || 'موهبة', r.checkInAt, r.checkOutAt)), []),
    safe('summer now', async () => (await SummerStudentAttendance.findAll({
      where, order,
      include: [{
        model: SummerStudent, as: 'student', required: false, attributes: ['name'],
        include: [{ model: SummerProgram, as: 'program', required: false, attributes: ['name'] }]
      }]
    })).map(r => _visit('summer', r.student?.name, r.student?.program?.name || 'الفاب لاب الصيفي', r.checkInAt, r.checkOutAt)), []),
    safe('workspace now', async () => {
      const rows = await WorkspaceAttendance.findAll({ where, order });
      const reqs = await WorkspaceRequest.findAll({
        where: { requestId: { [Op.in]: [...new Set(rows.map(r => r.requestId))] } },
        attributes: ['requestId', 'unitCode', 'projectName']
      });
      const byId = Object.fromEntries(reqs.map(r => [r.requestId, r]));
      return rows.map(r => {
        const q = byId[r.requestId];
        const v = _visit('workspace', r.memberName, q ? `${q.unitCode} · ${q.projectName}` : 'مساحة عمل', r.checkInAt, r.checkOutAt);
        v.unitCode = q?.unitCode || null;
        return v;
      });
    }, []),
    safe('workshop now', async () => {
      if (!activeWorkshops.length) return [];
      const students = await WorkshopStudent.findAll({
        where: { workshopId: { [Op.in]: activeWorkshops.map(w => w.workshopId) } },
        attributes: ['studentId', 'workshopId', 'firstName', 'lastName', 'attendanceScans']
      });
      const title = Object.fromEntries(activeWorkshops.map(w => [w.workshopId, w.title]));
      const out = [];
      for (const s of students) {
        for (const scan of Array.isArray(s.attendanceScans) ? s.attendanceScans : []) {
          if (dateStr(scan?.date) !== c.today) continue;
          const v = _visit('workshop', `${s.firstName || ''} ${s.lastName || ''}`.trim(), title[s.workshopId],
            scan.checkInAt || scan.scannedAt, scan.checkOutAt);
          v.workshopId = s.workshopId;
          out.push(v);
        }
      }
      return out;
    }, [])
  ]);
  return lists.flat();
};

const _summarizeVisits = (visits) => {
  const inside = visits.filter(v => v.checkInAt && !v.checkOutAt);
  const byType = PEOPLE_TYPES.map(t => ({
    ...t,
    inside: inside.filter(v => v.type === t.key).length,
    today: visits.filter(v => v.type === t.key).length
  }));
  // "Where are they" — inside now, grouped by place.
  const places = {};
  for (const v of inside) {
    const key = v.type === 'beneficiary' ? v.where.split(' · ')[0] : v.where;
    const p = places[key] || (places[key] = { where: key, total: 0, types: {} });
    p.total += 1;
    p.types[v.type] = (p.types[v.type] || 0) + 1;
  }
  return {
    insideTotal: inside.length,
    todayTotal: visits.length,
    byType,
    places: Object.values(places).sort((a, b) => b.total - a.total),
    people: inside.sort((a, b) => String(b.checkInAt).localeCompare(String(a.checkInAt)))
  };
};

// ---- employees -----------------------------------------------------

const _norm = (v) => String(v || '').trim().replace(/\s+/g, ' ').toLowerCase();
const _covers = (item, now) => item.start && item.end && item.start <= now && now < item.end;

const _employees = async (c, todayAppointments, workshopsToday) => {
  const employees = await Employee.findAll({
    where: { isActive: true },
    attributes: ['employeeId', 'name', 'email', 'section', 'sections'],
    order: [['name', 'ASC']]
  });
  if (!employees.length) return [];
  const ids = employees.map(e => e.employeeId);

  const [tasks, activity, staff, staffAtt, planToday] = await Promise.all([
    safe('tasks', () => Task.findAll({
      where: {
        employeeId: { [Op.in]: ids },
        status: { [Op.ne]: 'cancelled' },
        acceptance: { [Op.ne]: 'rejected' },
        [Op.or]: [
          { status: { [Op.in]: ['pending', 'in_progress', 'pending_review', 'uncompleted', 'overdue'] } },
          { updatedAt: { [Op.gte]: startOf(c.weekStart) } },
          { dueDate: { [Op.gte]: c.weekStart } }
        ]
      },
      attributes: ['taskId', 'employeeId', 'title', 'dueDate', 'dueDateEnd', 'dueTime', 'dueTimeEnd', 'priority', 'status', 'section', 'updatedAt', 'acceptance', 'dayChecks']
    }), []),
    safe('activity', () => EmployeeActivity.findAll({ where: { date: c.today, employeeId: { [Op.in]: ids } } }), []),
    safe('staff', () => FablabStaff.findAll({ attributes: ['staffId', 'name', 'email'] }), []),
    safe('staff attendance', () => FablabStaffAttendance.findAll({ where: { date: c.today }, order: [['checkInAt', 'ASC']] }), []),
    safe('plan sessions', () => require('../utils/planSchedule').planScheduleItems({ mode: 'daily', from: c.today, to: c.today }), [])
  ]);

  const staffByEmail = {}, staffByName = {};
  for (const s of staff) {
    if (s.email) staffByEmail[_norm(s.email)] = s;
    if (s.name) staffByName[_norm(s.name)] = s;
  }
  const attByStaff = {};
  for (const a of staffAtt) (attByStaff[a.staffId] || (attByStaff[a.staffId] = [])).push(a);
  const actByEmp = Object.fromEntries(activity.map(a => [a.employeeId, a]));
  const onlineSince = Date.now() - 3 * 60 * 1000;

  return employees.map(e => {
    const sections = (Array.isArray(e.sections) && e.sections.length ? e.sections : [e.section]).filter(Boolean);
    const mine = tasks.filter(t => t.employeeId === e.employeeId);
    const open = mine.filter(t => ['pending', 'in_progress', 'pending_review', 'uncompleted', 'overdue'].includes(t.status));
    const overdue = open.filter(t => t.status === 'overdue' || (dateStr(t.dueDateEnd) || dateStr(t.dueDate) || '9999') < c.today);

    const items = [];
    for (const t of mine) {
      const from = dateStr(t.dueDate);
      const to = dateStr(t.dueDateEnd) || from;
      if (!from || from > c.today || to < c.today) continue;
      items.push({
        kind: 'task', title: t.title, start: hm(t.dueTime), end: hm(t.dueTimeEnd),
        status: t.status, priority: t.priority, where: t.section ? (SECTION_AR[t.section] || t.section) : null,
        awaiting: t.acceptance === 'awaiting', doneToday: !!(t.dayChecks && t.dayChecks[c.today]?.done)
      });
    }
    // The approved execution plan's work for today.
    for (const p of planToday) {
      if (p.employeeId !== e.employeeId || p.date > c.today || (p.endDate || p.date) < c.today) continue;
      items.push({
        kind: 'plan', planKind: p.planKind, title: p.title, start: hm(p.startTime), end: hm(p.endTime),
        where: p.place || (p.section ? (SECTION_AR[p.section] || p.section) : null), displaced: p.displaced,
        displacedBy: p.displacedBy?.title || null
      });
    }
    for (const w of workshopsToday) {
      if (w.assignedEmployeeId !== e.employeeId) continue;
      items.push({ kind: 'workshop', title: w.title, start: hm(w.startTime), end: hm(w.endTime), where: w.room || null });
    }
    for (const a of todayAppointments) {
      if (!sections.includes(a.section)) continue;
      items.push({ kind: 'appointment', title: a.title, start: a.start, end: a.end, where: SECTION_AR[a.section] || a.section, applicantType: a.applicantType });
    }
    items.sort((a, b) => (a.start || '99').localeCompare(b.start || '99'));

    const now = items.filter(i => !i.displaced && _covers(i, c.now));
    const next = items.find(i => !i.displaced && i.start && i.start > c.now) || null;

    const st = staffByEmail[_norm(e.email)] || staffByName[_norm(e.name)];
    const att = st ? (attByStaff[st.staffId] || []) : [];
    const lastAtt = att[att.length - 1];
    const act = actByEmp[e.employeeId];

    return {
      id: e.employeeId,
      name: e.name,
      sections: sections.map(s => SECTION_AR[s] || s),
      presence: !st ? 'unlinked' : !lastAtt ? 'absent' : lastAtt.checkOutAt ? 'left' : 'in',
      checkInAt: att[0]?.checkInAt || null,
      checkOutAt: lastAtt?.checkOutAt || null,
      online: !!(act?.lastHeartbeat && new Date(act.lastHeartbeat).getTime() >= onlineSince),
      minutesActiveToday: act?.totalMinutes || 0,
      now, next, today: items,
      tasks: {
        open: open.length,
        inProgress: open.filter(t => t.status === 'in_progress').length,
        overdue: overdue.length,
        awaiting: open.filter(t => t.acceptance === 'awaiting').length,
        doneThisWeek: mine.filter(t => t.status === 'completed' && new Date(t.updatedAt) >= startOf(c.weekStart)).length
      }
    };
  });
};

// ---- appointments today -------------------------------------------

const _todayAppointments = async (c) => {
  const regs = await Registration.findAll({
    where: {
      status: 'approved',
      [Op.or]: [
        { appointmentDate: c.today },
        { visitDate: c.today },
        { startDate: { [Op.lte]: c.today }, endDate: { [Op.gte]: c.today } },
        { startDate: c.today, endDate: null }
      ]
    },
    attributes: ['registrationId', 'fablabSection', 'appointmentTime', 'appointmentDuration', 'visitStartTime', 'visitEndTime', 'startTime', 'endTime', 'requiredServices'],
    include: [{ model: User, as: 'user', attributes: ['firstName', 'lastName', 'name', 'entityName', 'visitingEntity', 'applicationType'] }]
  });
  return regs.map(r => {
    const start = hm(r.appointmentTime || r.visitStartTime || r.startTime);
    let end = hm(r.visitEndTime || r.endTime);
    if (!end && start && r.appointmentDuration) {
      const [h, m] = start.split(':').map(Number);
      const t = h * 60 + m + Number(r.appointmentDuration);
      end = `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
    }
    return {
      id: r.registrationId,
      title: fullName(r.user),
      section: r.fablabSection,
      sectionAr: SECTION_AR[r.fablabSection] || r.fablabSection,
      start, end,
      applicantType: r.user?.applicationType || null,
      applicantAr: APPLICANT_AR[r.user?.applicationType] || r.user?.applicationType || null,
      services: Array.isArray(r.requiredServices) ? r.requiredServices : []
    };
  }).sort((a, b) => (a.start || '99').localeCompare(b.start || '99'));
};

// ---- workspaces ----------------------------------------------------

const _workspaces = async (c, visits) => {
  const all = await WorkspaceRequest.findAll({
    where: {
      [Op.or]: [
        { status: 'pending' },
        { status: 'approved', endDate: { [Op.gte]: c.today } }
      ]
    },
    attributes: ['requestId', 'requestNumber', 'fullName', 'applicantType', 'organization', 'projectName', 'peopleCount', 'members', 'unitCode', 'startDate', 'endDate', 'startTime', 'endTime', 'status'],
    order: [['startDate', 'ASC']]
  });
  const approved = all.filter(r => r.status === 'approved');
  const active = approved.filter(r => dateStr(r.startDate) <= c.today);
  const inside = visits.filter(v => v.type === 'workspace' && v.checkInAt && !v.checkOutAt);
  const today = visits.filter(v => v.type === 'workspace');

  const shape = (r) => ({
    requestNumber: r.requestNumber,
    leader: r.fullName,
    organization: r.organization || null,
    applicantType: r.applicantType,
    projectName: r.projectName,
    people: Math.max(r.peopleCount || 1, Array.isArray(r.members) ? r.members.length : 0),
    startDate: dateStr(r.startDate), endDate: dateStr(r.endDate),
    startTime: r.startTime, endTime: r.endTime
  });

  return {
    units: UNITS.map(u => {
      const b = active.find(r => r.unitCode === u.code);
      const nextB = approved.find(r => r.unitCode === u.code && dateStr(r.startDate) > c.today);
      return {
        code: u.code, label: u.label, labelEn: u.labelEn,
        booking: b ? shape(b) : null,
        nextBooking: nextB ? shape(nextB) : null,
        insideNow: inside.filter(v => v.unitCode === u.code).length,
        cameToday: new Set(today.filter(v => v.unitCode === u.code).map(v => v.name)).size
      };
    }),
    activeBookings: active.length,
    upcomingBookings: approved.length - active.length,
    pending: all.filter(r => r.status === 'pending').length,
    insideNow: inside.length
  };
};

// ---- workshops -----------------------------------------------------

const WORKSHOP_ATTRS = ['workshopId', 'title', 'presenter', 'assignedEmployeeId', 'startDate', 'endDate', 'startTime', 'endTime', 'status', 'maxParticipants', 'price', 'room', 'color', 'isEducation'];

const _workshops = async (c, visits) => {
  const list = await Workshop.findAll({
    where: {
      status: { [Op.ne]: 'cancelled' },
      [Op.or]: [{ endDate: { [Op.gte]: addDays(c.today, -14) } }, { endDate: null, startDate: { [Op.gte]: addDays(c.today, -14) } }]
    },
    attributes: WORKSHOP_ATTRS,
    include: [{ model: Employee, as: 'assignedEmployee', attributes: ['name'], required: false }],
    order: [['startDate', 'ASC'], ['startTime', 'ASC']]
  });

  const counts = await safe('workshop counts', async () => {
    const [rows] = await sequelize.query(
      `SELECT "workshopId" AS id,
              COUNT(*) FILTER (WHERE "paymentStatus" <> 'rejected' OR "paymentStatus" IS NULL) AS registered,
              COUNT(*) FILTER (WHERE "paymentStatus" = 'pending') AS pending
         FROM "workshop_students" WHERE "workshopId" IN (:ids) GROUP BY 1`,
      { replacements: { ids: list.length ? list.map(w => w.workshopId) : ['00000000-0000-0000-0000-000000000000'] } }
    );
    return Object.fromEntries(rows.map(r => [r.id, r]));
  }, {});

  const yearStats = await safe('workshop year', async () => {
    const [[row]] = await sequelize.query(
      `SELECT COUNT(*) FILTER (WHERE "status" <> 'cancelled') AS workshops,
              COUNT(*) FILTER (WHERE "status" = 'completed') AS completed
         FROM "workshops" WHERE "startDate" >= :y AND "startDate" < :e`,
      { replacements: { y: c.yearStart, e: c.yearEnd } }
    );
    const [[st]] = await sequelize.query(
      `SELECT COUNT(*) AS students FROM "workshop_students" s JOIN "workshops" w ON w."workshopId" = s."workshopId"
        WHERE w."startDate" >= :y AND w."startDate" < :e AND (s."paymentStatus" <> 'rejected' OR s."paymentStatus" IS NULL)`,
      { replacements: { y: c.yearStart, e: c.yearEnd } }
    );
    return { workshops: Number(row.workshops), completed: Number(row.completed), students: Number(st.students) };
  }, { workshops: 0, completed: 0, students: 0 });

  const items = list.map(w => {
    const from = dateStr(w.startDate);
    const to = dateStr(w.endDate) || from;
    const phase = from > c.today ? 'upcoming' : to < c.today ? 'finished' : 'running';
    const wv = visits.filter(v => v.type === 'workshop' && v.workshopId === w.workshopId);
    return {
      id: w.workshopId, title: w.title, presenter: w.presenter || null,
      employee: w.assignedEmployee?.name || null,
      startDate: from, endDate: to, startTime: hm(w.startTime), endTime: hm(w.endTime),
      status: w.status, phase, room: w.room || null, color: w.color || null,
      isEducation: !!w.isEducation,
      max: w.maxParticipants || null,
      registered: _num(counts[w.workshopId], 'registered'),
      pendingPayment: _num(counts[w.workshopId], 'pending'),
      attendedToday: new Set(wv.map(v => v.name)).size,
      insideNow: wv.filter(v => !v.checkOutAt).length
    };
  });

  return {
    running: items.filter(w => w.phase === 'running'),
    upcoming: items.filter(w => w.phase === 'upcoming'),
    finished: items.filter(w => w.phase === 'finished').reverse(),
    year: yearStats
  };
};

// ---- visits --------------------------------------------------------

const _visits = async (c) => {
  const rows = await FablabVisit.findAll({
    where: {
      visitDate: { [Op.between]: [c.today, addDays(c.today, 30)] },
      approvalStatus: { [Op.notIn]: ['rejected'] }
    },
    attributes: ['visitId', 'visitNumber', 'entityName', 'visitorsCount', 'visitDate', 'visitStartTime', 'visitEndTime', 'approvalStatus', 'purpose'],
    order: [['visitDate', 'ASC'], ['visitStartTime', 'ASC']],
    limit: 30
  });
  return rows.map(v => ({
    id: v.visitId, number: v.visitNumber, entity: v.entityName, visitors: v.visitorsCount || null,
    date: dateStr(v.visitDate), start: hm(v.visitStartTime), end: hm(v.visitEndTime),
    status: v.approvalStatus, purpose: v.purpose || null
  }));
};

// ---- calendar events this week --------------------------------------

const _weekEvents = async (c) => {
  const rows = await CalendarEvent.findAll({
    where: {
      startDate: { [Op.lte]: addDays(c.today, 13) },
      [Op.or]: [{ endDate: { [Op.gte]: c.today } }, { endDate: null, startDate: { [Op.gte]: c.today } }]
    },
    attributes: ['eventId', 'title', 'startDate', 'endDate', 'category', 'customCategory', 'color', 'isImportant', 'assignedTo'],
    order: [['startDate', 'ASC']]
  });
  return rows.map(e => ({
    id: e.eventId, title: e.title, startDate: dateStr(e.startDate), endDate: dateStr(e.endDate),
    category: e.category, customCategory: e.customCategory, color: e.color, important: e.isImportant, assignedTo: e.assignedTo
  }));
};

// ---- main endpoint -------------------------------------------------

// GET /api/public/overview/:token
exports.getOverview = async (req, res) => {
  try {
    const c = clock(await activeYearSafe());
    const [workshopsToday, todayAppointments, registrations, visitsUpcoming, events] = await Promise.all([
      safe('workshops today', () => Workshop.findAll({
        where: {
          status: { [Op.ne]: 'cancelled' },
          startDate: { [Op.lte]: c.today },
          [Op.or]: [{ endDate: { [Op.gte]: c.today } }, { endDate: null, startDate: c.today }]
        },
        attributes: WORKSHOP_ATTRS
      }), []),
      safe('appointments today', () => _todayAppointments(c), []),
      safe('registrations', () => _registrations(c), { modules: [], sections: [], applicantTypes: [] }),
      safe('visits', () => _visits(c), []),
      safe('events', () => _weekEvents(c), [])
    ]);

    const visits = await _todayVisits(c, workshopsToday);
    const [employees, workspaces, workshops, hours] = await Promise.all([
      safe('employees', () => _employees(c, todayAppointments, workshopsToday), []),
      safe('workspaces', () => _workspaces(c, visits), null),
      safe('workshops', () => _workshops(c, visits), null),
      safe('hours', async () => {
        const rows = await Settings.findAll({ where: { key: { [Op.in]: ['working_hours_start', 'working_hours_end', 'working_days'] } } });
        const m = Object.fromEntries(rows.map(r => [r.key, r.value]));
        return { start: m.working_hours_start || '11:00', end: m.working_hours_end || '19:00', days: m.working_days || [0, 1, 2, 3, 4] };
      }, { start: '11:00', end: '19:00', days: [0, 1, 2, 3, 4] })
    ]);

    const pending = registrations.modules
      .filter(m => m.pending)
      .map(m => ({ key: m.key, ar: m.ar, en: m.en, count: m.pending }))
      .sort((a, b) => b.count - a.count);

    res.set('Cache-Control', 'no-store');
    res.json({
      generatedAt: new Date().toISOString(),
      clock: c,
      hours,
      live: _summarizeVisits(visits),
      appointmentsToday: todayAppointments,
      registrations,
      pending,
      employees,
      workspaces,
      workshops,
      visits: visitsUpcoming,
      events,
      // The archive: every platform year (the snapshot is fetched on demand).
      years: await safe('years', async () => (await PlatformYear.findAll({ attributes: ['year', 'status', 'archivedAt', 'finalizedAt'], order: [['year', 'DESC']] })).map(y => y.toJSON()), [])
    });
  } catch (err) {
    console.error('overview getOverview:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// ---- year calendar feeds (read-only) -------------------------------

exports.calendarEvents = (req, res) => calendarEventController.list(req, res);
exports.calendarHolidays = (req, res) => calendarEventController.saudiHolidays(req, res);

// Appointments + employee tasks for the calendar overlay, without the
// phone numbers / emails the admin version carries.
exports.calendarSchedule = async (req, res) => {
  try {
    const year = Number(req.query.year) || clock().year;
    const from = `${year}-01-01`, to = `${year}-12-31`;
    const regs = await Registration.findAll({
      where: {
        status: 'approved',
        [Op.or]: [
          { appointmentDate: { [Op.between]: [from, to] } },
          { visitDate: { [Op.between]: [from, to] } },
          { startDate: { [Op.between]: [from, to] } }
        ]
      },
      attributes: ['registrationId', 'fablabSection', 'appointmentDate', 'visitDate', 'startDate', 'appointmentTime', 'visitStartTime', 'startTime', 'visitEndTime', 'endTime'],
      include: [{ model: User, as: 'user', attributes: ['firstName', 'lastName', 'name', 'entityName', 'visitingEntity'] }]
    });
    const tasks = await Task.findAll({
      where: {
        status: { [Op.ne]: 'cancelled' },
        acceptance: { [Op.ne]: 'rejected' },
        [Op.or]: [{ dueDate: { [Op.between]: [from, to] } }, { dueDateEnd: { [Op.between]: [from, to] } }]
      },
      attributes: ['taskId', 'groupId', 'title', 'dueDate', 'dueDateEnd', 'dueTime', 'dueTimeEnd', 'section', 'priority', 'status', 'acceptance'],
      include: [{ model: Employee, as: 'assignee', attributes: ['name'] }]
    });
    // A task shared by several employees is one entry listing all of them
    // with their own status.
    const merged = [];
    const byGroup = {};
    for (const t of tasks) {
      const who = { name: t.assignee?.name || null, status: t.status, acceptance: t.acceptance || 'accepted' };
      if (t.groupId && byGroup[t.groupId]) { byGroup[t.groupId].people.push(who); continue; }
      const x = { t, people: [who] };
      if (t.groupId) byGroup[t.groupId] = x;
      merged.push(x);
    }
    let plan = [];
    try {
      plan = await require('../utils/planSchedule').planScheduleItems({ mode: 'calendar', from, to });
    } catch (e) { console.error('overview plan items:', e.message); }
    res.set('Cache-Control', 'no-store');
    res.json([
      ...plan.map(p => ({ ...p, section: SECTION_AR[p.section] || p.section })),
      ...regs.map(r => ({
        id: r.registrationId, type: 'appointment', title: fullName(r.user),
        date: r.appointmentDate || r.visitDate || r.startDate,
        startTime: r.appointmentTime || r.visitStartTime || r.startTime,
        endTime: r.visitEndTime || r.endTime,
        section: SECTION_AR[r.fablabSection] || r.fablabSection
      })),
      ...merged.map(({ t, people }) => ({
        id: t.taskId, type: 'task', title: t.title, date: t.dueDate, dueDateEnd: t.dueDateEnd,
        startTime: t.dueTime, endTime: t.dueTimeEnd, section: SECTION_AR[t.section] || t.section,
        priority: t.priority, status: t.status, acceptance: t.acceptance || 'accepted',
        assignee: people.map(p => p.name).filter(Boolean).join('، ') || null,
        assignees: people
      }))
    ]);
  } catch (err) {
    console.error('overview calendarSchedule:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// For the year archive (platformYearController): the same module catalogue.
exports.MODULES = MODULES;
exports.SECTION_AR = SECTION_AR;
exports.APPLICANT_AR = APPLICANT_AR;
