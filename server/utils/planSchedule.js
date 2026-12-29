// Execution plans on the schedule.
//
// Each phase of a plan (الخطة الزمنية لمراحل تنفيذ المستهدف) has a date
// range and, optionally, dated work sessions `sessions: [{ id, date, from,
// to }]` the employee sets by hand or lets the system distribute into
// free time («توزيع تلقائي»). When the manager approves a plan its phases
// and sessions are copied into PlanSession rows (syncPlan): the sessions
// then block bookings in the employee's section (utils/conflictChecker.js)
// and show on the daily schedules, the year calendar and the overview page.
//
// The activity itself (a workshop, a program…) is dated in the target's
// «المتطلبات الإعلامية» form (dateFrom–dateTo, timeFrom–timeTo): it goes on
// the schedule too — a phase row «تنفيذ: <activity>» and a session on each
// of its days — so nothing is booked or assigned over it. Days a phase
// session of the same target already covers are not doubled.
//
// A disruption (PlanDisruption — تعثر / ترحيل) lies on top of the approved
// plan: the sessions of the phases it affects, within its dates, are
// marked `displacedBy` (still shown, crossed out, no longer blocking), and
// its own time — when it has one and no task of its own — is busy time
// ('extra' rows).
const { Op } = require('sequelize');
const moment = require('moment');

const lazy = () => require('../models');
const cc = () => require('./conflictChecker');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const has = (v) => v != null && String(v).trim() !== '';
const toMin = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
const fromMin = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const hhmm = (t) => (t ? String(t).slice(0, 5) : null);
const days = (a, b) => {
  const out = [];
  const end = moment(b || a, 'YYYY-MM-DD');
  for (let d = moment(a, 'YYYY-MM-DD'); !d.isAfter(end) && out.length < 400; d.add(1, 'day')) out.push(d.format('YYYY-MM-DD'));
  return out;
};
const overlap = (a1, a2, b1, b2) => a1 < b2 && b1 < a2;

// A phase's sessions, cleaned (valid date + from < to), sorted.
const cleanSessions = (list) => (Array.isArray(list) ? list : [])
  .filter(s => s && DATE_RE.test(s.date || '') && TIME_RE.test(s.from || '') && TIME_RE.test(s.to || '') && toMin(s.from) < toMin(s.to))
  .map(s => ({ id: String(s.id || ''), date: s.date, from: s.from, to: s.to }))
  .sort((x, y) => (x.date + x.from).localeCompare(y.date + y.from));

const NA = 'لا يتطلب';
// The dated activity of a target (its media form), or null.
const activityOf = (t) => {
  const m = t?.media;
  const f = m?.form;
  if (!f || m.status === NA) return null;
  const from = DATE_RE.test(f.dateFrom || '') ? f.dateFrom : null;
  if (!from) return null;
  const to = DATE_RE.test(f.dateTo || '') && f.dateTo >= from ? f.dateTo : from;
  const timed = TIME_RE.test(f.timeFrom || '') && TIME_RE.test(f.timeTo || '') && toMin(f.timeFrom) < toMin(f.timeTo);
  return {
    name: String(f.activity || t.name || '').trim().slice(0, 500) || 'النشاط',
    from, to: days(from, to).slice(0, 31).pop(),
    timeFrom: timed ? f.timeFrom : null, timeTo: timed ? f.timeTo : null
  };
};

// The plan data → phase rows and session rows (without ids / employee).
const rowsOf = (data) => {
  const rows = [];
  (Array.isArray(data?.targets) ? data.targets : []).forEach(t => {
    const act = activityOf(t);
    if (act) {
      const base = {
        targetId: String(t.id || ''), phaseId: `act-${String(t.id || '').slice(0, 50)}`,
        targetName: String(t.name || '').slice(0, 400) || null,
        phaseTask: `تنفيذ: ${act.name}`.slice(0, 600),
        criterion: 'تنفيذ النشاط في موعده المعتمد في الخطة',
        place: String(t.place || '').slice(0, 300) || null
      };
      // Days already covered by a phase session of this target at that time.
      const own = (Array.isArray(t?.phases) ? t.phases : []).flatMap(p => cleanSessions(p.sessions));
      const covered = (date) => act.timeFrom && own.some(s => s.date === date
        && overlap(toMin(s.from), toMin(s.to), toMin(act.timeFrom), toMin(act.timeTo)));
      const dates = act.timeFrom ? days(act.from, act.to).filter(d => !covered(d)) : [];
      if (!act.timeFrom || dates.length) {
        rows.push({ ...base, kind: 'phase', date: act.from, dateEnd: act.to, hasSessions: dates.length > 0 });
        dates.forEach(date => rows.push({ ...base, kind: 'session', date, dateEnd: null, timeFrom: act.timeFrom, timeTo: act.timeTo }));
      }
    }
    (Array.isArray(t?.phases) ? t.phases : []).forEach(p => {
      const sessions = cleanSessions(p.sessions);
      const start = DATE_RE.test(p.start || '') ? p.start : sessions[0]?.date;
      const end = DATE_RE.test(p.end || '') ? p.end : sessions[sessions.length - 1]?.date || start;
      if (!start) return;
      const base = {
        targetId: String(t.id || ''), phaseId: String(p.id || ''),
        targetName: String(t.name || '').slice(0, 400) || null,
        phaseTask: String(p.task || '').slice(0, 600) || null,
        criterion: p.criterion || null,
        place: String(t.place || '').slice(0, 300) || null
      };
      rows.push({ ...base, kind: 'phase', date: start, dateEnd: end < start ? start : end, hasSessions: sessions.length > 0 });
      sessions.forEach(s => rows.push({ ...base, kind: 'session', date: s.date, dateEnd: null, timeFrom: s.from, timeTo: s.to }));
    });
  });
  return rows;
};

// Mark the sessions a disruption pushes aside (and its own busy time).
const applyDisruption = async (d, transaction) => {
  const { PlanSession, Employee } = lazy();
  await PlanSession.update({ displacedBy: null }, { where: { displacedBy: d.disruptionId }, transaction });
  await PlanSession.destroy({ where: { disruptionId: d.disruptionId }, transaction });
  const start = d.startDate;
  const end = d.endDate || d.startDate;
  const affected = Array.isArray(d.affected) ? d.affected : [];
  if (affected.length && d.effect !== 'none') {
    const rows = await PlanSession.findAll({
      where: {
        employeeId: d.employeeId, kind: 'session', displacedBy: null,
        date: { [Op.between]: [start, end] },
        [Op.or]: affected.filter(a => a.planId && a.phaseId).map(a => ({ planId: a.planId, phaseId: String(a.phaseId) }))
      },
      transaction
    });
    const timed = TIME_RE.test(d.timeFrom || '') && TIME_RE.test(d.timeTo || '');
    const hit = rows.filter(r => !timed || overlap(toMin(r.timeFrom), toMin(r.timeTo), toMin(d.timeFrom), toMin(d.timeTo)));
    if (hit.length) await PlanSession.update({ displacedBy: d.disruptionId }, { where: { sessionId: hit.map(r => r.sessionId) }, transaction });
  }
  // Its own time is busy — unless it is an assigned task, which blocks by itself.
  if (!d.taskId && TIME_RE.test(d.timeFrom || '') && TIME_RE.test(d.timeTo || '')) {
    const emp = await Employee.findByPk(d.employeeId, { attributes: ['section'], transaction });
    await PlanSession.bulkCreate(days(start, end).map(date => ({
      kind: 'extra', disruptionId: d.disruptionId, employeeId: d.employeeId, section: emp?.section || null,
      phaseTask: d.title, targetName: null, date, timeFrom: d.timeFrom, timeTo: d.timeTo
    })), { transaction });
  }
};

const removeDisruption = async (d, transaction) => {
  const { PlanSession } = lazy();
  await PlanSession.update({ displacedBy: null }, { where: { displacedBy: d.disruptionId }, transaction });
  await PlanSession.destroy({ where: { disruptionId: d.disruptionId }, transaction });
};

// The approved plan → its rows (replacing the previous approval's), then
// the employee's disruptions are laid on top again.
const syncPlan = async ({ plan, data, transaction }) => {
  const { PlanSession, PlanDisruption, Employee } = lazy();
  const emp = await Employee.findByPk(plan.employeeId, { attributes: ['section'], transaction });
  await PlanSession.destroy({ where: { planId: plan.planId }, transaction });
  const rows = rowsOf(data).map(r => ({
    ...r, planId: plan.planId, planNumber: plan.planNumber, employeeId: plan.employeeId, section: emp?.section || null
  }));
  if (rows.length) await PlanSession.bulkCreate(rows, { transaction });
  const list = await PlanDisruption.findAll({ where: { employeeId: plan.employeeId }, transaction });
  for (const d of list) {
    if ((d.affected || []).some(a => a.planId === plan.planId)) await applyDisruption(d, transaction);
  }
  return rows.length;
};

const removePlan = async (planId) => {
  const { PlanSession } = lazy();
  await PlanSession.destroy({ where: { planId } });
};

// ─────────────── Busy time (suggestions and conflict checks) ───────────────

// Everything that occupies the employee or their section on a date:
// [{ from, to, label }] in minutes.
const busyOn = async ({ employee, date, excludePlanId }) => {
  const { Registration, User, Task, PlanSession } = lazy();
  const out = [];
  const section = employee.section;
  if (section) {
    const regs = await Registration.findAll({
      where: {
        fablabSection: section,
        status: { [Op.in]: ['pending', 'approved', 'on-hold'] },
        [Op.or]: [
          { appointmentDate: date },
          { [Op.and]: [{ startDate: { [Op.lte]: date } }, { endDate: { [Op.gte]: date } }] },
          { visitDate: date }
        ]
      },
      include: [{ model: User, as: 'user', attributes: ['applicationType', 'name', 'firstName', 'lastName'] }]
    });
    regs.filter(r => r.user?.applicationType !== 'Volunteer').forEach(r => {
      let a; let b;
      if (r.appointmentTime) { a = hhmm(r.appointmentTime); b = moment(a, 'HH:mm').add(r.appointmentDuration || 60, 'minutes').format('HH:mm'); }
      else if (r.startTime && r.endTime) { a = hhmm(r.startTime); b = hhmm(r.endTime); }
      else if (r.visitStartTime && r.visitEndTime) { a = hhmm(r.visitStartTime); b = hhmm(r.visitEndTime); }
      if (a && b) out.push({ from: toMin(a), to: toMin(b), label: r.appointmentTime ? 'استشارة / موعد' : r.visitDate ? 'زيارة' : 'تسجيل' });
    });
  }
  const tasks = await Task.findAll({
    where: {
      status: { [Op.notIn]: ['completed', 'cancelled'] },
      acceptance: { [Op.ne]: 'rejected' },
      dueTime: { [Op.ne]: null }, dueTimeEnd: { [Op.ne]: null },
      [Op.and]: [
        { [Op.or]: [{ employeeId: employee.employeeId }, ...(section ? [{ section, blocksCalendar: true }] : [])] },
        { [Op.or]: [{ dueDate: date }, { [Op.and]: [{ dueDate: { [Op.lte]: date } }, { dueDateEnd: { [Op.gte]: date } }] }] }
      ]
    },
    attributes: ['title', 'dueTime', 'dueTimeEnd']
  });
  tasks.forEach(t => out.push({ from: toMin(hhmm(t.dueTime)), to: toMin(hhmm(t.dueTimeEnd)), label: `مهمة: ${t.title}` }));
  const plan = await PlanSession.findAll({
    where: {
      date, kind: { [Op.in]: ['session', 'extra'] }, displacedBy: null,
      [Op.and]: [
        { [Op.or]: [{ employeeId: employee.employeeId }, ...(section ? [{ section }] : [])] },
        ...(excludePlanId ? [{ [Op.or]: [{ planId: null }, { planId: { [Op.ne]: excludePlanId } }] }] : [])
      ]
    },
    attributes: ['phaseTask', 'targetName', 'timeFrom', 'timeTo', 'kind']
  });
  plan.forEach(s => out.push({
    from: toMin(s.timeFrom), to: toMin(s.timeTo),
    label: s.kind === 'extra' ? `عمل مُضاف: ${s.phaseTask}` : `خطة: ${s.targetName || ''} › ${s.phaseTask || ''}`
  }));
  return out;
};

// Approved plan time of the given employees between two dates (and, when
// given, overlapping from–to): { employeeId: [{ date, from, to, title }] }.
const planOverlaps = async ({ employeeIds, from, to, timeFrom, timeTo }) => {
  const { PlanSession } = lazy();
  const ids = [...new Set((employeeIds || []).filter(Boolean))];
  if (!PlanSession || !ids.length || !DATE_RE.test(from || '')) return {};
  const end = DATE_RE.test(to || '') && to >= from ? to : from;
  const rows = await PlanSession.findAll({
    where: {
      employeeId: { [Op.in]: ids }, kind: { [Op.in]: ['session', 'extra'] }, displacedBy: null,
      date: { [Op.between]: [from, end] }, timeFrom: { [Op.ne]: null }, timeTo: { [Op.ne]: null }
    },
    attributes: ['employeeId', 'date', 'timeFrom', 'timeTo', 'kind', 'targetName', 'phaseTask', 'planNumber'],
    order: [['date', 'ASC'], ['timeFrom', 'ASC']]
  });
  const a = TIME_RE.test(hhmm(timeFrom) || '') ? toMin(hhmm(timeFrom)) : null;
  const b = TIME_RE.test(hhmm(timeTo) || '') ? toMin(hhmm(timeTo)) : null;
  const out = {};
  rows.forEach(r => {
    if (a != null && b != null && !overlap(a, b, toMin(r.timeFrom), toMin(r.timeTo))) return;
    const title = r.kind === 'extra'
      ? `عمل مُضاف: ${r.phaseTask || ''}`
      : `الخطة التنفيذية${r.planNumber != null ? ` EP-${String(r.planNumber).padStart(3, '0')}` : ''}: ${[r.targetName, r.phaseTask].filter(Boolean).join(' › ')}`;
    (out[r.employeeId] = out[r.employeeId] || []).push({ date: r.date, from: r.timeFrom, to: r.timeTo, title });
  });
  return out;
};

// One employee's own busy time between two dates — approved plan time and
// their timed tasks: [{ date, startTime, endTime, label }] (HH:MM).
const employeeBusy = async ({ employeeId, from, to }) => {
  const { PlanSession, Task } = lazy();
  if (!employeeId || !DATE_RE.test(from || '') || !DATE_RE.test(to || '')) return [];
  const [plan, tasks] = await Promise.all([
    PlanSession ? PlanSession.findAll({
      where: { employeeId, kind: { [Op.in]: ['session', 'extra'] }, displacedBy: null, date: { [Op.between]: [from, to] }, timeFrom: { [Op.ne]: null }, timeTo: { [Op.ne]: null } },
      attributes: ['date', 'timeFrom', 'timeTo', 'phaseTask'], raw: true
    }) : [],
    Task.findAll({
      where: {
        employeeId, status: { [Op.notIn]: ['completed', 'cancelled'] }, acceptance: { [Op.ne]: 'rejected' },
        dueTime: { [Op.ne]: null }, dueTimeEnd: { [Op.ne]: null }, dueDate: { [Op.lte]: to },
        [Op.or]: [{ dueDateEnd: { [Op.gte]: from } }, { dueDateEnd: null, dueDate: { [Op.gte]: from } }]
      },
      attributes: ['title', 'dueDate', 'dueDateEnd', 'dueTime', 'dueTimeEnd'], raw: true
    })
  ]);
  const out = plan.map(r => ({ date: r.date, startTime: r.timeFrom, endTime: r.timeTo, label: r.phaseTask || 'الخطة التنفيذية' }));
  // FabLab visits they are responsible for (booked, or open for booking).
  try {
    const visits = await require('../controllers/fablabVisitController').responsibleVisitItems({ employeeId, from, to });
    visits.forEach(v => out.push({ date: v.date, startTime: v.startTime, endTime: v.endTime, label: v.booked ? v.title : 'موعد زيارة أنت مسؤول عنه' }));
  } catch (e) { /* visits module unavailable */ }
  tasks.forEach(t => days(t.dueDate < from ? from : t.dueDate, (t.dueDateEnd || t.dueDate) > to ? to : (t.dueDateEnd || t.dueDate))
    .forEach(date => out.push({ date, startTime: hhmm(t.dueTime), endTime: hhmm(t.dueTimeEnd), label: `مهمة: ${t.title}` })));
  return out;
};

// Working window of a date in minutes, or null on a day off.
const workWindow = async (date) => {
  const w = await cc().getWorkingHoursSettings(date);
  if (!(w.workingDays || []).includes(moment(date, 'YYYY-MM-DD').day())) return null;
  return { from: w.startMinutes, to: Math.min(w.endMinutes, 1440) };
};

// Conflicts of the given sessions: [{ id, problems: [text] }].
// `others` = the plan's other draft sessions (they must not overlap each other).
const checkSessions = async ({ employee, sessions, excludePlanId }) => {
  const list = cleanSessions(sessions);
  const byDate = {};
  list.forEach(s => { (byDate[s.date] = byDate[s.date] || []).push(s); });
  const out = [];
  for (const [date, items] of Object.entries(byDate)) {
    const [win, busy] = await Promise.all([workWindow(date), busyOn({ employee, date, excludePlanId })]);
    items.forEach((s, i) => {
      const a = toMin(s.from); const b = toMin(s.to);
      const problems = [];
      if (!win) problems.push('يوم إجازة (خارج أيام العمل)');
      else if (a < win.from || b > win.to) problems.push(`خارج ساعات العمل (${fromMin(win.from)}–${fromMin(win.to)})`);
      busy.filter(x => overlap(a, b, x.from, x.to)).forEach(x => problems.push(`يتعارض مع ${x.label} (${fromMin(x.from)}–${fromMin(x.to)})`));
      items.forEach((o, j) => { if (j !== i && overlap(a, b, toMin(o.from), toMin(o.to))) problems.push('يتداخل مع جلسة أخرى في الخطة'); });
      if (problems.length) out.push({ id: s.id, date: s.date, from: s.from, to: s.to, problems: [...new Set(problems)] });
    });
  }
  return out;
};

// «توزيع تلقائي»: place `minutes` of work in sessions of `sessionMinutes`
// between `start` and `end`, in free working time (optionally inside a
// daily window and on chosen weekdays), spread evenly over the range.
// `taken` = sessions already in the draft (kept free).
const suggestSessions = async ({ employee, start, end, minutes, sessionMinutes = 120, windowFrom, windowTo, weekdays, taken = [], excludePlanId }) => {
  if (!DATE_RE.test(start || '') || !DATE_RE.test(end || '') || end < start) return { sessions: [], missing: 0, error: 'حدد تاريخي بداية المرحلة ونهايتها' };
  const len = Math.max(30, Math.min(480, Math.round(Number(sessionMinutes) / 15) * 15 || 120));
  const need = Math.max(1, Math.min(60, Math.ceil(Number(minutes) / len) || 1));
  const wd = Array.isArray(weekdays) && weekdays.length ? weekdays.map(Number) : null;
  const today = moment().utcOffset(180).format('YYYY-MM-DD');
  const draft = cleanSessions(taken);
  // Free intervals per usable day.
  const free = [];
  for (const date of days(start < today ? today : start, end)) {
    if (wd && !wd.includes(moment(date, 'YYYY-MM-DD').day())) continue;
    const win = await workWindow(date);
    if (!win) continue;
    const lo = Math.max(win.from, TIME_RE.test(windowFrom || '') ? toMin(windowFrom) : 0);
    const hi = Math.min(win.to, TIME_RE.test(windowTo || '') ? toMin(windowTo) : 1440);
    if (hi - lo < len) continue;
    const busy = (await busyOn({ employee, date, excludePlanId }))
      .concat(draft.filter(s => s.date === date).map(s => ({ from: toMin(s.from), to: toMin(s.to) })))
      .sort((x, y) => x.from - y.from);
    const gaps = [];
    let cur = lo;
    busy.forEach(b => {
      if (b.to <= cur || b.from >= hi) return;
      if (b.from > cur) gaps.push([cur, Math.min(b.from, hi)]);
      cur = Math.max(cur, b.to);
    });
    if (cur < hi) gaps.push([cur, hi]);
    // Start on a quarter hour.
    const fits = gaps.map(([a, b]) => [Math.ceil(a / 15) * 15, b]).filter(([a, b]) => b - a >= len);
    if (fits.length) free.push({ date, gaps: fits });
  }
  const placed = [];
  const take = (day) => {
    const g = day.gaps.find(([a, b]) => b - a >= len);
    if (!g) return false;
    placed.push({ date: day.date, from: fromMin(g[0]), to: fromMin(g[0] + len) });
    g[0] += len;
    return true;
  };
  if (free.length) {
    // One per day, spread evenly; then more per day while time is left.
    const picks = need >= free.length ? free.map((_, i) => i)
      : [...new Set(Array.from({ length: need }, (_, i) => Math.round(need === 1 ? (free.length - 1) / 2 : (i * (free.length - 1)) / (need - 1))))];
    picks.forEach(i => take(free[i]));
    let round = 0;
    while (placed.length < need && round < 10) {
      let any = false;
      for (const day of free) { if (placed.length >= need) break; if (take(day)) any = true; }
      if (!any) break;
      round++;
    }
  }
  placed.sort((x, y) => (x.date + x.from).localeCompare(y.date + y.from));
  return { sessions: placed, missing: need - placed.length, sessionMinutes: len, need };
};

// ─────────────── Schedule items (daily schedules, calendars, overview) ───────────────

// The approved plans as schedule entries (type 'plan').
//   mode 'daily'    sessions and extra work (timed), plus phases without
//                   sessions as all-day entries over their range
//   mode 'calendar' each phase once over its range, plus extra work
// Filters: employeeId, section, from / to (YYYY-MM-DD, inclusive).
const planScheduleItems = async ({ mode = 'daily', employeeId, section, from, to } = {}) => {
  const { PlanSession, PlanDisruption, Employee } = lazy();
  if (!PlanSession) return [];
  const where = {};
  if (employeeId) where.employeeId = employeeId;
  if (section) where.section = section;
  const range = [];
  if (from) range.push({ [Op.or]: [{ dateEnd: { [Op.gte]: from } }, { dateEnd: null, date: { [Op.gte]: from } }] });
  if (to) range.push({ date: { [Op.lte]: to } });
  const kinds = mode === 'calendar' ? ['phase', 'extra'] : ['session', 'extra', 'phase'];
  let rows = await PlanSession.findAll({ where: { ...where, kind: { [Op.in]: kinds }, ...(range.length ? { [Op.and]: range } : {}) }, order: [['date', 'ASC'], ['timeFrom', 'ASC']] });
  if (mode !== 'calendar') rows = rows.filter(r => r.kind !== 'phase' || !r.hasSessions);
  if (!rows.length) return [];
  const empIds = [...new Set(rows.map(r => r.employeeId))];
  const disIds = [...new Set(rows.map(r => r.displacedBy || r.disruptionId).filter(Boolean))];
  const [emps, dis] = await Promise.all([
    Employee.findAll({ where: { employeeId: empIds }, attributes: ['employeeId', 'name'] }),
    disIds.length ? PlanDisruption.findAll({ where: { disruptionId: disIds }, attributes: ['disruptionId', 'title', 'assignedBy', 'effect', 'reason'] }) : []
  ]);
  const nameOf = Object.fromEntries(emps.map(e => [e.employeeId, e.name]));
  const disOf = Object.fromEntries(dis.map(d => [d.disruptionId, d]));
  const PLAN_NO = (n) => (n == null ? '' : `EP-${String(n).padStart(3, '0')}`);
  return rows.map(r => {
    const extra = r.kind === 'extra';
    const d = extra ? disOf[r.disruptionId] : null;
    const pushed = r.displacedBy ? disOf[r.displacedBy] : null;
    const title = extra ? `عمل مُضاف: ${r.phaseTask || ''}` : [r.targetName, r.phaseTask].filter(Boolean).join(' › ') || 'مرحلة من الخطة التنفيذية';
    return {
      id: r.sessionId,
      type: 'plan',
      planKind: r.kind, // session | phase | extra
      title,
      date: r.date,
      endDate: r.dateEnd || r.date,
      dueDateEnd: r.dateEnd || null,
      startTime: r.timeFrom || null,
      endTime: r.timeTo || null,
      duration: r.timeFrom && r.timeTo ? toMin(r.timeTo) - toMin(r.timeFrom) : null,
      section: r.section,
      employeeId: r.employeeId,
      assignee: nameOf[r.employeeId] || null,
      planId: r.planId,
      planNumber: PLAN_NO(r.planNumber),
      targetName: r.targetName,
      phaseTask: r.phaseTask,
      criterion: r.criterion,
      place: r.place,
      displaced: !!r.displacedBy,
      displacedBy: pushed ? { title: pushed.title, assignedBy: pushed.assignedBy, effect: pushed.effect } : null,
      extra: d ? { assignedBy: d.assignedBy, reason: d.reason } : null,
      description: extra
        ? (d ? `كلّفه: ${d.assignedBy} — ${d.reason}` : '')
        : [r.criterion && `معيار الاكتمال: ${r.criterion}`, pushed && `مؤجلة بسبب: ${pushed.title}`].filter(Boolean).join(' · ')
    };
  });
};

module.exports = {
  DATE_RE, TIME_RE, has, toMin, fromMin, days, cleanSessions, rowsOf, activityOf, planOverlaps, employeeBusy,
  syncPlan, removePlan, applyDisruption, removeDisruption, busyOn, checkSessions, suggestSessions, planScheduleItems
};
