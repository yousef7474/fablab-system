// Task assignment workflow shared by the manager (taskController), the
// employee / project manager (employeeController) and the overdue
// scheduler (taskReminderScheduler):
//   • who assigned a task (manager / PM / colleague / self) and who must
//     hear about its updates — «الإشعارات» feeds + emails
//   • accept / reject, per-day checks of multi-day tasks
//   • «متأخرة»: open tasks whose end (date + time, Riyadh) has passed
//   • one JSON shape for a task row in every client list
const path = require('path');
const sgMail = require('@sendgrid/mail');
const { Op } = require('sequelize');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
if (process.env.SENDGRID_API_KEY) sgMail.setApiKey(process.env.SENDGRID_API_KEY);

const lazy = () => require('../models');

// ─────────────── Labels ───────────────

const STATUS_AR = {
  pending: 'لم تبدأ', in_progress: 'قيد التنفيذ', completed: 'مكتملة', overdue: 'متأخرة',
  cancelled: 'ملغاة', uncompleted: 'غير مكتملة', pending_review: 'بانتظار المراجعة'
};
const ACCEPTANCE_AR = { awaiting: 'بانتظار الرد', accepted: 'مقبولة', rejected: 'مرفوضة' };
// The employee's own progress on a task only the assigner closes.
const PROGRESS_AR = { in_progress: 'قيد التنفيذ', pending_review: 'قيد المراجعة', overdue: 'متأخرة', completed: 'مكتملة' };
// A status nobody moves on from (the assigner may still change it).
const FINAL = ['completed', 'cancelled', 'uncompleted'];
const OPEN = ['pending', 'in_progress'];
const ALL_STATUSES = ['pending', 'in_progress', 'completed', 'cancelled', 'uncompleted', 'pending_review', 'overdue'];

const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ds = (d) => (d ? String(d instanceof Date ? d.toISOString() : d).slice(0, 10) : '');
const hm = (t) => (t ? String(t).slice(0, 5) : '');

// ─────────────── Riyadh clock ───────────────

const riyadhNow = () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
};

/** Every date of a task, start → end (inclusive). */
const taskDays = (t) => {
  const from = ds(t.dueDate); const to = ds(t.dueDateEnd) || from;
  if (!from) return [];
  const out = [];
  const d = new Date(`${from}T12:00:00Z`); const end = new Date(`${to < from ? from : to}T12:00:00Z`);
  while (d <= end && out.length < 400) { out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
  return out;
};

/** The end of the task has passed (its last day, at its end time or end of day). */
const isPastDue = (t, now = riyadhNow()) => {
  const end = ds(t.dueDateEnd) || ds(t.dueDate);
  if (!end) return false;
  if (end < now.date) return true;
  if (end > now.date) return false;
  const endTime = hm(t.dueTimeEnd) || hm(t.dueTime);
  return !!endTime && endTime <= now.time;
};

// ─────────────── Who assigned it ───────────────

const assignerOf = (t) => t.assignerType
  || (t.createdById ? 'admin' : t.createdByEmployeeId && t.createdByEmployeeId !== t.employeeId ? 'employee' : 'self');

/** Assigned by the manager or by project management (the PM). */
const byLead = (t) => ['admin', 'pm'].includes(assignerOf(t));

/** The employee says it is done but the assigner has not confirmed yet. */
const isAwaitingConfirmation = (t) => t.employeeProgress === 'completed' && !FINAL.includes(t.status)
  && (t.employeeCanChangeStatus === false || byLead(t));

/**
 * Finishing a task the manager / PM assigned after its deadline does not
 * close it: it stays «متأخرة», the completion waits for the assigner's
 * confirmation, and they (not the employee) hear about it.
 */
const finishesLate = (t, now = riyadhNow()) => byLead(t) && (t.status === 'overdue' || isPastDue(t, now));

/** Feeds that show an update about this task. */
const feedsOf = (t) => {
  const a = assignerOf(t);
  return a === 'admin' ? ['manager'] : ['manager', 'pm'];
};

/** The person to email about the employee's answer / progress (not for self tasks). */
const assignerContact = async (t) => {
  const { Admin, Employee } = lazy();
  const a = assignerOf(t);
  if (a === 'admin' && t.createdById) {
    const ad = await Admin.findByPk(t.createdById, { attributes: ['fullName', 'email'] });
    return ad ? { name: ad.fullName, email: ad.email, role: 'المدير' } : null;
  }
  if ((a === 'pm' || a === 'employee') && t.createdByEmployeeId && t.createdByEmployeeId !== t.employeeId) {
    const e = await Employee.findByPk(t.createdByEmployeeId, { attributes: ['name', 'email'] });
    return e ? { name: e.name, email: e.email, role: a === 'pm' ? 'مسؤول إدارة المشاريع' : 'زميلك' } : null;
  }
  return null;
};

// ─────────────── Notifications ───────────────

const notify = async (task, { type, title, body = null, actorName = null, tone = 'info', feeds = null }) => {
  try {
    const { Notification } = lazy();
    const list = feeds || feedsOf(task);
    await Notification.bulkCreate(list.map(audience => ({
      audience, type, title: String(title).slice(0, 300), body, taskId: task?.taskId || null,
      employeeId: task?.employeeId || null, actorName, tone
    })));
  } catch (err) {
    console.error('task notification failed:', err.message);
  }
};

// ─────────────── Email ───────────────

const mail = async (to, subject, bodyHtml, accent = '#EE2329') => {
  if (!to || !process.env.SENDGRID_API_KEY || !process.env.SENDGRID_FROM_EMAIL) return;
  try {
    await sgMail.send({
      to,
      from: { email: process.env.SENDGRID_FROM_EMAIL, name: process.env.SENDGRID_FROM_NAME || 'FABLAB Al-Ahsa' },
      subject,
      html: `<div dir="rtl" style="font-family:'Segoe UI',Tahoma,Arial,sans-serif;background:#f4f6fb;padding:24px;color:#0f172a">
        <div style="max-width:620px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 6px 24px rgba(15,23,42,.10)">
          <div style="background:linear-gradient(135deg,${accent},#0f172a);color:#fff;padding:20px 24px">
            <div style="font-size:12px;opacity:.85">FABLAB الأحساء · المهام</div>
            <div style="font-size:19px;font-weight:800;margin-top:4px">${esc(subject)}</div>
          </div>
          <div style="padding:20px 24px;font-size:14px;line-height:1.85">${bodyHtml}
            <p style="margin:18px 0 0;color:#64748b;font-size:12.5px">فريق فاب لاب الأحساء</p>
          </div>
        </div></div>`
    });
  } catch (err) {
    console.error('task email failed:', err?.response?.body || err.message);
  }
};

const whenText = (t) => {
  const from = ds(t.dueDate); const to = ds(t.dueDateEnd);
  const range = to && to !== from ? `${from} → ${to}` : from;
  const time = hm(t.dueTime) ? ` · ${hm(t.dueTime)}${hm(t.dueTimeEnd) ? ` – ${hm(t.dueTimeEnd)}` : ''}` : '';
  return `${range}${time}`;
};
const taskBox = (t, accent = '#EE2329') => `
  <div style="background:#f8fafc;border-inline-start:4px solid ${accent};padding:12px 16px;border-radius:8px;margin:12px 0">
    <div style="font-size:16px;font-weight:800">${esc(t.title)}</div>
    <div style="font-size:12.5px;color:#64748b;direction:ltr;text-align:right">📅 ${esc(whenText(t))}</div>
    ${t.description ? `<div style="font-size:13px;color:#475569;white-space:pre-wrap;margin-top:6px">${esc(t.description)}</div>` : ''}
  </div>`;
const quote = (label, text, color = '#1e40af', bg = '#eff6ff') => (text ? `
  <div style="background:${bg};border-inline-start:4px solid ${color};padding:10px 14px;border-radius:8px;margin:10px 0">
    <div style="font-size:12px;font-weight:800;color:${color};margin-bottom:2px">${esc(label)}</div>
    <div style="white-space:pre-wrap">${esc(text)}</div>
  </div>` : '');

/** Invitation to accept / reject (assigned by the manager, PM or a colleague). */
const emailAssigned = (t, employee, byName, byRole) => mail(employee?.email, `📋 مهمة جديدة بانتظار ردك: ${t.title}`, `
  <p>مرحباً <b>${esc(employee?.name)}</b>،</p>
  <p>أسند إليك <b>${esc(byName)}</b>${byRole ? ` (${esc(byRole)})` : ''} مهمة جديدة. افتح «المهام» في لوحة الموظف <b>واقبلها أو ارفضها</b> — عند الرفض اكتب السبب، ويمكنك إضافة ملاحظات في الحالتين.</p>
  ${taskBox(t)}
  ${quote('ملاحظات', t.notes)}
  ${t.employeeCanChangeStatus === false ? '<p style="color:#b45309">تُغيَّر حالة هذه المهمة من قبل من أسندها فقط.</p>' : ''}`);

/** The employee's answer → the assigner. */
const emailResponse = async (t, employeeName) => {
  const to = await assignerContact(t);
  if (!to?.email) return;
  const ok = t.acceptance === 'accepted';
  await mail(to.email, `${ok ? '✓ قبول' : '✗ رفض'} مهمة — ${employeeName}: ${t.title}`, `
    <p>مرحباً <b>${esc(to.name)}</b>،</p>
    <p>${ok ? 'قبِل' : 'رفض'} <b>${esc(employeeName)}</b> المهمة التي أسندتها له.</p>
    ${taskBox(t, ok ? '#16a34a' : '#dc2626')}
    ${quote('سبب الرفض', ok ? null : t.responseReason, '#b91c1c', '#fef2f2')}
    ${quote('ملاحظات الموظف', t.responseNote)}`, ok ? '#16a34a' : '#dc2626');
};

/** A status change by the employee → the assigner. */
const emailStatus = async (t, employeeName, prev) => {
  const to = await assignerContact(t);
  if (!to?.email) return;
  const color = t.status === 'completed' ? '#16a34a' : t.status === 'in_progress' ? '#2563eb' : '#b45309';
  await mail(to.email, `📋 ${employeeName}: ${STATUS_AR[t.status] || t.status} — ${t.title}`, `
    <p>مرحباً <b>${esc(to.name)}</b>،</p>
    <p>غيّر <b>${esc(employeeName)}</b> حالة المهمة من «${esc(STATUS_AR[prev] || prev)}» إلى <b style="color:${color}">«${esc(STATUS_AR[t.status] || t.status)}»</b>.</p>
    ${taskBox(t, color)}
    ${quote('ملاحظة', t.statusNote)}`, color);
};

/** The employee's progress on a task only the assigner closes → the assigner. */
const emailProgress = async (t, employeeName) => {
  const to = await assignerContact(t);
  if (!to?.email) return;
  const done = t.employeeProgress === 'completed';
  const color = done ? '#16a34a' : t.employeeProgress === 'overdue' ? '#dc2626' : '#2563eb';
  await mail(to.email, `${done ? '✓ بانتظار تأكيدك' : '📋'} ${employeeName}: ${PROGRESS_AR[t.employeeProgress] || t.employeeProgress} — ${t.title}`, `
    <p>مرحباً <b>${esc(to.name)}</b>،</p>
    <p>حدّث <b>${esc(employeeName)}</b> حالته في المهمة إلى <b style="color:${color}">«${esc(PROGRESS_AR[t.employeeProgress] || t.employeeProgress)}»</b>.</p>
    ${done ? '<p>تحقق من إنجازها، ثم أكّد الإكمال النهائي أو أعدها له من «المهام».</p>' : ''}
    ${taskBox(t, color)}
    ${quote('ملاحظة الموظف', t.employeeProgressNote)}`, color);
};

/** The assigner sent a reported completion back → the employee. */
const emailProgressReturn = (t, employee, by) => mail(employee?.email, `↩ لم تكتمل بعد: ${t.title}`, `
  <p>مرحباً <b>${esc(employee?.name)}</b>،</p>
  <p>راجع <b>${esc(by)}</b> المهمة التي أبلغت بإكمالها، وأعادها لك لأنها لم تكتمل بعد.</p>
  ${taskBox(t, '#b45309')}
  ${quote('الملاحظات', t.completionReturnNote, '#b45309', '#fffbeb')}
  <p>أكملها ثم حدّث حالتك إلى «مكتملة» من «المهام» في لوحة الموظف.</p>`, '#b45309');

/** «متأخرة» on a task the manager / PM assigned → them, not the employee. */
const emailOverdueLead = (t, to, employee) => mail(to?.email, `⏰ مهمة متأخرة: ${t.title} — ${employee?.name || 'الموظف'}`, `
  <p>مرحباً <b>${esc(to?.name)}</b>،</p>
  <p>انتهى موعد المهمة التي أسندتها إلى <b>${esc(employee?.name || 'الموظف')}</b> ولم تُسجَّل مكتملة، فأصبحت حالتها <b style="color:#b45309">«متأخرة»</b>. تبقى كذلك حتى تؤكد إكمالها من «المهام».</p>
  ${taskBox(t, '#b45309')}`, '#b45309');

/** A late task finished by the employee, still unconfirmed → the assigner, once a day. */
const emailConfirmReminder = (t, to, employee) => mail(to?.email, `⏳ تذكير: ${employee?.name || 'الموظف'} أنهى مهمة متأخرة بانتظار تأكيدك — ${t.title}`, `
  <p>مرحباً <b>${esc(to?.name)}</b>،</p>
  <p>أبلغ <b>${esc(employee?.name || 'الموظف')}</b> بإنجاز هذه المهمة بعد موعدها، وما زالت <b style="color:#b45309">«متأخرة»</b> بانتظار تأكيدك. أكّد الإكمال النهائي أو أعدها له («لم تكتمل بعد») من «المهام».</p>
  ${taskBox(t, '#b45309')}
  ${quote('ملاحظة الموظف', t.employeeProgressNote)}`, '#b45309');

/** «متأخرة» → the employee (their own / a colleague's task). */
const emailOverdue = (t, employee) => mail(employee?.email, `⏰ مهمة متأخرة: ${t.title}`, `
  <p>مرحباً <b>${esc(employee?.name)}</b>،</p>
  <p>انتهى الموعد المحدد لهذه المهمة ولم تُسجَّل مكتملة بعد، فأصبحت حالتها <b style="color:#b45309">«متأخرة»</b>. أكملها وحدّث حالتها من «المهام» في لوحة الموظف.</p>
  ${taskBox(t, '#b45309')}`, '#b45309');

// ─────────────── Overdue ───────────────

/** Marks every open, past-due task «متأخرة»; emails the employee and notifies the feeds once. */
const markOverdue = async () => {
  const { Task, Employee } = lazy();
  const now = riyadhNow();
  const rows = await Task.findAll({
    where: {
      status: { [Op.in]: OPEN },
      acceptance: { [Op.ne]: 'rejected' },
      [Op.and]: [
        { [Op.or]: [{ dueDateEnd: { [Op.lte]: now.date } }, { dueDateEnd: null, dueDate: { [Op.lte]: now.date } }] },
        // Reported done and waiting for the assigner's confirmation: not late.
        { [Op.or]: [{ employeeProgress: null }, { employeeProgress: { [Op.ne]: 'completed' } }] }
      ]
    },
    include: [{ model: Employee, as: 'assignee', attributes: ['employeeId', 'name', 'email'] }]
  });
  let n = 0;
  for (const t of rows) {
    if (!isPastDue(t, now)) continue;
    const first = !t.overdueNotifiedAt;
    await t.update({ status: 'overdue', overdueNotifiedAt: t.overdueNotifiedAt || new Date() });
    n++;
    if (first) {
      // Assigned by the manager / PM: the reminder is theirs, not the employee's.
      if (byLead(t)) assignerContact(t).then(to => emailOverdueLead(t, to, t.assignee)).catch(() => {});
      else emailOverdue(t, t.assignee).catch(() => {});
      notify(t, { type: 'task_overdue', tone: 'bad', actorName: t.assignee?.name, title: `⏰ مهمة متأخرة: ${t.title}`, body: `${t.assignee?.name || 'الموظف'} — انتهى موعدها ${whenText(t)} ولم تكتمل.` });
    }
  }
  return n;
};

/** Late tasks the employee finished, unconfirmed for a day: remind the assigner (once a day). */
const remindLeads = async () => {
  const { Task, Employee } = lazy();
  const dayAgo = new Date(Date.now() - 24 * 3600e3);
  const rows = await Task.findAll({
    where: {
      status: 'overdue', employeeProgress: 'completed', acceptance: { [Op.ne]: 'rejected' },
      employeeProgressAt: { [Op.lte]: dayAgo },
      [Op.or]: [{ leadRemindedAt: null }, { leadRemindedAt: { [Op.lte]: dayAgo } }]
    },
    include: [{ model: Employee, as: 'assignee', attributes: ['employeeId', 'name', 'email'] }],
    limit: 200
  });
  let n = 0;
  for (const t of rows) {
    if (!byLead(t)) continue;
    await t.update({ leadRemindedAt: new Date() });
    n++;
    assignerContact(t).then(to => emailConfirmReminder(t, to, t.assignee)).catch(() => {});
    notify(t, {
      type: 'task_confirm_reminder', tone: 'warn', actorName: t.assignee?.name,
      title: `⏳ تذكير: ${t.assignee?.name || 'الموظف'} أنهى «${t.title}» بعد موعدها — بانتظار تأكيدك`,
      body: 'تبقى «متأخرة» حتى تؤكد الإكمال أو تعيدها له من «المهام».'
    });
  }
  return n;
};

// ─────────────── JSON for the clients ───────────────

const shape = (t, { co = [], viewerId = null } = {}) => {
  const days = taskDays(t);
  const checks = t.dayChecks && typeof t.dayChecks === 'object' ? t.dayChecks : {};
  const startDate = ds(t.dueDate); const endDate = ds(t.dueDateEnd) || startDate;
  return {
    taskId: t.taskId,
    groupId: t.groupId || null,
    title: t.title,
    description: t.description,
    priority: t.priority,
    status: t.status,
    section: t.section,
    notes: t.notes,
    employeeId: t.employeeId,
    assignee: t.assignee ? { employeeId: t.assignee.employeeId, name: t.assignee.name, email: t.assignee.email, section: t.assignee.section } : undefined,
    creator: t.creator || null,
    employeeCreator: t.employeeCreator || null,
    createdById: t.createdById,
    createdByEmployeeId: t.createdByEmployeeId,
    assignerType: assignerOf(t),
    selfCreated: !!viewerId && t.createdByEmployeeId === viewerId && t.employeeId === viewerId,
    acceptance: t.acceptance || 'accepted',
    responseReason: t.responseReason,
    responseNote: t.responseNote,
    respondedAt: t.respondedAt,
    employeeCanChangeStatus: t.employeeCanChangeStatus !== false,
    employeeProgress: t.employeeProgress || null,
    employeeProgressAt: t.employeeProgressAt || null,
    employeeProgressNote: t.employeeProgressNote || null,
    // Reported done, the assigner has not confirmed yet.
    awaitingConfirmation: isAwaitingConfirmation(t),
    // Finished after its deadline (the manager / PM confirmed it late, or it
    // is still «متأخرة» waiting for them).
    completedLate: t.status === 'completed' && !!t.overdueNotifiedAt,
    completionReturnNote: t.completionReturnNote || null,
    completionReturnedAt: t.completionReturnedAt || null,
    statusNote: t.statusNote,
    startDate,
    endDate,
    dueDate: startDate,
    dueDateEnd: ds(t.dueDateEnd) || null,
    dueTime: hm(t.dueTime) || null,
    dueTimeEnd: hm(t.dueTimeEnd) || null,
    blocksCalendar: !!t.blocksCalendar,
    dayCount: days.length,
    days: days.map(d => ({ date: d, done: !!checks[d]?.done })),
    daysDone: days.filter(d => checks[d]?.done).length,
    coAssignees: co.filter(x => x.taskId !== t.taskId).map(x => ({ taskId: x.taskId, employeeId: x.employeeId, name: x.assignee?.name || '', acceptance: x.acceptance || 'accepted', status: x.status })),
    createdAt: t.createdAt,
    updatedAt: t.updatedAt
  };
};

/** Co-assignee rows for a list of tasks (same groupId), keyed by groupId. */
const groupsOf = async (tasks) => {
  const { Task, Employee } = lazy();
  const ids = [...new Set(tasks.map(t => t.groupId).filter(Boolean))];
  if (!ids.length) return {};
  const rows = await Task.findAll({
    where: { groupId: { [Op.in]: ids } },
    attributes: ['taskId', 'groupId', 'employeeId', 'acceptance', 'status'],
    include: [{ model: Employee, as: 'assignee', attributes: ['name'] }]
  });
  const by = {};
  rows.forEach(r => { (by[r.groupId] = by[r.groupId] || []).push(r); });
  return by;
};

/** Booking block on by default when a time range is given. */
const blocksByDefault = (body) => (body.blocksCalendar !== undefined ? !!body.blocksCalendar : !!(body.dueTime && body.dueTimeEnd));

module.exports = {
  STATUS_AR, ACCEPTANCE_AR, PROGRESS_AR, FINAL, OPEN, ALL_STATUSES,
  riyadhNow, taskDays, isPastDue, assignerOf, feedsOf, assignerContact, byLead, isAwaitingConfirmation, finishesLate,
  notify, mail, whenText, emailAssigned, emailResponse, emailStatus, emailOverdue, emailOverdueLead, emailProgress, emailProgressReturn,
  markOverdue, remindLeads, shape, groupsOf, blocksByDefault, ds, hm
};
