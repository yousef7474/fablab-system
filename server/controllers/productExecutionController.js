// تنفيذ المنتجات المعتمدة — after the manager's final approval of a product
// request (طلب إنشاء منتج), its author (the section head) documents the
// execution step by step, marks it done with the final photo, records the
// finance requests / invoices and the handover form (signed by the
// beneficiary, the section head and the manager) — the same mechanism and
// tables as «دعم تنفيذ المشاريع». The manager follows it, accepts the
// delivery (or returns it), and gets the final file: every step with its
// photos, the finance file with every invoice image and the final cost,
// and the signed handover form.
//
// Steps, files and the execution row live here; finance, invoices, the
// handover and the report are the shared controllers (projectFinance /
// projectHandover), reached through req.execKind = 'product'.
const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const { ProductRequest, ProductExecution, ProjectFollowUpEntry, ProjectFollowUpFile, Employee, Notification } = require('../models');
const { sendMail, esc } = require('./reviewFlow');
const { canMail } = require('../utils/onlineMeetingEmail');
const SRC = require('../utils/execSource');
const { fmtProductNo } = require('../utils/productRequestDoc');
const autoPoints = require('../utils/autoPoints');

const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_FILES_PER_ENTRY = 10;
const TAG = 'تنفيذ المنتجات';

const bad = (res, status, message, messageAr, extra = {}) => res.status(status).json({ message, messageAr, ...extra });
const fail = (res, fn) => (err) => { console.error(`product execution ${fn}:`, err); if (!res.headersSent) res.status(500).json({ message: 'Server error', messageAr: 'حدث خطأ في الخادم' }); };
const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const mgrName = (req) => req.admin?.fullName || req.admin?.username || 'المدير';
const notify = (o) => Notification.create({ audience: 'manager', ...o, title: String(o.title).slice(0, 300) }).catch(() => {});
const isImage = (f) => /^image\/(png|jpe?g|gif|webp)/i.test(String(f.mime || ''));
const approved = { approvedVersion: { [Op.gt]: 0 } };
const NOT_FOUND = 'المنتج غير موجود أو ليس من طلباتك المعتمدة';

const sendFile = (res, f) => {
  res.set('Content-Type', f.mime || 'application/octet-stream');
  res.set('Content-Disposition', `attachment; filename="file"; filename*=UTF-8''${encodeURIComponent(f.name)}`);
  res.send(Buffer.from(f.content));
};
const mailAuthor = async (ex, subject, html) => {
  const emp = await Employee.findByPk(ex.employeeId, { attributes: ['name', 'email'] });
  if (emp && canMail(emp.email)) sendMail(TAG, emp.email, subject, html.replace('{name}', esc(emp.name || '')));
};

// The approved products, each with its execution (created on first use for
// products approved before this feature) and its counters.
const rowsFor = async (products) => {
  const exs = [];
  for (const pr of products) exs.push(await SRC.ensure(pr));
  const ids = products.map(p => p.requestId);
  const [entries, money, hand] = await Promise.all([
    ids.length ? ProjectFollowUpEntry.findAll({ where: { requestId: ids }, attributes: ['requestId', 'kind', 'title', 'createdAt', 'seenByManagerAt'], order: [['createdAt', 'DESC']] }) : [],
    require('./projectFinanceController').statsFor(ids),
    require('./projectHandoverController').statsFor(ids)
  ]);
  return products.map((pr, i) => {
    const ex = exs[i];
    const mine = entries.filter(e => e.requestId === pr.requestId);
    const steps = mine.filter(e => e.kind === 'step');
    return {
      requestId: pr.requestId,
      number: fmtProductNo(pr.requestNumber),
      title: pr.title || fmtProductNo(pr.requestNumber),
      approvedAt: pr.approvedAt,
      approvedVersion: pr.approvedVersion,
      amount: pr.totalAmount != null ? Number(pr.totalAmount) : null,
      employeeId: ex.employeeId,
      employeeName: ex.employeeName,
      status: ex.status,
      startedAt: ex.startedAt,
      completedAt: ex.completedAt,
      acceptedAt: ex.acceptedAt,
      returnNote: ex.returnNote,
      benName: ex.benName,
      planSteps: (ex.plan?.steps || []).length,
      plannedTotal: ex.plan?.total || 0,
      steps: steps.length,
      lastStep: steps[0] ? { title: steps[0].title, at: steps[0].createdAt } : null,
      unseen: mine.filter(e => !e.seenByManagerAt).length,
      ...(money[pr.requestId] || {}),
      handover: hand[pr.requestId] || null,
      deliverySeen: !!ex.seenByManagerAt
    };
  });
};

// mine(req) / managed(req): the product (shaped like a project) + its execution row.
const load = async (where) => {
  const pr = await ProductRequest.findOne({ where: { ...where, ...approved } });
  if (!pr) return null;
  const ex = await SRC.ensure(pr);
  return { pr, ex, p: SRC.asProject(pr, ex, await SRC.approvedData(pr)) };
};
const mine = (req) => load({ requestId: req.params.id, employeeId: req.employee.employeeId });
const managed = (req) => load({ requestId: req.params.id });

const entriesOf = (requestId) => ProjectFollowUpEntry.findAll({ where: { requestId }, order: [['createdAt', 'ASC']] });
const detail = async ({ pr, ex, p }) => {
  const [row] = await rowsFor([pr]);
  return {
    ...row,
    project: p,
    plan: ex.plan || {},
    outcome: ex.outcome,
    acceptedBy: ex.acceptedBy,
    acceptNote: ex.acceptNote,
    beneficiary: { name: ex.benName, nationalId: ex.benNationalId, phone: ex.benPhone, email: ex.benEmail, entity: ex.benEntity, city: ex.benCity },
    entries: await entriesOf(pr.requestId)
  };
};

// Called by the product review flow when the manager approves (inside the
// approval transaction): the execution starts.
exports.onApproved = async ({ doc, transaction }) => {
  await SRC.ensure(doc, transaction);
};

// ═════════════════════ Employee (the section head) ═════════════════════

// GET /mine — my approved products and their execution.
exports.myList = async (req, res) => {
  try {
    const products = await ProductRequest.findAll({ where: { employeeId: req.employee.employeeId, ...approved }, order: [['approvedAt', 'DESC']] });
    res.set('Cache-Control', 'no-store');
    res.json(await rowsFor(products));
  } catch (err) { fail(res, 'myList')(err); }
};

// GET /mine/count — { total, active } (the «تنفيذ المنتجات» switch).
exports.myCount = async (req, res) => {
  try {
    const products = await ProductRequest.findAll({ where: { employeeId: req.employee.employeeId, ...approved }, attributes: ['requestId'] });
    const ids = products.map(p => p.requestId);
    const exs = ids.length ? await ProductExecution.findAll({ where: { requestId: ids }, attributes: ['status'] }) : [];
    const done = exs.filter(e => e.status !== 'active').length;
    res.set('Cache-Control', 'no-store');
    res.json({ total: ids.length, active: ids.length - done });
  } catch (err) { fail(res, 'myCount')(err); }
};

exports.myGet = async (req, res) => {
  try {
    const x = await mine(req);
    if (!x) return bad(res, 404, 'Not found', NOT_FOUND);
    res.set('Cache-Control', 'no-store');
    res.json(await detail(x));
  } catch (err) { fail(res, 'myGet')(err); }
};

// POST /mine/:id/files — raw body; name in X-File-Name (URI-encoded), type in X-File-Type.
exports.myUpload = async (req, res) => {
  try {
    const x = await mine(req);
    if (!x) return bad(res, 404, 'Not found', NOT_FOUND);
    if (['success', 'closed'].includes(x.ex.status)) return bad(res, 409, 'Closed', 'متابعة هذا المنتج مغلقة');
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || !buf.length) return bad(res, 400, 'Empty file', 'الملف فارغ');
    if (buf.length > MAX_FILE_BYTES) return bad(res, 413, 'File too large', `الملف أكبر من ${MAX_FILE_BYTES / 1048576} MB`);
    let name = 'file';
    try { name = decodeURIComponent(String(req.get('X-File-Name') || 'file')); } catch { /* keep default */ }
    const f = await ProjectFollowUpFile.create({
      requestId: x.pr.requestId, name: name.slice(0, 250), mime: String(req.get('X-File-Type') || 'application/octet-stream').slice(0, 120),
      size: buf.length, content: buf, uploadedBy: req.employee.employeeId
    });
    res.status(201).json({ fileId: f.fileId, name: f.name, size: f.size, mime: f.mime });
  } catch (err) { fail(res, 'myUpload')(err); }
};

exports.myFile = async (req, res) => {
  try {
    const f = await ProjectFollowUpFile.findByPk(req.params.fileId);
    const ok = f && await ProductRequest.count({ where: { requestId: f.requestId, employeeId: req.employee.employeeId, ...approved } });
    if (!ok) return bad(res, 404, 'File not found', 'الملف غير موجود');
    sendFile(res, f);
  } catch (err) { fail(res, 'myFile')(err); }
};

// PUT /mine/:id/beneficiary { name, nationalId, phone, email, entity, city }
// — who receives the product (printed on the handover form).
exports.mySaveBeneficiary = async (req, res) => {
  try {
    const x = await mine(req);
    if (!x) return bad(res, 404, 'Not found', NOT_FOUND);
    if (['success', 'closed'].includes(x.ex.status)) return bad(res, 409, 'Closed', 'متابعة هذا المنتج مغلقة');
    const h = await require('../models').ProjectHandover.findOne({ where: { requestId: x.pr.requestId }, attributes: ['status'] });
    if (h && h.status === 'signed') return bad(res, 409, 'Signed', 'وُقّع نموذج الاستلام — اطلب من المدير إعادة فتحه لتعديل بيانات المستفيد');
    const b = req.body || {};
    const email = str(b.email, 200);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad(res, 400, 'Email', 'البريد الإلكتروني غير صحيح');
    const nid = str(b.nationalId, 30);
    if (nid && !/^\d{10}$/.test(nid)) return bad(res, 400, 'National ID', 'رقم الهوية / الإقامة 10 أرقام');
    await x.ex.update({ benName: str(b.name, 200) || null, benNationalId: nid || null, benPhone: str(b.phone, 30) || null, benEmail: email || null, benEntity: str(b.entity, 200) || null, benCity: str(b.city, 120) || null });
    res.json({ ...(await detail(x)), messageAr: 'حُفظت بيانات المستفيد' });
  } catch (err) { fail(res, 'mySaveBeneficiary')(err); }
};

// Attach uploaded, not-yet-attached files of this product to an entry.
const attach = async (requestId, fileIds, entryId, transaction) => {
  const ids = (Array.isArray(fileIds) ? fileIds : []).filter(v => typeof v === 'string').slice(0, MAX_FILES_PER_ENTRY);
  if (!ids.length) return [];
  const rows = await ProjectFollowUpFile.findAll({ where: { fileId: ids, requestId, entryId: null, attachedTo: null }, attributes: ['fileId', 'name', 'mime', 'size'], transaction });
  if (rows.length) await ProjectFollowUpFile.update({ entryId }, { where: { fileId: rows.map(f => f.fileId) }, transaction });
  return rows.map(f => ({ fileId: f.fileId, name: f.name, mime: f.mime, size: f.size }));
};

// POST /mine/:id/entries { title, body, stepDate, fileIds } — a documented step.
exports.myAddStep = async (req, res) => {
  try {
    const x = await mine(req);
    if (!x) return bad(res, 404, 'Not found', NOT_FOUND);
    if (x.ex.status !== 'active') return bad(res, 409, 'Not active', x.ex.status === 'completed' ? 'اكتمل التنفيذ وهو بانتظار اعتماد المدير' : 'متابعة هذا المنتج مغلقة');
    const title = str(req.body?.title, 300);
    const body = str(req.body?.body, 10000);
    if (!title) return bad(res, 400, 'Title required', 'اكتب عنوان الخطوة');
    if (!body && !(req.body?.fileIds || []).length) return bad(res, 400, 'Notes or files required', 'اكتب ملاحظات الخطوة أو أرفق صورة توثّقها');
    const stepDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body?.stepDate || '')) ? req.body.stepDate : null;
    const entry = await sequelize.transaction(async (transaction) => {
      const e = await ProjectFollowUpEntry.create({ requestId: x.pr.requestId, employeeId: req.employee.employeeId, authorName: req.employee.name, kind: 'step', title, body: body || null, stepDate, files: [] }, { transaction });
      const files = await attach(x.pr.requestId, req.body?.fileIds, e.entryId, transaction);
      if (files.length) await e.update({ files }, { transaction });
      return e;
    });
    notify({ type: 'product_exec_step', tone: 'info', actorName: req.employee.name, employeeId: req.employee.employeeId,
      title: `${req.employee.name} وثّق خطوة في تنفيذ المنتج ${fmtProductNo(x.pr.requestNumber)}: ${title}`, body: `«${x.p.projectTitle}»${body ? ` — ${body.slice(0, 240)}` : ''}` });
    res.status(201).json(entry);
  } catch (err) { fail(res, 'myAddStep')(err); }
};

// DELETE /mine/:id/entries/:entryId — a step entered by mistake.
exports.myDeleteEntry = async (req, res) => {
  try {
    const x = await mine(req);
    if (!x) return bad(res, 404, 'Not found', NOT_FOUND);
    if (x.ex.status !== 'active') return bad(res, 409, 'Locked', 'لا يمكن حذف الخطوات بعد إتمام التنفيذ');
    const e = await ProjectFollowUpEntry.findOne({ where: { entryId: req.params.entryId, requestId: x.pr.requestId, employeeId: req.employee.employeeId, kind: 'step' } });
    if (!e) return bad(res, 404, 'Not found', 'الخطوة غير موجودة');
    await ProjectFollowUpFile.destroy({ where: { entryId: e.entryId } });
    await e.destroy();
    res.json({ ok: true });
  } catch (err) { fail(res, 'myDeleteEntry')(err); }
};

// POST /mine/:id/complete { outcome, fileIds } — the product is done: a
// summary of what was executed and the final photo(s) of the product.
exports.myComplete = async (req, res) => {
  try {
    const x = await mine(req);
    if (!x) return bad(res, 404, 'Not found', NOT_FOUND);
    if (x.ex.status !== 'active') return bad(res, 409, 'Not active', x.ex.status === 'completed' ? 'اكتمل التنفيذ وهو بانتظار اعتماد المدير' : 'متابعة هذا المنتج مغلقة');
    const outcome = str(req.body?.outcome, 10000);
    if (outcome.length < 20) return bad(res, 400, 'Describe the outcome', 'اكتب ملخص ما نُفّذ وشكل المنتج النهائي (20 حرفًا على الأقل)');
    const ids = (Array.isArray(req.body?.fileIds) ? req.body.fileIds : []).filter(v => typeof v === 'string');
    const pics = ids.length ? await ProjectFollowUpFile.findAll({ where: { fileId: ids, requestId: x.pr.requestId, entryId: null, attachedTo: null }, attributes: ['fileId', 'mime'] }) : [];
    if (!pics.some(isImage)) return bad(res, 400, 'Final photo', 'أرفق صورة نهائية واحدة على الأقل لشكل المنتج بعد التنفيذ');
    await sequelize.transaction(async (transaction) => {
      const e = await ProjectFollowUpEntry.create({
        requestId: x.pr.requestId, employeeId: req.employee.employeeId, authorName: req.employee.name, kind: 'result',
        title: 'إتمام التنفيذ — الشكل النهائي للمنتج', body: outcome, files: []
      }, { transaction });
      const files = await attach(x.pr.requestId, ids, e.entryId, transaction);
      if (files.length) await e.update({ files }, { transaction });
      await x.ex.update({ status: 'completed', outcome, completedAt: new Date(), returnNote: null, seenByManagerAt: null }, { transaction });
    });
    notify({ type: 'product_exec_done', tone: 'warn', actorName: req.employee.name, employeeId: req.employee.employeeId,
      title: `${req.employee.name} أتمّ تنفيذ المنتج ${fmtProductNo(x.pr.requestNumber)} — بانتظار اعتمادك`,
      body: `«${x.p.projectTitle}» — راجعه من «الاعتمادات والطلبات ← المنتجات ← تنفيذ المنتجات»: الخطوات والصورة النهائية والمالية ونموذج الاستلام، ثم اعتمد الإنجاز أو أعده للاستكمال.` });
    res.json({ ...(await detail(await mine(req))), messageAr: 'اكتمل التنفيذ وأُرسل للمدير لاعتماده' });
  } catch (err) { fail(res, 'myComplete')(err); }
};

// ═════════════════════ Manager ═════════════════════

// GET /admin?scope=active|completed|success|all
exports.adminList = async (req, res) => {
  try {
    const products = await ProductRequest.findAll({ where: approved, order: [['approvedAt', 'DESC']] });
    let rows = await rowsFor(products);
    const scope = String(req.query.scope || 'all');
    if (['active', 'completed', 'success', 'closed'].includes(scope)) rows = rows.filter(r => r.status === scope);
    res.set('Cache-Control', 'no-store');
    res.json(rows);
  } catch (err) { fail(res, 'adminList')(err); }
};

// GET /admin/counts — what waits for the manager.
exports.adminCounts = async (req, res) => {
  try {
    const products = await ProductRequest.findAll({ where: approved, attributes: ['requestId'] });
    const ids = products.map(p => p.requestId);
    if (!ids.length) return res.json({ completed: 0, unread: 0, financePending: 0, signPending: 0, badge: 0 });
    const { ProjectFinanceRequest, ProjectHandover } = require('../models');
    const [completed, unread, financePending, signPending] = await Promise.all([
      ProductExecution.count({ where: { requestId: ids, status: 'completed' } }),
      ProjectFollowUpEntry.count({ where: { requestId: ids, seenByManagerAt: null } }),
      ProjectFinanceRequest.count({ where: { requestId: ids, status: 'submitted' } }),
      ProjectHandover.count({ where: { requestId: ids, status: 'signed', managerSignature: null } })
    ]);
    res.set('Cache-Control', 'no-store');
    res.json({ completed, unread, financePending, signPending, badge: completed + financePending + signPending });
  } catch (err) { fail(res, 'adminCounts')(err); }
};

exports.adminGet = async (req, res) => {
  try {
    const x = await managed(req);
    if (!x) return bad(res, 404, 'Not found', 'المنتج غير موجود');
    const out = await detail(x);
    if (req.query.peek !== '1') {
      await ProjectFollowUpEntry.update({ seenByManagerAt: new Date() }, { where: { requestId: x.pr.requestId, seenByManagerAt: null } });
      if (x.ex.status === 'completed' && !x.ex.seenByManagerAt) await x.ex.update({ seenByManagerAt: new Date() });
    }
    res.set('Cache-Control', 'no-store');
    res.json(out);
  } catch (err) { fail(res, 'adminGet')(err); }
};

exports.adminFile = async (req, res) => {
  try {
    const f = await ProjectFollowUpFile.findByPk(req.params.fileId);
    if (!f) return bad(res, 404, 'File not found', 'الملف غير موجود');
    sendFile(res, f);
  } catch (err) { fail(res, 'adminFile')(err); }
};

// POST /admin/:id/accept { note } — the manager accepts the delivery.
exports.adminAccept = async (req, res) => {
  try {
    const x = await managed(req);
    if (!x) return bad(res, 404, 'Not found', 'المنتج غير موجود');
    if (x.ex.status !== 'completed') return bad(res, 409, 'Not completed', 'يُعتمد الإنجاز بعد أن يتمّ مسؤول القسم التنفيذ ويرفع الصورة النهائية');
    const note = str(req.body?.note, 3000);
    await x.ex.update({ status: 'success', acceptedAt: new Date(), acceptedBy: mgrName(req), acceptNote: note || null });
    // One point to the section head, with its reason (utils/autoPoints.js).
    const pointed = await autoPoints.awardProduct({ ex: x.ex, title: x.p.projectTitle, number: x.p.number, by: req.admin?.adminId || null });
    mailAuthor(x.ex, `اعتمد المدير إنجاز المنتج — ${x.p.projectTitle}`,
      `<p>مرحباً {name}،</p><p>اعتمد <b>${esc(mgrName(req))}</b> إنجاز المنتج <b>«${esc(x.p.projectTitle)}»</b> (${esc(x.p.number)}). شكرًا لك على التنفيذ والتوثيق.</p>${pointed ? '<p>⭐ أُضيفت نقطة إلى رصيدك في «التقييمات»: إتمام تنفيذ منتج.</p>' : ''}${note ? `<blockquote style="margin:10px 0;padding:10px 14px;background:#f8fafc;border-inline-start:4px solid #0f766e;border-radius:8px;white-space:pre-wrap">${esc(note)}</blockquote>` : ''}`);
    res.json({ ...(await detail(await managed(req))), messageAr: '✓ اعتُمد إنجاز المنتج' });
  } catch (err) { fail(res, 'adminAccept')(err); }
};

// POST /admin/:id/return { note } — back to the section head to complete.
exports.adminReturn = async (req, res) => {
  try {
    const x = await managed(req);
    if (!x) return bad(res, 404, 'Not found', 'المنتج غير موجود');
    if (!['completed', 'success'].includes(x.ex.status)) return bad(res, 409, 'Not completed', 'المنتج قيد التنفيذ بالفعل');
    const note = str(req.body?.note, 3000);
    if (note.length < 5) return bad(res, 400, 'Note', 'اكتب ما المطلوب استكماله — يصل لمسؤول القسم');
    await x.ex.update({ status: 'active', returnNote: note, acceptedAt: null, acceptedBy: null, acceptNote: null });
    // An accepted delivery sent back: its point waits for the new acceptance.
    await autoPoints.revokeProduct(x.ex.requestId);
    mailAuthor(x.ex, `مطلوب استكمال تنفيذ المنتج — ${x.p.projectTitle}`,
      `<p>مرحباً {name}،</p><p>أعاد <b>${esc(mgrName(req))}</b> تنفيذ المنتج <b>«${esc(x.p.projectTitle)}»</b> (${esc(x.p.number)}) للاستكمال:</p>
       <blockquote style="margin:10px 0;padding:10px 14px;background:#f8fafc;border-inline-start:4px solid #b45309;border-radius:8px;white-space:pre-wrap">${esc(note)}</blockquote>
       <p>استكمل المطلوب من «إنشاء منتج ← تنفيذ المنتجات» ثم أتمّ التنفيذ من جديد.</p>`);
    res.json({ ...(await detail(await managed(req))), messageAr: 'أُعيد للاستكمال وأُبلغ مسؤول القسم' });
  } catch (err) { fail(res, 'adminReturn')(err); }
};
