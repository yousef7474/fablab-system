// سير الخطة التنفيذية والتقرير الشهري.
//
// The month board of an employee: the approved plan phases and sessions
// of the month (PlanSession), the disruptions laid on top of them
// (PlanDisruption — تعثر / ترحيل) and the tasks assigned to them in the
// month. The employee records disruptions, checks and auto-distributes
// plan sessions, and writes the monthly report (التقرير الشهري والمنجزات)
// from the same board: plan phases, disruptions and assigned tasks ticked
// done, plus extra work with who assigned it and a proof file. The project
// manager and the manager read every board and report.
const { Op } = require('sequelize');
const moment = require('moment');
const { sequelize } = require('../config/database');
const models = require('../models');
const sched = require('../utils/planSchedule');

const { PlanSession, PlanDisruption, MonthlyReport, MonthlyReportFile, Employee, Task, ExecutionPlan, ExecutionPlanVersion, Notification } = models;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_FILE = 25 * 1024 * 1024;
const EFFECTS = ['postponed', 'stalled', 'none'];

const bad = (res, status, message, messageAr, extra = {}) => res.status(status).json({ message, messageAr, ...extra });
const fail = (res, fn) => (err) => { console.error(`plan-progress ${fn}:`, err); res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' }); };
const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const today = () => moment().utcOffset(180).format('YYYY-MM-DD');

const monthOf = (q) => {
  const now = moment().utcOffset(180);
  const year = Number(q.year) || now.year();
  const month = Number(q.month) || now.month() + 1;
  if (year < 2020 || year > 2100 || month < 1 || month > 12) return null;
  const first = moment({ year, month: month - 1, day: 1 }).format('YYYY-MM-DD');
  const last = moment({ year, month: month - 1, day: 1 }).endOf('month').format('YYYY-MM-DD');
  return { year, month, first, last };
};

const notify = async (feeds, { type, title, body, employeeId, actorName, tone = 'info' }) => {
  if (!Notification) return;
  try {
    await Notification.bulkCreate(feeds.map(audience => ({
      audience, type, title: String(title).slice(0, 300), body: body || null, employeeId, actorName, tone
    })));
  } catch (e) { console.error('plan-progress notification failed:', e.message); }
};

const taskAssigner = (t) => t.creator?.fullName
  || (t.employeeCreator && t.createdByEmployeeId !== t.employeeId ? t.employeeCreator.name : null)
  || (t.assignerType === 'admin' ? 'المدير' : t.assignerType === 'pm' ? 'مسؤول إدارة المشاريع' : null);

// ─────────────── The month board ───────────────

const board = async (employeeId, m) => {
  const employee = await Employee.findByPk(employeeId, { attributes: ['employeeId', 'name', 'section', 'email'] });
  if (!employee) return null;
  const inMonth = { [Op.between]: [m.first, m.last] };
  const [phaseRows, sessionRows, disruptions, tasks] = await Promise.all([
    PlanSession.findAll({
      where: { employeeId, kind: 'phase', date: { [Op.lte]: m.last }, dateEnd: { [Op.gte]: m.first } },
      order: [['date', 'ASC']]
    }),
    PlanSession.findAll({ where: { employeeId, kind: { [Op.in]: ['session', 'extra'] }, date: inMonth }, order: [['date', 'ASC'], ['timeFrom', 'ASC']] }),
    PlanDisruption.findAll({
      where: {
        employeeId,
        startDate: { [Op.lte]: m.last },
        [Op.or]: [{ endDate: { [Op.gte]: m.first } }, { endDate: null, startDate: { [Op.gte]: m.first } }]
      },
      order: [['startDate', 'ASC']]
    }),
    Task.findAll({
      where: {
        employeeId,
        status: { [Op.ne]: 'cancelled' },
        acceptance: { [Op.ne]: 'rejected' },
        assignerType: { [Op.ne]: 'self' },
        dueDate: { [Op.lte]: m.last },
        [Op.or]: [{ dueDateEnd: { [Op.gte]: m.first } }, { dueDateEnd: null, dueDate: { [Op.gte]: m.first } }]
      },
      include: [
        { model: models.Admin, as: 'creator', attributes: ['fullName'], required: false },
        { model: Employee, as: 'employeeCreator', attributes: ['name'], required: false }
      ],
      order: [['dueDate', 'ASC']]
    })
  ]);
  // Names of the phases each added target pushed (also outside this month).
  const pairs = [];
  disruptions.forEach(d => (d.affected || []).forEach(a => a && a.planId && a.phaseId && pairs.push({ planId: a.planId, phaseId: String(a.phaseId) })));
  const named = pairs.length ? await PlanSession.findAll({
    where: { employeeId, kind: 'phase', [Op.or]: pairs }, attributes: ['planId', 'phaseId', 'targetName', 'phaseTask'], raw: true
  }) : [];
  const nameOf = (a) => named.find(p => p.planId === a.planId && String(p.phaseId) === String(a.phaseId));
  const planIds = [...new Set(phaseRows.map(r => r.planId).filter(Boolean))];
  const plans = planIds.length ? await ExecutionPlan.findAll({ where: { planId: planIds }, attributes: ['planId', 'planNumber', 'title', 'approvedAt'] }) : [];
  const documented = new Set(disruptions.map(d => d.taskId).filter(Boolean));
  const phases = phaseRows.map(r => ({
    key: `${r.planId}:${r.phaseId}`, planId: r.planId, planNumber: r.planNumber, targetId: r.targetId, phaseId: r.phaseId,
    targetName: r.targetName, phaseTask: r.phaseTask, criterion: r.criterion, place: r.place,
    start: r.date, end: r.dateEnd || r.date, hasSessions: r.hasSessions
  }));
  return {
    employee: { employeeId: employee.employeeId, name: employee.name, section: employee.section },
    month: m,
    today: today(),
    plans: plans.map(p => ({ planId: p.planId, number: p.planNumber, title: p.title, approvedAt: p.approvedAt })),
    phases,
    sessions: sessionRows.map(s => ({
      sessionId: s.sessionId, kind: s.kind, planId: s.planId, phaseId: s.phaseId, key: s.planId ? `${s.planId}:${s.phaseId}` : null,
      disruptionId: s.disruptionId, date: s.date, from: s.timeFrom, to: s.timeTo, displacedBy: s.displacedBy, title: s.phaseTask
    })),
    disruptions: disruptions.map(d => {
      const j = d.toJSON();
      j.affected = (j.affected || []).map(a => ({ ...a, targetName: nameOf(a)?.targetName || '', phaseTask: nameOf(a)?.phaseTask || '' }));
      return j;
    }),
    tasks: tasks.map(t => ({
      taskId: t.taskId, title: t.title, description: t.description, start: t.dueDate, end: t.dueDateEnd || t.dueDate,
      from: t.dueTime ? String(t.dueTime).slice(0, 5) : null, to: t.dueTimeEnd ? String(t.dueTimeEnd).slice(0, 5) : null,
      status: t.status, acceptance: t.acceptance, assignedBy: taskAssigner(t), documented: documented.has(t.taskId)
    }))
  };
};

const reportJson = async (employeeId, m) => {
  const r = await MonthlyReport.findOne({ where: { employeeId, year: m.year, month: m.month } });
  if (!r) return null;
  const files = await MonthlyReportFile.findAll({ where: { reportId: r.reportId }, attributes: ['fileId', 'name', 'mime', 'size', 'createdAt'] });
  return { ...r.toJSON(), files };
};

exports.myMonth = async (req, res) => {
  try {
    const m = monthOf(req.query);
    if (!m) return bad(res, 400, 'Invalid month', 'شهر غير صحيح');
    const [b, report] = await Promise.all([board(req.employee.employeeId, m), reportJson(req.employee.employeeId, m)]);
    res.json({ ...b, report });
  } catch (err) { fail(res, 'myMonth')(err); }
};

// PM / manager: any employee's board and report.
exports.reviewMonth = async (req, res) => {
  try {
    const m = monthOf(req.query);
    if (!m) return bad(res, 400, 'Invalid month', 'شهر غير صحيح');
    if (!UUID.test(String(req.query.employeeId || ''))) return bad(res, 400, 'Choose an employee', 'اختر الموظف');
    const b = await board(req.query.employeeId, m);
    if (!b) return bad(res, 404, 'Employee not found', 'الموظف غير موجود');
    res.json({ ...b, report: await reportJson(req.query.employeeId, m) });
  } catch (err) { fail(res, 'reviewMonth')(err); }
};

// PM / manager: the employees with plans or reports in the month.
exports.reviewEmployees = async (req, res) => {
  try {
    const m = monthOf(req.query);
    if (!m) return bad(res, 400, 'Invalid month', 'شهر غير صحيح');
    const [phaseRows, reports, disruptions, employees] = await Promise.all([
      PlanSession.findAll({
        where: { kind: 'phase', date: { [Op.lte]: m.last }, dateEnd: { [Op.gte]: m.first } },
        attributes: ['employeeId', 'planId'], raw: true
      }),
      MonthlyReport.findAll({ where: { year: m.year, month: m.month }, attributes: ['employeeId', 'status', 'submittedAt', 'items'] }),
      PlanDisruption.findAll({
        where: { startDate: { [Op.between]: [m.first, m.last] } }, attributes: ['employeeId'], raw: true
      }),
      Employee.findAll({ where: { isActive: true }, attributes: ['employeeId', 'name', 'section'], order: [['name', 'ASC']] }).catch(() =>
        Employee.findAll({ attributes: ['employeeId', 'name', 'section'], order: [['name', 'ASC']] }))
    ]);
    const count = (list, id) => list.filter(x => x.employeeId === id).length;
    res.json({
      month: m,
      employees: employees.map(e => {
        const rep = reports.find(r => r.employeeId === e.employeeId);
        const ph = phaseRows.filter(r => r.employeeId === e.employeeId);
        const done = rep ? Object.values(rep.items?.phases || {}).filter(x => x?.done).length : 0;
        return {
          employeeId: e.employeeId, name: e.name, section: e.section,
          plans: new Set(ph.map(r => r.planId)).size, phases: ph.length, phasesDone: done,
          disruptions: count(disruptions, e.employeeId),
          report: rep ? { status: rep.status, submittedAt: rep.submittedAt } : null
        };
      })
    });
  } catch (err) { fail(res, 'reviewEmployees')(err); }
};

// ─────────────── Plan sessions: check / distribute (plan editor) ───────────────

const ownPlanId = async (req) => {
  const id = String(req.body?.planId || '');
  if (!UUID.test(id)) return null;
  const p = await ExecutionPlan.findOne({ where: { planId: id, employeeId: req.employee.employeeId }, attributes: ['planId'] });
  return p ? p.planId : null;
};

exports.checkSessions = async (req, res) => {
  try {
    const sessions = Array.isArray(req.body?.sessions) ? req.body.sessions.slice(0, 400) : [];
    const conflicts = await sched.checkSessions({ employee: req.employee, sessions, excludePlanId: await ownPlanId(req) });
    res.json({ conflicts });
  } catch (err) { fail(res, 'checkSessions')(err); }
};

exports.suggestSessions = async (req, res) => {
  try {
    const b = req.body || {};
    const out = await sched.suggestSessions({
      employee: req.employee, start: b.start, end: b.end, minutes: Number(b.hours) * 60 || Number(b.minutes) || 120,
      sessionMinutes: b.sessionMinutes, windowFrom: b.windowFrom, windowTo: b.windowTo, weekdays: b.weekdays,
      taken: Array.isArray(b.taken) ? b.taken.slice(0, 400) : [], excludePlanId: await ownPlanId(req)
    });
    if (out.error) return bad(res, 400, 'Invalid range', out.error);
    res.json(out);
  } catch (err) { fail(res, 'suggestSessions')(err); }
};

// ─────────────── Disruptions (تعثر / ترحيل) ───────────────

const readDisruption = async (req) => {
  const b = req.body || {};
  const out = {
    title: str(b.title, 300),
    startDate: str(b.startDate, 10),
    endDate: str(b.endDate, 10) || null,
    timeFrom: str(b.timeFrom, 5) || null,
    timeTo: str(b.timeTo, 5) || null,
    assignedBy: str(b.assignedBy, 200),
    reason: str(b.reason, 4000),
    note: str(b.note, 4000),
    effect: EFFECTS.includes(b.effect) ? b.effect : 'postponed',
    postponedTo: str(b.postponedTo, 10) || null,
    taskId: UUID.test(String(b.taskId || '')) ? String(b.taskId) : null
  };
  const err = (ar) => ({ error: ar });
  if (!out.title) return err('اكتب اسم المستهدف أو العمل المُضاف');
  if (!sched.DATE_RE.test(out.startDate)) return err('حدد تاريخ البداية');
  if (out.endDate && (!sched.DATE_RE.test(out.endDate) || out.endDate < out.startDate)) return err('تاريخ النهاية يجب أن يكون بعد البداية');
  if (!!out.timeFrom !== !!out.timeTo) return err('حدد وقتي البداية والنهاية معًا أو اتركهما فارغين');
  if (out.timeFrom && (!sched.TIME_RE.test(out.timeFrom) || !sched.TIME_RE.test(out.timeTo) || out.timeFrom >= out.timeTo)) return err('الوقت غير صحيح');
  if (!out.assignedBy) return err('اذكر من كلّفك بهذا المستهدف أو العمل');
  if (!out.reason) return err('اذكر سبب التكليف');
  if (!out.note) return err('اكتب ملاحظتك على أثره على خطتك');
  if (out.postponedTo && !sched.DATE_RE.test(out.postponedTo)) return err('تاريخ الترحيل غير صحيح');
  if (out.taskId && !(await Task.count({ where: { taskId: out.taskId, employeeId: req.employee.employeeId } }))) out.taskId = null;
  // Affected phases: only the employee's approved phases.
  const want = (Array.isArray(b.affected) ? b.affected : []).slice(0, 60)
    .filter(a => a && UUID.test(String(a.planId || '')) && a.phaseId)
    .map(a => ({ planId: String(a.planId), phaseId: String(a.phaseId).slice(0, 60) }));
  const rows = want.length ? await PlanSession.findAll({
    where: { employeeId: req.employee.employeeId, kind: 'phase', [Op.or]: want.map(a => ({ planId: a.planId, phaseId: a.phaseId })) },
    attributes: ['planId', 'phaseId', 'targetId'], raw: true
  }) : [];
  out.affected = rows.map(r => ({ planId: r.planId, targetId: r.targetId, phaseId: r.phaseId }));
  if (out.effect !== 'none' && !out.affected.length) return err('اختر مرحلة واحدة على الأقل من خطتك تعثرت أو رُحّلت بسبب هذا المستهدف، أو اختر «لم تتأثر الخطة»');
  if (out.effect === 'none') out.affected = [];
  return { data: out };
};

exports.createDisruption = async (req, res) => {
  try {
    const { data, error } = await readDisruption(req);
    if (error) return bad(res, 400, 'Invalid', error);
    const d = await sequelize.transaction(async (transaction) => {
      const row = await PlanDisruption.create({ ...data, employeeId: req.employee.employeeId }, { transaction });
      await sched.applyDisruption(row, transaction);
      return row;
    });
    const effect = { postponed: 'ترحيل', stalled: 'تعثر', none: 'دون أثر على الخطة' }[d.effect];
    notify(['manager', 'pm'], {
      type: 'plan_disruption', tone: d.effect === 'none' ? 'info' : 'warn', employeeId: req.employee.employeeId, actorName: req.employee.name,
      title: `${req.employee.name}: مستهدف مُضاف فوق الخطة (${effect}) — ${d.title}`,
      body: `كلّفه: ${d.assignedBy}\nالسبب: ${d.reason}\nملاحظة الموظف: ${d.note}`
    });
    res.status(201).json(d);
  } catch (err) { fail(res, 'createDisruption')(err); }
};

exports.updateDisruption = async (req, res) => {
  try {
    const d = await PlanDisruption.findOne({ where: { disruptionId: req.params.id, employeeId: req.employee.employeeId } });
    if (!d) return bad(res, 404, 'Not found', 'السجل غير موجود');
    const { data, error } = await readDisruption(req);
    if (error) return bad(res, 400, 'Invalid', error);
    await sequelize.transaction(async (transaction) => {
      await d.update(data, { transaction });
      await sched.applyDisruption(d, transaction);
    });
    res.json(d);
  } catch (err) { fail(res, 'updateDisruption')(err); }
};

exports.deleteDisruption = async (req, res) => {
  try {
    const d = await PlanDisruption.findOne({ where: { disruptionId: req.params.id, employeeId: req.employee.employeeId } });
    if (!d) return bad(res, 404, 'Not found', 'السجل غير موجود');
    await sequelize.transaction(async (transaction) => {
      await sched.removeDisruption(d, transaction);
      await d.destroy({ transaction });
    });
    res.json({ ok: true });
  } catch (err) { fail(res, 'deleteDisruption')(err); }
};

// ─────────────── Monthly report ───────────────

const cleanItems = (raw, fileIds) => {
  const out = { phases: {}, disruptions: {}, tasks: {} };
  Object.keys(out).forEach(group => {
    const src = raw && typeof raw[group] === 'object' && raw[group] ? raw[group] : {};
    Object.entries(src).slice(0, 500).forEach(([k, v]) => {
      if (!v || typeof v !== 'object') return;
      out[group][String(k).slice(0, 130)] = {
        done: v.done === true,
        note: str(v.note, 2000),
        files: (Array.isArray(v.files) ? v.files : []).filter(f => fileIds.has(f?.fileId)).slice(0, 10)
          .map(f => ({ fileId: f.fileId, name: str(f.name, 250), size: Number(f.size) || 0, mime: str(f.mime, 120) }))
      };
    });
  });
  return out;
};
const cleanExtras = (raw, fileIds) => (Array.isArray(raw) ? raw : []).slice(0, 60).map(x => ({
  id: str(x?.id, 40) || `x${Math.random().toString(16).slice(2, 10)}`,
  title: str(x?.title, 300),
  desc: str(x?.desc, 4000),
  date: sched.DATE_RE.test(String(x?.date || '')) ? x.date : '',
  assignedBy: str(x?.assignedBy, 200),
  reason: str(x?.reason, 2000),
  files: (Array.isArray(x?.files) ? x.files : []).filter(f => fileIds.has(f?.fileId)).slice(0, 10)
    .map(f => ({ fileId: f.fileId, name: str(f.name, 250), size: Number(f.size) || 0, mime: str(f.mime, 120) }))
}));

const myReport = async (req, m, create = false) => {
  const where = { employeeId: req.employee.employeeId, year: m.year, month: m.month };
  const r = await MonthlyReport.findOne({ where });
  if (r || !create) return r;
  return MonthlyReport.create(where);
};

exports.saveReport = async (req, res) => {
  try {
    const m = monthOf(req.body || {});
    if (!m) return bad(res, 400, 'Invalid month', 'شهر غير صحيح');
    const r = await myReport(req, m, true);
    const files = new Set((await MonthlyReportFile.findAll({ where: { reportId: r.reportId }, attributes: ['fileId'], raw: true })).map(f => f.fileId));
    await r.update({
      items: cleanItems(req.body.items, files),
      extras: cleanExtras(req.body.extras, files),
      summary: str(req.body.summary, 6000) || null
    });
    res.json({ ...(await reportJson(req.employee.employeeId, m)) });
  } catch (err) { fail(res, 'saveReport')(err); }
};

exports.submitReport = async (req, res) => {
  try {
    const m = monthOf(req.body || {});
    if (!m) return bad(res, 400, 'Invalid month', 'شهر غير صحيح');
    const r = await myReport(req, m);
    if (!r) return bad(res, 400, 'Nothing to send', 'احفظ التقرير أولًا');
    const missing = (r.extras || []).filter(x => !x.title || !x.assignedBy || !(x.files || []).length);
    if (missing.length) {
      return bad(res, 400, 'Extra work needs a title, who assigned it and a proof file',
        `أكمل الأعمال الإضافية: لكل عمل عنوان، ومن كلّفك به، وملف يثبت تنفيذه (${missing.map(x => x.title || 'بلا عنوان').join('، ')})`);
    }
    const again = r.status === 'submitted';
    await r.update({ status: 'submitted', submittedAt: new Date() });
    const label = `${moment({ year: m.year, month: m.month - 1 }).locale('ar').format('MMMM')} ${m.year}`;
    notify(['manager', 'pm'], {
      type: 'report_submitted', tone: 'good', employeeId: req.employee.employeeId, actorName: req.employee.name,
      title: `${req.employee.name} ${again ? 'حدّث' : 'رفع'} التقرير الشهري — ${label}`
    });
    res.json({ ...(await reportJson(req.employee.employeeId, m)) });
  } catch (err) { fail(res, 'submitReport')(err); }
};

exports.uploadReportFile = async (req, res) => {
  try {
    const m = monthOf(req.query);
    if (!m) return bad(res, 400, 'Invalid month', 'شهر غير صحيح');
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || !buf.length) return bad(res, 400, 'Empty file', 'الملف فارغ');
    if (buf.length > MAX_FILE) return bad(res, 413, 'File too large', 'الملف أكبر من 25 MB');
    const r = await myReport(req, m, true);
    let name = 'file';
    try { name = decodeURIComponent(String(req.get('X-File-Name') || 'file')); } catch { /* keep default */ }
    const f = await MonthlyReportFile.create({
      reportId: r.reportId, name: name.slice(0, 250),
      mime: String(req.get('X-File-Type') || 'application/octet-stream').slice(0, 120), size: buf.length, content: buf
    });
    res.status(201).json({ fileId: f.fileId, name: f.name, size: f.size, mime: f.mime });
  } catch (err) { fail(res, 'uploadReportFile')(err); }
};

const sendFile = (res, f) => {
  res.set('Content-Type', f.mime || 'application/octet-stream');
  res.set('Content-Disposition', `inline; filename="file"; filename*=UTF-8''${encodeURIComponent(f.name)}`);
  res.send(Buffer.from(f.content));
};

exports.myReportFile = async (req, res) => {
  try {
    const f = await MonthlyReportFile.findByPk(req.params.fileId);
    const r = f && await MonthlyReport.findByPk(f.reportId, { attributes: ['employeeId'] });
    if (!f || r?.employeeId !== req.employee.employeeId) return bad(res, 404, 'File not found', 'الملف غير موجود');
    sendFile(res, f);
  } catch (err) { fail(res, 'myReportFile')(err); }
};

exports.deleteReportFile = async (req, res) => {
  try {
    const f = await MonthlyReportFile.findByPk(req.params.fileId, { attributes: ['fileId', 'reportId'] });
    const r = f && await MonthlyReport.findByPk(f.reportId, { attributes: ['employeeId'] });
    if (!f || r?.employeeId !== req.employee.employeeId) return bad(res, 404, 'File not found', 'الملف غير موجود');
    await MonthlyReportFile.destroy({ where: { fileId: f.fileId } });
    res.json({ ok: true });
  } catch (err) { fail(res, 'deleteReportFile')(err); }
};

exports.reviewReportFile = async (req, res) => {
  try {
    const f = await MonthlyReportFile.findByPk(req.params.fileId);
    if (!f) return bad(res, 404, 'File not found', 'الملف غير موجود');
    sendFile(res, f);
  } catch (err) { fail(res, 'reviewReportFile')(err); }
};

// ─────────────── Startup ───────────────

// Plans approved before plans went on the schedule: copy them in once.
exports.backfillPlanSessions = async () => {
  try {
    const plans = await ExecutionPlan.findAll({ where: { status: 'approved' }, attributes: ['planId', 'planNumber', 'employeeId', 'approvedVersion'] });
    let n = 0;
    for (const p of plans) {
      if (await PlanSession.count({ where: { planId: p.planId } })) continue;
      const v = await ExecutionPlanVersion.findOne({ where: { planId: p.planId, versionNumber: p.approvedVersion } });
      if (!v) continue;
      await sequelize.transaction(t => sched.syncPlan({ plan: p, data: v.data, transaction: t }));
      n++;
    }
    if (n) console.log(`🗓 Execution plans: put ${n} approved plan(s) on the schedule`);
    // Once: plans approved before the activity's own date and time (its
    // «المتطلبات الإعلامية» form) went on the schedule are copied in again.
    const FLAG = 'plan_activity_schedule_v1';
    if (!(await models.Settings.findByPk(FLAG))) {
      let k = 0;
      for (const p of plans) {
        const v = await ExecutionPlanVersion.findOne({ where: { planId: p.planId, versionNumber: p.approvedVersion } });
        if (!v || !(v.data?.targets || []).some(t => sched.activityOf(t))) continue;
        await sequelize.transaction(t => sched.syncPlan({ plan: p, data: v.data, transaction: t }));
        k++;
      }
      await models.Settings.upsert({ key: FLAG, value: { at: new Date().toISOString(), plans: k } });
      if (k) console.log(`🗓 Execution plans: put the activities of ${k} approved plan(s) on the schedule`);
    }
  } catch (e) {
    console.log('Plan schedule backfill skipped:', e.message);
  }
};
