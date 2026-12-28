const crypto = require('crypto');
const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const { CustodyRecord, CustodyFile, Settings, User, WorkspaceRequest, Notification } = require('../models');
const { renderCustodyDocument, renderCustodyRegister, OWNERSHIP, STATUS_AR } = require('../utils/custodyDoc');
const { generatePdfFromHtml } = require('../utils/pdfGenerator');

// «العهد» — items entering FabLab with a beneficiary (theirs) or handed to
// one (FabLab's). Shared by the admin page (/api/custody, admins and
// managers) and the project manager's board (/api/custody/pm); any of
// them may record. The entry is approved by the manager (from the manager
// page) — the project manager may also approve what she records or a
// workspace booking declares. Until then the admin page cannot print the
// custody or act on it; after it, the exit is approved as before.

const SEQ_KEY = 'custody_seq';
const MAX_FILE_BYTES = 15 * 1024 * 1024;
const MAX_ITEMS = 50;
const CATEGORIES = ['tool', 'device', 'machine', 'product', 'part', 'material', 'other'];
const CONDITIONS = ['new', 'good', 'used', 'damaged'];
const B_TYPES = ['Beneficiary', 'Talented', 'Visitor', 'Entity', 'Volunteer', 'Trainee', 'Other'];

class CustodyError extends Error {
  constructor(status, message, messageAr, field) { super(message); this.status = status; this.messageAr = messageAr; this.field = field; }
}
const err = (status, en, ar, field) => new CustodyError(status, en, ar, field);
const fail = (res, e) => {
  if (e instanceof CustodyError) return res.status(e.status).json({ message: e.message, messageAr: e.messageAr, field: e.field });
  console.error('Custody error:', e);
  return res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم' });
};

const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const digits = (v, max = 20) => String(v == null ? '' : v).replace(/[^\d+]/g, '').slice(0, max);
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(v));
const today = () => {
  const d = new Date(Date.now() + 3 * 3600 * 1000); // Asia/Riyadh
  return d.toISOString().slice(0, 10);
};
const newKey = () => crypto.randomBytes(5).toString('hex');

// Who is acting: an admin / manager login or the project manager.
const actorOf = (req) => {
  if (req.employee) return { name: req.employee.name, role: 'pm' };
  const role = req.admin?.role === 'manager' ? 'manager' : 'admin';
  return { name: req.admin?.fullName || req.admin?.username || 'الإدارة', role };
};
const event = (type, actor, note) => ({ type, at: new Date().toISOString(), by: actor?.name || null, role: actor?.role || null, note: note || null });

// ── Input ───────────────────────────────────────────────────────

const cleanBeneficiary = async (b = {}, userId) => {
  let user = null;
  if (userId) {
    user = await User.findByPk(String(userId));
    if (!user) throw err(400, 'Beneficiary not found', 'المستفيد المرتبط غير موجود في السجل', 'userId');
  }
  const u = user ? user.toJSON() : {};
  const out = {
    name: str(b.name, 200) || str(u.name || `${u.firstName || ''} ${u.lastName || ''}`, 200),
    nationalId: digits(b.nationalId) || digits(u.nationalId),
    phone: digits(b.phone) || digits(u.phoneNumber),
    email: str(b.email, 150).toLowerCase() || str(u.email, 150).toLowerCase(),
    nationality: str(b.nationality, 80) || str(u.nationality, 80),
    sex: ['Male', 'Female'].includes(b.sex) ? b.sex : (['Male', 'Female'].includes(u.sex) ? u.sex : ''),
    type: B_TYPES.includes(b.type) ? b.type : (B_TYPES.includes(u.applicationType) ? u.applicationType : 'Beneficiary'),
    organization: str(b.organization, 200) || str(u.entityName, 200),
    job: str(b.job, 150) || str(u.currentJob, 150)
  };
  if (!out.name) throw err(400, 'Enter the beneficiary name', 'أدخل اسم المستفيد', 'beneficiary.name');
  if (!out.nationalId) throw err(400, 'Enter the ID number', 'أدخل رقم الهوية / الإقامة', 'beneficiary.nationalId');
  if (!out.phone) throw err(400, 'Enter the phone number', 'أدخل رقم الجوال', 'beneficiary.phone');
  return { beneficiary: out, userId: user ? user.userId : null };
};

const cleanItems = (list, old = []) => {
  if (!Array.isArray(list) || !list.length) throw err(400, 'Add at least one item', 'أضف قطعة واحدة على الأقل', 'items');
  if (list.length > MAX_ITEMS) throw err(400, 'Too many items', `الحد الأقصى ${MAX_ITEMS} قطعة في العهدة الواحدة`, 'items');
  const known = new Map(old.map(i => [i.key, i]));
  const seen = new Set();
  return list.map((x, i) => {
    const name = str(x?.name, 200);
    if (!name) throw err(400, 'Name every item', `اكتب اسم القطعة رقم ${i + 1}`, `items.${i}.name`);
    let key = /^[a-z0-9]{4,40}$/.test(String(x?.key || '')) ? x.key : newKey();
    if (seen.has(key)) key = newKey();
    seen.add(key);
    const prev = known.get(key) || {};
    const q = Math.round(Number(x?.quantity));
    return {
      key,
      name,
      category: CATEGORIES.includes(x?.category) ? x.category : 'other',
      quantity: Number.isFinite(q) && q >= 1 ? Math.min(q, 9999) : 1,
      brand: str(x?.brand, 150),
      serial: str(x?.serial, 150),
      condition: CONDITIONS.includes(x?.condition) ? x.condition : 'good',
      notes: str(x?.notes, 1000),
      exitCondition: prev.exitCondition || '',
      exitNotes: prev.exitNotes || ''
    };
  });
};

const cleanRecord = async (b, old) => {
  const ownership = old ? old.ownership : b.ownership;
  if (!OWNERSHIP[ownership]) throw err(400, 'Pick the custody type', 'اختر نوع العهدة', 'ownership');
  const { beneficiary, userId } = await cleanBeneficiary(b.beneficiary, b.userId);
  const entryDate = b.entryDate || today();
  if (!isDay(entryDate)) throw err(400, 'Pick the date', 'اختر التاريخ', 'entryDate');
  const expectedExitDate = b.expectedExitDate || null;
  if (expectedExitDate && (!isDay(expectedExitDate) || expectedExitDate < entryDate)) {
    throw err(400, 'Expected date is before the entry date', 'التاريخ المتوقع يسبق تاريخ الدخول', 'expectedExitDate');
  }
  const purpose = str(b.purpose, 3000);
  if (ownership === 'fablab' && !purpose) throw err(400, 'Write the purpose', 'اكتب الغرض من التسليم', 'purpose');
  let workspaceRequestId = null;
  let workspaceNumber = null;
  if (b.workspaceRequestId) {
    const ws = await WorkspaceRequest.findByPk(String(b.workspaceRequestId), { attributes: ['requestId', 'requestNumber'] });
    if (!ws) throw err(400, 'Workspace booking not found', 'حجز مساحة العمل غير موجود', 'workspaceRequestId');
    workspaceRequestId = ws.requestId;
    workspaceNumber = ws.requestNumber;
  }
  return {
    ownership,
    userId,
    beneficiary,
    beneficiaryName: beneficiary.name,
    workspaceRequestId,
    workspaceNumber,
    purpose: purpose || null,
    location: str(b.location, 200) || null,
    items: cleanItems(b.items, old?.items || []),
    entryDate,
    expectedExitDate,
    entryNote: str(b.entryNote, 3000) || null
  };
};

// ── Output ──────────────────────────────────────────────────────

const FILE_ATTRS = ['fileId', 'stage', 'itemKey', 'name', 'mime', 'size', 'uploadedBy', 'createdAt'];
const approved = (rec) => !['entry_pending', 'rejected'].includes(rec.status);
const canDecideEntry = (actor, rec) => actor?.role === 'manager' || (actor?.role === 'pm' && rec.source !== 'admin');
const canPrint = (actor, rec) => actor?.role !== 'admin' || approved(rec);
const view = (r, actor) => {
  const j = r.toJSON ? r.toJSON() : r;
  return {
    ...j,
    files: (j.files || []).map(f => ({ ...f, content: undefined })),
    can: { decideEntry: canDecideEntry(actor, j), decideExit: true, print: canPrint(actor, j) }
  };
};
const getRecord = async (id, opts = {}) => {
  const r = await CustodyRecord.findByPk(String(id), { include: [{ model: CustodyFile, as: 'files', attributes: FILE_ATTRS }], ...opts });
  if (!r) throw err(404, 'Not found', 'العهدة غير موجودة');
  return r;
};

const notifyPM = async (rec, kind, actor) => {
  if (actor?.role === 'pm') return;
  const o = OWNERSHIP[rec.ownership];
  const title = kind === 'exit'
    ? `${rec.recordNumber} — طلب ${o.exitVerb}: ${rec.beneficiaryName}`
    : `${rec.recordNumber} — عهدة جديدة (${o.short}) بانتظار الاعتماد: ${rec.beneficiaryName}`;
  try {
    await Notification.create({
      audience: 'pm', type: kind === 'exit' ? 'custody_exit' : 'custody_entry', title: title.slice(0, 300),
      body: (rec.items || []).map(i => `${i.name}${i.quantity > 1 ? ` ×${i.quantity}` : ''}`).join('، ').slice(0, 1000) || null,
      actorName: actor?.name || null, tone: 'warn'
    });
  } catch (e) { console.error('custody notification failed:', e.message); }
};

// A new custody from the admin page waits for the manager: the manager
// page's feed, and an e-mail to the managers.
const notifyManager = async (rec, actor) => {
  if (actor?.role !== 'admin') return;
  const o = OWNERSHIP[rec.ownership];
  const list = (rec.items || []).map(i => `${i.name}${i.quantity > 1 ? ` ×${i.quantity}` : ''}`).join('، ');
  try {
    await Notification.create({
      audience: 'manager', type: 'custody_entry', tone: 'warn', actorName: actor.name,
      title: `${rec.recordNumber} — عهدة جديدة (${o.short}) بانتظار اعتمادك: ${rec.beneficiaryName}`.slice(0, 300),
      body: list.slice(0, 1000) || null
    });
  } catch (e) { console.error('custody notification failed:', e.message); }
  try {
    const { Admin } = require('../models');
    const { canMail } = require('../utils/onlineMeetingEmail');
    const to = (await Admin.findAll({ where: { role: 'manager', isActive: true }, attributes: ['email'] })).map(a => a.email).filter(canMail);
    if (!to.length || !process.env.SENDGRID_API_KEY || !process.env.SENDGRID_FROM_EMAIL) return;
    const sgMail = require('@sendgrid/mail');
    sgMail.setApiKey(process.env.SENDGRID_API_KEY);
    const site = String(process.env.CLIENT_URL || 'https://fablabsahsa.com').replace(/\/+$/, '');
    const e = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    await sgMail.send({
      to, isMultiple: to.length > 1,
      from: { email: process.env.SENDGRID_FROM_EMAIL, name: process.env.SENDGRID_FROM_NAME || 'FABLAB Al-Ahsa' },
      subject: `🔐 عهدة بانتظار اعتمادك — ${rec.recordNumber} (${rec.beneficiaryName})`,
      html: `<div dir="rtl" style="font-family:'Segoe UI',Tahoma,Arial,sans-serif;background:#f4f6fb;padding:24px;color:#0f172a"><div style="max-width:620px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden">
        <div style="background:linear-gradient(135deg,#b45309,#1c1917);color:#fff;padding:18px 22px"><div style="font-size:12px;opacity:.85">FABLAB الأحساء · العهد</div><div style="font-size:18px;font-weight:800;margin-top:4px">عهدة جديدة بانتظار اعتمادك</div></div>
        <div style="padding:18px 22px;font-size:14px;line-height:1.85">
          <p>سجّل <b>${e(actor.name)}</b> من صفحة الإدارة عهدة (${e(o.title)}) للمستفيد <b>${e(rec.beneficiaryName)}</b>، ولا تُطبع ولا يُعمل عليها قبل اعتمادك.</p>
          <p><b>القطع:</b> ${e(list)}</p>
          <p style="margin:18px 0 4px"><a href="${site}/manager/dashboard?tab=approvals" style="display:inline-block;background:#b45309;color:#fff;text-decoration:none;padding:10px 20px;border-radius:10px;font-weight:700">افتح الاعتمادات والطلبات ← العهد</a></p>
        </div></div></div>`
    });
  } catch (e) { console.error('custody manager email failed:', e?.response?.body?.errors?.[0]?.message || e.message); }
};

const nextNumber = async (t) => {
  await sequelize.query('SELECT pg_advisory_xact_lock(hashtext(:k))', { replacements: { k: SEQ_KEY }, transaction: t });
  const seq = await Settings.findByPk(SEQ_KEY, { transaction: t });
  const n = (Number(seq?.value) || 0) + 1;
  await Settings.upsert({ key: SEQ_KEY, value: n }, { transaction: t });
  return `CU-${String(n).padStart(4, '0')}`;
};

// ── Handlers ────────────────────────────────────────────────────

exports.list = async (req, res) => {
  try {
    const rows = await CustodyRecord.findAll({
      include: [{ model: CustodyFile, as: 'files', attributes: FILE_ATTRS }],
      order: [['createdAt', 'DESC']]
    });
    const actor = actorOf(req);
    res.json({ records: rows.map(r => view(r, actor)) });
  } catch (e) { fail(res, e); }
};

exports.get = async (req, res) => {
  try { res.json({ record: view(await getRecord(req.params.id), actorOf(req)) }); } catch (e) { fail(res, e); }
};

// Registered beneficiaries (users) by name, ID, phone or email.
exports.lookupUsers = async (req, res) => {
  try {
    const q = str(req.query.q, 80);
    if (q.length < 2) return res.json({ users: [] });
    const like = { [Op.iLike]: `%${q}%` };
    const rows = await User.findAll({
      where: { [Op.or]: [{ name: like }, { firstName: like }, { lastName: like }, { nationalId: like }, { phoneNumber: like }, { email: like }, { userId: like }] },
      attributes: ['userId', 'name', 'firstName', 'lastName', 'nationalId', 'phoneNumber', 'email', 'nationality', 'sex', 'applicationType', 'currentJob', 'entityName'],
      limit: 12,
      order: [['createdAt', 'DESC']]
    });
    res.json({ users: rows.map(u => ({ ...u.toJSON(), name: u.name || `${u.firstName || ''} ${u.lastName || ''}`.trim() })) });
  } catch (e) { fail(res, e); }
};

// Workspace bookings to link (not rejected), newest first.
exports.lookupWorkspaces = async (req, res) => {
  try {
    const q = str(req.query.q, 80);
    const where = { status: { [Op.ne]: 'rejected' } };
    if (q) where[Op.or] = [{ requestNumber: { [Op.iLike]: `%${q}%` } }, { fullName: { [Op.iLike]: `%${q}%` } }, { phone: { [Op.iLike]: `%${q}%` } }];
    const rows = await WorkspaceRequest.findAll({
      where,
      attributes: ['requestId', 'requestNumber', 'fullName', 'phone', 'unitCode', 'startDate', 'endDate', 'status', 'members'],
      limit: 15,
      order: [['createdAt', 'DESC']]
    });
    res.json({ workspaces: rows.map(r => r.toJSON()) });
  } catch (e) { fail(res, e); }
};

exports.create = async (req, res) => {
  try {
    const actor = actorOf(req);
    const data = await cleanRecord(req.body || {});
    const rec = await sequelize.transaction(async (t) => CustodyRecord.create({
      ...data,
      recordNumber: await nextNumber(t),
      source: actor.role === 'pm' ? 'pm' : 'admin',
      status: 'entry_pending',
      createdByName: actor.name,
      events: [event('created', actor)]
    }, { transaction: t }));
    if (actor.role === 'admin') notifyManager(rec, actor); else notifyPM(rec, 'entry', actor);
    res.status(201).json({ record: view(await getRecord(rec.recordId), actorOf(req)) });
  } catch (e) { fail(res, e); }
};

exports.update = async (req, res) => {
  try {
    const actor = actorOf(req);
    const rec = await getRecord(req.params.id);
    if (!['entry_pending', 'rejected'].includes(rec.status)) {
      throw err(409, 'Already approved', 'لا يمكن تعديل العهدة بعد اعتماد دخولها');
    }
    const data = await cleanRecord(req.body || {}, rec);
    const wasRejected = rec.status === 'rejected';
    // Photos of items that were removed go with them.
    const keys = new Set(data.items.map(i => i.key));
    await CustodyFile.destroy({ where: { recordId: rec.recordId, stage: 'entry', itemKey: { [Op.notIn]: [...keys] } } });
    await rec.update({
      ...data,
      status: 'entry_pending',
      events: [...(rec.events || []), event(wasRejected ? 'resubmitted' : 'edited', actor)]
    });
    if (wasRejected) { if (rec.source === 'admin') notifyManager(rec, actor); else notifyPM(rec, 'entry', actor); }
    res.json({ record: view(await getRecord(rec.recordId), actorOf(req)) });
  } catch (e) { fail(res, e); }
};

exports.remove = async (req, res) => {
  try {
    const rec = await getRecord(req.params.id);
    if (!['entry_pending', 'rejected'].includes(rec.status)) {
      throw err(409, 'Approved custody is kept', 'العهدة المعتمدة تبقى في السجل ولا تُحذف');
    }
    await rec.destroy();
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
};

const stageOpen = (rec, stage) => (stage === 'entry'
  ? ['entry_pending', 'rejected'].includes(rec.status)
  : ['active', 'exit_pending'].includes(rec.status));

// POST /:id/files?stage=entry|exit&itemKey=… — raw body, name in X-File-Name.
exports.upload = async (req, res) => {
  try {
    const rec = await getRecord(req.params.id);
    const stage = req.query.stage === 'exit' ? 'exit' : 'entry';
    if (!stageOpen(rec, stage)) {
      throw err(409, 'Closed', stage === 'entry' ? 'صور الدخول تُضاف قبل اعتماد الدخول فقط' : 'صور الخروج تُضاف بعد اعتماد الدخول وقبل اعتماد الخروج');
    }
    const itemKey = req.query.itemKey ? String(req.query.itemKey) : null;
    if (itemKey && !(rec.items || []).some(i => i.key === itemKey)) throw err(400, 'Unknown item', 'القطعة غير موجودة');
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || !buf.length) throw err(400, 'Empty file', 'الملف فارغ');
    if (buf.length > MAX_FILE_BYTES) throw err(413, 'File too large', `الصورة أكبر من ${MAX_FILE_BYTES / 1048576} MB`);
    const mime = String(req.get('X-File-Type') || 'application/octet-stream').slice(0, 120);
    if (!/^image\//.test(mime)) throw err(400, 'Images only', 'ارفع صورة (JPG أو PNG)');
    let name = 'photo.jpg';
    try { name = decodeURIComponent(String(req.get('X-File-Name') || name)); } catch { /* keep default */ }
    const f = await CustodyFile.create({
      recordId: rec.recordId, stage, itemKey, name: name.slice(0, 250), mime, size: buf.length, content: buf, uploadedBy: actorOf(req).name
    });
    res.status(201).json({ file: { fileId: f.fileId, stage, itemKey, name: f.name, mime, size: f.size, uploadedBy: f.uploadedBy, createdAt: f.createdAt } });
  } catch (e) { fail(res, e); }
};

exports.removeFile = async (req, res) => {
  try {
    const rec = await getRecord(req.params.id);
    const f = await CustodyFile.findOne({ where: { recordId: rec.recordId, fileId: String(req.params.fileId) }, attributes: ['fileId', 'stage'] });
    if (!f) throw err(404, 'Not found', 'الصورة غير موجودة');
    if (!stageOpen(rec, f.stage)) throw err(409, 'Approved', 'الصور المعتمدة تبقى في السجل');
    await CustodyFile.destroy({ where: { fileId: f.fileId } });
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
};

exports.file = async (req, res) => {
  try {
    const f = await CustodyFile.findByPk(String(req.params.fileId));
    if (!f) throw err(404, 'Not found', 'الصورة غير موجودة');
    res.set('Content-Type', f.mime || 'application/octet-stream');
    res.set('Cache-Control', 'private, max-age=86400');
    res.set('Content-Disposition', `inline; filename="photo"; filename*=UTF-8''${encodeURIComponent(f.name)}`);
    res.send(Buffer.from(f.content));
  } catch (e) { fail(res, e); }
};

// Exit (personal items leaving) / return (FabLab items coming back).
exports.requestExit = async (req, res) => {
  try {
    const actor = actorOf(req);
    const rec = await getRecord(req.params.id);
    if (!['active', 'exit_pending'].includes(rec.status)) throw err(409, 'Not active', 'العهدة ليست قائمة الآن');
    const b = req.body || {};
    const exitDate = b.exitDate || today();
    if (!isDay(exitDate) || exitDate < rec.entryDate) throw err(400, 'Check the date', 'تاريخ الخروج يسبق تاريخ الدخول', 'exitDate');
    const exitRecipient = str(b.exitRecipient, 200) || rec.beneficiaryName;
    const per = new Map((Array.isArray(b.items) ? b.items : []).map(x => [String(x?.key || ''), x]));
    const items = (rec.items || []).map(i => {
      const x = per.get(i.key) || {};
      return { ...i, exitCondition: CONDITIONS.includes(x.exitCondition) ? x.exitCondition : (i.exitCondition || i.condition || 'good'), exitNotes: str(x.exitNotes, 1000) };
    });
    const wasPending = rec.status === 'exit_pending';
    await rec.update({
      status: 'exit_pending', exitDate, exitRecipient, exitNote: str(b.exitNote, 3000) || null, items,
      events: [...(rec.events || []), event(wasPending ? 'exit_edited' : 'exit_requested', actor)]
    });
    if (!wasPending) notifyPM(rec, 'exit', actor);
    res.json({ record: view(await getRecord(rec.recordId), actorOf(req)) });
  } catch (e) { fail(res, e); }
};

exports.cancelExit = async (req, res) => {
  try {
    const actor = actorOf(req);
    const rec = await getRecord(req.params.id);
    if (rec.status !== 'exit_pending') throw err(409, 'No exit request', 'لا يوجد طلب خروج قائم');
    await CustodyFile.destroy({ where: { recordId: rec.recordId, stage: 'exit' } });
    await rec.update({ status: 'active', exitDate: null, exitRecipient: null, exitNote: null, events: [...(rec.events || []), event('exit_cancelled', actor)] });
    res.json({ record: view(await getRecord(rec.recordId), actorOf(req)) });
  } catch (e) { fail(res, e); }
};

// POST /:id/decide { stage: entry|exit, decision: approve|reject, note }
exports.decide = async (req, res) => {
  try {
    const actor = actorOf(req);
    const { stage, decision } = req.body || {};
    const note = str(req.body?.note, 2000);
    if (!['entry', 'exit'].includes(stage) || !['approve', 'reject'].includes(decision)) throw err(400, 'Unknown decision', 'قرار غير معروف');
    if (decision === 'reject' && !note) throw err(400, 'Write the reason', 'اكتب سبب الرفض', 'note');
    const rec = await sequelize.transaction(async (t) => {
      const r = await CustodyRecord.findByPk(String(req.params.id), { transaction: t, lock: t.LOCK.UPDATE });
      if (!r) throw err(404, 'Not found', 'العهدة غير موجودة');
      if (stage === 'entry' && !canDecideEntry(actor, r)) {
        throw err(403, 'The manager approves it', actor.role === 'pm'
          ? 'سُجّلت هذه العهدة من صفحة الإدارة — يعتمدها المدير من صفحته'
          : 'يعتمد المدير العهدة من صفحته («الاعتمادات والطلبات» ← العهد) — بعدها تُطبع ويُعمل عليها');
      }
      const files = await CustodyFile.findAll({ where: { recordId: r.recordId, stage }, attributes: ['itemKey'], transaction: t });
      if (stage === 'entry') {
        if (r.status !== 'entry_pending') throw err(409, 'Not waiting', 'العهدة ليست بانتظار اعتماد الدخول');
        if (decision === 'approve') {
          const has = new Set(files.map(f => f.itemKey));
          const missing = (r.items || []).filter(i => !has.has(i.key)).map(i => i.name);
          if (missing.length) throw err(400, 'Photos missing', `أرفق صورة لكل قطعة قبل الاعتماد — بلا صورة: ${missing.join('، ')}`);
        }
        await r.update({
          status: decision === 'approve' ? 'active' : 'rejected',
          entryDecidedBy: actor.name, entryDecidedAt: new Date(),
          events: [...(r.events || []), event(decision === 'approve' ? 'entry_approved' : 'entry_rejected', actor, note)]
        }, { transaction: t });
      } else {
        if (r.status !== 'exit_pending') throw err(409, 'Not waiting', 'لا يوجد طلب خروج بانتظار الاعتماد');
        if (decision === 'approve' && !files.length) throw err(400, 'Photos missing', 'أرفق صورة واحدة على الأقل للقطع عند الخروج قبل الاعتماد');
        await r.update({
          status: decision === 'approve' ? 'closed' : 'active',
          exitDecidedBy: decision === 'approve' ? actor.name : r.exitDecidedBy,
          exitDecidedAt: decision === 'approve' ? new Date() : r.exitDecidedAt,
          events: [...(r.events || []), event(decision === 'approve' ? 'exit_approved' : 'exit_rejected', actor, note)]
        }, { transaction: t });
      }
      return r;
    });
    res.json({ record: view(await getRecord(rec.recordId), actorOf(req)) });
  } catch (e) { fail(res, e); }
};

// Printable custody form, photos embedded.
exports.document = async (req, res) => {
  try {
    const rec = await CustodyRecord.findByPk(String(req.params.id));
    if (!rec) throw err(404, 'Not found', 'العهدة غير موجودة');
    if (!canPrint(actorOf(req), rec)) throw err(409, 'Waiting for the manager', 'تُطبع العهدة بعد اعتمادها من المدير');
    const files = await CustodyFile.findAll({ where: { recordId: rec.recordId }, order: [['createdAt', 'ASC']] });
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.send(renderCustodyDocument(rec.toJSON(), files.map(f => ({
      stage: f.stage, itemKey: f.itemKey, src: `data:${f.mime || 'image/jpeg'};base64,${Buffer.from(f.content).toString('base64')}`
    }))));
  } catch (e) { fail(res, e); }
};

const photosFor = async (recordIds) => {
  const files = await CustodyFile.findAll({ where: { recordId: recordIds }, order: [['createdAt', 'ASC']] });
  const by = {};
  files.forEach(f => (by[f.recordId] = by[f.recordId] || []).push({
    stage: f.stage, itemKey: f.itemKey, src: `data:${f.mime || 'image/jpeg'};base64,${Buffer.from(f.content).toString('base64')}`
  }));
  return by;
};
const sendPdf = async (res, html, name) => {
  const pdf = await generatePdfFromHtml(html, { landscape: false, format: 'A4', timeout: 90000 });
  res.set('Content-Type', 'application/pdf');
  res.set('Content-Disposition', `attachment; filename="custody.pdf"; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.send(pdf);
};

// GET /:id/pdf — the custody form as a PDF.
exports.pdf = async (req, res) => {
  try {
    const rec = await CustodyRecord.findByPk(String(req.params.id));
    if (!rec) throw err(404, 'Not found', 'العهدة غير موجودة');
    if (!canPrint(actorOf(req), rec)) throw err(409, 'Waiting for the manager', 'تُطبع العهدة بعد اعتمادها من المدير');
    const photos = (await photosFor([rec.recordId]))[rec.recordId] || [];
    await sendPdf(res, renderCustodyDocument(rec.toJSON(), photos), `${rec.recordNumber} - ${rec.beneficiaryName}.pdf`);
  } catch (e) { fail(res, e); }
};

// POST /pdf { ids?, workspaceRequestId?, full, title, subtitle } — a
// register of several records (newest first), with each form when `full`.
exports.bundlePdf = async (req, res) => {
  try {
    const b = req.body || {};
    const where = {};
    if (b.workspaceRequestId) where.workspaceRequestId = String(b.workspaceRequestId);
    else if (Array.isArray(b.ids)) where.recordId = b.ids.map(String).slice(0, 500);
    else throw err(400, 'Nothing to print', 'لا توجد سجلات للطباعة');
    const actor = actorOf(req);
    const rows = (await CustodyRecord.findAll({ where, order: [['createdAt', 'DESC']] })).filter(r => canPrint(actor, r));
    if (!rows.length) throw err(404, 'Nothing to print', 'لا توجد سجلات للطباعة — العهد غير المعتمدة من المدير لا تُطبع');
    const full = !!b.full;
    if (full && rows.length > 40) throw err(400, 'Too many', 'النماذج الكاملة بالصور تُطبع لـ 40 سجلًا كحد أقصى — صفِّ القائمة أو اطبع الجدول فقط');
    const photos = full ? await photosFor(rows.map(r => r.recordId)) : {};
    const title = str(b.title, 150) || 'سجل العهد';
    const html = renderCustodyRegister(rows.map(r => r.toJSON()), {
      title, subtitle: str(b.subtitle, 200), full, photosOf: (r) => photos[r.recordId] || []
    });
    await sendPdf(res, html, `${title}.pdf`);
  } catch (e) { fail(res, e); }
};

// ── From the public workspace booking ───────────────────────────

// Items the applicant declared they will bring: [{ name, quantity,
// serial, notes, photos: [dataUrl] }]. Throws CustodyError with
// field 'personalItems…' when something is wrong.
exports.cleanDeclared = (list) => {
  if (!Array.isArray(list) || !list.length) throw err(400, 'List the items you will bring', 'اذكر الأدوات أو الأجهزة التي ستحضرها', 'personalItems');
  if (list.length > 20) throw err(400, 'Too many items', 'الحد الأقصى 20 قطعة', 'personalItems');
  let total = 0;
  return list.map((x, i) => {
    const name = str(x?.name, 200);
    if (!name) throw err(400, 'Name every item', `اكتب اسم القطعة رقم ${i + 1}`, `personalItems.${i}.name`);
    const q = Math.round(Number(x?.quantity));
    const photos = (Array.isArray(x?.photos) ? x.photos : []).slice(0, 3).map((p) => {
      const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(p || ''));
      if (!m) throw err(400, 'Bad photo', `صورة غير صالحة للقطعة رقم ${i + 1}`, `personalItems.${i}.photos`);
      const buf = Buffer.from(m[2], 'base64');
      if (buf.length > 4 * 1024 * 1024) throw err(413, 'Photo too large', `صورة القطعة رقم ${i + 1} كبيرة جدًا`, `personalItems.${i}.photos`);
      total += buf.length;
      return { mime: m[1], buf };
    });
    if (total > 30 * 1024 * 1024) throw err(413, 'Photos too large', 'حجم الصور كبير جدًا، قلّل عددها', 'personalItems');
    return {
      key: newKey(), name, category: 'other', quantity: Number.isFinite(q) && q >= 1 ? Math.min(q, 999) : 1,
      brand: '', serial: str(x?.serial, 150), condition: 'good', notes: str(x?.notes, 1000), exitCondition: '', exitNotes: '', photos
    };
  });
};

// One custody record (their own items, waiting for entry approval) per
// booking that declared items, for the team leader.
exports.createFromWorkspace = async (ws, leader, declared, t) => {
  const actor = { name: leader.name, role: 'beneficiary' };
  const rec = await CustodyRecord.create({
    recordNumber: await nextNumber(t),
    ownership: 'personal',
    source: 'workspace',
    status: 'entry_pending',
    userId: leader.userId || null,
    beneficiaryName: leader.name,
    beneficiary: {
      name: leader.name, nationalId: leader.nationalId || '', phone: leader.phoneNumber || '', email: leader.email || '',
      nationality: leader.nationality || '', sex: leader.sex || '', type: B_TYPES.includes(ws.applicantType) ? ws.applicantType : 'Beneficiary',
      organization: ws.organization || '', job: leader.currentJob || ''
    },
    workspaceRequestId: ws.requestId,
    workspaceNumber: ws.requestNumber,
    purpose: `استخدام شخصي في مساحة العمل — مشروع: ${ws.projectName}`.slice(0, 3000),
    location: `مساحة العمل ${ws.unitCode}`,
    items: declared.map(({ photos, ...i }) => i),
    entryDate: ws.startDate,
    expectedExitDate: ws.endDate,
    createdByName: leader.name,
    events: [event('declared', actor)]
  }, { transaction: t });
  const files = [];
  declared.forEach(i => i.photos.forEach((p, k) => files.push({
    recordId: rec.recordId, stage: 'entry', itemKey: i.key, name: `${i.name}-${k + 1}.${p.mime.split('/')[1].replace('jpeg', 'jpg')}`.slice(0, 250),
    mime: p.mime, size: p.buf.length, content: p.buf, uploadedBy: `${leader.name} (المستفيد)`
  })));
  if (files.length) await CustodyFile.bulkCreate(files, { transaction: t });
  return rec;
};
exports.notifyPM = notifyPM;

// Per workspace booking: its custody records, for the bookings board.
exports.summaryFor = async (requestIds) => {
  if (!requestIds.length) return {};
  const rows = await CustodyRecord.findAll({
    where: { workspaceRequestId: requestIds },
    attributes: ['recordId', 'recordNumber', 'ownership', 'status', 'items', 'workspaceRequestId'],
    order: [['createdAt', 'ASC']]
  });
  const out = {};
  rows.forEach(r => {
    (out[r.workspaceRequestId] = out[r.workspaceRequestId] || []).push({
      recordId: r.recordId, recordNumber: r.recordNumber, ownership: r.ownership, status: r.status,
      statusAr: STATUS_AR(r.ownership, r.status), items: (r.items || []).map(i => ({ name: i.name, quantity: i.quantity }))
    });
  });
  return out;
};
