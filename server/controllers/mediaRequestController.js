// Media design requests (طلب تصميم إعلان — «المتطلبات الإعلامية»): their own
// line, separate from the kits' review flow.
//
//   draft ──employee sends──▶ brief_pm ──PM──▶ brief_manager ──manager──▶ intake
//     (linked to an approved financial request — the one made from it on
//     approval, createApprovedDesign below, or picked in the form — the
//     brief was approved with it: draft ──employee sends──▶ intake)
//   intake (admin page, reminder email) ──forward──▶ design (the media
//     supervisor's link /media-desk/:token, email) ──delivers vN──▶ admin_check
//   admin_check ──admin approves──▶ employee_check (the same section head
//     confirms it) ──▶ pm_review ──PM──▶ manager_review ──manager──▶ approved
//     (back on the admin page: approved, ready for social media)
//   admin_check ──admin returns (notes)──▶ design
//   employee_check ──employee rejects (notes)──▶ design
//   brief_* / intake ──return (notes)──▶ returned_employee ──employee re-sends──▶ brief_pm
//     (or intake once the manager approved the brief)
//   pm_review / manager_review ──return to the designer──▶ design, or to the
//     employee ──▶ returned_employee
//
// Every step is a MediaRequestEvent (who, when, note, design version,
// files) — the whole line, visible to the employee, the admin page, the
// media supervisor, the project manager and the manager.
const path = require('path');
const crypto = require('crypto');
const sgMail = require('@sendgrid/mail');
const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const models = require('../models');
const { MediaRequest, MediaRequestEvent, MediaRequestFile, Employee, Settings, ExecutionPlan, ExecutionPlanFile, FinancialRequest, FinancialRequestVersion } = models;
const { computeFinance, fmtReqNo, feeText } = require('../utils/financialRequestDoc');
const { pmStatus, requirePM } = require('./reviewFlow');
const { renderMediaRequestDocument, fmtMediaNo } = require('../utils/mediaRequestDoc');
const { mediaMissing, normalizeMediaForm } = require('../utils/mediaFormDoc');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
if (process.env.SENDGRID_API_KEY) sgMail.setApiKey(process.env.SENDGRID_API_KEY);

const PM_SETTING = 'training_kit_pm';
const EDITABLE = ['draft', 'returned_employee'];
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_DATA_CHARS = 2 * 1024 * 1024;
const TAG = 'طلبات التصميم';

const bad = (res, status, message, messageAr, extra = {}) => res.status(status).json({ message, messageAr, ...extra });
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fail = (res, fn) => (err) => { console.error(`media ${fn}:`, err); res.status(500).json({ message: 'Server error' }); };
const notFound = (res) => bad(res, 404, 'Not found', 'الطلب غير موجود');
const wrongState = (res, messageAr) => bad(res, 409, 'Not allowed in the current state', messageAr, { code: 'STATE' });
const withAuthor = { model: Employee, as: 'author', attributes: ['employeeId', 'name', 'section', 'email'] };

// ─────────────── People & mail ───────────────

// The project manager — the same one who reviews kits and plans.
const pmEmployee = async () => {
  const row = await Settings.findByPk(PM_SETTING);
  const id = row?.value?.employeeId;
  if (id) {
    const e = await Employee.findByPk(id);
    if (e && e.isActive) return e;
  }
  return Employee.findOne({ where: { isActive: true, name: { [Op.iLike]: '%البوعبيد%' } } });
};

const sendMail = async (to, subject, bodyHtml) => {
  if (!to || (Array.isArray(to) && !to.length) || !process.env.SENDGRID_API_KEY) return;
  try {
    await sgMail.send({
      to,
      from: { email: process.env.SENDGRID_FROM_EMAIL, name: process.env.SENDGRID_FROM_NAME || 'FABLAB Al-Ahsa' },
      subject,
      html: `<div dir="rtl" style="font-family:Segoe UI,Tahoma,Arial,sans-serif;background:#f4f6fb;padding:24px;color:#0f172a">
        <div style="max-width:620px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 20px rgba(15,23,42,.08)">
          <div style="background:linear-gradient(135deg,#7f1d1d,#EE2329);color:#fff;padding:18px 22px">
            <div style="font-size:12px;opacity:.85">FABLAB الأحساء · ${esc(TAG)}</div>
            <div style="font-size:19px;font-weight:800;margin-top:4px">${esc(subject)}</div>
          </div>
          <div style="padding:20px 22px;font-size:14px;line-height:1.8">${bodyHtml}</div>
        </div></div>`
    });
  } catch (err) {
    console.error('media request email failed:', err?.response?.body || err.message);
  }
};
const commentBox = (label, text) => (text
  ? `<div style="background:#fff7ed;border-right:4px solid #f59e0b;border-radius:8px;padding:10px 14px;margin:12px 0"><b>${esc(label)}</b><div style="white-space:pre-wrap">${esc(text)}</div></div>`
  : '');
const OPEN_EMP = '<p>افتح «الطلبات» ← «طلبات التصميم» في لوحة الموظف.</p>';
const OPEN_ADMIN = '<p>افتح لوحة الإدارة ← «طلبات التصميم».</p>';
const button = (url, label) => (url ? `<p style="margin:18px 0"><a href="${esc(url)}" style="display:inline-block;background:#EE2329;color:#fff;text-decoration:none;font-weight:700;padding:10px 20px;border-radius:8px">${esc(label)}</a></p>` : '');

// ─────────────── The admin page & media supervisor (settings) ───────────────
//
// media_flow: { adminEmail, supervisorEmail, supervisorName, siteUrl, token }
// — set from the admin page. adminEmail gets «a design opportunity is
// waiting» and «the final design is ready»; the supervisor gets each
// forwarded request with the link to his page; token is that link's key.
const FLOW_SETTING = 'media_flow';
const SUPERVISOR = 'المشرف العام على الإعلام';
const newToken = () => crypto.randomBytes(24).toString('base64url');
const flowSettings = async () => {
  const row = await Settings.findByPk(FLOW_SETTING);
  let v = row?.value && typeof row.value === 'object' ? row.value : {};
  if (!v.token) {
    v = { ...v, token: newToken() };
    await Settings.upsert({ key: FLOW_SETTING, value: v });
  }
  return {
    adminEmail: String(v.adminEmail || ''),
    supervisorEmail: String(v.supervisorEmail || ''),
    supervisorName: String(v.supervisorName || '').trim() || SUPERVISOR,
    siteUrl: String(process.env.CLIENT_URL || v.siteUrl || '').replace(/\/+$/, ''),
    token: v.token
  };
};
const emails = (s) => String(s || '').split(/[,;\s]+/).map(x => x.trim()).filter(x => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
const deskLink = (S) => (S.siteUrl ? `${S.siteUrl}/media-desk/${S.token}` : '');
const adminLink = (S) => (S.siteUrl ? `${S.siteUrl}/admin/dashboard` : '');

// Notifications for the PM's and the manager's «الإشعارات».
const notify = async (feeds, type, title, d, body, actorName, tone = 'info') => {
  if (!models.Notification) return;
  try {
    await models.Notification.bulkCreate(feeds.map(audience => ({
      audience, type, title: String(title).slice(0, 300), body: body || null, employeeId: d.employeeId, actorName: actorName || null, tone
    })));
  } catch (err) { console.error('media notification failed:', err.message); }
};

// «A design opportunity is waiting» → the admin page's email.
const mailIntake = async (d, how) => {
  const S = await flowSettings();
  const name = d.title || 'طلب تصميم';
  await sendMail(emails(S.adminEmail), `فرصة تصميم إعلان متاحة — ${name}`,
    `<p>وصل طلب تصميم إعلان جديد إلى صفحة الإدارة: <b>«${esc(name)}»</b> (${fmtMediaNo(d.requestNumber)}) — ${esc(how)}.</p>
     <p>اطّلع عليه، ثم حوّله إلى ${esc(S.supervisorName)} لتنفيذ التصميم، أو أعده لمنفذ الطلب إن كانت بياناته ناقصة.</p>${button(adminLink(S), 'فتح صفحة الإدارة')}${OPEN_ADMIN}`);
};
// The request (or a return note) → the media supervisor, with his link.
const mailSupervisor = async (d, { note, again = false, returned = false, from } = {}) => {
  const S = await flowSettings();
  const to = emails(S.supervisorEmail);
  const name = d.title || 'طلب تصميم';
  await sendMail(to, `${returned ? 'مطلوب تعديل على تصميم' : again ? 'تذكير: طلب تصميم بانتظارك' : 'طلب تصميم إعلان جديد'} — ${name}`,
    `<p>مرحباً ${esc(S.supervisorName)}،</p>
     <p>${returned ? `أعاد <b>${esc(from || 'المراجع')}</b> تصميم` : again ? 'تذكير بطلب تصميم' : 'وصلك طلب تصميم'} <b>«${esc(name)}»</b> (${fmtMediaNo(d.requestNumber)})${returned ? ' مع ملاحظات للتعديل' : ' للاعتماد والتنفيذ'}.</p>
     ${commentBox(returned ? 'الملاحظات:' : 'ملاحظة صفحة الإدارة:', note)}
     <p>تجد في صفحتك بيانات الطلب وصوره، ومنها ترفع التصميم النهائي ليعود إلى صفحة الإدارة للمراجعة والاعتماد.</p>${button(deskLink(S), 'فتح صفحة طلبات التصميم')}`);
  return to.length > 0;
};

// ─────────────── Helpers ───────────────

// Same scale as the editor: 14 checks of the form.
const MEDIA_CHECKS = 14;
const completionOf = (form) => Math.floor(((MEDIA_CHECKS - Math.min(MEDIA_CHECKS, mediaMissing(form).length)) / MEDIA_CHECKS) * 100);

const titleOf = (data) => String(data?.form?.activity || data?.source?.targetName || '').trim().slice(0, 250) || null;

const summary = (d) => ({
  id: d.requestId,
  number: d.requestNumber,
  requestId: d.requestId,
  requestNumber: d.requestNumber,
  title: d.title,
  status: d.status,
  completion: d.completion,
  designVersion: d.designVersion,
  submittedAt: d.submittedAt,
  approvedAt: d.approvedAt,
  forwardedAt: d.forwardedAt,
  createdAt: d.createdAt,
  updatedAt: d.updatedAt,
  lastNote: d.lastNote,
  lastEventType: d.lastEventType,
  author: d.author ? { employeeId: d.author.employeeId, name: d.author.name, section: d.author.section } : undefined
});

const eventsOf = (id) => MediaRequestEvent.findAll({ where: { requestId: id }, order: [['seq', 'ASC']] });
const filesOf = (id) => MediaRequestFile.findAll({
  where: { requestId: id }, attributes: ['fileId', 'kind', 'name', 'mime', 'size', 'uploadedByRole', 'createdAt'], order: [['createdAt', 'ASC']]
});
const full = async (d, extra = {}) => {
  const [events, files] = await Promise.all([eventsOf(d.requestId), filesOf(d.requestId)]);
  return { ...summary(d), data: d.data, events, files, ...extra };
};

// Serialize the steps of one request and append its next event.
const lockRequest = (id, transaction) => sequelize.query('SELECT pg_advisory_xact_lock(hashtext(:k))', { replacements: { k: `media-request-${id}` }, transaction });
const addEvent = async (d, e, transaction) => {
  const [rows] = await sequelize.query('SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM media_request_events WHERE "requestId" = :id', { replacements: { id: d.requestId }, transaction });
  const seq = Number(rows?.[0]?.next) || 1;
  return MediaRequestEvent.create({ requestId: d.requestId, seq, ...e }, { transaction });
};

const sendFile = (res, f) => {
  res.set('Content-Type', f.mime || 'application/octet-stream');
  res.set('Content-Disposition', `attachment; filename="file"; filename*=UTF-8''${encodeURIComponent(f.name)}`);
  res.send(Buffer.from(f.content));
};
const readUpload = (req, res) => {
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || !buf.length) { bad(res, 400, 'Empty file', 'الملف فارغ'); return null; }
  if (buf.length > MAX_FILE_BYTES) { bad(res, 413, 'File too large', `الملف أكبر من ${MAX_FILE_BYTES / 1048576} MB`); return null; }
  let name = 'file';
  try { name = decodeURIComponent(String(req.get('X-File-Name') || 'file')); } catch { /* keep default */ }
  return { buf, name: name.slice(0, 250), mime: String(req.get('X-File-Type') || 'application/octet-stream').slice(0, 120) };
};

// The design version a document shows: the approved one, else the latest.
const deliveryOf = (events, version) => [...events].reverse().find(e => e.type === 'design_delivered' && (version == null || e.designVersion === version));

const sendDocument = async (res, d) => {
  const events = await eventsOf(d.requestId);
  const data = d.data || {};
  const form = normalizeMediaForm(data.form);
  const delivery = deliveryOf(events, d.designVersion || null);
  const ids = [...form.images.map(im => im.fileId), ...((delivery?.files) || []).map(f => f.fileId)];
  const rows = ids.length ? await MediaRequestFile.findAll({ where: { requestId: d.requestId, fileId: ids } }) : [];
  const images = {}; const files = {};
  rows.forEach(f => {
    files[f.fileId] = { name: f.name, size: f.size, mime: f.mime };
    if (/^image\//.test(f.mime || '')) images[f.fileId] = `data:${f.mime};base64,${Buffer.from(f.content).toString('base64')}`;
  });
  const author = d.author || await Employee.findByPk(d.employeeId, { attributes: ['name', 'section'] });
  res.set('Content-Type', 'text/html; charset=utf-8');
  res.send(renderMediaRequestDocument({ request: d, data, author, events, images, files }));
};

// ═════════════════════ Employee ═════════════════════

const mine = (req) => MediaRequest.findOne({ where: { requestId: req.params.id, employeeId: req.employee.employeeId } });

exports.myList = async (req, res) => {
  try {
    const list = await MediaRequest.findAll({ where: { employeeId: req.employee.employeeId }, attributes: { exclude: ['data'] }, order: [['updatedAt', 'DESC']] });
    res.json(list.map(summary));
  } catch (err) { fail(res, 'myList')(err); }
};

const createRequest = (employee, data, completion) => sequelize.transaction(async (transaction) => {
  await sequelize.query("SELECT pg_advisory_xact_lock(hashtext('media-request-number'))", { transaction });
  const [rows] = await sequelize.query('SELECT COALESCE(MAX("requestNumber"), 0) + 1 AS next FROM media_requests', { transaction });
  return MediaRequest.create({
    requestNumber: Number(rows?.[0]?.next) || 1,
    employeeId: employee.employeeId,
    title: titleOf(data),
    data,
    completion: Math.max(0, Math.min(100, Number(completion) || 0))
  }, { transaction });
});

exports.myCreate = async (req, res) => {
  try {
    const data = req.body?.data && typeof req.body.data === 'object' ? req.body.data : { v: 1, form: {}, source: {} };
    if (JSON.stringify(data).length > MAX_DATA_CHARS) return bad(res, 413, 'Data too large', 'بيانات الطلب كبيرة جدًا');
    const d = await createRequest(req.employee, data, req.body?.completion);
    res.status(201).json(await full(d));
  } catch (err) { fail(res, 'myCreate')(err); }
};

// A request from a plan target's embedded media form: the form is copied
// and its images are copied into the request (the plan keeps its own).
exports.myFromPlan = async (req, res) => {
  try {
    const { planId, targetId } = req.body || {};
    const plan = planId && await ExecutionPlan.findOne({ where: { planId, employeeId: req.employee.employeeId } });
    if (!plan) return bad(res, 404, 'Plan not found', 'الخطة غير موجودة');
    const targets = Array.isArray(plan.data?.targets) ? plan.data.targets : [];
    const t = targets.find(x => x && x.id === targetId);
    if (!t) return bad(res, 404, 'Target not found', 'المستهدف غير موجود في الخطة');
    const form = { ...(t.media?.form && typeof t.media.form === 'object' ? t.media.form : {}) };
    if (!String(form.implementer || '').trim()) form.implementer = req.employee.name || '';
    if (!String(form.activity || '').trim()) form.activity = t.name || '';
    const imgs = (Array.isArray(form.images) ? form.images : []).filter(im => im && im.fileId);
    form.images = [];
    const data = {
      v: 1,
      form,
      source: {
        planId: plan.planId,
        planNo: `EP-${String(plan.planNumber).padStart(3, '0')}`,
        planTitle: plan.title || '',
        targetId: t.id,
        targetName: t.name || '',
        kitId: t.content?.kitId || '',
        kitNo: t.content?.kitNo || ''
      }
    };
    const d = await createRequest(req.employee, data, 0);
    for (const im of imgs) {
      const src = await ExecutionPlanFile.findOne({ where: { planId: plan.planId, fileId: im.fileId } });
      if (!src) continue;
      const f = await MediaRequestFile.create({
        requestId: d.requestId, kind: 'image', name: src.name, mime: src.mime, size: src.size, content: src.content,
        uploadedByRole: 'employee', uploadedBy: req.employee.employeeId
      });
      data.form.images.push({ fileId: f.fileId, name: f.name, size: f.size, mime: f.mime || '', caption: im.caption || '' });
    }
    await d.update({ data: { ...data }, completion: completionOf(data.form) });
    res.status(201).json(await full(d));
  } catch (err) { fail(res, 'myFromPlan')(err); }
};

exports.myGet = async (req, res) => {
  try {
    const d = await mine(req);
    if (!d) return notFound(res);
    res.json(await full(d, { pm: (await pmEmployee())?.name || null }));
  } catch (err) { fail(res, 'myGet')(err); }
};

exports.mySave = async (req, res) => {
  try {
    const d = await mine(req);
    if (!d) return notFound(res);
    if (!EDITABLE.includes(d.status)) return wrongState(res, 'الطلب لدى فريق التصميم أو قيد الاعتماد ولا يمكن تعديله الآن');
    const data = req.body?.data;
    if (!data || typeof data !== 'object' || typeof data.form !== 'object') return bad(res, 400, 'Invalid data', 'بيانات الطلب غير صحيحة');
    if (JSON.stringify(data).length > MAX_DATA_CHARS) return bad(res, 413, 'Data too large', 'بيانات الطلب كبيرة جدًا');
    await d.update({ data, title: titleOf(data), completion: Math.max(0, Math.min(100, Number(req.body?.completion) || 0)) });
    res.json({ ok: true, updatedAt: d.updatedAt });
  } catch (err) { fail(res, 'mySave')(err); }
};

// Only a draft that was never sent; its files go with it.
exports.myDelete = async (req, res) => {
  try {
    const d = await mine(req);
    if (!d) return notFound(res);
    if (d.status !== 'draft' || (await MediaRequestEvent.count({ where: { requestId: d.requestId } })) > 0) {
      return bad(res, 409, 'Already sent', 'لا يمكن حذف طلب سبق إرساله');
    }
    await MediaRequestFile.destroy({ where: { requestId: d.requestId } });
    await d.destroy({ force: true });
    res.json({ ok: true });
  } catch (err) { fail(res, 'myDelete')(err); }
};

// POST /mine/:id/files — raw body (the ad images).
exports.myUpload = async (req, res) => {
  try {
    const d = await mine(req);
    if (!d) return notFound(res);
    if (!EDITABLE.includes(d.status)) return wrongState(res, 'الطلب لدى فريق التصميم أو قيد الاعتماد ولا يمكن تعديله الآن');
    const up = readUpload(req, res);
    if (!up) return;
    const f = await MediaRequestFile.create({
      requestId: d.requestId, kind: 'image', name: up.name, mime: up.mime, size: up.buf.length, content: up.buf,
      uploadedByRole: 'employee', uploadedBy: req.employee.employeeId
    });
    res.status(201).json({ fileId: f.fileId, name: f.name, size: f.size, mime: f.mime, kind: f.kind });
  } catch (err) { fail(res, 'myUpload')(err); }
};

// Removing an image deletes it unless a sent copy of the form (an event)
// still refers to it — the history keeps it.
exports.myDeleteFile = async (req, res) => {
  try {
    const d = await mine(req);
    if (!d) return notFound(res);
    if (!EDITABLE.includes(d.status)) return wrongState(res, 'الطلب لدى فريق التصميم أو قيد الاعتماد ولا يمكن تعديله الآن');
    const events = await eventsOf(d.requestId);
    const kept = events.some(e => (e.data?.form?.images || []).some(im => im && im.fileId === req.params.fileId));
    if (!kept) await MediaRequestFile.destroy({ where: { requestId: d.requestId, fileId: req.params.fileId, kind: 'image' } });
    res.json({ ok: true, kept });
  } catch (err) { fail(res, 'myDeleteFile')(err); }
};

exports.myFile = async (req, res) => {
  try {
    const f = await MediaRequestFile.findByPk(req.params.fileId);
    const d = f && await MediaRequest.findByPk(f.requestId, { attributes: ['requestId', 'employeeId'] });
    if (!f || !d || d.employeeId !== req.employee.employeeId) return bad(res, 404, 'File not found', 'الملف غير موجود');
    sendFile(res, f);
  } catch (err) { fail(res, 'myFile')(err); }
};

// Send (or re-send after a return to the employee): to the project
// manager for the brief's approval, or — approved with its training kit,
// or the manager already approved the brief — straight to the admin page.
// «تكلفة البرنامج» from the employee's approved financial request (the
// fee the manager set; «مجاني» when 0) — re-read on submit, so the cost in
// the design request is the approved one.
const applyFinance = async (d, employeeId) => {
  const src = d.data?.source || {};
  if (!src.financeId) return null;
  const fr = await FinancialRequest.findOne({ where: { requestId: src.financeId, employeeId } });
  if (!fr || fr.status !== 'approved') return 'طلب الصرف المرتبط لم يعد معتمدًا — اختر طلب صرف معتمدًا أو ألغِ الربط';
  const v = await FinancialRequestVersion.findOne({ where: { requestId: fr.requestId, versionNumber: fr.approvedVersion } });
  const C = computeFinance(v?.data || fr.data || {});
  const cost = feeText(C.fee);
  if (!cost) return 'لم يحدد المدير قيمة التسجيل في طلب الصرف المرتبط';
  const form = { ...(d.data.form || {}), cost };
  await d.update({ data: { ...d.data, form, source: { ...src, financeNo: fmtReqNo(fr.requestNumber), financeTitle: fr.title || '', financeFee: C.fee } } });
  return null;
};

exports.mySubmit = async (req, res) => {
  try {
    const d = await mine(req);
    if (!d) return notFound(res);
    if (!EDITABLE.includes(d.status)) return wrongState(res, 'الطلب مُرسل بالفعل');
    const finErr = await applyFinance(d, req.employee.employeeId);
    if (finErr) return bad(res, 409, 'Linked financial request is not approved', finErr, { code: 'FINANCE_LINK' });
    const miss = mediaMissing(d.data?.form);
    if (miss.length) return bad(res, 400, 'Form incomplete', `أكمل النموذج قبل الإرسال: ${miss.slice(0, 4).join('، ')}${miss.length > 4 ? '…' : ''}`, { missing: miss });
    const note = String(req.body?.note || '').trim();
    const resend = d.status === 'returned_employee' || (await MediaRequestEvent.count({ where: { requestId: d.requestId } })) > 0;
    if (resend && !note) return bad(res, 400, 'Describe what you changed', 'اكتب ما الذي عدّلته في الطلب قبل إعادة إرساله');
    const src = d.data?.source || {};
    const withKit = !!src.kitApproved;
    // Linked to an approved financial request (made from it, or picked in
    // the form — applyFinance checked it is approved) or an approved kit:
    // the brief was approved with it — straight to the admin page.
    const approvedWith = withKit || !!src.financeApproved || !!src.financeId;
    const briefOk = approvedWith || (await MediaRequestEvent.count({ where: { requestId: d.requestId, type: 'brief_manager_approved' } })) > 0;
    const to = briefOk ? 'intake' : 'brief_pm';
    const pm = to === 'brief_pm' ? await pmEmployee() : null;
    if (to === 'brief_pm' && !pm) return bad(res, 409, 'No project manager is set', 'لم يُحدَّد مسؤول إدارة المشاريع بعد — تواصل مع المدير', { code: 'NO_PM' });
    const type = resend ? 'resubmitted' : 'submitted';
    await sequelize.transaction(async (transaction) => {
      await lockRequest(d.requestId, transaction);
      await addEvent(d, {
        type, actorRole: 'employee', actorName: req.employee.name, actorId: req.employee.employeeId,
        note: note || null, data: d.data, statusAfter: to
      }, transaction);
      await d.update({ status: to, submittedAt: new Date(), lastNote: note || null, lastEventType: type }, { transaction });
    });
    const name = d.title || 'طلب تصميم';
    if (to === 'brief_pm') {
      sendMail(pm.email, `طلب تصميم إعلان للاعتماد — ${name}`,
        `<p>مرحباً ${esc(pm.name)}،</p><p>أرسل <b>${esc(req.employee.name)}</b> طلب تصميم الإعلان <b>«${esc(name)}»</b> (${fmtMediaNo(d.requestNumber)}) لاعتمادك قبل تحويله لفريق الإعلام.</p>
         ${commentBox('ملاحظة:', note)}<p>افتحي «لوحة إدارة المشاريع» ← «طلبات التصميم».</p>`);
      notify(['pm'], 'media_submitted', `${req.employee.name} أرسل طلب تصميم إعلان للاعتماد — ${name}`, d, note, req.employee.name);
    } else {
      mailIntake(d, approvedWith ? approvedNote(d.data?.source) : 'بعد اعتماد المدير وتعديل منفذ الطلب');
    }
    res.json(await full(d));
  } catch (err) { fail(res, 'mySubmit')(err); }
};

// The section head confirms the design the admin page approved: approve →
// the project manager, reject (notes) → back to the media supervisor.
exports.myCheck = async (req, res) => {
  try {
    const d = await MediaRequest.findOne({ where: { requestId: req.params.id, employeeId: req.employee.employeeId }, include: [withAuthor] });
    if (!d) return notFound(res);
    if (d.status !== 'employee_check') return wrongState(res, 'لا يوجد تصميم بانتظار مراجعتك في هذا الطلب');
    const approve = req.body?.decision === 'approve';
    if (!approve && req.body?.decision !== 'reject') return bad(res, 400, 'Choose approve or reject', 'اختر اعتماد التصميم أو رفضه');
    const comment = String(req.body?.comment || '').trim();
    if (!approve && !comment) return bad(res, 400, 'Write what needs changing', 'اكتب الملاحظات المطلوب تعديلها في التصميم');
    const pm = approve ? await pmEmployee() : null;
    if (approve && !pm) return bad(res, 409, 'No project manager is set', 'لم يُحدَّد مسؤول إدارة المشاريع بعد — تواصل مع المدير', { code: 'NO_PM' });
    const to = approve ? 'pm_review' : 'design';
    const type = approve ? 'employee_approved' : 'employee_rejected';
    await sequelize.transaction(async (transaction) => {
      await lockRequest(d.requestId, transaction);
      await addEvent(d, {
        type, actorRole: 'employee', actorName: req.employee.name, actorId: req.employee.employeeId,
        note: comment || null, designVersion: d.designVersion, statusAfter: to
      }, transaction);
      await d.update({ status: to, lastNote: comment || null, lastEventType: type }, { transaction });
    });
    const name = d.title || 'طلب تصميم';
    if (approve) {
      sendMail(pm.email, `تصميم إعلان للمراجعة — ${name}`,
        `<p>مرحباً ${esc(pm.name)}،</p><p>راجع <b>${esc(req.employee.name)}</b> (منفذ الطلب) تصميم <b>«${esc(name)}»</b> (${fmtMediaNo(d.requestNumber)} — التصميم الإصدار ${d.designVersion}) بعد صفحة الإدارة، وأكّد صلاحيته وأرسله لمراجعتك.</p>
         ${commentBox('ملاحظة:', comment)}<p>افتحي «لوحة إدارة المشاريع» ← «طلبات التصميم».</p>`);
      notify(['pm'], 'media_design_ready', `تصميم إعلان بانتظار مراجعتك — ${name}`, d, comment, req.employee.name);
    } else {
      mailSupervisor(d, { note: comment, returned: true, from: req.employee.name });
      const S = await flowSettings();
      sendMail(emails(S.adminEmail), `أعاد منفذ الطلب التصميم للتعديل — ${name}`,
        `<p>أعاد <b>${esc(req.employee.name)}</b> تصميم <b>«${esc(name)}»</b> (${fmtMediaNo(d.requestNumber)} — الإصدار ${d.designVersion}) إلى ${esc(S.supervisorName)} للتعديل، وتصلك النسخة المعدلة للمراجعة.</p>${commentBox('ملاحظات منفذ الطلب:', comment)}${button(adminLink(S), 'فتح صفحة الإدارة')}`);
    }
    res.json(await full(d));
  } catch (err) { fail(res, 'myCheck')(err); }
};

exports.myDocument = async (req, res) => {
  try {
    const d = await MediaRequest.findOne({ where: { requestId: req.params.id, employeeId: req.employee.employeeId }, include: [withAuthor] });
    if (!d) return notFound(res);
    await sendDocument(res, d);
  } catch (err) { fail(res, 'myDocument')(err); }
};

// ═════════════════════ Design team (admin dashboard) ═════════════════════

// The design team, the PM and the manager see a request once it was sent.
const sentWhere = { status: { [Op.ne]: 'draft' } };
const sentRequest = (id) => MediaRequest.findOne({ where: { requestId: id, ...sentWhere }, include: [withAuthor] });
const adminName = (req, fallback = 'فريق التصميم') => req.admin?.fullName || req.admin?.username || fallback;

const listFor = (scopeWhere) => async (req, res) => {
  try {
    const where = { ...sentWhere, ...scopeWhere(req) };
    const list = await MediaRequest.findAll({ where, attributes: { exclude: ['data'] }, include: [withAuthor], order: [['updatedAt', 'DESC']] });
    res.json(list.map(summary));
  } catch (err) { fail(res, 'list')(err); }
};

exports.designList = listFor((req) => (req.query.scope === 'active' ? { status: { [Op.ne]: 'approved' } } : req.query.scope === 'design' ? { status: 'design' } : {}));

exports.reviewGet = async (req, res) => {
  try {
    const d = await sentRequest(req.params.id);
    if (!d) return notFound(res);
    res.json(await full(d));
  } catch (err) { fail(res, 'reviewGet')(err); }
};

// ── Design files & delivery — shared by the media supervisor's page and
// the admin page (uploading on the supervisor's behalf). ──
const uploadDesign = async (req, res, d, role, by) => {
  if (d.status !== 'design') return wrongState(res, 'الطلب ليس لدى التصميم الآن');
  const up = readUpload(req, res);
  if (!up) return undefined;
  const f = await MediaRequestFile.create({
    requestId: d.requestId, kind: 'design', name: up.name, mime: up.mime, size: up.buf.length, content: up.buf,
    uploadedByRole: role, uploadedBy: by || null
  });
  return res.status(201).json({ fileId: f.fileId, name: f.name, size: f.size, mime: f.mime, kind: f.kind });
};
// A design file not delivered yet can be removed; delivered ones stay.
const dropDesign = async (req, res, d) => {
  if (d.status !== 'design') return wrongState(res, 'الطلب ليس لدى التصميم الآن');
  const events = await eventsOf(d.requestId);
  if (events.some(e => (e.files || []).some(f => f.fileId === req.params.fileId))) {
    return bad(res, 409, 'Already delivered', 'هذا الملف ضمن تصميم سبق تسليمه ويبقى في السجل');
  }
  await MediaRequestFile.destroy({ where: { requestId: d.requestId, fileId: req.params.fileId, kind: 'design' } });
  return res.json({ ok: true });
};
// Deliver design version N+1 → the admin page checks it (admin_check).
const deliverDesign = async (req, res, d, actor) => {
  if (d.status !== 'design') return wrongState(res, 'الطلب ليس لدى التصميم الآن');
  const ids = Array.isArray(req.body?.fileIds) ? [...new Set(req.body.fileIds.map(String))] : [];
  if (!ids.length) return bad(res, 400, 'Attach the design', 'أرفق ملف التصميم قبل الإرسال');
  const rows = await MediaRequestFile.findAll({ where: { requestId: d.requestId, fileId: ids, kind: 'design' }, attributes: ['fileId', 'name', 'size', 'mime'], order: [['createdAt', 'ASC']] });
  if (rows.length !== ids.length) return bad(res, 400, 'Unknown files', 'بعض الملفات غير موجودة في هذا الطلب');
  const note = String(req.body?.note || '').trim().slice(0, 4000);
  const version = d.designVersion + 1;
  await sequelize.transaction(async (transaction) => {
    await lockRequest(d.requestId, transaction);
    await addEvent(d, {
      type: 'design_delivered', ...actor, note: note || null, designVersion: version,
      files: rows.map(f => ({ fileId: f.fileId, name: f.name, size: f.size, mime: f.mime || '' })), statusAfter: 'admin_check'
    }, transaction);
    await d.update({ status: 'admin_check', designVersion: version, lastNote: note || null, lastEventType: 'design_delivered' }, { transaction });
  });
  if (actor.actorRole === 'supervisor') {
    const S = await flowSettings();
    const name = d.title || 'طلب تصميم';
    sendMail(emails(S.adminEmail), `التصميم النهائي جاهز للمراجعة — ${name}`,
      `<p>رفع <b>${esc(actor.actorName)}</b> التصميم النهائي (الإصدار ${version}) لطلب <b>«${esc(name)}»</b> (${fmtMediaNo(d.requestNumber)}).</p>
       ${commentBox('ملاحظة المشرف:', note)}<p>راجعه في صفحة الإدارة، ثم اعتمده ليُحوَّل إلى مسؤول إدارة المشاريع ثم المدير، أو أعده للمشرف مع الملاحظات.</p>${button(adminLink(S), 'فتح صفحة الإدارة')}`);
  }
  return res.json(await full(d));
};

exports.designUpload = async (req, res) => {
  try {
    const d = await sentRequest(req.params.id);
    if (!d) return notFound(res);
    await uploadDesign(req, res, d, 'designer', req.admin?.adminId);
  } catch (err) { fail(res, 'designUpload')(err); }
};
exports.designDeleteFile = async (req, res) => {
  try {
    const d = await sentRequest(req.params.id);
    if (!d) return notFound(res);
    await dropDesign(req, res, d);
  } catch (err) { fail(res, 'designDeleteFile')(err); }
};
exports.reviewFile = async (req, res) => {
  try {
    const f = await MediaRequestFile.findByPk(req.params.fileId);
    const d = f && await MediaRequest.findByPk(f.requestId, { attributes: ['requestId'] });
    if (!f || !d) return bad(res, 404, 'File not found', 'الملف غير موجود');
    sendFile(res, f);
  } catch (err) { fail(res, 'reviewFile')(err); }
};
// The admin page uploads a design it received another way, on the
// supervisor's behalf.
exports.designDeliver = async (req, res) => {
  try {
    const d = await sentRequest(req.params.id);
    if (!d) return notFound(res);
    await deliverDesign(req, res, d, { actorRole: 'admin', actorName: adminName(req, 'إدارة المنصة'), actorId: req.admin?.adminId || null });
  } catch (err) { fail(res, 'designDeliver')(err); }
};

// One step taken on the admin page: event + status, in one transaction.
const step = async (d, event, to, transaction0) => {
  const run = async (transaction) => {
    await lockRequest(d.requestId, transaction);
    await addEvent(d, { ...event, designVersion: d.designVersion, statusAfter: to }, transaction);
    await d.update({ status: to, lastNote: event.note || null, lastEventType: event.type, ...(to === 'design' && !d.forwardedAt ? { forwardedAt: new Date() } : {}) }, { transaction });
  };
  return transaction0 ? run(transaction0) : sequelize.transaction(run);
};
const adminActor = (req) => ({ actorRole: 'admin', actorName: adminName(req, 'إدارة المنصة'), actorId: req.admin?.adminId || null });

// intake → design: forward to the media supervisor (email with his link).
exports.designForward = async (req, res) => {
  try {
    const d = await sentRequest(req.params.id);
    if (!d) return notFound(res);
    // (also a request the old line left with the design team)
    if (!(d.status === 'intake' || (d.status === 'design' && !d.forwardedAt))) return wrongState(res, 'الطلب ليس في صفحة الإدارة بانتظار التحويل');
    const note = String(req.body?.note || '').trim().slice(0, 4000);
    await step(d, { type: 'forwarded', ...adminActor(req), note: note || null }, 'design');
    const mailed = await mailSupervisor(d, { note });
    res.json({ ...(await full(d)), mailed });
  } catch (err) { fail(res, 'designForward')(err); }
};
// intake → returned_employee: the data is incomplete.
exports.designReturn = async (req, res) => {
  try {
    const d = await sentRequest(req.params.id);
    if (!d) return notFound(res);
    if (d.status !== 'intake') return wrongState(res, 'الطلب ليس في صفحة الإدارة بانتظار التحويل');
    const note = String(req.body?.note || '').trim().slice(0, 4000);
    if (!note) return bad(res, 400, 'Write what needs fixing', 'اكتب ما المطلوب تعديله في الطلب');
    await step(d, { type: 'admin_returned', ...adminActor(req), note, returnTo: 'employee' }, 'returned_employee');
    sendMail(d.author?.email, `مطلوب تعديل على طلب التصميم — ${d.title || 'طلب تصميم'}`,
      `<p>مرحباً ${esc(d.author?.name)}،</p><p>أعادت صفحة الإدارة طلبك <b>«${esc(d.title || '')}»</b> (${fmtMediaNo(d.requestNumber)}) لاستكمال بياناته قبل تحويله لفريق الإعلام.</p>${commentBox('الملاحظات:', note)}${OPEN_EMP}`);
    res.json(await full(d));
  } catch (err) { fail(res, 'designReturn')(err); }
};
// design: send the supervisor a reminder.
exports.designRemind = async (req, res) => {
  try {
    const d = await sentRequest(req.params.id);
    if (!d) return notFound(res);
    if (d.status !== 'design') return wrongState(res, 'الطلب ليس لدى المشرف العام على الإعلام');
    const mailed = await mailSupervisor(d, { again: true, note: String(req.body?.note || '').trim().slice(0, 4000) });
    res.json({ ok: true, mailed, mailEnabled: !!process.env.SENDGRID_API_KEY });
  } catch (err) { fail(res, 'designRemind')(err); }
};
// admin_check: approve the final design → the same section head confirms
// it (employee_check), or return it to the supervisor.
exports.designCheck = async (req, res) => {
  try {
    const d = await sentRequest(req.params.id);
    if (!d) return notFound(res);
    if (d.status !== 'admin_check') return wrongState(res, 'لا يوجد تصميم بانتظار مراجعة صفحة الإدارة');
    const approve = req.body?.decision === 'approve';
    if (!approve && req.body?.decision !== 'return') return bad(res, 400, 'Choose approve or return', 'اختر الاعتماد أو الإعادة');
    const note = String(req.body?.comment || '').trim().slice(0, 4000);
    if (!approve && !note) return bad(res, 400, 'Write what needs changing', 'اكتب الملاحظات المطلوب تعديلها في التصميم');
    const actor = adminActor(req);
    await step(d, { type: approve ? 'design_approved' : 'design_rejected', ...actor, note: note || null, returnTo: approve ? null : 'designer' }, approve ? 'employee_check' : 'design');
    const name = d.title || 'طلب تصميم';
    if (approve) {
      sendMail(d.author?.email, `تصميم طلبك جاهز لمراجعتك — ${name}`,
        `<p>مرحباً ${esc(d.author?.name)}،</p><p>راجعت صفحة الإدارة التصميم النهائي (الإصدار ${d.designVersion}) لطلبك <b>«${esc(name)}»</b> (${fmtMediaNo(d.requestNumber)}) وأرسلته إليك للتأكد من صلاحيته.</p>
         ${commentBox('ملاحظة:', note)}<p>افتح «الطلبات» ← «طلبات التصميم» في لوحة الموظف: اعتمده ليُرسل إلى مسؤول إدارة المشاريع ثم المدير، أو أعده للمشرف العام على الإعلام مع ملاحظاتك.</p>`);
    } else {
      mailSupervisor(d, { note, returned: true, from: actor.actorName });
    }
    res.json(await full(d));
  } catch (err) { fail(res, 'designCheck')(err); }
};

// The admin page's settings: emails, the supervisor's name and link.
const settingsOut = (S) => ({
  adminEmail: S.adminEmail, supervisorEmail: S.supervisorEmail, supervisorName: S.supervisorName, siteUrl: S.siteUrl,
  token: S.token, mailEnabled: !!process.env.SENDGRID_API_KEY
});
exports.designSettings = async (req, res) => {
  try { res.json(settingsOut(await flowSettings())); } catch (err) { fail(res, 'designSettings')(err); }
};
exports.designSaveSettings = async (req, res) => {
  try {
    const S = await flowSettings();
    const b = req.body || {};
    const clean = (v, max = 300) => String(v == null ? '' : v).trim().slice(0, max);
    const adminEmail = clean(b.adminEmail); const supervisorEmail = clean(b.supervisorEmail);
    for (const [k, v] of [['adminEmail', adminEmail], ['supervisorEmail', supervisorEmail]]) {
      if (v && emails(v).length !== v.split(/[,;\s]+/).filter(Boolean).length) return bad(res, 400, `Invalid ${k}`, 'تحقق من صحة البريد الإلكتروني');
    }
    const origin = clean(b.siteUrl, 200);
    const value = {
      adminEmail, supervisorEmail, supervisorName: clean(b.supervisorName, 120) || SUPERVISOR,
      siteUrl: /^https?:\/\/[^\s/]+$/i.test(origin) ? origin : S.siteUrl,
      token: b.rotate ? newToken() : S.token
    };
    await Settings.upsert({ key: FLOW_SETTING, value });
    console.log(`media flow settings updated by admin ${req.admin?.adminId}${b.rotate ? ' (new supervisor link)' : ''}`);
    res.json(settingsOut(await flowSettings()));
  } catch (err) { fail(res, 'designSaveSettings')(err); }
};

// ═════════════════════ Media supervisor (link with a key) ═════════════════════
//
// No login: /media-desk/:token. He sees every request forwarded to him,
// reads it, downloads its images, uploads the final design and delivers it
// back to the admin page.

const deskAuth = async (req, res, next) => {
  try {
    const S = await flowSettings();
    const a = Buffer.from(String(req.params.token || '')); const b = Buffer.from(S.token);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return bad(res, 404, 'Not found', 'الرابط غير صحيح أو تغيّر — اطلب الرابط الجديد من إدارة المنصة');
    req.desk = S;
    next();
  } catch (err) { fail(res, 'deskAuth')(err); }
};
const deskRequest = (id) => MediaRequest.findOne({ where: { requestId: id, forwardedAt: { [Op.ne]: null }, ...sentWhere }, include: [withAuthor] });
// The supervisor sees the request, its files and the line — not the
// employee's email.
const deskFull = async (d) => {
  const x = await full(d);
  if (x.author) delete x.author.email;
  return x;
};
exports.deskAuth = deskAuth;
exports.deskList = async (req, res) => {
  try {
    const list = await MediaRequest.findAll({ where: { forwardedAt: { [Op.ne]: null }, ...sentWhere }, attributes: { exclude: ['data'] }, include: [withAuthor], order: [['updatedAt', 'DESC']] });
    res.json({ supervisorName: req.desk.supervisorName, requests: list.map(summary) });
  } catch (err) { fail(res, 'deskList')(err); }
};
exports.deskGet = async (req, res) => {
  try {
    const d = await deskRequest(req.params.id);
    if (!d) return notFound(res);
    res.json(await deskFull(d));
  } catch (err) { fail(res, 'deskGet')(err); }
};
exports.deskFile = async (req, res) => {
  try {
    const f = await MediaRequestFile.findByPk(req.params.fileId);
    const d = f && await MediaRequest.findOne({ where: { requestId: f.requestId, forwardedAt: { [Op.ne]: null } }, attributes: ['requestId'] });
    if (!f || !d) return bad(res, 404, 'File not found', 'الملف غير موجود');
    sendFile(res, f);
  } catch (err) { fail(res, 'deskFile')(err); }
};
exports.deskDocument = async (req, res) => {
  try {
    const d = await deskRequest(req.params.id);
    if (!d) return notFound(res);
    await sendDocument(res, d);
  } catch (err) { fail(res, 'deskDocument')(err); }
};
exports.deskUpload = async (req, res) => {
  try {
    const d = await deskRequest(req.params.id);
    if (!d) return notFound(res);
    await uploadDesign(req, res, d, 'supervisor', null);
  } catch (err) { fail(res, 'deskUpload')(err); }
};
exports.deskDeleteFile = async (req, res) => {
  try {
    const d = await deskRequest(req.params.id);
    if (!d) return notFound(res);
    await dropDesign(req, res, d);
  } catch (err) { fail(res, 'deskDeleteFile')(err); }
};
exports.deskDeliver = async (req, res) => {
  try {
    const d = await deskRequest(req.params.id);
    if (!d) return notFound(res);
    await deliverDesign(req, res, d, { actorRole: 'supervisor', actorName: req.desk.supervisorName, actorId: null });
  } catch (err) { fail(res, 'deskDeliver')(err); }
};

exports.reviewDocument = async (req, res) => {
  try {
    const d = await sentRequest(req.params.id);
    if (!d) return notFound(res);
    await sendDocument(res, d);
  } catch (err) { fail(res, 'reviewDocument')(err); }
};

// ═════════════════════ Project manager & manager ═════════════════════

// At the brief stage a return always goes to the employee.
const readDecision = (req, res, brief = false) => {
  const decision = req.body?.decision === 'approve' ? 'approved' : req.body?.decision === 'return' ? 'returned' : null;
  const comment = String(req.body?.comment || '').trim();
  const returnTo = brief ? 'employee' : req.body?.returnTo === 'employee' ? 'employee' : req.body?.returnTo === 'designer' ? 'designer' : null;
  if (!decision) { bad(res, 400, 'Choose approve or return', 'اختر الاعتماد أو الإعادة'); return null; }
  if (decision === 'returned' && !comment) { bad(res, 400, 'Write what needs fixing', 'اكتب الملاحظات المطلوب تعديلها قبل إعادة الطلب'); return null; }
  if (decision === 'returned' && !returnTo) { bad(res, 400, 'Choose who fixes it', 'اختر إعادة الطلب للمصمم أو للموظف'); return null; }
  return { decision, comment, returnTo };
};

const RETURN_LINE = {
  designer: 'إلى المشرف العام على الإعلام لتعديل التصميم، ثم تراجعه صفحة الإدارة من جديد',
  employee: 'إليك لتعديل بيانات الطلب، ثم تعيد إرساله'
};

// The brief (before design): PM → manager → the admin page.
const decideBrief = async (req, res, stage, d) => {
  const dec = readDecision(req, res, true);
  if (!dec) return;
  const approved = dec.decision === 'approved';
  const to = approved ? (stage === 'pm' ? 'brief_manager' : 'intake') : 'returned_employee';
  const actor = stage === 'pm'
    ? { actorRole: 'pm', actorName: req.employee.name, actorId: req.employee.employeeId }
    : { actorRole: 'manager', actorName: adminName(req, 'المدير'), actorId: req.admin?.adminId || null };
  const type = `brief_${stage}_${approved ? 'approved' : 'returned'}`;
  await sequelize.transaction(async (transaction) => {
    await lockRequest(d.requestId, transaction);
    await addEvent(d, { type, ...actor, note: dec.comment || null, designVersion: d.designVersion, returnTo: approved ? null : 'employee', statusAfter: to }, transaction);
    await d.update({ status: to, lastNote: dec.comment || null, lastEventType: type }, { transaction });
  });
  const name = d.title || 'طلب تصميم';
  const no = fmtMediaNo(d.requestNumber);
  if (!approved) {
    sendMail(d.author?.email, `مطلوب تعديل على طلب التصميم — ${name}`,
      `<p>مرحباً ${esc(d.author?.name)}،</p><p>أعاد <b>${esc(actor.actorName)}</b> طلبك <b>«${esc(name)}»</b> (${no}) قبل تحويله لفريق الإعلام، لتعديل بياناته.</p>${commentBox('الملاحظات:', dec.comment)}${OPEN_EMP}`);
    if (stage === 'manager') notify(['pm'], 'media_returned', `أعاد المدير طلب التصميم للتعديل — ${name}`, d, dec.comment, actor.actorName, 'warn');
  } else if (stage === 'pm') {
    notify(['manager'], 'media_pm_approved', `طلب تصميم إعلان بانتظار اعتمادك المبدئي — ${name}`, d, dec.comment, actor.actorName);
  } else {
    sendMail(d.author?.email, `اعتُمد طلب التصميم وحُوّل لفريق الإعلام — ${name}`,
      `<p>مرحباً ${esc(d.author?.name)}،</p><p>اعتمد المدير طلبك <b>«${esc(name)}»</b> (${no})، وحُوّل إلى صفحة الإدارة لتسليمه للمشرف العام على الإعلام.</p>${commentBox('ملاحظة:', dec.comment)}`);
    mailIntake(d, `اعتمده ${actor.actorName}`);
  }
  res.json(await full(await sentRequest(d.requestId)));
};

const decide = (stage) => async (req, res) => {
  try {
    const d0 = await sentRequest(req.params.id);
    if (!d0) return notFound(res);
    if (d0.status === (stage === 'pm' ? 'brief_pm' : 'brief_manager')) return decideBrief(req, res, stage, d0);
    const dec = readDecision(req, res);
    if (!dec) return;
    const d = d0;
    const want = stage === 'pm' ? 'pm_review' : 'manager_review';
    if (d.status !== want) return wrongState(res, stage === 'pm' ? 'الطلب ليس بانتظار مراجعتك' : 'الطلب ليس بانتظار اعتماد المدير');
    const approved = dec.decision === 'approved';
    const to = approved ? (stage === 'pm' ? 'manager_review' : 'approved') : (dec.returnTo === 'designer' ? 'design' : 'returned_employee');
    const actor = stage === 'pm'
      ? { actorRole: 'pm', actorName: req.employee.name, actorId: req.employee.employeeId }
      : { actorRole: 'manager', actorName: adminName(req, 'المدير'), actorId: req.admin?.adminId || null };
    const type = `${stage}_${approved ? 'approved' : 'returned'}`;
    await sequelize.transaction(async (transaction) => {
      await lockRequest(d.requestId, transaction);
      await addEvent(d, {
        type, ...actor, note: dec.comment || null, designVersion: d.designVersion, returnTo: approved ? null : dec.returnTo, statusAfter: to
      }, transaction);
      await d.update({ status: to, lastNote: dec.comment || null, lastEventType: type, ...(to === 'approved' ? { approvedAt: new Date() } : {}), ...(to === 'design' && !d.forwardedAt ? { forwardedAt: new Date() } : {}) }, { transaction });
    });
    const name = d.title || 'طلب تصميم';
    const no = fmtMediaNo(d.requestNumber);
    if (!approved && dec.returnTo === 'designer') mailSupervisor(d, { note: dec.comment, returned: true, from: actor.actorName });
    if (stage === 'pm' && approved) notify(['manager'], 'media_pm_approved', `تصميم إعلان بانتظار اعتمادك النهائي — ${name}`, d, dec.comment, actor.actorName);
    if (stage === 'manager') notify(['pm'], approved ? 'media_approved' : 'media_returned', `${approved ? 'اعتمد المدير تصميم' : 'أعاد المدير تصميم'} — ${name}`, d, dec.comment, actor.actorName, approved ? 'good' : 'warn');
    if (stage === 'pm') {
      if (approved) {
        sendMail(d.author?.email, `اعتُمدت مراجعة طلب التصميم — ${name}`,
          `<p>مرحباً ${esc(d.author?.name)}،</p><p>راجعت <b>${esc(actor.actorName)}</b> طلبك <b>«${esc(name)}»</b> (${no} — التصميم الإصدار ${d.designVersion}) وأرسلته إلى المدير للاعتماد النهائي.</p>${commentBox('ملاحظة:', dec.comment)}`);
      } else {
        sendMail(d.author?.email, `مطلوب تعديل على طلب التصميم — ${name}`,
          `<p>مرحباً ${esc(d.author?.name)}،</p><p>أعادت <b>${esc(actor.actorName)}</b> طلبك <b>«${esc(name)}»</b> (${no}) ${RETURN_LINE[dec.returnTo]}.</p>${commentBox('الملاحظات:', dec.comment)}${OPEN_EMP}`);
      }
    } else {
      const firstPm = (await MediaRequestEvent.findOne({ where: { requestId: d.requestId, type: 'pm_approved' }, order: [['seq', 'DESC']] }));
      const pm = firstPm?.actorId ? await Employee.findByPk(firstPm.actorId) : null;
      const to2 = [d.author?.email, pm?.email].filter(Boolean);
      if (approved) {
        const S = await flowSettings();
        sendMail([...to2, ...emails(S.adminEmail), ...emails(S.supervisorEmail)], `اعتُمد تصميم الإعلان — جاهز للنشر — ${name}`,
          `<p>اعتمد <b>${esc(actor.actorName)}</b> تصميم <b>«${esc(name)}»</b> (${no} — التصميم الإصدار ${d.designVersion}) اعتمادًا نهائيًا.</p>${commentBox('ملاحظة:', dec.comment)}<p>عاد الطلب إلى صفحة الإدارة ← «طلبات التصميم» ← «جاهزة للنشر»: التصميم النهائي معتمد وجاهز للنشر على وسائل التواصل الاجتماعي، ويمكن تنزيله من هناك.</p>${button(adminLink(S), 'فتح صفحة الإدارة')}`);
      } else {
        sendMail(to2, `مطلوب تعديل على طلب التصميم — ${name}`,
          `<p>أعاد <b>${esc(actor.actorName)}</b> طلب التصميم <b>«${esc(name)}»</b> (${no}) ${dec.returnTo === 'designer' ? 'إلى المشرف العام على الإعلام لتعديل التصميم' : 'إلى منفذ الطلب لتعديل بياناته'}.</p>${commentBox('الملاحظات:', dec.comment)}<p>بعد التعديل يمر التصميم على صفحة الإدارة ثم مسؤول إدارة المشاريع ثم المدير.</p>`);
      }
    }
    res.json(await full(await sentRequest(d.requestId)));
  } catch (err) { fail(res, `${stage}Decide`)(err); }
};

exports.pmList = listFor((req) => (req.query.scope === 'queue' ? { status: { [Op.in]: ['pm_review', 'brief_pm'] } } : {}));
exports.pmDecide = decide('pm');
exports.adminList = listFor((req) => (req.query.scope === 'pending' ? { status: { [Op.in]: ['manager_review', 'brief_manager'] } } : req.query.scope === 'approved' ? { status: 'approved' } : {}));
exports.adminDecide = decide('manager');

// The manager, and the admin page («طلبات التصميم» — old requests). A soft
// delete (deletedAt): gone from every screen, the row, its events and
// files stay in the database.
exports.adminDelete = async (req, res) => {
  try {
    const d = await MediaRequest.findByPk(req.params.id);
    if (!d) return notFound(res);
    await d.destroy();
    console.log(`media deleted ${fmtMediaNo(d.requestNumber)} (${d.requestId}) by admin ${req.admin?.adminId} (${req.admin?.role || ''})`);
    res.json({ ok: true });
  } catch (err) { fail(res, 'adminDelete')(err); }
};

// ─────────────── A design request approved with its source ───────────────
//
// A financial request («طلب تصميم الإعلان» in it — for a workshop, the
// kit's media form) carries its design request. When the manager approves
// the financial request, the design request is created here: linked to it,
// «تكلفة البرنامج» from the approved registration fee, the rest of the
// form and its images from it — a draft for the section head, who checks
// and completes it (a workshop's times) and sends it. Sent, it goes
// straight to the admin page (the brief was approved with the financial
// request — mySubmit), then: المشرف العام على الإعلام ← صفحة الإدارة ←
// منفذ الطلب ← مسؤول إدارة المشاريع ← المدير.
const approvedNote = (src = {}) => (src.kitApproved
  ? `معتمد مع الحقيبة التدريبية ${src.kitNo || ''}.`
  : (src.financeApproved || src.financeId)
    ? `مرتبط بطلب الصرف المعتمد ${src.financeNo || ''} — التكلفة والبيانات منه.`
    : '').replace(/\s+([—.])/, ' $1');

/**
 * Inside the approval's transaction.
 * form: the media form (cost set); files: [{ name, mime, size, content, caption }]
 * (the images, copied); source: { kitApproved | financeApproved, … };
 * via: 'الحقيبة التدريبية TK-004' | 'طلب الصرف FR-012'.
 */
exports.createApprovedDesign = async ({ employeeId, authorName, title, form: raw, files = [], source, via, reviewerName, transaction }) => {
  const images = (Array.isArray(raw.images) ? raw.images : []);
  const ready = !mediaMissing({ ...raw, images: images.length ? images : files.map((f, i) => ({ fileId: `f${i}`, name: f.name })) }).length;
  await sequelize.query("SELECT pg_advisory_xact_lock(hashtext('media-request-number'))", { transaction });
  const [rows] = await sequelize.query('SELECT COALESCE(MAX("requestNumber"), 0) + 1 AS next FROM media_requests', { transaction });
  const form = { ...raw, images: [] };
  const d = await MediaRequest.create({
    requestNumber: Number(rows?.[0]?.next) || 1,
    employeeId,
    title: String(title || form.activity || '').trim().slice(0, 250) || null,
    data: { v: 1, form, source },
    completion: ready ? 100 : completionOf(raw),
    status: 'draft',
    lastNote: ready
      ? `من ${via} المعتمد — راجع بياناته ثم أرسله إلى صفحة الإدارة`
      : `من ${via} المعتمد — أكمل ما ينقصه (التواريخ والأوقات) ثم أرسله إلى صفحة الإدارة`
  }, { transaction });
  for (const f of files) {
    const row = await MediaRequestFile.create({
      requestId: d.requestId, kind: 'image', name: f.name, mime: f.mime, size: f.size, content: f.content,
      uploadedByRole: 'employee', uploadedBy: employeeId
    }, { transaction });
    form.images.push({ fileId: row.fileId, name: row.name, size: row.size, mime: row.mime || '', caption: f.caption || '' });
  }
  const data = { v: 1, form, source };
  await d.update({ data }, { transaction });
  // After the approval is saved: the section head hears the design request is ready.
  const who = await Employee.findByPk(employeeId, { attributes: ['name', 'email'], transaction });
  transaction.afterCommit(() => {
    sendMail(who?.email, `طلب التصميم جاهز للإرسال — ${d.title || 'طلب تصميم'}`,
      `<p>مرحباً ${esc(who?.name || authorName || '')}،</p><p>اعتمد ${esc(reviewerName || 'المدير')} ${esc(via)}، وأصبح <b>طلب التصميم</b> (${fmtMediaNo(d.requestNumber)}) جاهزًا لك: مرتبط به ومعبأ ببيانات البرنامج وتكلفته المعتمدة${source?.kitNo ? ` ونموذج التصميم الإعلامي للحقيبة ${esc(source.kitNo)}` : ''}.</p>
       <p>${ready ? 'راجع بياناته' : 'أكمل ما ينقصه (التواريخ والأوقات)'} ثم أرسله إلى صفحة الإدارة، لتحويله إلى ${SUPERVISOR}.</p>${OPEN_EMP}`);
  });
  return d;
};

exports.pmStatus = pmStatus;
exports.requirePM = requirePM;
