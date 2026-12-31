// «نموذج استلام المشروع» (PHR-####) of a supported project.
//
// When the project is handed over, its officer fills the form (who
// receives — the beneficiary or a delegate —, when and where, the items
// delivered and their condition, notes, photos) and the receiver signs it:
//   • on the screen — the acknowledgements, the media consent and two
//     signature pads (the receiver and the officer), or
//   • on paper — the printed form is signed and its scan uploaded back.
// A signed form is locked; the manager may reopen it (with a reason).
// The printed form: page 1 = personal data + declaration + signatures,
// page 2 = items, notes and photos (when there are any).
const { sequelize } = require('../config/database');
const { ProjectSupportRequest, ProjectFollowUpFile, ProjectHandover, Admin, Employee, Notification } = require('../models');
const { sendMail, esc } = require('./reviewFlow');
const { canMail } = require('../utils/onlineMeetingEmail');
// A supported project, or an approved product (routes under /api/product-executions).
const SRC = require('../utils/execSource');
const { generatePdfFromHtml } = require('../utils/pdfGenerator');
const { renderHandover, handoverPages, phrNo, COND } = require('../utils/projectHandoverDoc');

const TAG = 'استلام المشاريع المدعومة';
// The form exists once execution started (plan approved).
const OPEN = ['active', 'completed', 'success', 'closed'];
const MAX_PHOTOS = 12;

const bad = (res, status, message, messageAr, extra = {}) => res.status(status).json({ message, messageAr, ...extra });
const fail = (res, fn) => (err) => { console.error(`project handover ${fn}:`, err); if (!res.headersSent) res.status(500).json({ message: 'Server error', messageAr: 'حدث خطأ في الخادم' }); };
const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const ymd = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
const who = (r) => `${r.firstName || ''}${r.lastName ? ' ' + r.lastName : ''}`.trim();
const mgrName = (req) => req.admin?.fullName || req.admin?.username || 'المدير';
const todayRiyadh = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(new Date());
const pushHistory = (h, e) => [...(Array.isArray(h.history) ? h.history : []), { at: new Date().toISOString(), ...e }].slice(-50);
const notify = (o) => Notification.create({ audience: 'manager', ...o, title: String(o.title).slice(0, 300) }).catch(() => {});
const isImage = (f) => /^image\/(png|jpe?g|gif|webp)/i.test(String(f.mime || ''));
// A signature drawn on the screen: a PNG data URL of a sane size.
const SIG = /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/;
const okSig = (v) => typeof v === 'string' && v.length > 200 && v.length < 600000 && SIG.test(v);

const mine = (req) => SRC.mine(req);
// «not found» in the route's words (a standalone form has no project).
const NF = (req, mineSide) => (req.execKind === 'standalone' ? 'نموذج الاستلام غير موجود' : mineSide ? 'المشروع غير موجود أو لم يُسند إليك' : 'المشروع غير موجود');
const managed = (req) => SRC.managed(req);
const handoverOf = (r, transaction) => ProjectHandover.findOne({ where: { requestId: r.requestId }, transaction });

const cleanItems = (items) => (Array.isArray(items) ? items : []).slice(0, 40).map((it, i) => ({
  id: str(it?.id, 40) || `i${i + 1}`,
  name: str(it?.name, 300),
  qty: Math.max(0, Math.min(100000, Math.round((Number(it?.qty) || 0) * 100) / 100)) || 1,
  condition: COND[it?.condition] ? it.condition : 'good',
  notes: str(it?.notes, 500)
})).filter(it => it.name);

// What is still missing before the receiver can sign.
const missingOf = (r, h) => {
  const out = [];
  if (SRC.isStandalone(r) && !str(r.projectTitle, 250)) out.push(r.asProduct ? 'اسم المنتج' : 'اسم المشروع');
  if (h.receiverType === 'delegate') {
    if (!str(h.receiverName, 200)) out.push('اسم المستلم المفوَّض');
    if (!str(h.receiverNationalId, 30)) out.push('رقم هوية المستلم المفوَّض');
    if (!str(h.receiverRelation, 120)) out.push('صلة المستلم بالمستفيد');
  } else if (!who(r)) out.push(SRC.isProduct(r) ? 'اسم المستفيد المستلم (بطاقة «المستفيد المستلم» في صفحة التنفيذ)' : 'اسم المستفيد');
  if (SRC.isProduct(r) && !str(r.phoneNumber, 30) && !str(r.nationalId, 30)) out.push('جوال المستفيد أو رقم هويته');
  if (!h.handoverDate) out.push('تاريخ الاستلام');
  if (!(Array.isArray(h.items) && h.items.length)) out.push('بند واحد على الأقل في كشف الاستلام');
  return out;
};

const payload = async (r, h, side) => {
  let handover = null;
  if (h) {
    const j = h.toJSON();
    const ids = [...(j.photoIds || []), j.signedFileId].filter(Boolean);
    const files = ids.length ? await ProjectFollowUpFile.findAll({ where: { fileId: ids, requestId: r.requestId }, attributes: ['fileId', 'name', 'mime', 'size'] }) : [];
    const byId = new Map(files.map(f => [f.fileId, f.toJSON()]));
    handover = {
      ...j,
      number: phrNo(j.handoverNumber),
      photos: (j.photoIds || []).map(id => byId.get(id)).filter(Boolean),
      signedFile: j.signedFileId ? byId.get(j.signedFileId) || null : null,
      missing: j.status === 'draft' ? missingOf(r, j) : [],
      // The manager signs a product's form after the receiver (optional on a project's).
      managerSignNeeded: SRC.isProduct(r) && j.status === 'signed' && !j.managerSignature
    };
  }
  return {
    handover,
    beneficiary: { name: who(r), nationalId: r.nationalId, phoneNumber: r.phoneNumber, email: r.email, city: r.city, nationality: r.nationality, entity: r.entity || null },
    project: { kind: SRC.isStandalone(r) ? 'standalone' : SRC.isProduct(r) ? 'product' : 'project', asProduct: !!r.asProduct, title: r.projectTitle, number: SRC.noOf(r), followStatus: r.followStatus, followEmployeeName: r.followEmployeeName },
    open: OPEN.includes(r.followStatus),
    canEdit: side === 'mine' && OPEN.includes(r.followStatus) && (!h || h.status === 'draft')
  };
};

const managersMail = async (subject, html) => {
  const ms = await Admin.findAll({ where: { role: 'manager', isActive: true }, attributes: ['email'] });
  const to = ms.map(x => x.email).filter(e => canMail(e));
  if (to.length) sendMail(TAG, to, subject, html);
};
const mailOfficer = async (r, subject, html) => {
  const emp = r.followEmployeeId ? await Employee.findByPk(r.followEmployeeId, { attributes: ['name', 'email'] }) : null;
  if (emp && canMail(emp.email)) sendMail(TAG, emp.email, subject, html.replace('{name}', esc(emp.name || '')));
};
// A standalone form, signed: the manager hears it (no project behind it).
const announceStandalone = (r, h, via) => {
  const name = r.projectTitle || who(r);
  const receiver = h.receiverType === 'delegate' ? `${h.receiverName} (مفوَّض عن ${who(r)})` : who(r);
  const L = SRC.L(r);
  notify({ type: 'handover_standalone', tone: 'good', actorName: h.employeeName, employeeId: h.employeeId,
    title: `✍ وُقّع نموذج الاستلام المستقل ${phrNo(h.handoverNumber)} — ${L.the} «${name}»`,
    body: `استلمه ${receiver} — ${via === 'digital' ? 'وُقّع إلكترونيًا' : 'وُقّع ورقيًا ورُفعت نسخته'}. تجده في ${L.where}.` });
  managersMail(`وُقّع نموذج استلام مستقل — ${name} (${phrNo(h.handoverNumber)})`,
    `<p>سلّم <b>${esc(h.employeeName || 'موظف فاب لاب')}</b> ${L.the} <b>«${esc(name)}»</b> إلى <b>${esc(receiver)}</b>، ووُقّع نموذج الاستلام المستقل ${esc(phrNo(h.handoverNumber))} ${via === 'digital' ? 'إلكترونيًا على المنصة' : 'ورقيًا ورُفعت نسخته الموقّعة'}.</p>
     <p>تجده في ${L.where} — ويمكنك توقيعه بصفتك المدير (اختياري).</p>`);
};
const announceSigned = (r, h, via) => {
  if (SRC.isStandalone(r)) return announceStandalone(r, h, via);
  const name = r.projectTitle || who(r);
  const receiver = h.receiverType === 'delegate' ? `${h.receiverName} (مفوَّض عن ${who(r)})` : who(r);
  const P = SRC.isProduct(r);
  const L = SRC.L(r);
  notify({ type: P ? 'product_exec_handover' : 'psr_handover', tone: 'good', actorName: h.employeeName || r.followEmployeeName, employeeId: h.employeeId,
    title: `✍ استُلم ${L.the} ${SRC.noOf(r)} — وقّع ${receiver} نموذج الاستلام${P ? ' · بانتظار توقيعك' : ''}`,
    body: `«${name}» — ${via === 'digital' ? 'وُقّع إلكترونيًا' : 'وُقّع ورقيًا ورُفعت نسخته'}. تجده في ${L.board} ← ${L.the} ← «نموذج الاستلام».` });
  managersMail(`استُلم ${L.the} — ${name} (${phrNo(h.handoverNumber)})`,
    `<p>سلّم <b>${esc(h.employeeName || r.followEmployeeName || 'مسؤول التنفيذ')}</b> ${L.the} <b>«${esc(name)}»</b> (${esc(SRC.noOf(r))}) إلى <b>${esc(receiver)}</b>، ووُقّع نموذج الاستلام ${via === 'digital' ? 'إلكترونيًا على المنصة' : 'ورقيًا ورُفعت نسخته الموقّعة'}.</p>
     ${P ? '<p><b>مطلوب توقيعك على نموذج الاستلام</b> لاعتماد التسليم — ثم يكتمل الملف النهائي للمنتج.</p>' : ''}
     <p>تجده في ${P ? L.where : '«متابعة المشاريع المدعومة»'} ← ${L.the} ← «نموذج الاستلام».</p>`);
};

// ═════════════════════ Both sides ═════════════════════

// GET /mine/:id/handover · /admin/:id/handover
exports.myGet = async (req, res) => {
  try {
    const r = await mine(req);
    if (!r) return bad(res, 404, 'Not found', NF(req, true));
    res.set('Cache-Control', 'no-store');
    res.json(await payload(r, await handoverOf(r), 'mine'));
  } catch (err) { fail(res, 'myGet')(err); }
};
exports.adminGet = async (req, res) => {
  try {
    const r = await managed(req);
    if (!r) return bad(res, 404, 'Not found', NF(req));
    const h = await handoverOf(r);
    if (h && h.status === 'signed' && !h.seenByManagerAt) await h.update({ seenByManagerAt: new Date() });
    res.set('Cache-Control', 'no-store');
    res.json(await payload(r, h, 'admin'));
  } catch (err) { fail(res, 'adminGet')(err); }
};

// ═════════════════════ Employee: fill the form ═════════════════════

// PUT /mine/:id/handover — create / save the draft.
// { receiverType, receiverName, receiverNationalId, receiverPhone, receiverRelation, handoverDate, place, items, notes, photoIds }
exports.mySave = async (req, res) => {
  try {
    const r = await mine(req);
    if (!r) return bad(res, 404, 'Not found', NF(req, true));
    if (!OPEN.includes(r.followStatus)) return bad(res, 409, 'Not started', SRC.isProduct(r) ? 'متابعة هذا المنتج مغلقة' : 'يُنشأ نموذج الاستلام بعد اعتماد خطة التنفيذ');
    const b = req.body || {};
    let created = false;
    await sequelize.transaction(async (transaction) => {
      let h = await handoverOf(r, transaction);
      if (h && h.status !== 'draft') throw Object.assign(new Error('Signed'), { status: 409, messageAr: 'النموذج موقّع ومقفل — اطلب من المدير إعادة فتحه إن احتجت إلى تعديله' });
      if (!h) {
        await sequelize.query(`SELECT pg_advisory_xact_lock(hashtext('project_handover_number'))`, { transaction });
        const max = await ProjectHandover.max('handoverNumber', { transaction });
        h = await ProjectHandover.create({
          handoverNumber: (Number(max) || 0) + 1, requestId: r.requestId,
          employeeId: req.employee.employeeId, employeeName: req.employee.name,
          handoverDate: todayRiyadh(), place: 'فاب لاب الأحساء',
          items: [{ id: 'i1', name: r.projectTitle || SRC.L(r).the, qty: Number(r.product?.quantity) > 0 ? Number(r.product.quantity) : 1, condition: 'good', notes: '' }],
          history: [{ at: new Date().toISOString(), by: req.employee.name, action: 'created' }]
        }, { transaction });
        created = true;
        if (!Object.keys(b).length) return;
      }
      const delegate = b.receiverType === 'delegate';
      const set = {
        employeeId: req.employee.employeeId, employeeName: req.employee.name,
        receiverType: delegate ? 'delegate' : 'self',
        receiverName: delegate ? str(b.receiverName, 200) || null : null,
        receiverNationalId: delegate ? str(b.receiverNationalId, 30) || null : null,
        receiverPhone: delegate ? str(b.receiverPhone, 30) || null : null,
        receiverRelation: delegate ? str(b.receiverRelation, 120) || null : null,
        handoverDate: ymd(b.handoverDate),
        place: str(b.place, 200) || null,
        notes: str(b.notes, 4000) || null
      };
      if (b.items !== undefined) set.items = cleanItems(b.items);
      if (b.photoIds !== undefined) {
        const wanted = (Array.isArray(b.photoIds) ? b.photoIds : []).filter(x => typeof x === 'string').slice(0, MAX_PHOTOS);
        const tag = `handover:${h.handoverId}`;
        const have = await ProjectFollowUpFile.findAll({ where: { fileId: wanted, requestId: r.requestId }, attributes: ['fileId', 'mime', 'entryId', 'attachedTo'], transaction });
        const ok = new Set(have.filter(f => isImage(f) && (f.attachedTo === tag || (!f.attachedTo && !f.entryId))).map(f => f.fileId));
        const next = wanted.filter(id => ok.has(id));
        const drop = (h.photoIds || []).filter(id => !next.includes(id));
        if (drop.length) await ProjectFollowUpFile.update({ attachedTo: null }, { where: { fileId: drop, attachedTo: tag }, transaction });
        const add = next.filter(id => !(h.photoIds || []).includes(id));
        if (add.length) await ProjectFollowUpFile.update({ attachedTo: tag }, { where: { fileId: add }, transaction });
        set.photoIds = next;
      }
      await h.update(set, { transaction });
    });
    const h = await handoverOf(r);
    res.status(created ? 201 : 200).json({ ...(await payload(r, h, 'mine')), messageAr: created ? `أُنشئ نموذج الاستلام ${phrNo(h.handoverNumber)}` : 'حُفظ نموذج الاستلام' });
  } catch (err) {
    if (err.status && err.messageAr) return bad(res, err.status, err.message, err.messageAr);
    fail(res, 'mySave')(err);
  }
};

// POST /mine/:id/handover/sign — signed on the screen.
// { acks: { received, tested, trained, responsibility }, mediaConsent, beneficiarySignature, delivererSignature }
exports.mySign = async (req, res) => {
  try {
    const r = await mine(req);
    if (!r) return bad(res, 404, 'Not found', NF(req, true));
    const h = await handoverOf(r);
    if (!h) return bad(res, 404, 'No form', 'أنشئ نموذج الاستلام أولًا');
    if (h.status !== 'draft') return bad(res, 409, 'Signed', 'النموذج موقّع بالفعل');
    const missing = missingOf(r, h);
    if (missing.length) return bad(res, 400, 'Incomplete', `أكمل قبل التوقيع: ${missing.join('، ')}`, { missing });
    const b = req.body || {};
    const acks = { received: b.acks?.received === true, tested: b.acks?.tested === true, trained: b.acks?.trained === true, responsibility: b.acks?.responsibility === true };
    if (!acks.received || !acks.responsibility) return bad(res, 400, 'Acknowledge', `يجب أن يقرّ المستلم باستلام ${SRC.L(r).the} كاملًا وبتحمّل مسؤولية المحافظة عليه`);
    if (typeof b.mediaConsent !== 'boolean') return bad(res, 400, 'Media consent', `اختر: هل يوافق المستلم على استخدام صور ${SRC.L(r).the} في إعلام فاب لاب؟`);
    if (!okSig(b.beneficiarySignature)) return bad(res, 400, 'Receiver signature', 'توقيع المستلم مطلوب — يوقّع في المربع على الشاشة');
    if (!okSig(b.delivererSignature)) return bad(res, 400, 'Officer signature', 'توقيعك (المسلِّم) مطلوب');
    await h.update({
      status: 'signed', signedVia: 'digital', signedAt: new Date(), acks, mediaConsent: b.mediaConsent,
      beneficiarySignature: b.beneficiarySignature, delivererSignature: b.delivererSignature, seenByManagerAt: null,
      history: pushHistory(h, { by: req.employee.name, action: 'signed', via: 'digital' })
    });
    announceSigned(r, h, 'digital');
    res.json({ ...(await payload(r, h, 'mine')), messageAr: SRC.isProduct(r) ? '✓ وُقّع نموذج الاستلام — أُبلغ المدير ليوقّعه' : '✓ وُقّع نموذج الاستلام — أُبلغ المدير' });
  } catch (err) { fail(res, 'mySign')(err); }
};

// POST /mine/:id/handover/signed · /admin/:id/handover/signed — the printed
// form, signed on paper: its scan ({ fileId } from …/files). { mediaConsent? }
const attachSigned = (side) => async (req, res) => {
  try {
    const r = side === 'mine' ? await mine(req) : await managed(req);
    if (!r) return bad(res, 404, 'Not found', NF(req));
    const h = await handoverOf(r);
    if (!h) return bad(res, 404, 'No form', 'أنشئ نموذج الاستلام أولًا');
    if (h.status === 'signed' && h.signedVia === 'digital') return bad(res, 409, 'Signed', 'النموذج موقّع إلكترونيًا بالفعل');
    if (h.status === 'draft') {
      const missing = missingOf(r, h);
      if (missing.length) return bad(res, 400, 'Incomplete', `أكمل النموذج أولًا: ${missing.join('، ')}`, { missing });
    }
    const fileId = typeof req.body?.fileId === 'string' ? req.body.fileId : null;
    const f = fileId && await ProjectFollowUpFile.findOne({ where: { fileId, requestId: r.requestId, entryId: null, attachedTo: null }, attributes: ['fileId', 'mime'] });
    if (!f) return bad(res, 400, 'Upload the file', 'ارفع صورة أو ملف PDF للنموذج الموقّع');
    if (!isImage(f) && !/pdf/i.test(String(f.mime || ''))) return bad(res, 400, 'Image or PDF', 'النسخة الموقّعة: صورة أو PDF');
    const by = side === 'mine' ? req.employee.name : mgrName(req);
    const first = h.status === 'draft';
    await sequelize.transaction(async (transaction) => {
      if (h.signedFileId) await ProjectFollowUpFile.update({ attachedTo: `handover-old:${h.handoverId}` }, { where: { fileId: h.signedFileId }, transaction });
      await ProjectFollowUpFile.update({ attachedTo: `handover-signed:${h.handoverId}` }, { where: { fileId: f.fileId }, transaction });
      await h.update({
        status: 'signed', signedVia: 'paper', signedFileId: f.fileId,
        ...(first ? { signedAt: new Date() } : {}),
        ...(typeof req.body?.mediaConsent === 'boolean' ? { mediaConsent: req.body.mediaConsent } : {}),
        ...(side === 'mine' ? { seenByManagerAt: null } : {}),
        history: pushHistory(h, { by, action: first ? 'signed' : 'scan_replaced', via: 'paper' })
      }, { transaction });
    });
    if (first && side === 'mine') announceSigned(r, h, 'paper');
    res.json({ ...(await payload(r, h, side)), messageAr: first ? '✓ رُفع النموذج الموقّع — اكتمل الاستلام' : 'استُبدلت النسخة الموقّعة' });
  } catch (err) { fail(res, 'attachSigned')(err); }
};
exports.mySigned = attachSigned('mine');
exports.adminSigned = attachSigned('admin');

// POST /admin/:id/handover/reopen { reason } — unlock a signed form (the
// signatures are cleared; a paper scan stays in the project's files).
exports.adminReopen = async (req, res) => {
  try {
    const r = await managed(req);
    if (!r) return bad(res, 404, 'Not found', NF(req));
    const h = await handoverOf(r);
    if (!h || h.status !== 'signed') return bad(res, 409, 'Not signed', 'النموذج غير موقّع');
    const reason = str(req.body?.reason, 2000);
    if (reason.length < 5) return bad(res, 400, 'Reason', 'اكتب سبب إعادة فتح النموذج — يصل لمسؤول التنفيذ');
    await sequelize.transaction(async (transaction) => {
      if (h.signedFileId) await ProjectFollowUpFile.update({ attachedTo: `handover-old:${h.handoverId}` }, { where: { fileId: h.signedFileId }, transaction });
      await h.update({
        status: 'draft', signedVia: null, signedAt: null, signedFileId: null, beneficiarySignature: null, delivererSignature: null, acks: {},
        managerSignature: null, managerSignedAt: null, managerSignedBy: null,
        history: pushHistory(h, { by: mgrName(req), action: 'reopened', reason })
      }, { transaction });
    });
    mailOfficer(r, `أُعيد فتح نموذج استلام المشروع — ${r.projectTitle || who(r)}`,
      `<p>مرحباً {name}،</p><p>أعاد <b>${esc(mgrName(req))}</b> فتح نموذج استلام المشروع <b>«${esc(r.projectTitle || who(r))}»</b> (${esc(phrNo(h.handoverNumber))}) للتعديل:</p>
       <blockquote style="margin:10px 0;padding:10px 14px;background:#f8fafc;border-inline-start:4px solid #0f766e;border-radius:8px;white-space:pre-wrap">${esc(reason)}</blockquote>
       <p>عدّل النموذج ثم اطلب من المستلم توقيعه من جديد.</p>`);
    res.json({ ...(await payload(r, h, 'admin')), messageAr: 'أُعيد فتح النموذج وأُبلغ مسؤول التنفيذ' });
  } catch (err) { fail(res, 'adminReopen')(err); }
};

// POST /admin/:id/handover/manager-sign { signature } — the manager signs
// the form after the receiver did (required for a product, optional for a
// supported project); DELETE clears it (to sign again).
exports.adminManagerSign = async (req, res) => {
  try {
    const r = await managed(req);
    if (!r) return bad(res, 404, 'Not found', 'غير موجود');
    const h = await handoverOf(r);
    if (!h || h.status !== 'signed') return bad(res, 409, 'Not signed', 'يوقّع المدير بعد توقيع المستلم على نموذج الاستلام');
    if (h.managerSignature) return bad(res, 409, 'Already signed', 'وقّعت النموذج بالفعل');
    if (!okSig(req.body?.signature)) return bad(res, 400, 'Signature', 'ارسم توقيعك في المربع');
    await h.update({
      managerSignature: req.body.signature, managerSignedAt: new Date(), managerSignedBy: mgrName(req),
      history: pushHistory(h, { by: mgrName(req), action: 'manager_signed' })
    });
    mailOfficer(r, `وقّع المدير نموذج استلام ${SRC.L(r).the} — ${r.projectTitle || who(r)}`,
      `<p>مرحباً {name}،</p><p>وقّع <b>${esc(mgrName(req))}</b> نموذج استلام ${SRC.L(r).the} <b>«${esc(r.projectTitle || who(r))}»</b> (${esc(phrNo(h.handoverNumber))}) — اكتمل التسليم، ويشمله الملف النهائي.</p>`);
    res.json({ ...(await payload(r, h, 'admin')), messageAr: '✓ وُقّع نموذج الاستلام من المدير' });
  } catch (err) { fail(res, 'adminManagerSign')(err); }
};

// GET …/:id/handover/document[?format=pdf] — the printable form.
const document = (side) => async (req, res) => {
  try {
    const r = side === 'mine' ? await mine(req) : await managed(req);
    if (!r) return bad(res, 404, 'Not found', NF(req));
    const h = await handoverOf(r);
    if (!h) return bad(res, 404, 'No form', 'أنشئ نموذج الاستلام أولًا');
    const ids = (h.photoIds || []).slice(0, MAX_PHOTOS);
    const files = ids.length ? await ProjectFollowUpFile.findAll({ where: { fileId: ids, requestId: r.requestId } }) : [];
    const byId = new Map(files.map(f => [f.fileId, f]));
    const photos = ids.map(id => byId.get(id)).filter(f => f && isImage(f))
      .map(f => ({ src: `data:${f.mime};base64,${Buffer.from(f.content).toString('base64')}`, name: f.name }));
    const html = renderHandover({ ...r.toJSON(), number: SRC.noOf(r) }, h.toJSON(), { photos });
    if (req.query.format === 'pdf') {
      const pdf = await generatePdfFromHtml(html, { landscape: false, format: 'A4', timeout: 120000 });
      res.set('Content-Type', 'application/pdf');
      res.set('Content-Disposition', `attachment; filename="handover.pdf"; filename*=UTF-8''${encodeURIComponent(`نموذج استلام ${phrNo(h.handoverNumber)}.pdf`)}`);
      return res.send(pdf);
    }
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.set('Cache-Control', 'no-store');
    res.send(html);
  } catch (err) { fail(res, 'document')(err); }
};
exports.myDocument = document('mine');
exports.adminDocument = document('admin');

// The handover pages with their photos (a product's final file ends with them).
exports.pagesFor = async (r) => {
  const h = await handoverOf(r);
  if (!h) return { h: null, pages: [] };
  const ids = (h.photoIds || []).slice(0, MAX_PHOTOS);
  const files = ids.length ? await ProjectFollowUpFile.findAll({ where: { fileId: ids, requestId: r.requestId } }) : [];
  const byId = new Map(files.map(f => [f.fileId, f]));
  const photos = ids.map(id => byId.get(id)).filter(f => f && isImage(f))
    .map(f => ({ src: `data:${f.mime};base64,${Buffer.from(f.content).toString('base64')}`, name: f.name }));
  return { h, pages: handoverPages({ ...(r.toJSON ? r.toJSON() : r), number: SRC.noOf(r) }, h.toJSON(), { photos }).pages };
};

// For the board / report: { [requestId]: { status, signedAt, number } }.
exports.statsFor = async (ids) => {
  if (!ids.length) return {};
  const rows = await ProjectHandover.findAll({ where: { requestId: ids }, attributes: ['requestId', 'status', 'signedAt', 'handoverNumber', 'seenByManagerAt', 'managerSignedAt'] });
  return Object.fromEntries(rows.map(h => [h.requestId, { status: h.status, signedAt: h.signedAt, number: phrNo(h.handoverNumber), unseen: h.status === 'signed' && !h.seenByManagerAt, managerSignedAt: h.managerSignedAt }]));
};
