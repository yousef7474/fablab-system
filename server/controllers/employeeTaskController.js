// The employee's tasks (لوحة الموظف › المهام) and the tasks an employee
// assigned to others (the project manager — لوحة إدارة المشاريع — or a
// colleague who added teammates to their own task). Shared rules live in
// utils/taskFlow.js.
const crypto = require('crypto');
const { Op } = require('sequelize');
const { Task, Employee, Admin, Rating } = require('../models');
const { isPM } = require('./reviewFlow');
const F = require('../utils/taskFlow');

const bad = (res, status, message, messageAr) => res.status(status).json({ message, messageAr });
const INCLUDE = [
  { model: Admin, as: 'creator', attributes: ['adminId', 'fullName', 'role'] },
  { model: Employee, as: 'employeeCreator', attributes: ['employeeId', 'name', 'email'] },
  { model: Employee, as: 'assignee', attributes: ['employeeId', 'name', 'email', 'section'] }
];
const clean = (v, max = 4000) => String(v == null ? '' : v).trim().slice(0, max);

const listShaped = async (tasks, viewerId) => {
  const groups = await F.groupsOf(tasks);
  return tasks.map(t => F.shape(t, { co: groups[t.groupId] || [], viewerId }));
};
const one = async (taskId, viewerId) => {
  const t = await Task.findByPk(taskId, { include: INCLUDE });
  return (await listShaped([t], viewerId))[0];
};

// Newest first: by start date, then by when it was assigned.
const ORDER = [['dueDate', 'DESC'], ['createdAt', 'DESC']];

// ─────────────── Status change (employee or assigner) ───────────────

/**
 * Applies a status, with the side effects every path shares: points on
 * completion / «غير مكتملة», «الإشعارات» feeds, and the email to the
 * assigner for «قيد التنفيذ» / «مكتملة».
 */
const applyStatus = async (task, status, { actor, note = null, byAssigner = false }) => {
  const prev = task.status;
  if (prev === status && !note) return { changed: false };
  await task.update({ status, statusNote: note || task.statusNote });

  let rating = null;
  if (status === 'completed' && prev !== 'completed') {
    try {
      await Rating.create({
        employeeId: task.employeeId, createdById: task.createdById, type: 'award', points: 1,
        criteria: 'Task Completed', notes: `Auto-awarded for completing task: ${task.title}`, ratingDate: new Date()
      });
      rating = 'awarded';
    } catch (e) { console.error('Auto-award error:', e.message); }
  }
  if (status === 'uncompleted' && prev !== 'uncompleted') {
    try {
      await Rating.create({
        employeeId: task.employeeId, createdById: task.createdById, type: 'deduction', points: 1,
        criteria: 'Task Uncompleted', notes: `Auto-deducted for uncompleted task: ${task.title}`, ratingDate: new Date()
      });
      rating = 'deducted';
    } catch (e) { console.error('Auto-deduct error:', e.message); }
  }

  if (prev !== status) {
    const assignee = task.assignee || await Employee.findByPk(task.employeeId, { attributes: ['name'] });
    const who = byAssigner ? `${actor} (لمهمة ${assignee?.name || 'الموظف'})` : actor;
    F.notify(task, {
      type: 'task_status', actorName: actor,
      tone: status === 'completed' ? 'good' : status === 'in_progress' ? 'info' : status === 'overdue' || status === 'uncompleted' ? 'bad' : 'warn',
      title: `${who}: «${F.STATUS_AR[status] || status}» — ${task.title}`,
      body: [`من «${F.STATUS_AR[prev] || prev}» إلى «${F.STATUS_AR[status] || status}»`, note && `ملاحظة: ${note}`].filter(Boolean).join(' · '),
      // The assigner's own change does not need to reach their own feed twice.
      feeds: byAssigner ? ['manager'] : null
    });
    if (!byAssigner && ['in_progress', 'completed'].includes(status)) F.emailStatus(task, actor, prev).catch(() => {});
  }
  return { changed: true, rating };
};

// ─────────────── My tasks ───────────────

/**
 * The employee finished a task the manager / PM assigned, after its
 * deadline: it stays «متأخرة» and the completion waits for the assigner
 * (who gets the notice and the email; «تأكيد الإكمال» / «لم تكتمل بعد»).
 */
const reportLateDone = async (task, name, note = null) => {
  await task.update({
    status: 'overdue', overdueNotifiedAt: task.overdueNotifiedAt || new Date(),
    employeeProgress: 'completed', employeeProgressAt: new Date(), employeeProgressNote: note,
    completionReturnNote: null, completionReturnedAt: null, leadRemindedAt: null
  });
  F.notify(task, {
    type: 'task_progress', tone: 'warn', actorName: name,
    title: `${name} أنهى مهمة متأخرة — بانتظار تأكيدك: ${task.title}`,
    body: [`انتهى موعدها ${F.whenText(task)}`, note && `ملاحظة: ${note}`, 'تبقى «متأخرة» حتى تؤكد الإكمال أو تعيدها له من «المهام».'].filter(Boolean).join(' · ')
  });
  F.emailProgress(task, name).catch(() => {});
};

exports.getMyTasks = async (req, res) => {
  try {
    const where = { employeeId: req.employee.employeeId };
    if (req.query.status && req.query.status !== 'all') where.status = req.query.status;
    const tasks = await Task.findAll({ where, include: INCLUDE, order: ORDER });
    res.json(await listShaped(tasks, req.employee.employeeId));
  } catch (error) {
    console.error('Get my tasks error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

const mine = (req) => Task.findOne({ where: { taskId: req.params.id, employeeId: req.employee.employeeId }, include: INCLUDE });

// POST /employee/my-tasks/:id/respond { decision: accept|reject, reason, note }
exports.respond = async (req, res) => {
  try {
    const task = await mine(req);
    if (!task) return bad(res, 404, 'Task not found', 'المهمة غير موجودة');
    if (task.acceptance !== 'awaiting') return bad(res, 409, 'Already answered', task.acceptance === 'accepted' ? 'سبق أن قبلت هذه المهمة' : 'سبق أن رفضت هذه المهمة');
    const decision = req.body?.decision;
    if (!['accept', 'reject'].includes(decision)) return bad(res, 400, 'Choose accept or reject', 'اختر القبول أو الرفض');
    const reason = clean(req.body?.reason, 2000);
    const note = clean(req.body?.note, 2000);
    if (decision === 'reject' && !reason) return bad(res, 400, 'A reason is required', 'اكتب سبب الرفض');

    const ok = decision === 'accept';
    await task.update({ acceptance: ok ? 'accepted' : 'rejected', responseReason: ok ? null : reason, responseNote: note || null, respondedAt: new Date() });
    const name = req.employee.name;
    F.notify(task, {
      type: ok ? 'task_accepted' : 'task_rejected', actorName: name, tone: ok ? 'good' : 'bad',
      title: `${name} ${ok ? 'قبِل' : 'رفض'} المهمة: ${task.title}`,
      body: [!ok && `سبب الرفض: ${reason}`, note && `ملاحظات: ${note}`].filter(Boolean).join(' · ') || null
    });
    F.emailResponse(task, name).catch(() => {});
    // Accepted after its end already passed → straight to «متأخرة».
    if (ok && F.OPEN.includes(task.status) && F.isPastDue(task)) await task.update({ status: 'overdue', overdueNotifiedAt: new Date() });
    res.json(await one(task.taskId, req.employee.employeeId));
  } catch (error) {
    console.error('Respond to task error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// PATCH /employee/my-tasks/:id/status { status, note }
exports.updateMyTaskStatus = async (req, res) => {
  try {
    const task = await mine(req);
    if (!task) return bad(res, 404, 'Task not found or not assigned to you', 'المهمة غير موجودة');
    const self = task.createdByEmployeeId === req.employee.employeeId && F.assignerOf(task) === 'self';
    if (task.acceptance === 'awaiting') return bad(res, 409, 'Accept the task first', 'اقبل المهمة أولًا ثم حدّث حالتها');
    if (task.acceptance === 'rejected') return bad(res, 409, 'Task rejected', 'رفضت هذه المهمة');
    if (task.employeeCanChangeStatus === false) return bad(res, 403, 'Only the assigner changes this status', 'تُغيَّر حالة هذه المهمة من قبل من أسندها فقط');

    let { status } = req.body || {};
    // The employee moves a task forward; «متأخرة» is set by the system.
    const allowed = self ? ['pending', 'in_progress', 'completed', 'pending_review', 'cancelled'] : ['pending', 'in_progress', 'completed'];
    if (!allowed.includes(status)) return bad(res, 400, 'Invalid status', 'حالة غير صالحة');
    const note = clean(req.body?.note, 2000) || null;

    // Late, assigned by the manager / PM: stays «متأخرة» until they confirm.
    if (status === 'completed' && !self && F.finishesLate(task)) {
      if (F.isAwaitingConfirmation(task) && !note) return res.json({ task: await one(task.taskId, req.employee.employeeId), lateReported: true });
      await reportLateDone(task, req.employee.name, note);
      return res.json({ task: await one(task.taskId, req.employee.employeeId), lateReported: true });
    }
    if (['pending', 'in_progress'].includes(status) && F.isPastDue(task)) status = 'overdue';
    // Taking back a completion they reported (still waiting for the assigner).
    if (status !== 'completed' && F.isAwaitingConfirmation(task)) await task.update({ employeeProgress: 'in_progress', employeeProgressAt: new Date() });

    const r = await applyStatus(task, status, { actor: req.employee.name, note });
    res.json({
      task: await one(task.taskId, req.employee.employeeId),
      ratingMessage: r.rating, awardedRating: r.rating === 'awarded', deductedRating: r.rating === 'deducted',
      becameOverdue: status === 'overdue' && req.body.status !== 'overdue'
    });
  } catch (error) {
    console.error('Update task status error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// PATCH /employee/my-tasks/:id/progress { progress, note } — on a task only
// the assigner closes, the employee reports where it stands (قيد التنفيذ /
// قيد المراجعة / متأخرة / مكتملة). The assigner sees it on their board;
// «مكتملة» waits for them to confirm the final completion.
exports.updateMyProgress = async (req, res) => {
  try {
    const task = await mine(req);
    if (!task) return bad(res, 404, 'Task not found', 'المهمة غير موجودة');
    if (task.employeeCanChangeStatus !== false) return bad(res, 409, 'Change the status itself', 'حدّث حالة المهمة مباشرة');
    if (task.acceptance === 'awaiting') return bad(res, 409, 'Accept the task first', 'اقبل المهمة أولًا ثم حدّث حالتها');
    if (task.acceptance === 'rejected') return bad(res, 409, 'Task rejected', 'رفضت هذه المهمة');
    if (F.FINAL.includes(task.status)) return bad(res, 409, 'Task closed', task.status === 'completed' ? 'أكّد من أسندها إكمال المهمة نهائيًا' : 'أُغلقت هذه المهمة');
    const progress = req.body?.progress;
    if (!F.PROGRESS_AR[progress]) return bad(res, 400, 'Invalid progress', 'حالة غير صالحة');
    const note = clean(req.body?.note, 2000) || null;
    if (task.employeeProgress === progress && !note) return res.json({ task: await one(task.taskId, req.employee.employeeId) });

    await task.update({
      employeeProgress: progress, employeeProgressAt: new Date(), employeeProgressNote: note,
      // The employee started: a task still «لم تبدأ» is now «قيد التنفيذ».
      ...(task.status === 'pending' ? { status: 'in_progress' } : {}),
      // Reporting it done again answers the assigner's «لم تكتمل بعد».
      ...(progress === 'completed' ? { completionReturnNote: null, completionReturnedAt: null } : {})
    });
    const name = req.employee.name;
    const done = progress === 'completed';
    F.notify(task, {
      type: 'task_progress', actorName: name,
      tone: done ? 'good' : progress === 'overdue' ? 'bad' : progress === 'pending_review' ? 'warn' : 'info',
      title: done ? `${name} أنهى المهمة — بانتظار تأكيدك: ${task.title}` : `${name}: «${F.PROGRESS_AR[progress]}» — ${task.title}`,
      body: [note && `ملاحظة: ${note}`, done && 'أكّد الإكمال النهائي أو أعدها له من «المهام».'].filter(Boolean).join(' · ') || null
    });
    if (done || progress === 'overdue') F.emailProgress(task, name).catch(() => {});
    res.json({ task: await one(task.taskId, req.employee.employeeId) });
  } catch (error) {
    console.error('Update task progress error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

/**
 * The assigner's «لم تكتمل بعد» on a completion the employee reported:
 * back to «قيد التنفيذ» with a note, emailed to the employee. Shared by
 * the manager (taskController) and the PM (assignedProgressReturn).
 */
const returnProgress = async (task, { note, by }) => {
  await task.update({ employeeProgress: 'in_progress', employeeProgressAt: new Date(), completionReturnNote: note, completionReturnedAt: new Date() });
  const employee = task.assignee || await Employee.findByPk(task.employeeId, { attributes: ['name', 'email'] });
  F.emailProgressReturn(task, employee, by).catch(() => {});
  F.notify(task, { type: 'task_progress', actorName: by, tone: 'warn', title: `${by} أعاد «${task.title}» إلى ${employee?.name || 'الموظف'}: لم تكتمل بعد`, body: note, feeds: ['manager'] });
};
const readReturn = (req, res, task) => {
  if (!task) { bad(res, 404, 'Task not found', 'المهمة غير موجودة'); return null; }
  if (!F.isAwaitingConfirmation(task)) {
    bad(res, 409, 'Nothing to send back', 'لم يُبلغ الموظف بإكمال هذه المهمة');
    return null;
  }
  const note = clean(req.body?.note, 2000);
  if (!note) { bad(res, 400, 'Write what is missing', 'اكتب ما الذي لم يكتمل بعد'); return null; }
  return note;
};

// PATCH /employee/assigned-tasks/:id/progress-return { note } — the PM.
exports.assignedProgressReturn = async (req, res) => {
  try {
    const task = await Task.findOne({ where: { taskId: req.params.id, createdByEmployeeId: req.employee.employeeId, employeeId: { [Op.ne]: req.employee.employeeId } }, include: INCLUDE });
    if (task && !(await isPM(req.employee))) return bad(res, 403, 'Project manager only', 'لمسؤول إدارة المشاريع فقط');
    const note = readReturn(req, res, task);
    if (!note) return;
    await returnProgress(task, { note, by: req.employee.name });
    res.json({ task: await one(task.taskId, req.employee.employeeId) });
  } catch (error) {
    console.error('Assigned progress return error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// PATCH /employee/my-tasks/:id/days { date, done } — one day of a multi-day task.
exports.checkDay = async (req, res) => {
  try {
    const task = await mine(req);
    if (!task) return bad(res, 404, 'Task not found', 'المهمة غير موجودة');
    if (task.acceptance !== 'accepted') return bad(res, 409, 'Accept the task first', 'اقبل المهمة أولًا');
    const date = String(req.body?.date || '').slice(0, 10);
    const days = F.taskDays(task);
    if (!days.includes(date)) return bad(res, 400, 'Not a day of this task', 'هذا اليوم ليس من أيام المهمة');
    if (date > F.riyadhNow().date) return bad(res, 400, 'Future day', 'لا يمكن تسجيل إنجاز يوم لم يأتِ بعد');
    const done = !!req.body?.done;

    const checks = { ...(task.dayChecks || {}) };
    if (done) checks[date] = { done: true, at: new Date().toISOString() }; else delete checks[date];
    await task.update({ dayChecks: checks });

    const doneCount = days.filter(d => checks[d]?.done).length;
    const name = req.employee.name;
    let rating = null;
    let lateReported = false;
    const selfTask = task.createdByEmployeeId === req.employee.employeeId && F.assignerOf(task) === 'self';
    if (task.employeeCanChangeStatus !== false && doneCount === days.length && task.status !== 'completed' && !selfTask && F.finishesLate(task)) {
      // Every day done, but late on a manager / PM task: waits for them.
      if (!F.isAwaitingConfirmation(task)) await reportLateDone(task, name);
      lateReported = true;
    } else if (task.employeeCanChangeStatus !== false) {
      // Every day done → «مكتملة»; the first day done → «قيد التنفيذ».
      let next = null;
      if (doneCount === days.length && task.status !== 'completed') next = 'completed';
      else if (doneCount > 0 && doneCount < days.length && task.status === 'pending') next = 'in_progress';
      else if (doneCount < days.length && task.status === 'completed') next = F.isPastDue(task) ? 'overdue' : 'in_progress';
      if (next) rating = (await applyStatus(task, next, { actor: name })).rating;
    }
    if (done && doneCount < days.length) {
      F.notify(task, { type: 'task_day', actorName: name, tone: 'info', title: `${name} أنجز يوم ${date} من «${task.title}»`, body: `${doneCount} من ${days.length} أيام` });
    }
    res.json({ task: await one(task.taskId, req.employee.employeeId), awardedRating: rating === 'awarded', lateReported });
  } catch (error) {
    console.error('Check task day error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// ─────────────── New task (self, with colleagues, or by the PM) ───────────────

// POST /employee/my-tasks { title, description, dueDate, dueDateEnd, dueTime, dueTimeEnd,
//   priority, notes, colleagueIds[], includeSelf (PM), employeeCanChangeStatus (PM) }
exports.createMyTask = async (req, res) => {
  try {
    const me = req.employee;
    const b = req.body || {};
    const title = clean(b.title, 250);
    if (!title || !b.dueDate) return bad(res, 400, 'Title and due date are required', 'العنوان وتاريخ البداية مطلوبان');
    if (b.dueDateEnd && b.dueDateEnd < b.dueDate) return bad(res, 400, 'End date before start date', 'تاريخ النهاية قبل تاريخ البداية');
    if (b.dueTime && b.dueTimeEnd && b.dueTimeEnd <= b.dueTime) return bad(res, 400, 'End time before start time', 'وقت النهاية قبل وقت البداية');

    const pm = await isPM(me);
    const colleagueIds = [...new Set((Array.isArray(b.colleagueIds) ? b.colleagueIds : []).filter(id => id && id !== me.employeeId))];
    // Only the project manager may assign a task without being part of it.
    const includeSelf = pm ? b.includeSelf !== false : true;
    if (!includeSelf && !colleagueIds.length) return bad(res, 400, 'Choose at least one employee', 'اختر موظفًا واحدًا على الأقل');
    const colleagues = colleagueIds.length
      ? await Employee.findAll({ where: { employeeId: { [Op.in]: colleagueIds }, isActive: true } })
      : [];
    if (colleagues.length !== colleagueIds.length) return bad(res, 404, 'Employee not found', 'أحد الموظفين المختارين غير موجود');
    // Overlaps with other tasks or approved execution-plan time (sessions,
    // the planned workshops): shown first, created only once confirmed.
    if (!b.confirmConflicts) {
      const conflicts = await require('./taskController').findConflicts({
        employeeIds: [...(includeSelf ? [me.employeeId] : []), ...colleagueIds],
        dueDate: b.dueDate, dueDateEnd: b.dueDateEnd || null, dueTime: b.dueTime || null, dueTimeEnd: b.dueTimeEnd || null
      });
      if (conflicts.length) {
        return res.status(409).json({ conflicts, message: 'Conflicts found', messageAr: 'يتعارض وقت المهمة مع مهام أو وقت معتمد في الخطة التنفيذية' });
      }
    }

    const base = {
      title,
      description: clean(b.description) || null,
      createdById: null,
      createdByEmployeeId: me.employeeId,
      dueDate: b.dueDate,
      dueDateEnd: b.dueDateEnd && b.dueDateEnd !== b.dueDate ? b.dueDateEnd : null,
      dueTime: b.dueTime || null,
      dueTimeEnd: b.dueTimeEnd || null,
      blocksCalendar: F.blocksByDefault(b),
      priority: ['low', 'medium', 'high'].includes(b.priority) ? b.priority : 'medium',
      notes: clean(b.notes) || null,
      status: 'pending',
      groupId: (includeSelf ? 1 : 0) + colleagues.length > 1 ? crypto.randomUUID() : null
    };
    const rows = [];
    if (includeSelf) {
      rows.push(await Task.create({ ...base, employeeId: me.employeeId, section: b.section || me.section, assignerType: 'self', acceptance: 'accepted' }));
    }
    for (const c of colleagues) {
      const t = await Task.create({
        ...base, employeeId: c.employeeId, section: c.section || me.section,
        assignerType: pm ? 'pm' : 'employee', acceptance: 'awaiting',
        employeeCanChangeStatus: pm ? b.employeeCanChangeStatus !== false : true
      });
      rows.push(t);
      F.emailAssigned(t, c, me.name, pm ? 'مسؤول إدارة المشاريع' : 'زميلك').catch(() => {});
    }

    // «الإشعارات»: a task an employee adds for themselves shows to the
    // manager and the PM; a task the PM assigns shows to the manager.
    const names = colleagues.map(c => c.name).join('، ');
    F.notify(rows[0], {
      type: includeSelf ? 'task_self' : 'task_assigned', actorName: me.name, tone: 'info',
      title: includeSelf
        ? `${me.name} أضاف مهمة${names ? ` مع ${names}` : ' لنفسه'}: ${title}`
        : `${me.name} أسند مهمة إلى ${names}: ${title}`,
      body: F.whenText(base),
      feeds: pm ? ['manager'] : ['manager', 'pm']
    });

    res.status(201).json(await one(rows[0].taskId, me.employeeId));
  } catch (error) {
    console.error('Create my task error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// DELETE /employee/my-tasks/:id[?group=1] — a task I created (and, with
// group=1, the copies of the colleagues I added).
exports.deleteMyTask = async (req, res) => {
  try {
    const t = await Task.findOne({ where: { taskId: req.params.id, createdByEmployeeId: req.employee.employeeId } });
    if (!t) return bad(res, 404, 'Task not found', 'لا يمكنك حذف هذه المهمة');
    if (req.query.group === '1' && t.groupId) await Task.destroy({ where: { groupId: t.groupId, createdByEmployeeId: req.employee.employeeId } });
    else await t.destroy();
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete my task error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// ─────────────── Tasks I assigned to others ───────────────

// GET /employee/assigned-tasks
exports.assignedByMe = async (req, res) => {
  try {
    const tasks = await Task.findAll({
      where: { createdByEmployeeId: req.employee.employeeId, employeeId: { [Op.ne]: req.employee.employeeId } },
      include: INCLUDE, order: ORDER
    });
    res.json(await listShaped(tasks, req.employee.employeeId));
  } catch (error) {
    console.error('Assigned tasks error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// PATCH /employee/assigned-tasks/:id/status { status, note } — the PM
// closes / changes tasks she assigned (e.g. «من يغيّر الحالة: أنا فقط»).
exports.assignedStatus = async (req, res) => {
  try {
    const task = await Task.findOne({ where: { taskId: req.params.id, createdByEmployeeId: req.employee.employeeId, employeeId: { [Op.ne]: req.employee.employeeId } }, include: INCLUDE });
    if (!task) return bad(res, 404, 'Task not found', 'المهمة غير موجودة');
    if (!(await isPM(req.employee))) return bad(res, 403, 'Project manager only', 'تغيير حالة مهام الآخرين لمسؤول إدارة المشاريع فقط');
    const { status } = req.body || {};
    if (!F.ALL_STATUSES.includes(status)) return bad(res, 400, 'Invalid status', 'حالة غير صالحة');
    const r = await applyStatus(task, status, { actor: req.employee.name, note: clean(req.body?.note, 2000) || null, byAssigner: true });
    res.json({ task: await one(task.taskId, req.employee.employeeId), awardedRating: r.rating === 'awarded' });
  } catch (error) {
    console.error('Assigned task status error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /employee/colleagues — active employees to add to a task.
exports.colleagues = async (req, res) => {
  try {
    const list = await Employee.findAll({ where: { isActive: true }, attributes: ['employeeId', 'name', 'section'], order: [['name', 'ASC']] });
    res.json({ employees: list.filter(e => e.employeeId !== req.employee.employeeId), isPM: await isPM(req.employee) });
  } catch (error) {
    console.error('Colleagues error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

module.exports.applyStatus = applyStatus;
module.exports.returnProgress = returnProgress;
module.exports.readReturn = readReturn;
