// «نموذج استلام مستقل» — a handover form with no project or product request
// behind it (a project from outside the platform). Any employee creates one
// and types in what is handed over and to whom (the subject); from there it
// is the same form as a supported project's (projectHandoverController,
// with req.execKind = 'standalone' → utils/execSource.asStandalone): the
// items, the photos, the signatures on the screen or on paper, the
// manager's optional signature, reopening, printing. Also the blank form,
// printed to be filled in by hand.
//
// /api/handovers — routes/standaloneHandoverRoutes.js
const crypto = require('crypto');
const { sequelize } = require('../config/database');
const { ProjectHandover, ProjectFollowUpFile } = require('../models');
const { renderHandover, phrNo } = require('../utils/projectHandoverDoc');
const { generatePdfFromHtml } = require('../utils/pdfGenerator');

const MAX_FILE_BYTES = 25 * 1048576;
const LIST_ATTRS = { exclude: ['beneficiarySignature', 'delivererSignature', 'managerSignature', 'history'] };

const bad = (res, status, message, messageAr, extra = {}) => res.status(status).json({ message, messageAr, ...extra });
const fail = (res, fn) => (err) => { console.error(`standalone handover ${fn}:`, err); if (!res.headersSent) res.status(500).json({ message: 'Server error', messageAr: 'حدث خطأ في الخادم' }); };
const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const todayRiyadh = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(new Date());
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const pushHistory = (h, e) => [...(Array.isArray(h.history) ? h.history : []), { at: new Date().toISOString(), ...e }].slice(-50);

// What is handed over and to whom — typed in the form.
const cleanSubject = (b = {}) => ({
  title: str(b.title, 250),
  itemType: b.itemType === 'product' ? 'product' : 'project',
  description: str(b.description, 600),
  refNo: str(b.refNo, 40),
  name: str(b.name, 200),
  nationalId: str(b.nationalId, 30).replace(/\s+/g, ''),
  nationality: str(b.nationality, 60),
  phone: str(b.phone, 30),
  email: str(b.email, 200),
  city: str(b.city, 100),
  entity: str(b.entity, 200)
});
const subjectError = (s) => {
  if (s.title.length < 2) return s.itemType === 'product' ? 'اكتب اسم المنتج' : 'اكتب اسم المشروع';
  if (s.name.length < 2) return 'اكتب اسم المستفيد (المستلم)';
  if (s.nationalId && !/^\d{10}$/.test(s.nationalId)) return 'رقم الهوية / الإقامة 10 أرقام';
  if (s.phone && !/^\+?[\d\s-]{7,20}$/.test(s.phone)) return 'رقم الجوال غير صحيح';
  if (s.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.email)) return 'البريد الإلكتروني غير صحيح';
  return null;
};

const listItem = (h) => {
  const s = h.subject || {};
  return {
    id: h.handoverId,
    number: phrNo(h.handoverNumber),
    title: s.title || null,
    itemType: s.itemType === 'product' ? 'product' : 'project',
    refNo: s.refNo || null,
    beneficiary: s.name || null,
    entity: s.entity || null,
    receiver: h.receiverType === 'delegate' ? h.receiverName : s.name || null,
    status: h.status,
    signedVia: h.signedVia,
    signedAt: h.signedAt,
    handoverDate: h.handoverDate,
    items: Array.isArray(h.items) ? h.items.length : 0,
    managerSigned: !!h.managerSignedAt,
    unseen: h.status === 'signed' && !h.seenByManagerAt,
    employeeId: h.employeeId,
    employeeName: h.employeeName,
    createdAt: h.createdAt,
    updatedAt: h.updatedAt
  };
};
const mineOne = (req) => (UUID.test(req.params.id)
  ? ProjectHandover.findOne({ where: { handoverId: req.params.id, standalone: true, employeeId: req.employee.employeeId } })
  : null);

// ═════════════════════ Employee ═════════════════════

// GET /mine — my standalone forms, newest first.
exports.myList = async (req, res) => {
  try {
    const rows = await ProjectHandover.findAll({ where: { standalone: true, employeeId: req.employee.employeeId }, attributes: LIST_ATTRS, order: [['createdAt', 'DESC']] });
    res.set('Cache-Control', 'no-store');
    res.json({ items: rows.map(listItem) });
  } catch (err) { fail(res, 'myList')(err); }
};

// POST /mine { title, itemType, description, refNo, name, nationalId, nationality, phone, email, city, entity }
exports.myCreate = async (req, res) => {
  try {
    const subject = cleanSubject(req.body || {});
    const no = subjectError(subject);
    if (no) return bad(res, 400, 'Invalid', no);
    const h = await sequelize.transaction(async (transaction) => {
      // The same PHR-#### series as the projects' and products' forms.
      await sequelize.query(`SELECT pg_advisory_xact_lock(hashtext('project_handover_number'))`, { transaction });
      const max = await ProjectHandover.max('handoverNumber', { transaction });
      return ProjectHandover.create({
        handoverNumber: (Number(max) || 0) + 1,
        requestId: crypto.randomUUID(),
        standalone: true,
        subject,
        employeeId: req.employee.employeeId, employeeName: req.employee.name,
        handoverDate: todayRiyadh(), place: 'فاب لاب الأحساء',
        items: [{ id: 'i1', name: subject.title, qty: 1, condition: 'good', notes: '' }],
        history: [{ at: new Date().toISOString(), by: req.employee.name, action: 'created' }]
      }, { transaction });
    });
    console.log(`standalone handover ${phrNo(h.handoverNumber)} created by ${req.employee.employeeId}`);
    res.status(201).json({ ...listItem(h), subject: h.subject, messageAr: `أُنشئ نموذج الاستلام ${phrNo(h.handoverNumber)}` });
  } catch (err) { fail(res, 'myCreate')(err); }
};

// GET /mine/:id/subject · PUT — what is handed over and to whom (while a draft).
exports.myGetSubject = async (req, res) => {
  try {
    const h = await mineOne(req);
    if (!h) return bad(res, 404, 'Not found', 'نموذج الاستلام غير موجود');
    res.json({ ...listItem(h), subject: h.subject || {} });
  } catch (err) { fail(res, 'myGetSubject')(err); }
};
exports.mySaveSubject = async (req, res) => {
  try {
    const h = await mineOne(req);
    if (!h) return bad(res, 404, 'Not found', 'نموذج الاستلام غير موجود');
    if (h.status !== 'draft') return bad(res, 409, 'Signed', 'النموذج موقّع ومقفل — اطلب من المدير إعادة فتحه إن احتجت إلى تعديله');
    const subject = cleanSubject(req.body || {});
    const no = subjectError(subject);
    if (no) return bad(res, 400, 'Invalid', no);
    const old = h.subject?.title || '';
    // The first item carries the title until it is changed by hand.
    const items = Array.isArray(h.items) ? h.items.map(it => ({ ...it })) : [];
    if (items.length === 1 && items[0].name === old && old !== subject.title) items[0].name = subject.title;
    await h.update({ subject, items, history: pushHistory(h, { by: req.employee.name, action: 'subject' }) });
    res.json({ ...listItem(h), subject: h.subject, messageAr: 'حُفظت بيانات المشروع والمستفيد' });
  } catch (err) { fail(res, 'mySaveSubject')(err); }
};

// DELETE /mine/:id — a draft never signed, with its photos.
exports.myDelete = async (req, res) => {
  try {
    const h = await mineOne(req);
    if (!h) return bad(res, 404, 'Not found', 'نموذج الاستلام غير موجود');
    const everSigned = (h.history || []).some(x => x.action === 'signed');
    if (h.status !== 'draft' || everSigned) return bad(res, 409, 'Signed', 'لا يُحذف نموذج سبق توقيعه');
    await sequelize.transaction(async (transaction) => {
      await ProjectFollowUpFile.destroy({ where: { requestId: h.requestId }, transaction });
      await h.destroy({ transaction });
    });
    console.log(`standalone handover ${phrNo(h.handoverNumber)} (draft) deleted by ${req.employee.employeeId}`);
    res.json({ ok: true, messageAr: `حُذف نموذج الاستلام ${phrNo(h.handoverNumber)}` });
  } catch (err) { fail(res, 'myDelete')(err); }
};

// ═════════════════════ Files (photos, the signed copy) ═════════════════════

const upload = (side) => async (req, res) => {
  try {
    const h = side === 'mine' ? await mineOne(req)
      : (UUID.test(req.params.id) ? await ProjectHandover.findOne({ where: { handoverId: req.params.id, standalone: true } }) : null);
    if (!h) return bad(res, 404, 'Not found', 'نموذج الاستلام غير موجود');
    if (h.status === 'signed' && h.signedVia === 'digital') return bad(res, 409, 'Signed', 'النموذج موقّع ومقفل');
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || !buf.length) return bad(res, 400, 'Empty file', 'الملف فارغ');
    if (buf.length > MAX_FILE_BYTES) return bad(res, 413, 'File too large', 'الملف أكبر من 25 MB');
    let name = 'file';
    try { name = decodeURIComponent(String(req.get('X-File-Name') || 'file')); } catch { /* keep default */ }
    const f = await ProjectFollowUpFile.create({
      requestId: h.requestId, name: name.slice(0, 250), mime: String(req.get('X-File-Type') || 'application/octet-stream').slice(0, 120),
      size: buf.length, content: buf, uploadedBy: side === 'mine' ? req.employee.employeeId : null
    });
    res.status(201).json({ fileId: f.fileId, name: f.name, size: f.size, mime: f.mime });
  } catch (err) { fail(res, 'upload')(err); }
};
exports.myUpload = upload('mine');
exports.adminUpload = upload('admin');

const sendFile = (res, f) => {
  res.set('Content-Type', f.mime || 'application/octet-stream');
  res.set('Content-Disposition', `inline; filename="file"; filename*=UTF-8''${encodeURIComponent(f.name || 'file')}`);
  res.set('Cache-Control', 'private, no-store');
  res.send(f.content);
};
const file = (side) => async (req, res) => {
  try {
    const f = UUID.test(req.params.fileId) ? await ProjectFollowUpFile.findByPk(req.params.fileId) : null;
    const where = { requestId: f?.requestId || null, standalone: true, ...(side === 'mine' ? { employeeId: req.employee.employeeId } : {}) };
    if (!f || !(await ProjectHandover.count({ where }))) return bad(res, 404, 'File not found', 'الملف غير موجود');
    sendFile(res, f);
  } catch (err) { fail(res, 'file')(err); }
};
exports.myFile = file('mine');
exports.adminFile = file('admin');

// ═════════════════════ The manager ═════════════════════

// GET /admin?status=draft|signed|unseen — every standalone form.
exports.adminList = async (req, res) => {
  try {
    const rows = await ProjectHandover.findAll({ where: { standalone: true }, attributes: LIST_ATTRS, order: [['createdAt', 'DESC']] });
    const items = rows.map(listItem);
    res.set('Cache-Control', 'no-store');
    res.json({
      items,
      counts: {
        all: items.length,
        draft: items.filter(i => i.status === 'draft').length,
        signed: items.filter(i => i.status === 'signed').length,
        unseen: items.filter(i => i.unseen).length
      }
    });
  } catch (err) { fail(res, 'adminList')(err); }
};

// GET /admin/counts — the Approvals-hub badge: signed forms not opened yet.
exports.adminCounts = async (req, res) => {
  try {
    const unseen = await ProjectHandover.count({ where: { standalone: true, status: 'signed', seenByManagerAt: null } });
    res.set('Cache-Control', 'no-store');
    res.json({ unseen });
  } catch (err) { fail(res, 'adminCounts')(err); }
};

// GET /mine/:id/subject for the manager too (read-only).
exports.adminGetSubject = async (req, res) => {
  try {
    const h = UUID.test(req.params.id) ? await ProjectHandover.findOne({ where: { handoverId: req.params.id, standalone: true } }) : null;
    if (!h) return bad(res, 404, 'Not found', 'نموذج الاستلام غير موجود');
    res.json({ ...listItem(h), subject: h.subject || {} });
  } catch (err) { fail(res, 'adminGetSubject')(err); }
};

// ═════════════════════ The blank form ═════════════════════

// GET /mine/blank · /admin/blank [?format=pdf][&type=product] — printed and filled in by hand.
exports.blank = async (req, res) => {
  try {
    const asProduct = req.query.type === 'product';
    const html = renderHandover({ kind: 'standalone', asProduct }, { status: 'draft', items: [], receiverType: 'self' }, { blank: true });
    const name = `نموذج استلام ${asProduct ? 'منتج' : 'مشروع'} (فارغ).pdf`;
    if (req.query.format === 'pdf') {
      const pdf = await generatePdfFromHtml(html, { landscape: false, format: 'A4', timeout: 120000 });
      res.set('Content-Type', 'application/pdf');
      res.set('Content-Disposition', `attachment; filename="handover-blank.pdf"; filename*=UTF-8''${encodeURIComponent(name)}`);
      return res.send(pdf);
    }
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.set('Cache-Control', 'no-store');
    res.send(html);
  } catch (err) { fail(res, 'blank')(err); }
};

