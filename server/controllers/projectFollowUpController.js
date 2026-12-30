// متابعة المشاريع المدعومة وقصص النجاح.
//
// After the manager accepts a project support request he assigns it to a
// staff member (the section's officer). The employee first prepares the
// execution plan — steps, duration, material cost, needs — and sends it to
// the manager, who approves it or returns it with notes. Once approved the
// employee executes and documents the project step by step (notes + files);
// every step reaches the manager at once. When the project ends the
// employee closes it with the outcome and its proof (photos, files), and the
// manager approves it as a success story (قصة نجاح — with its poster), asks
// for more, or closes it. Everything waiting for the manager is in «دعم
// تنفيذ المشاريع» under «الاعتمادات والطلبات».
const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const { ProjectSupportRequest, ProjectFollowUpEntry, ProjectFollowUpFile, ProjectFinanceRequest, Employee, Notification } = require('../models');
const { sendMail, commentBox, esc } = require('./reviewFlow');
const { canMail } = require('../utils/onlineMeetingEmail');
const { formatRequestNumber } = require('./projectSupportRequestController');
const autoPoints = require('../utils/autoPoints');

const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_FILES_PER_ENTRY = 10;
const TAG = 'متابعة المشاريع المدعومة';
const STATUSES = ['planning', 'plan_review', 'active', 'completed', 'success', 'closed'];

const bad = (res, status, message, messageAr, extra = {}) => res.status(status).json({ message, messageAr, ...extra });
const fail = (res, fn) => (err) => { console.error(`followup ${fn}:`, err); res.status(500).json({ message: 'Server error', messageAr: 'حدث خطأ في الخادم' }); };
const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const who = (r) => `${r.firstName || ''}${r.lastName ? ' ' + r.lastName : ''}`.trim();
const mgrName = (req) => req.admin?.fullName || req.admin?.username || 'المدير';
const notify = (o) => Notification.create({ audience: 'manager', ...o, title: String(o.title).slice(0, 300) }).catch(() => {});
const mailEmployee = (emp, subject, html) => { if (emp && canMail(emp.email)) sendMail(TAG, emp.email, subject, html); };

// The fields both sides see (no attachments of the original request).
const SUMMARY = [
  'requestId', 'requestNumber', 'firstName', 'lastName', 'email', 'phoneNumber', 'city', 'projectTitle', 'supportTypes', 'description',
  'withCode', 'source', 'sourceRef', 'engineerName', 'approvalStatus', 'approvedAt', 'managerName', 'managerResponse',
  'followEmployeeId', 'followEmployeeName', 'followAssignedAt', 'followAssignedBy', 'followNote', 'followStatus',
  'followOutcome', 'followAwards', 'followCompletedAt', 'followReturnNote', 'followClosedNote',
  'successTitle', 'successStory', 'successAt', 'successBy', 'createdAt', 'updatedAt',
  'followPlan', 'followPlanNote', 'followPlanApprovedAt', 'followPlanApprovedBy', 'followPlanHistory'
];

// ── The execution plan ──
const num = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : 0; };
const ymd = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '');
const daysBetween = (a, b) => (a && b ? Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5) + 1 : 0);
// The plan as sent: cleaned, its total cost and duration computed.
const cleanPlan = (p) => {
  const steps = (Array.isArray(p?.steps) ? p.steps : []).slice(0, 40).map((s, i) => ({
    id: str(s?.id, 40) || `s${i + 1}`, title: str(s?.title, 300), desc: str(s?.desc, 2000), days: Math.round(num(s?.days))
  })).filter(s => s.title || s.desc || s.days);
  const costs = (Array.isArray(p?.costs) ? p.costs : []).slice(0, 60).map((c, i) => ({
    id: str(c?.id, 40) || `c${i + 1}`, item: str(c?.item, 300), qty: num(c?.qty) || (c?.item ? 1 : 0), unitCost: num(c?.unitCost)
  })).filter(c => c.item || c.unitCost);
  const startDate = ymd(p?.startDate);
  const endDate = ymd(p?.endDate);
  const total = Math.round(costs.reduce((a, c) => a + c.qty * c.unitCost, 0) * 100) / 100;
  return { steps, costs, startDate, endDate, durationDays: daysBetween(startDate, endDate), needs: str(p?.needs, 5000), notes: str(p?.notes, 5000), total };
};
// What a plan still lacks before it can be sent (Arabic list).
const planMissing = (p) => {
  const out = [];
  if (!p.steps.length) out.push('خطوات التنفيذ (خطوة واحدة على الأقل)');
  else if (p.steps.some(s => !s.title)) out.push('عنوان كل خطوة');
  if (!p.startDate || !p.endDate) out.push('تاريخ البداية والنهاية');
  else if (p.endDate < p.startDate) out.push('تاريخ نهاية بعد تاريخ البداية');
  if (p.costs.some(c => !c.item)) out.push('اسم كل بند في التكلفة');
  if (!p.needs && !p.costs.length) out.push('الاحتياجات أو التكلفة المادية');
  return out;
};
const pushHistory = (r, h) => [...(Array.isArray(r.followPlanHistory) ? r.followPlanHistory : []), { at: new Date().toISOString(), ...h }].slice(-50);
const sar = (n) => `${Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })} ريال`;

// Entry counts, the latest entry and the manager's unread count per request.
const withStats = async (rows) => {
  const ids = rows.map(r => r.requestId);
  const entries = ids.length ? await ProjectFollowUpEntry.findAll({
    where: { requestId: ids }, attributes: ['entryId', 'requestId', 'kind', 'title', 'createdAt', 'seenByManagerAt', 'authorName'], order: [['createdAt', 'DESC']]
  }) : [];
  const money = await require('./projectFinanceController').statsFor(ids);
  const hand = await require('./projectHandoverController').statsFor(ids);
  return rows.map(r => {
    const mine = entries.filter(e => e.requestId === r.requestId);
    const j = r.toJSON ? r.toJSON() : r;
    delete j.files;
    return {
      ...j,
      number: formatRequestNumber(r.requestNumber),
      steps: mine.filter(e => e.kind === 'step').length,
      results: mine.filter(e => e.kind === 'result').length,
      unread: mine.filter(e => !e.seenByManagerAt).length,
      ...(money[r.requestId] || {}),
      handover: hand[r.requestId] || null,
      last: mine[0] ? { title: mine[0].title, kind: mine[0].kind, at: mine[0].createdAt, by: mine[0].authorName } : null
    };
  });
};

const entriesOf = (requestId) => ProjectFollowUpEntry.findAll({ where: { requestId }, order: [['createdAt', 'ASC']] });

const sendFile = (res, f) => {
  res.set('Content-Type', f.mime || 'application/octet-stream');
  res.set('Content-Disposition', `attachment; filename="file"; filename*=UTF-8''${encodeURIComponent(f.name)}`);
  res.send(Buffer.from(f.content));
};

// ═════════════════════ Manager ═════════════════════

// GET /admin?scope=unassigned|active|completed|success|closed|all
exports.adminList = async (req, res) => {
  try {
    const where = { approvalStatus: 'approved' };
    const scope = String(req.query.scope || 'all');
    if (scope === 'unassigned') where.followEmployeeId = null;
    else if (STATUSES.includes(scope)) where.followStatus = scope;
    const rows = await ProjectSupportRequest.findAll({ where, attributes: SUMMARY, order: [['updatedAt', 'DESC']] });
    res.json(await withStats(rows));
  } catch (err) { fail(res, 'adminList')(err); }
};

// GET /admin/counts — the tab badge: new entries + outcomes to approve +
// accepted projects nobody follows yet.
exports.adminCounts = async (req, res) => {
  try {
    const [unread, completed, unassigned, success, planReview, financePending] = await Promise.all([
      ProjectFollowUpEntry.count({ where: { seenByManagerAt: null } }),
      ProjectSupportRequest.count({ where: { approvalStatus: 'approved', followStatus: 'completed' } }),
      ProjectSupportRequest.count({ where: { approvalStatus: 'approved', followEmployeeId: null } }),
      ProjectSupportRequest.count({ where: { followStatus: 'success' } }),
      ProjectSupportRequest.count({ where: { approvalStatus: 'approved', followStatus: 'plan_review' } }),
      ProjectFinanceRequest.count({ where: { status: 'submitted' } })
    ]);
    res.set('Cache-Control', 'no-store');
    // waiting: what needs the manager's decision (the approvals hub).
    const waiting = completed + unassigned + planReview + financePending;
    res.json({ unread, completed, unassigned, success, planReview, financePending, waiting, badge: waiting + unread });
  } catch (err) { fail(res, 'adminCounts')(err); }
};

// GET /admin/employees — who can follow a project.
exports.adminEmployees = async (req, res) => {
  try {
    const list = await Employee.findAll({ where: { isActive: true }, attributes: ['employeeId', 'name', 'section'], order: [['name', 'ASC']] });
    res.json(list);
  } catch (err) { fail(res, 'adminEmployees')(err); }
};

// GET /admin/:id — the project, its entries; opening it marks them seen.
exports.adminGet = async (req, res) => {
  try {
    const r = await ProjectSupportRequest.findByPk(req.params.id, { attributes: SUMMARY });
    if (!r || r.approvalStatus !== 'approved') return bad(res, 404, 'Not found', 'المشروع غير موجود أو غير مقبول');
    const entries = await entriesOf(r.requestId);
    const unseen = entries.filter(e => !e.seenByManagerAt).map(e => e.entryId);
    if (unseen.length && req.query.peek !== '1') await ProjectFollowUpEntry.update({ seenByManagerAt: new Date() }, { where: { entryId: unseen } });
    const [row] = await withStats([r]);
    res.json({ ...row, entries, newEntries: unseen });
  } catch (err) { fail(res, 'adminGet')(err); }
};

// POST /admin/:id/assign { employeeId, note } — (re)assign the follow-up.
exports.adminAssign = async (req, res) => {
  try {
    const r = await ProjectSupportRequest.findByPk(req.params.id);
    if (!r) return bad(res, 404, 'Not found', 'الطلب غير موجود');
    if (r.approvalStatus !== 'approved') return bad(res, 409, 'Not accepted', 'يُسند المشروع للمتابعة بعد قبوله نهائيًا');
    if (['success', 'closed'].includes(r.followStatus)) return bad(res, 409, 'Closed', 'متابعة هذا المشروع مغلقة');
    const emp = req.body?.employeeId ? await Employee.findByPk(req.body.employeeId) : null;
    if (!emp || !emp.isActive) return bad(res, 400, 'Choose an active employee', 'اختر موظفًا نشطًا لمتابعة المشروع');
    const prevId = r.followEmployeeId;
    const note = str(req.body?.note, 3000) || null;
    await r.update({
      followEmployeeId: emp.employeeId,
      followEmployeeName: emp.name,
      followAssignedAt: new Date(),
      followAssignedBy: mgrName(req),
      followNote: note,
      // A new assignment starts with the execution plan.
      followStatus: r.followStatus || 'planning'
    });
    const no = formatRequestNumber(r.requestNumber);
    const title = r.projectTitle || who(r);
    if (prevId !== emp.employeeId) {
      mailEmployee(emp, `مشروع مدعوم أُسند إليك للمتابعة — ${title}`,
        `<p>مرحباً ${esc(emp.name)}،</p><p>أسند إليك <b>${esc(mgrName(req))}</b> متابعة المشروع المدعوم <b>«${esc(title)}»</b> (${no}) لصاحبه ${esc(who(r))}.</p>
         ${commentBox('ملاحظة المدير:', note)}
         <p>ابدأ بإعداد <b>خطة التنفيذ</b> من «متابعة المشاريع» في لوحة الموظف: خطوات التنفيذ ومدة كل خطوة، وتاريخ البداية والنهاية، والتكلفة المادية، وما يحتاجه المشروع — ثم ارفعها للمدير للاعتماد. بعد اعتمادها تبدأ التنفيذ وتوثّق كل خطوة بملاحظاتها وملفاتها أولًا بأول، وعند الانتهاء تُقفل المشروع برفع الإثباتات والصور ليعتمده المدير قصةَ نجاح.</p>`);
    }
    console.log(`followup ${no} assigned to ${emp.employeeId} by admin ${req.admin.adminId}`);
    const [row] = await withStats([await ProjectSupportRequest.findByPk(r.requestId, { attributes: SUMMARY })]);
    res.json({ ...row, messageAr: `أُسند المشروع إلى ${emp.name} للمتابعة` });
  } catch (err) { fail(res, 'adminAssign')(err); }
};

// POST /admin/:id/plan/approve { note } — the plan approved: execution starts.
// POST /admin/:id/plan/return { note } — back to the employee to fix it.
const planDecision = (approve) => async (req, res) => {
  try {
    const r = await ProjectSupportRequest.findByPk(req.params.id);
    if (!r || r.approvalStatus !== 'approved') return bad(res, 404, 'Not found', 'المشروع غير موجود');
    if (r.followStatus !== 'plan_review') return bad(res, 409, 'No plan waiting', 'لا توجد خطة تنفيذ بانتظار اعتمادك');
    const note = str(req.body?.note, 3000);
    if (!approve && !note) return bad(res, 400, 'Write what to fix', 'اكتب ما المطلوب تعديله في الخطة');
    const version = r.followPlan?.version || 1;
    await r.update(approve
      ? { followStatus: 'active', followPlanApprovedAt: new Date(), followPlanApprovedBy: mgrName(req), followPlanNote: null, followPlanHistory: pushHistory(r, { by: mgrName(req), action: 'approved', note: note || null, version }) }
      : { followStatus: 'planning', followPlanNote: note, followPlanHistory: pushHistory(r, { by: mgrName(req), action: 'returned', note, version }) });
    const emp = r.followEmployeeId ? await Employee.findByPk(r.followEmployeeId) : null;
    const title = r.projectTitle || who(r);
    const no = formatRequestNumber(r.requestNumber);
    if (approve) {
      mailEmployee(emp, `اعتُمدت خطة تنفيذ المشروع — ${title}`,
        `<p>مرحباً ${esc(emp?.name)}،</p><p>اعتمد <b>${esc(mgrName(req))}</b> خطة تنفيذ المشروع <b>«${esc(title)}»</b> (${no}). ابدأ التنفيذ ووثّق كل خطوة أولًا بأول من «متابعة المشاريع» في لوحة الموظف.</p>${commentBox('ملاحظة المدير:', note)}`);
    } else {
      mailEmployee(emp, `مطلوب تعديل خطة تنفيذ المشروع — ${title}`,
        `<p>مرحباً ${esc(emp?.name)}،</p><p>أعاد <b>${esc(mgrName(req))}</b> خطة تنفيذ المشروع <b>«${esc(title)}»</b> (${no}) لتعديلها:</p>${commentBox('المطلوب:', note)}<p>عدّلها من «متابعة المشاريع» في لوحة الموظف ثم أعد رفعها.</p>`);
    }
    const [row] = await withStats([await ProjectSupportRequest.findByPk(r.requestId, { attributes: SUMMARY })]);
    res.json({ ...row, messageAr: approve ? 'اعتُمدت خطة التنفيذ — يبدأ المسؤول التنفيذ' : 'أُعيدت الخطة للمسؤول لتعديلها' });
  } catch (err) { fail(res, approve ? 'planApprove' : 'planReturn')(err); }
};
exports.adminPlanApprove = planDecision(true);
exports.adminPlanReturn = planDecision(false);

// POST /admin/:id/success { title, story } — the documented outcome becomes a success story.
exports.adminSuccess = async (req, res) => {
  try {
    const r = await ProjectSupportRequest.findByPk(req.params.id);
    if (!r || r.approvalStatus !== 'approved') return bad(res, 404, 'Not found', 'المشروع غير موجود');
    if (r.followStatus !== 'completed' && r.followStatus !== 'success') {
      return bad(res, 409, 'Outcome not documented yet', 'يعتمد المدير قصة النجاح بعد أن يوثّق المسؤول نتائج المشروع والجوائز');
    }
    const title = str(req.body?.title, 300);
    const story = str(req.body?.story, 20000);
    if (!title || story.length < 20) return bad(res, 400, 'Title and story are required', 'اكتب عنوان قصة النجاح ونصّها (20 حرفًا على الأقل)');
    const first = r.followStatus !== 'success';
    await r.update({ followStatus: 'success', successTitle: title, successStory: story, successAt: first ? new Date() : r.successAt, successBy: mgrName(req), followReturnNote: null });
    if (first) {
      // One point to the officer who executed it (utils/autoPoints.js).
      const pointed = await autoPoints.awardProject({ r, title: r.projectTitle || who(r), number: formatRequestNumber(r.requestNumber), by: req.admin?.adminId || null, success: true });
      const emp = r.followEmployeeId ? await Employee.findByPk(r.followEmployeeId) : null;
      mailEmployee(emp, `اعتُمد المشروع قصة نجاح — ${title}`,
        `<p>مرحباً ${esc(emp?.name)}،</p><p>اعتمد <b>${esc(mgrName(req))}</b> المشروع <b>«${esc(r.projectTitle || who(r))}»</b> (${formatRequestNumber(r.requestNumber)}) الذي تابعته قصةَ نجاح بعنوان <b>«${esc(title)}»</b>. شكرًا لمتابعتك وتوثيقك.</p>${pointed ? '<p>⭐ أُضيفت نقطة إلى رصيدك في «التقييمات»: إتمام تنفيذ مشروع مسند.</p>' : ''}`);
    }
    const [row] = await withStats([await ProjectSupportRequest.findByPk(r.requestId, { attributes: SUMMARY })]);
    res.json({ ...row, messageAr: first ? 'اعتُمد المشروع قصةَ نجاح' : 'حُفظت قصة النجاح' });
  } catch (err) { fail(res, 'adminSuccess')(err); }
};

// POST /admin/:id/return { note } — back to the employee for more documentation.
exports.adminReturn = async (req, res) => {
  try {
    const r = await ProjectSupportRequest.findByPk(req.params.id);
    if (!r || r.approvalStatus !== 'approved') return bad(res, 404, 'Not found', 'المشروع غير موجود');
    if (r.followStatus !== 'completed') return bad(res, 409, 'Nothing to return', 'لا يوجد توثيق نتائج بانتظار اعتمادك');
    const note = str(req.body?.note, 3000);
    if (!note) return bad(res, 400, 'Write what is missing', 'اكتب ما المطلوب استكماله في التوثيق');
    await r.update({ followStatus: 'active', followReturnNote: note });
    const emp = r.followEmployeeId ? await Employee.findByPk(r.followEmployeeId) : null;
    mailEmployee(emp, `مطلوب استكمال توثيق المشروع — ${r.projectTitle || who(r)}`,
      `<p>مرحباً ${esc(emp?.name)}،</p><p>أعاد <b>${esc(mgrName(req))}</b> توثيق نتائج المشروع <b>«${esc(r.projectTitle || who(r))}»</b> (${formatRequestNumber(r.requestNumber)}) لاستكماله:</p>${commentBox('المطلوب:', note)}<p>افتح «متابعة المشاريع» في لوحة الموظف.</p>`);
    const [row] = await withStats([await ProjectSupportRequest.findByPk(r.requestId, { attributes: SUMMARY })]);
    res.json({ ...row, messageAr: 'أُعيد للمسؤول لاستكمال التوثيق' });
  } catch (err) { fail(res, 'adminReturn')(err); }
};

// POST /admin/:id/close { note } — ends the follow-up without a success story.
// POST /admin/:id/reopen — back to active (a closed or success project).
exports.adminClose = async (req, res) => {
  try {
    const r = await ProjectSupportRequest.findByPk(req.params.id);
    if (!r || r.approvalStatus !== 'approved') return bad(res, 404, 'Not found', 'المشروع غير موجود');
    if (!r.followEmployeeId) return bad(res, 409, 'Not assigned', 'أسند المشروع لمسؤول أولًا');
    const note = str(req.body?.note, 3000);
    if (!note) return bad(res, 400, 'Write why', 'اكتب سبب إغلاق المتابعة');
    // Closed after the officer delivered the outcome: the execution is
    // complete, so it earns its point; closed before (stopped): none.
    const delivered = r.followStatus === 'completed' || r.followStatus === 'success';
    await r.update({ followStatus: 'closed', followClosedNote: note });
    if (delivered) await autoPoints.awardProject({ r, title: r.projectTitle || who(r), number: formatRequestNumber(r.requestNumber), by: req.admin?.adminId || null, success: false });
    const [row] = await withStats([await ProjectSupportRequest.findByPk(r.requestId, { attributes: SUMMARY })]);
    res.json({ ...row, messageAr: 'أُغلقت متابعة المشروع' });
  } catch (err) { fail(res, 'adminClose')(err); }
};
exports.adminReopen = async (req, res) => {
  try {
    const r = await ProjectSupportRequest.findByPk(req.params.id);
    if (!r || r.approvalStatus !== 'approved' || !r.followEmployeeId) return bad(res, 404, 'Not found', 'المشروع غير موجود');
    await r.update({ followStatus: 'active', followClosedNote: null });
    // Back to execution: the point waits for the new completion.
    await autoPoints.revokeProject(r.requestId);
    const [row] = await withStats([await ProjectSupportRequest.findByPk(r.requestId, { attributes: SUMMARY })]);
    res.json({ ...row, messageAr: 'أُعيد فتح متابعة المشروع' });
  } catch (err) { fail(res, 'adminReopen')(err); }
};

exports.adminFile = async (req, res) => {
  try {
    const f = await ProjectFollowUpFile.findByPk(req.params.fileId);
    if (!f) return bad(res, 404, 'File not found', 'الملف غير موجود');
    sendFile(res, f);
  } catch (err) { fail(res, 'adminFile')(err); }
};

// ═════════════════════ Employee ═════════════════════

const mine = (req) => ProjectSupportRequest.findOne({ where: { requestId: req.params.id, followEmployeeId: req.employee.employeeId, approvalStatus: 'approved' } });

// GET /mine — the projects assigned to me.
exports.myList = async (req, res) => {
  try {
    const rows = await ProjectSupportRequest.findAll({
      where: { followEmployeeId: req.employee.employeeId, approvalStatus: 'approved' },
      attributes: SUMMARY, order: [['updatedAt', 'DESC']]
    });
    res.set('Cache-Control', 'no-store');
    res.json(await withStats(rows));
  } catch (err) { fail(res, 'myList')(err); }
};

// GET /mine/:id — the project (with the original request's attachment names) and its entries.
exports.myGet = async (req, res) => {
  try {
    const r = await mine(req);
    if (!r) return bad(res, 404, 'Not found', 'المشروع غير موجود أو لم يُسند إليك');
    const [row] = await withStats([r]);
    const requestFiles = (r.files || []).map((f, index) => ({ index, fileName: f.fileName, fileSize: f.fileSize }));
    res.json({ ...row, requestFiles, entries: await entriesOf(r.requestId) });
  } catch (err) { fail(res, 'myGet')(err); }
};

// GET /mine/:id/request-files/:index — an attachment of the original request.
exports.myRequestFile = async (req, res) => {
  try {
    const r = await mine(req);
    const f = r && (r.files || [])[Number(req.params.index)];
    if (!f) return bad(res, 404, 'File not found', 'الملف غير موجود');
    res.set('Content-Type', f.fileType && f.fileType.includes('/') ? f.fileType : 'application/octet-stream');
    res.set('Content-Disposition', `attachment; filename="file"; filename*=UTF-8''${encodeURIComponent(f.fileName || 'file')}`);
    res.send(Buffer.from(f.fileData || '', 'base64'));
  } catch (err) { fail(res, 'myRequestFile')(err); }
};

const OPEN = (r) => !['success', 'closed'].includes(r.followStatus);

// POST /mine/:id/files — raw body; name in X-File-Name (URI-encoded), type in X-File-Type.
exports.myUpload = async (req, res) => {
  try {
    const r = await mine(req);
    if (!r) return bad(res, 404, 'Not found', 'المشروع غير موجود أو لم يُسند إليك');
    if (!OPEN(r)) return bad(res, 409, 'Closed', 'متابعة هذا المشروع مغلقة');
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || !buf.length) return bad(res, 400, 'Empty file', 'الملف فارغ');
    if (buf.length > MAX_FILE_BYTES) return bad(res, 413, 'File too large', `الملف أكبر من ${MAX_FILE_BYTES / 1048576} MB`);
    let name = 'file';
    try { name = decodeURIComponent(String(req.get('X-File-Name') || 'file')); } catch { /* keep default */ }
    const f = await ProjectFollowUpFile.create({
      requestId: r.requestId, name: name.slice(0, 250), mime: String(req.get('X-File-Type') || 'application/octet-stream').slice(0, 120),
      size: buf.length, content: buf, uploadedBy: req.employee.employeeId
    });
    res.status(201).json({ fileId: f.fileId, name: f.name, size: f.size, mime: f.mime });
  } catch (err) { fail(res, 'myUpload')(err); }
};

exports.myFile = async (req, res) => {
  try {
    const f = await ProjectFollowUpFile.findByPk(req.params.fileId);
    const r = f && await ProjectSupportRequest.findOne({ where: { requestId: f.requestId, followEmployeeId: req.employee.employeeId }, attributes: ['requestId'] });
    if (!f || !r) return bad(res, 404, 'File not found', 'الملف غير موجود');
    sendFile(res, f);
  } catch (err) { fail(res, 'myFile')(err); }
};

// Attach uploaded, not-yet-attached files of this project to an entry.
const attach = async (r, fileIds, entryId, transaction) => {
  const ids = (Array.isArray(fileIds) ? fileIds : []).filter(x => typeof x === 'string').slice(0, MAX_FILES_PER_ENTRY);
  if (!ids.length) return [];
  const rows = await ProjectFollowUpFile.findAll({ where: { fileId: ids, requestId: r.requestId, entryId: null, attachedTo: null }, attributes: ['fileId', 'name', 'mime', 'size'], transaction });
  if (rows.length) await ProjectFollowUpFile.update({ entryId }, { where: { fileId: rows.map(f => f.fileId) }, transaction });
  return rows.map(f => ({ fileId: f.fileId, name: f.name, mime: f.mime, size: f.size }));
};

// PUT /mine/:id/plan { plan } — save the execution plan (a draft).
// POST /mine/:id/plan/submit { plan } — send it to the manager.
const savePlan = (submit) => async (req, res) => {
  try {
    const r = await mine(req);
    if (!r) return bad(res, 404, 'Not found', 'المشروع غير موجود أو لم يُسند إليك');
    if (r.followStatus !== 'planning') {
      return bad(res, 409, 'Not planning', r.followStatus === 'plan_review' ? 'الخطة مرسلة وبانتظار اعتماد المدير' : 'اعتُمدت خطة هذا المشروع');
    }
    const plan = cleanPlan(req.body?.plan || {});
    const prev = r.followPlan || {};
    const version = (prev.version || 0) + (submit ? 1 : 0);
    if (submit) {
      const missing = planMissing(plan);
      if (missing.length) return bad(res, 400, 'The plan is incomplete', `أكمل في الخطة قبل رفعها: ${missing.join('، ')}`, { missing });
    }
    const followPlan = { ...plan, version: submit ? version : (prev.version || 0), submittedAt: submit ? new Date().toISOString() : (prev.submittedAt || null) };
    await r.update(submit
      ? { followPlan, followStatus: 'plan_review', followPlanHistory: pushHistory(r, { by: req.employee.name, action: 'submitted', version }) }
      : { followPlan });
    if (submit) {
      const no = formatRequestNumber(r.requestNumber);
      notify({ type: 'psr_plan_review', tone: 'warn', actorName: req.employee.name, employeeId: req.employee.employeeId,
        title: `${req.employee.name} رفع خطة تنفيذ المشروع ${no} — بانتظار اعتمادك`,
        body: `«${r.projectTitle || who(r)}» — ${plan.steps.length} ${plan.steps.length === 1 ? 'خطوة' : 'خطوات'} · ${plan.durationDays} يومًا · التكلفة ${sar(plan.total)}. راجعها من «الاعتمادات والطلبات ← دعم تنفيذ المشاريع».` });
    }
    const [row] = await withStats([await ProjectSupportRequest.findByPk(r.requestId, { attributes: SUMMARY })]);
    res.json({ ...row, messageAr: submit ? 'رُفعت خطة التنفيذ للمدير للاعتماد' : 'حُفظت الخطة' });
  } catch (err) { fail(res, submit ? 'planSubmit' : 'planSave')(err); }
};
exports.mySavePlan = savePlan(false);
exports.mySubmitPlan = savePlan(true);

// POST /mine/:id/entries { title, body, stepDate, fileIds } — a documented step.
exports.myAddStep = async (req, res) => {
  try {
    const r = await mine(req);
    if (!r) return bad(res, 404, 'Not found', 'المشروع غير موجود أو لم يُسند إليك');
    if (!OPEN(r)) return bad(res, 409, 'Closed', 'متابعة هذا المشروع مغلقة');
    if (r.followStatus === 'completed') return bad(res, 409, 'Waiting for the manager', 'وُثّقت نتائج المشروع وهي بانتظار اعتماد المدير');
    if (r.followStatus === 'planning' || r.followStatus === 'plan_review') return bad(res, 409, 'Plan first', 'يبدأ توثيق خطوات التنفيذ بعد اعتماد المدير لخطة التنفيذ');
    const title = str(req.body?.title, 300);
    const body = str(req.body?.body, 10000);
    if (!title) return bad(res, 400, 'Title required', 'اكتب عنوان الخطوة');
    if (!body && !(req.body?.fileIds || []).length) return bad(res, 400, 'Notes or files required', 'اكتب ملاحظات الخطوة أو أرفق ملفًا يوثّقها');
    const stepDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body?.stepDate || '')) ? req.body.stepDate : null;
    const entry = await sequelize.transaction(async (transaction) => {
      const e = await ProjectFollowUpEntry.create({ requestId: r.requestId, employeeId: req.employee.employeeId, authorName: req.employee.name, kind: 'step', title, body: body || null, stepDate, files: [] }, { transaction });
      const files = await attach(r, req.body?.fileIds, e.entryId, transaction);
      if (files.length) await e.update({ files }, { transaction });
      return e;
    });
    const no = formatRequestNumber(r.requestNumber);
    notify({ type: 'psr_follow_step', tone: 'info', actorName: req.employee.name, employeeId: req.employee.employeeId,
      title: `${req.employee.name} وثّق خطوة في المشروع ${no}: ${title}`, body: `«${r.projectTitle || who(r)}»${body ? ` — ${body.slice(0, 240)}` : ''}` });
    res.status(201).json(entry);
  } catch (err) { fail(res, 'myAddStep')(err); }
};

// POST /mine/:id/complete { outcome, awards, fileIds } — the project ended:
// its results, wins and awards (with proof) go to the manager.
exports.myComplete = async (req, res) => {
  try {
    const r = await mine(req);
    if (!r) return bad(res, 404, 'Not found', 'المشروع غير موجود أو لم يُسند إليك');
    if (r.followStatus !== 'active') return bad(res, 409, 'Not active', r.followStatus === 'completed' ? 'وُثّقت النتائج وهي بانتظار اعتماد المدير' : 'متابعة هذا المشروع مغلقة');
    const outcome = str(req.body?.outcome, 10000);
    const awards = str(req.body?.awards, 5000);
    if (outcome.length < 20) return bad(res, 400, 'Describe the outcome', 'اكتب ملخص نتائج المشروع وما تحقق (20 حرفًا على الأقل)');
    if (!(req.body?.fileIds || []).length) return bad(res, 400, 'Attach the proof', 'أرفق إثباتات التسليم وصور المشروع النهائية (ملف واحد على الأقل)');
    await sequelize.transaction(async (transaction) => {
      const e = await ProjectFollowUpEntry.create({
        requestId: r.requestId, employeeId: req.employee.employeeId, authorName: req.employee.name, kind: 'result',
        title: awards ? 'تسليم المشروع — النتائج والجوائز' : 'تسليم المشروع وإقفاله', body: [outcome, awards ? `الجوائز والإنجازات:\n${awards}` : ''].filter(Boolean).join('\n\n'), files: []
      }, { transaction });
      const files = await attach(r, req.body?.fileIds, e.entryId, transaction);
      if (files.length) await e.update({ files }, { transaction });
      await r.update({ followStatus: 'completed', followOutcome: outcome, followAwards: awards || null, followCompletedAt: new Date(), followReturnNote: null }, { transaction });
    });
    const no = formatRequestNumber(r.requestNumber);
    notify({ type: 'psr_follow_done', tone: 'warn', actorName: req.employee.name, employeeId: req.employee.employeeId,
      title: `${req.employee.name} أقفل المشروع ${no} وسلّمه${awards ? ' مع الجوائز' : ''} — بانتظار اعتمادك`, body: `«${r.projectTitle || who(r)}» — راجعه من «الاعتمادات والطلبات ← دعم تنفيذ المشاريع» واعتمده قصةَ نجاح أو أعده للاستكمال.` });
    const [row] = await withStats([await ProjectSupportRequest.findByPk(r.requestId, { attributes: SUMMARY })]);
    res.json({ ...row, messageAr: 'أُقفل المشروع وأُرسل للمدير ليعتمده قصةَ نجاح' });
  } catch (err) { fail(res, 'myComplete')(err); }
};

// DELETE /mine/:id/entries/:entryId — a step entered by mistake (while
// the follow-up is open); its files go with it.
exports.myDeleteEntry = async (req, res) => {
  try {
    const r = await mine(req);
    if (!r) return bad(res, 404, 'Not found', 'المشروع غير موجود أو لم يُسند إليك');
    if (r.followStatus !== 'active') return bad(res, 409, 'Locked', 'لا يمكن حذف خطوات بعد توثيق النتائج');
    const e = await ProjectFollowUpEntry.findOne({ where: { entryId: req.params.entryId, requestId: r.requestId, employeeId: req.employee.employeeId, kind: 'step' } });
    if (!e) return bad(res, 404, 'Not found', 'الخطوة غير موجودة');
    await ProjectFollowUpFile.destroy({ where: { entryId: e.entryId } });
    await e.destroy();
    res.json({ ok: true });
  } catch (err) { fail(res, 'myDeleteEntry')(err); }
};

// GET /mine/count — the employee's tab: shown when something is assigned.
exports.myCount = async (req, res) => {
  try {
    const [total, active, planning] = await Promise.all([
      ProjectSupportRequest.count({ where: { followEmployeeId: req.employee.employeeId, approvalStatus: 'approved' } }),
      ProjectSupportRequest.count({ where: { followEmployeeId: req.employee.employeeId, approvalStatus: 'approved', followStatus: 'active' } }),
      ProjectSupportRequest.count({ where: { followEmployeeId: req.employee.employeeId, approvalStatus: 'approved', followStatus: 'planning' } })
    ]);
    res.set('Cache-Control', 'no-store');
    // todo: what is in my hands (a plan to prepare or fix + projects being executed).
    res.json({ total, active, planning, todo: active + planning });
  } catch (err) { fail(res, 'myCount')(err); }
};

// Unattached uploads older than a day (the employee never saved the step).
exports.sweepOrphans = () => ProjectFollowUpFile.destroy({ where: { entryId: null, attachedTo: null, createdAt: { [Op.lt]: new Date(Date.now() - 864e5) } } }).catch(() => {});
