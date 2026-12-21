// متابعة المشاريع المدعومة وقصص النجاح.
//
// After the manager accepts a project support request he assigns it to a
// staff member (the section's officer). The employee follows the project
// from «متابعة المشاريع» in the employee dashboard and documents it step by
// step (notes + files); every step reaches the manager at once (his
// notifications + the «قصص النجاح» tab). When the project ends the employee
// documents the outcome — wins, awards and their proof — and the manager
// approves it as a success story (قصة نجاح), asks for more, or closes it.
const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const { ProjectSupportRequest, ProjectFollowUpEntry, ProjectFollowUpFile, Employee, Notification } = require('../models');
const { sendMail, commentBox, esc } = require('./reviewFlow');
const { canMail } = require('../utils/onlineMeetingEmail');
const { formatRequestNumber } = require('./projectSupportRequestController');

const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_FILES_PER_ENTRY = 10;
const TAG = 'متابعة المشاريع المدعومة';
const STATUSES = ['active', 'completed', 'success', 'closed'];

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
  'withCode', 'approvalStatus', 'approvedAt', 'managerName', 'managerResponse',
  'followEmployeeId', 'followEmployeeName', 'followAssignedAt', 'followAssignedBy', 'followNote', 'followStatus',
  'followOutcome', 'followAwards', 'followCompletedAt', 'followReturnNote', 'followClosedNote',
  'successTitle', 'successStory', 'successAt', 'successBy', 'createdAt', 'updatedAt'
];

// Entry counts, the latest entry and the manager's unread count per request.
const withStats = async (rows) => {
  const ids = rows.map(r => r.requestId);
  const entries = ids.length ? await ProjectFollowUpEntry.findAll({
    where: { requestId: ids }, attributes: ['entryId', 'requestId', 'kind', 'title', 'createdAt', 'seenByManagerAt', 'authorName'], order: [['createdAt', 'DESC']]
  }) : [];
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
    const [unread, completed, unassigned, success] = await Promise.all([
      ProjectFollowUpEntry.count({ where: { seenByManagerAt: null } }),
      ProjectSupportRequest.count({ where: { approvalStatus: 'approved', followStatus: 'completed' } }),
      ProjectSupportRequest.count({ where: { approvalStatus: 'approved', followEmployeeId: null } }),
      ProjectSupportRequest.count({ where: { followStatus: 'success' } })
    ]);
    res.set('Cache-Control', 'no-store');
    res.json({ unread, completed, unassigned, success, badge: completed + unassigned + unread });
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
      followStatus: r.followStatus || 'active'
    });
    const no = formatRequestNumber(r.requestNumber);
    const title = r.projectTitle || who(r);
    if (prevId !== emp.employeeId) {
      mailEmployee(emp, `مشروع مدعوم أُسند إليك للمتابعة — ${title}`,
        `<p>مرحباً ${esc(emp.name)}،</p><p>أسند إليك <b>${esc(mgrName(req))}</b> متابعة المشروع المدعوم <b>«${esc(title)}»</b> (${no}) لصاحبه ${esc(who(r))}.</p>
         ${commentBox('ملاحظة المدير:', note)}
         <p>تابع خطوات تنفيذ المشروع وأشرف عليها، ووثّق كل خطوة بملاحظاتها وملفاتها من «متابعة المشاريع» في لوحة الموظف — تصل كل خطوة للمدير أولًا بأول. وعند الانتهاء وثّق النتائج والجوائز ليعتمدها المدير قصةَ نجاح.</p>`);
    }
    console.log(`followup ${no} assigned to ${emp.employeeId} by admin ${req.admin.adminId}`);
    const [row] = await withStats([await ProjectSupportRequest.findByPk(r.requestId, { attributes: SUMMARY })]);
    res.json({ ...row, messageAr: `أُسند المشروع إلى ${emp.name} للمتابعة` });
  } catch (err) { fail(res, 'adminAssign')(err); }
};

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
      const emp = r.followEmployeeId ? await Employee.findByPk(r.followEmployeeId) : null;
      mailEmployee(emp, `اعتُمد المشروع قصة نجاح — ${title}`,
        `<p>مرحباً ${esc(emp?.name)}،</p><p>اعتمد <b>${esc(mgrName(req))}</b> المشروع <b>«${esc(r.projectTitle || who(r))}»</b> (${formatRequestNumber(r.requestNumber)}) الذي تابعته قصةَ نجاح بعنوان <b>«${esc(title)}»</b>. شكرًا لمتابعتك وتوثيقك.</p>`);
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
    await r.update({ followStatus: 'closed', followClosedNote: note });
    const [row] = await withStats([await ProjectSupportRequest.findByPk(r.requestId, { attributes: SUMMARY })]);
    res.json({ ...row, messageAr: 'أُغلقت متابعة المشروع' });
  } catch (err) { fail(res, 'adminClose')(err); }
};
exports.adminReopen = async (req, res) => {
  try {
    const r = await ProjectSupportRequest.findByPk(req.params.id);
    if (!r || r.approvalStatus !== 'approved' || !r.followEmployeeId) return bad(res, 404, 'Not found', 'المشروع غير موجود');
    await r.update({ followStatus: 'active', followClosedNote: null });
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
  const rows = await ProjectFollowUpFile.findAll({ where: { fileId: ids, requestId: r.requestId, entryId: null }, attributes: ['fileId', 'name', 'mime', 'size'], transaction });
  if (rows.length) await ProjectFollowUpFile.update({ entryId }, { where: { fileId: rows.map(f => f.fileId) }, transaction });
  return rows.map(f => ({ fileId: f.fileId, name: f.name, mime: f.mime, size: f.size }));
};

// POST /mine/:id/entries { title, body, stepDate, fileIds } — a documented step.
exports.myAddStep = async (req, res) => {
  try {
    const r = await mine(req);
    if (!r) return bad(res, 404, 'Not found', 'المشروع غير موجود أو لم يُسند إليك');
    if (!OPEN(r)) return bad(res, 409, 'Closed', 'متابعة هذا المشروع مغلقة');
    if (r.followStatus === 'completed') return bad(res, 409, 'Waiting for the manager', 'وُثّقت نتائج المشروع وهي بانتظار اعتماد المدير');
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
    await sequelize.transaction(async (transaction) => {
      const e = await ProjectFollowUpEntry.create({
        requestId: r.requestId, employeeId: req.employee.employeeId, authorName: req.employee.name, kind: 'result',
        title: awards ? 'توثيق النتائج والفوز والجوائز' : 'توثيق نتائج المشروع', body: [outcome, awards ? `الجوائز والإنجازات:\n${awards}` : ''].filter(Boolean).join('\n\n'), files: []
      }, { transaction });
      const files = await attach(r, req.body?.fileIds, e.entryId, transaction);
      if (files.length) await e.update({ files }, { transaction });
      await r.update({ followStatus: 'completed', followOutcome: outcome, followAwards: awards || null, followCompletedAt: new Date(), followReturnNote: null }, { transaction });
    });
    const no = formatRequestNumber(r.requestNumber);
    notify({ type: 'psr_follow_done', tone: 'warn', actorName: req.employee.name, employeeId: req.employee.employeeId,
      title: `${req.employee.name} وثّق نتائج المشروع ${no}${awards ? ' والجوائز' : ''} — بانتظار اعتمادك`, body: `«${r.projectTitle || who(r)}» — راجعه من «قصص النجاح» واعتمده قصةَ نجاح.` });
    const [row] = await withStats([await ProjectSupportRequest.findByPk(r.requestId, { attributes: SUMMARY })]);
    res.json({ ...row, messageAr: 'أُرسل توثيق النتائج للمدير لاعتماده قصةَ نجاح' });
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
    const [total, active] = await Promise.all([
      ProjectSupportRequest.count({ where: { followEmployeeId: req.employee.employeeId, approvalStatus: 'approved' } }),
      ProjectSupportRequest.count({ where: { followEmployeeId: req.employee.employeeId, approvalStatus: 'approved', followStatus: 'active' } })
    ]);
    res.set('Cache-Control', 'no-store');
    res.json({ total, active });
  } catch (err) { fail(res, 'myCount')(err); }
};

// Unattached uploads older than a day (the employee never saved the step).
exports.sweepOrphans = () => ProjectFollowUpFile.destroy({ where: { entryId: null, createdAt: { [Op.lt]: new Date(Date.now() - 864e5) } } }).catch(() => {});
