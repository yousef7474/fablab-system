// المالية في تنفيذ المشاريع المدعومة — «نموذج طلب مالي» and «الفواتير»,
// and the project's full file (the report).
//
// While executing an approved plan the officer asks for what the project
// needs to buy (PFR-####: electronic parts, filament, external materials,
// tools, services…). The manager approves it — and prints / signs the PDF —
// returns it for changes or rejects it; the parts are ordered only after
// approval. Every invoice paid is recorded with its file and linked to the
// approved request it was spent from. The project's report adds it all up:
// stages and duration, planned / approved / actual cost by category, the
// invoices and the documentation photos.
const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const {
  ProjectSupportRequest, ProjectFollowUpEntry, ProjectFollowUpFile, ProjectFinanceRequest, ProjectInvoice, ProjectHandover, Employee, Admin, Notification
} = require('../models');
const { sendMail, commentBox, esc } = require('./reviewFlow');
const { canMail } = require('../utils/onlineMeetingEmail');
// A supported project, or an approved product (routes under /api/product-executions).
const SRC = require('../utils/execSource');
const { generatePdfFromHtml } = require('../utils/pdfGenerator');
const DOC = require('../utils/projectFileDoc');
const { readInvoice } = require('../utils/invoiceReader');

const TAG = 'مالية المشاريع المدعومة';
const CATS = DOC.CATS;
const PURCHASE = DOC.PURCHASE;
const VAT_RATE = 0.15;

const bad = (res, status, message, messageAr, extra = {}) => res.status(status).json({ message, messageAr, ...extra });
const fail = (res, fn) => (err) => { console.error(`project finance ${fn}:`, err); if (!res.headersSent) res.status(500).json({ message: 'Server error', messageAr: 'حدث خطأ في الخادم' }); };
const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const num = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : 0; };
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const ymd = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
const who = (r) => `${r.firstName || ''}${r.lastName ? ' ' + r.lastName : ''}`.trim();
const mgrName = (req) => req.admin?.fullName || req.admin?.username || 'المدير';
const sar = DOC.sar;
const pfrNo = DOC.pfrNo;
const notify = (o) => Notification.create({ audience: 'manager', ...o, title: String(o.title).slice(0, 300) }).catch(() => {});
const pushHistory = (fr, h) => [...(Array.isArray(fr.history) ? fr.history : []), { at: new Date().toISOString(), ...h }].slice(-50);

// ── The request's lines and totals ──
const cleanItems = (items) => (Array.isArray(items) ? items : []).slice(0, 80).map((it, i) => {
  const link = str(it?.link, 500);
  return {
    id: str(it?.id, 40) || `i${i + 1}`,
    category: CATS[it?.category] ? it.category : 'other',
    name: str(it?.name, 300),
    spec: str(it?.spec, 500),
    qty: r2(num(it?.qty)),
    unit: str(it?.unit, 30),
    unitPrice: r2(num(it?.unitPrice)),
    supplier: str(it?.supplier, 200),
    link: /^https?:\/\//i.test(link) ? link : ''
  };
}).filter(it => it.name || it.unitPrice || it.spec);
const totals = (items, vatMode) => {
  const subtotal = r2(items.reduce((a, it) => a + it.qty * it.unitPrice, 0));
  if (vatMode === 'excluded') { const vat = r2(subtotal * VAT_RATE); return { subtotal, vat, total: r2(subtotal + vat) }; }
  if (vatMode === 'included') return { subtotal, vat: r2(subtotal - subtotal / (1 + VAT_RATE)), total: subtotal };
  return { subtotal, vat: 0, total: subtotal };
};
const missingOf = (fr) => {
  const out = [];
  if (!fr.items.length) out.push('بند واحد على الأقل');
  else {
    if (fr.items.some(it => !it.name)) out.push('اسم كل بند');
    if (fr.items.some(it => !(it.qty > 0))) out.push('الكمية لكل بند');
    if (fr.items.some(it => !(it.unitPrice > 0))) out.push('سعر الوحدة لكل بند');
  }
  if (str(fr.purpose, 4000).length < 10) out.push('الغرض من الطلب وحاجة المشروع إليه');
  return out;
};
const nextNumber = async (transaction) => {
  await sequelize.query(`SELECT pg_advisory_xact_lock(hashtext('project_finance_number'))`, { transaction });
  const max = await ProjectFinanceRequest.max('financeNumber', { transaction });
  return (Number(max) || 0) + 1;
};
const financeJson = (fr) => {
  const j = fr.toJSON ? fr.toJSON() : { ...fr };
  return { ...j, number: pfrNo(j.financeNumber), subtotal: Number(j.subtotal), vat: Number(j.vat), total: Number(j.total) };
};
const invoiceJson = (iv) => {
  const j = iv.toJSON ? iv.toJSON() : { ...iv };
  return { ...j, amount: Number(j.amount), vatAmount: j.vatAmount == null ? null : Number(j.vatAmount) };
};

// The budget: planned (the approved plan) / requested / approved / spent, by category.
//   Supported project: the plan is an estimate — spending is approved by the
//     financial requests, so the budget is what they approved.
//   Product: the cost in the approved product request IS approved; financial
//     requests are only for extra cost on top of it. The budget is the part
//     of that cost to be bought (materials from the lab's stock aren't) plus
//     the approved extra requests; invoices not linked to a request are spent
//     from the approved cost.
const summaryOf = (project, requests, invoices) => {
  const planned = r2(project.followPlan?.total || 0);
  const product = project.kind === 'product';
  const planStock = product ? r2((project.followPlan?.costs || []).filter(c => c.fromStock).reduce((a, c) => a + (Number(c.qty) || 0) * (Number(c.unitCost) || 0), 0)) : 0;
  const planPurchase = product ? r2(Math.max(0, planned - planStock)) : 0;
  const approvedList = requests.filter(f => f.status === 'approved');
  const approved = r2(approvedList.reduce((a, f) => a + Number(f.total), 0));
  const pending = r2(requests.filter(f => f.status === 'submitted').reduce((a, f) => a + Number(f.total), 0));
  const spent = r2(invoices.reduce((a, iv) => a + Number(iv.amount), 0));
  const byCategory = {};
  Object.keys(CATS).forEach(k => { byCategory[k] = { approved: 0, spent: 0 }; });
  approvedList.forEach(f => {
    const share = f.vatMode === 'excluded' ? 1 + VAT_RATE : 1;
    (f.items || []).forEach(it => { byCategory[it.category] = byCategory[it.category] || { approved: 0, spent: 0 }; byCategory[it.category].approved = r2(byCategory[it.category].approved + it.qty * it.unitPrice * share); });
  });
  invoices.forEach(iv => { byCategory[iv.category] = byCategory[iv.category] || { approved: 0, spent: 0 }; byCategory[iv.category].spent = r2(byCategory[iv.category].spent + Number(iv.amount)); });
  const perRequest = approvedList.map(f => {
    const used = r2(invoices.filter(iv => iv.financeId === f.financeId).reduce((a, iv) => a + Number(iv.amount), 0));
    return { financeId: f.financeId, number: pfrNo(f.financeNumber), approved: Number(f.total), spent: used, over: used > Number(f.total) + 0.009 };
  });
  const budget = product ? r2(planPurchase + approved) : approved;
  return {
    product, planned, planStock, planPurchase, pending, approved, budget, spent, remaining: r2(budget - spent),
    overApproved: spent > budget + 0.009, overPlan: !product && planned > 0 && spent > planned + 0.009,
    unlinked: r2(invoices.filter(iv => !iv.financeId).reduce((a, iv) => a + Number(iv.amount), 0)),
    byCategory, perRequest,
    counts: { requests: requests.length, approved: approvedList.length, pending: requests.filter(f => f.status === 'submitted').length, invoices: invoices.length }
  };
};

exports.summaryOf = summaryOf;

const loadFinance = async (project) => {
  const [requests, invoices] = await Promise.all([
    ProjectFinanceRequest.findAll({ where: { requestId: project.requestId }, order: [['financeNumber', 'ASC']] }),
    ProjectInvoice.findAll({ where: { requestId: project.requestId }, order: [['invoiceDate', 'ASC'], ['createdAt', 'ASC']] })
  ]);
  return { requests, invoices, summary: summaryOf(project, requests, invoices) };
};
const financePayload = async (project) => {
  const { requests, invoices, summary } = await loadFinance(project);
  return { requests: requests.map(financeJson), invoices: invoices.map(invoiceJson), summary, canEdit: project.followStatus === 'active' };
};

// For the boards: pending requests and totals per project.
exports.statsFor = async (ids) => {
  if (!ids.length) return {};
  const [reqs, invs] = await Promise.all([
    ProjectFinanceRequest.findAll({ where: { requestId: ids }, attributes: ['requestId', 'status', 'total'], raw: true }),
    ProjectInvoice.findAll({ where: { requestId: ids }, attributes: ['requestId', 'amount'], raw: true })
  ]);
  const out = {};
  ids.forEach(id => { out[id] = { financePending: 0, financeApproved: 0, financeSpent: 0 }; });
  reqs.forEach(f => {
    if (f.status === 'submitted') out[f.requestId].financePending++;
    if (f.status === 'approved') out[f.requestId].financeApproved = r2(out[f.requestId].financeApproved + Number(f.total));
  });
  invs.forEach(iv => { out[iv.requestId].financeSpent = r2(out[iv.requestId].financeSpent + Number(iv.amount)); });
  return out;
};

// ── Access ──
const mine = (req) => SRC.mine(req);
const managed = (req) => SRC.managed(req);
const activeOnly = (res, r) => {
  if (r.followStatus === 'active') return true;
  bad(res, 409, 'Not active', ['planning', 'plan_review'].includes(r.followStatus)
    ? 'تُقدَّم الطلبات المالية والفواتير بعد اعتماد خطة التنفيذ'
    : r.followStatus === 'completed' ? `أُقفل ${SRC.L(r).the} وسُلّم للمدير — لا يمكن إضافة طلبات أو فواتير الآن` : `متابعة ${SRC.L(r).the} مغلقة`);
  return false;
};
// Uploaded files of this project not yet attached anywhere.
const freeFiles = (r, ids, transaction) => ProjectFollowUpFile.findAll({
  where: { fileId: (Array.isArray(ids) ? ids : []).filter(x => typeof x === 'string').slice(0, 10), requestId: r.requestId, entryId: null, attachedTo: null },
  attributes: ['fileId', 'name', 'mime', 'size'], transaction
});

const managersMail = async (subject, html) => {
  const ms = await Admin.findAll({ where: { role: 'manager', isActive: true }, attributes: ['email'] });
  const to = ms.map(x => x.email).filter(e => canMail(e));
  if (to.length) sendMail(TAG, to, subject, html);
};
const mailEmployee = async (r, subject, html) => {
  const emp = r.followEmployeeId ? await Employee.findByPk(r.followEmployeeId, { attributes: ['name', 'email'] }) : null;
  if (emp && canMail(emp.email)) sendMail(TAG, emp.email, subject, html.replace('{name}', esc(emp.name || '')));
};
const itemsTable = (fr) => `<table style="width:100%;border-collapse:collapse;font-size:13px;margin:10px 0">
  <tr style="background:#f1f5f9"><th style="padding:6px;text-align:right">البند</th><th style="padding:6px">الكمية</th><th style="padding:6px">سعر الوحدة</th><th style="padding:6px">الإجمالي</th></tr>
  ${(fr.items || []).map(it => `<tr><td style="padding:6px;border-top:1px solid #e5e7eb">${esc(it.name)}<br><small style="color:#64748b">${esc(CATS[it.category] || '')}${it.spec ? ` · ${esc(it.spec)}` : ''}</small></td><td style="padding:6px;border-top:1px solid #e5e7eb;text-align:center">${it.qty} ${esc(it.unit || '')}</td><td style="padding:6px;border-top:1px solid #e5e7eb;text-align:center">${sar(it.unitPrice)}</td><td style="padding:6px;border-top:1px solid #e5e7eb;text-align:center">${sar(it.qty * it.unitPrice)}</td></tr>`).join('')}
  <tr style="background:#0f172a;color:#fff"><td colspan="3" style="padding:8px;font-weight:bold">الإجمالي${fr.vatMode === 'excluded' ? ' (شامل ضريبة 15%)' : fr.vatMode === 'included' ? ' (الأسعار شاملة الضريبة)' : ''}</td><td style="padding:8px;text-align:center;font-weight:bold">${sar(fr.total)}</td></tr>
</table>`;

// ═════════════════════ Both sides ═════════════════════

// GET /mine/:id/finance · /admin/:id/finance
exports.myGet = async (req, res) => {
  try {
    const r = await mine(req);
    if (!r) return bad(res, 404, 'Not found', 'المشروع غير موجود أو لم يُسند إليك');
    res.set('Cache-Control', 'no-store');
    res.json(await financePayload(r));
  } catch (err) { fail(res, 'myGet')(err); }
};
exports.adminGet = async (req, res) => {
  try {
    const r = await managed(req);
    if (!r) return bad(res, 404, 'Not found', 'المشروع غير موجود');
    const payload = await financePayload(r);
    await ProjectFinanceRequest.update({ seenByManagerAt: new Date() }, { where: { requestId: r.requestId, seenByManagerAt: null, status: { [Op.ne]: 'draft' } } });
    await ProjectInvoice.update({ seenByManagerAt: new Date() }, { where: { requestId: r.requestId, seenByManagerAt: null } });
    res.set('Cache-Control', 'no-store');
    res.json({ ...payload, canEdit: false });
  } catch (err) { fail(res, 'adminGet')(err); }
};

// ═════════════════════ Employee: «نموذج طلب مالي» ═════════════════════

const applyBody = (body) => {
  const items = cleanItems(body?.items);
  const vatMode = ['included', 'excluded', 'none'].includes(body?.vatMode) ? body.vatMode : 'included';
  return {
    title: str(body?.title, 300) || null, items, purpose: str(body?.purpose, 4000) || null, neededBy: ymd(body?.neededBy),
    purchaseMethod: PURCHASE[body?.purchaseMethod] ? body.purchaseMethod : null, vatMode, ...totals(items, vatMode)
  };
};
const submitted = async (req, r, fr) => {
  const no = pfrNo(fr.financeNumber);
  const title = r.projectTitle || who(r);
  await notify({
    type: 'pfr_submitted', tone: 'warn', actorName: req.employee.name, employeeId: req.employee.employeeId,
    title: `${req.employee.name} أرسل طلبًا ماليًا ${no} ${SRC.L(r).forThe} «${title}» — ${sar(fr.total)}`,
    body: `${fr.items.length} ${fr.items.length === 1 ? 'بند' : 'بنود'}${fr.purpose ? ` — ${fr.purpose.slice(0, 200)}` : ''}. اعتمده من ${SRC.L(r).where}.`
  });
  managersMail(`طلب مالي للاعتماد ${no} — ${title} — ${sar(fr.total)}`,
    `<p>أرسل <b>${esc(req.employee.name)}</b> طلبًا ماليًا ${SRC.L(r).forThe} <b>«${esc(title)}»</b> (${SRC.noOf(r)}) لاعتمادك:</p>
     ${itemsTable(fr)}${commentBox('الغرض من الطلب:', fr.purpose)}
     <p>راجعه واعتمده أو أعده من ${SRC.L(r).where} في لوحة المدير — ويمكنك طباعة النموذج وتوقيعه من هناك.</p>`).catch(() => {});
};

// POST /mine/:id/finance { title, items, purpose, neededBy, purchaseMethod, vatMode, submit }
exports.myCreate = async (req, res) => {
  try {
    const r = await mine(req);
    if (!r) return bad(res, 404, 'Not found', 'المشروع غير موجود أو لم يُسند إليك');
    if (!activeOnly(res, r)) return;
    const data = applyBody(req.body);
    const submit = req.body?.submit === true;
    if (submit) {
      const missing = missingOf(data);
      if (missing.length) return bad(res, 400, 'Incomplete', `أكمل قبل الإرسال: ${missing.join('، ')}`, { missing });
    } else if (!data.items.length && !data.purpose) return bad(res, 400, 'Empty', 'أضف بندًا واحدًا على الأقل');
    const fr = await sequelize.transaction(async (transaction) => ProjectFinanceRequest.create({
      ...data, financeNumber: await nextNumber(transaction), requestId: r.requestId, employeeId: req.employee.employeeId, employeeName: req.employee.name,
      status: submit ? 'submitted' : 'draft', submittedAt: submit ? new Date() : null,
      history: [{ at: new Date().toISOString(), by: req.employee.name, action: submit ? 'submitted' : 'created' }]
    }, { transaction }));
    if (submit) await submitted(req, r, fr);
    res.status(201).json({ ...(await financePayload(r)), financeId: fr.financeId, messageAr: submit ? `أُرسل الطلب المالي ${pfrNo(fr.financeNumber)} للمدير للاعتماد` : `حُفظت مسودة الطلب ${pfrNo(fr.financeNumber)}` });
  } catch (err) { fail(res, 'myCreate')(err); }
};

// PUT /mine/:id/finance/:fid — edit a draft / a returned request (submit: send it).
exports.myUpdate = async (req, res) => {
  try {
    const r = await mine(req);
    if (!r) return bad(res, 404, 'Not found', 'المشروع غير موجود أو لم يُسند إليك');
    if (!activeOnly(res, r)) return;
    const fr = await ProjectFinanceRequest.findOne({ where: { financeId: req.params.fid, requestId: r.requestId } });
    if (!fr) return bad(res, 404, 'Not found', 'الطلب المالي غير موجود');
    if (!['draft', 'returned'].includes(fr.status)) return bad(res, 409, 'Locked', fr.status === 'submitted' ? 'الطلب بانتظار قرار المدير' : 'لا يمكن تعديل طلب بعد قرار المدير');
    const data = applyBody(req.body);
    const submit = req.body?.submit === true;
    if (submit) {
      const missing = missingOf(data);
      if (missing.length) return bad(res, 400, 'Incomplete', `أكمل قبل الإرسال: ${missing.join('، ')}`, { missing });
    }
    await fr.update({
      ...data, ...(submit ? { status: 'submitted', submittedAt: new Date(), seenByManagerAt: null, history: pushHistory(fr, { by: req.employee.name, action: fr.status === 'returned' ? 'resubmitted' : 'submitted' }) } : {})
    });
    if (submit) await submitted(req, r, fr);
    res.json({ ...(await financePayload(r)), messageAr: submit ? `أُرسل الطلب المالي ${pfrNo(fr.financeNumber)} للمدير للاعتماد` : 'حُفظت التعديلات' });
  } catch (err) { fail(res, 'myUpdate')(err); }
};

// DELETE /mine/:id/finance/:fid — a draft only.
exports.myDelete = async (req, res) => {
  try {
    const r = await mine(req);
    if (!r) return bad(res, 404, 'Not found', 'المشروع غير موجود أو لم يُسند إليك');
    const fr = await ProjectFinanceRequest.findOne({ where: { financeId: req.params.fid, requestId: r.requestId } });
    if (!fr) return bad(res, 404, 'Not found', 'الطلب المالي غير موجود');
    if (fr.status !== 'draft') return bad(res, 409, 'Not a draft', 'تُحذف المسودات فقط');
    await fr.destroy();
    res.json({ ...(await financePayload(r)), messageAr: 'حُذفت المسودة' });
  } catch (err) { fail(res, 'myDelete')(err); }
};

// POST /mine/:id/finance/:fid/ordered — the parts were ordered (after approval).
exports.myOrdered = async (req, res) => {
  try {
    const r = await mine(req);
    if (!r) return bad(res, 404, 'Not found', 'المشروع غير موجود أو لم يُسند إليك');
    const fr = await ProjectFinanceRequest.findOne({ where: { financeId: req.params.fid, requestId: r.requestId } });
    if (!fr) return bad(res, 404, 'Not found', 'الطلب المالي غير موجود');
    if (fr.status !== 'approved') return bad(res, 409, 'Not approved', 'تُطلب القطع بعد اعتماد المدير للطلب');
    if (!fr.orderedAt) await fr.update({ orderedAt: new Date(), history: pushHistory(fr, { by: req.employee.name, action: 'ordered' }) });
    res.json({ ...(await financePayload(r)), messageAr: 'سُجّل طلب القطع — أضف فواتيرها عند الشراء' });
  } catch (err) { fail(res, 'myOrdered')(err); }
};

// POST /mine/:id/finance/:fid/signed · /admin/:id/finance/:fid/signed { fileId } — the signed copy.
const attachSigned = (side) => async (req, res) => {
  try {
    const r = side === 'mine' ? await mine(req) : await managed(req);
    if (!r) return bad(res, 404, 'Not found', 'المشروع غير موجود');
    const fr = await ProjectFinanceRequest.findOne({ where: { financeId: req.params.fid, requestId: r.requestId } });
    if (!fr) return bad(res, 404, 'Not found', 'الطلب المالي غير موجود');
    if (fr.status !== 'approved') return bad(res, 409, 'Not approved', 'تُرفع النسخة الموقّعة بعد اعتماد الطلب');
    const [f] = await freeFiles(r, [req.body?.fileId]);
    if (!f) return bad(res, 400, 'Upload the file', 'ارفع صورة أو ملف PDF للنسخة الموقّعة');
    const by = side === 'mine' ? req.employee.name : mgrName(req);
    await sequelize.transaction(async (transaction) => {
      if (fr.signedFileId) await ProjectFollowUpFile.update({ attachedTo: null }, { where: { fileId: fr.signedFileId }, transaction });
      await ProjectFollowUpFile.update({ attachedTo: `finance:${fr.financeId}` }, { where: { fileId: f.fileId }, transaction });
      await fr.update({ signedFileId: f.fileId, signedAt: new Date(), history: pushHistory(fr, { by, action: 'signed' }) }, { transaction });
    });
    res.json({ ...(await financePayload(r)), canEdit: side === 'mine' ? r.followStatus === 'active' : false, messageAr: 'أُرفقت النسخة الموقّعة' });
  } catch (err) { fail(res, 'attachSigned')(err); }
};
exports.mySigned = attachSigned('mine');
exports.adminSigned = attachSigned('admin');

// ═════════════════════ Employee: «الفواتير» ═════════════════════

// POST /mine/:id/invoices { vendor, invoiceNumber, invoiceDate, category, amount, vatAmount, description, financeId, fileIds }
exports.myAddInvoice = async (req, res) => {
  try {
    const r = await mine(req);
    if (!r) return bad(res, 404, 'Not found', 'المشروع غير موجود أو لم يُسند إليك');
    if (!activeOnly(res, r)) return;
    const b = req.body || {};
    const vendor = str(b.vendor, 200);
    const invoiceDate = ymd(b.invoiceDate);
    const amount = r2(num(b.amount));
    if (!vendor) return bad(res, 400, 'Vendor required', 'اكتب اسم المورد / المحل');
    if (!invoiceDate) return bad(res, 400, 'Date required', 'أدخل تاريخ الفاتورة');
    if (!(amount > 0)) return bad(res, 400, 'Amount required', 'أدخل مبلغ الفاتورة');
    // Fields read automatically: every one must have been confirmed.
    let aiExtract = null;
    if (b.ai && typeof b.ai === 'object') {
      const filled = (Array.isArray(b.ai.fields) ? b.ai.fields : []).filter(k => AI_FIELDS.includes(k));
      const confirmed = new Set((Array.isArray(b.ai.confirmed) ? b.ai.confirmed : []).filter(k => AI_FIELDS.includes(k)));
      const missing = filled.filter(k => !confirmed.has(k));
      if (missing.length) return bad(res, 400, 'Confirm every field read from the invoice', `أكّد كل خانة قرأها النظام من الفاتورة قبل الحفظ (${missing.length} لم تُؤكَّد)`, { missing });
      if (filled.length) {
        aiExtract = {
          model: str(b.ai.model, 60) || null, fileId: str(b.ai.fileId, 40) || null, fields: filled,
          edited: (Array.isArray(b.ai.edited) ? b.ai.edited : []).filter(k => AI_FIELDS.includes(k)),
          warnings: (Array.isArray(b.ai.warnings) ? b.ai.warnings : []).slice(0, 12).map(w => str(w, 300)),
          confirmedBy: req.employee.name || null, confirmedAt: new Date().toISOString()
        };
      }
    }
    const items = (Array.isArray(b.items) ? b.items : []).slice(0, 60).map(it => ({
      name: str(it?.name, 200), qty: it?.qty == null || it.qty === '' ? null : r2(num(it.qty)),
      unitPrice: it?.unitPrice == null || it.unitPrice === '' ? null : r2(num(it.unitPrice)), total: it?.total == null || it.total === '' ? null : r2(num(it.total))
    })).filter(it => it.name);
    const tax = String(b.vendorTaxNumber || '').replace(/\D/g, '');
    if (tax && tax.length !== 15) return bad(res, 400, 'VAT number', 'الرقم الضريبي للمورد 15 رقمًا');
    let financeId = null;
    if (b.financeId) {
      const fr = await ProjectFinanceRequest.findOne({ where: { financeId: b.financeId, requestId: r.requestId }, attributes: ['financeId', 'status'] });
      if (!fr) return bad(res, 400, 'Unknown request', 'الطلب المالي غير موجود');
      if (fr.status !== 'approved') return bad(res, 409, 'Not approved', 'تُربط الفاتورة بطلب مالي معتمد');
      financeId = fr.financeId;
    }
    const iv = await sequelize.transaction(async (transaction) => {
      const files = await freeFiles(r, b.fileIds, transaction);
      if (!files.length) { const e = new Error('no file'); e.code = 'NOFILE'; throw e; }
      const row = await ProjectInvoice.create({
        requestId: r.requestId, financeId, employeeId: req.employee.employeeId, employeeName: req.employee.name, vendor,
        invoiceNumber: str(b.invoiceNumber, 100) || null, invoiceDate, category: CATS[b.category] ? b.category : 'other', amount,
        vatAmount: b.vatAmount === '' || b.vatAmount == null ? null : r2(num(b.vatAmount)), description: str(b.description, 2000) || null,
        vendorTaxNumber: tax || null, items: items.length ? items : null, aiExtract,
        files: files.map(f => ({ fileId: f.fileId, name: f.name, mime: f.mime, size: f.size }))
      }, { transaction });
      await ProjectFollowUpFile.update({ attachedTo: `invoice:${row.invoiceId}` }, { where: { fileId: files.map(f => f.fileId) }, transaction });
      return row;
    }).catch((e) => { if (e.code === 'NOFILE') return null; throw e; });
    if (!iv) return bad(res, 400, 'Attach the invoice', 'أرفق صورة الفاتورة أو ملفها');
    const payload = await financePayload(r);
    const per = financeId ? payload.summary.perRequest.find(p => p.financeId === financeId) : null;
    if (per?.over) {
      await notify({ type: 'pfr_over', tone: 'warn', actorName: req.employee.name, employeeId: req.employee.employeeId,
        title: `تجاوزت فواتير ${per.number} المبلغ المعتمد — ${SRC.L(r).aProject} «${r.projectTitle || who(r)}»`,
        body: `المعتمد ${sar(per.approved)} · المصروف ${sar(per.spent)}.` });
    }
    // A product whose invoices passed its approved cost (+ approved extras) — once, when it happens.
    const s = payload.summary;
    const crossed = s.product && s.overApproved && s.spent - amount <= s.budget + 0.009;
    if (crossed && !per?.over) {
      await notify({ type: 'pfr_over', tone: 'warn', actorName: req.employee.name, employeeId: req.employee.employeeId,
        title: `تجاوز المصروف التكلفة المعتمدة — ${SRC.L(r).aProject} «${r.projectTitle || who(r)}»`,
        body: `المعتمد للشراء ${sar(s.budget)} · المصروف ${sar(s.spent)}.` });
    }
    const msg = per?.over ? `أُضيفت الفاتورة — تنبيه: تجاوز المصروف على ${per.number} المبلغ المعتمد`
      : s.product && s.overApproved ? `أُضيفت الفاتورة — تنبيه: تجاوز المصروف التكلفة المعتمدة بمقدار ${sar(s.spent - s.budget)}؛ قدّم «طلب تكلفة إضافية» للمدير`
        : 'أُضيفت الفاتورة';
    res.status(201).json({ ...payload, messageAr: msg });
  } catch (err) { fail(res, 'myAddInvoice')(err); }
};

// ── Reading an invoice automatically (utils/invoiceReader.js) ──
// The fields the form can take from a reading; each one the reading filled
// must be confirmed by the officer before the invoice is saved.
const AI_FIELDS = ['vendor', 'vendorTaxNumber', 'invoiceNumber', 'invoiceDate', 'amount', 'vatAmount', 'category', 'description', 'items'];
const READ_LIMIT = 40; // readings per officer per hour
const reads = new Map();
const readAllowed = (employeeId) => {
  const now = Date.now();
  const list = (reads.get(employeeId) || []).filter(t => now - t < 3600000);
  if (list.length >= READ_LIMIT) { reads.set(employeeId, list); return false; }
  list.push(now); reads.set(employeeId, list);
  return true;
};
const normNo = (v) => String(v || '').replace(/[\s#-]/g, '').toLowerCase();

// Was this invoice (same number, same vendor) already recorded — here or in
// another project / product?
const findDuplicate = async (r, fields) => {
  if (!fields.invoiceNumber) return null;
  const rows = await ProjectInvoice.findAll({
    where: { invoiceNumber: { [Op.iLike]: `%${String(fields.invoiceNumber).replace(/[%_\\]/g, '').slice(-40)}%` } },
    attributes: ['invoiceId', 'requestId', 'vendor', 'vendorTaxNumber', 'invoiceNumber', 'invoiceDate', 'amount', 'createdAt'], limit: 20
  });
  const same = rows.find(iv => normNo(iv.invoiceNumber) === normNo(fields.invoiceNumber) && (
    (fields.vendorTaxNumber && iv.vendorTaxNumber === fields.vendorTaxNumber)
    || (fields.vendor && String(iv.vendor).trim() === String(fields.vendor).trim())
    || (fields.amount != null && Math.abs(Number(iv.amount) - fields.amount) < 0.01)));
  if (!same) return null;
  return { here: same.requestId === r.requestId, vendor: same.vendor, invoiceNumber: same.invoiceNumber, invoiceDate: same.invoiceDate, amount: Number(same.amount) };
};

// A reading usually takes a few seconds; when Gemini is slow it goes on as a
// job the browser polls (past nginx's 60 s proxy timeout). One PM2 instance
// (ecosystem.config.js) → jobs live in memory.
const readJobs = new Map(); // jobId → { employeeId, status, code, body, at }
const READ_WAIT_MS = Number(process.env.INVOICE_READ_WAIT_MS) || 20000;
const sweepJobs = () => { const now = Date.now(); readJobs.forEach((j, k) => { if (now - j.at > 15 * 60000) readJobs.delete(k); }); };

const runReading = async (r, f) => {
  const out = await readInvoice({ buffer: f.content, mime: f.mime, name: f.name });
  if (!out.ok) return { code: out.reason === 'disabled' ? 503 : 422, body: { message: `Invoice not read (${out.reason})`, messageAr: out.messageAr, reason: out.reason } };
  const dup = await findDuplicate(r, out.fields);
  if (dup) {
    out.warnings.unshift(`⚠ فاتورة مكررة: الفاتورة رقم ${dup.invoiceNumber} من «${dup.vendor}» (${sar(dup.amount)}) مسجّلة مسبقًا ${dup.here ? `في ${SRC.L(r).the} نفسه` : 'في مشروع أو منتج آخر'} — لا تُضِفها مرتين`);
    out.duplicate = dup;
  }
  return { code: 200, body: { ...out, fileId: f.fileId, fileName: f.name } };
};

// POST /mine/:id/invoices/extract { fileId } — read an uploaded invoice
// (PDF / photo) and return the form's fields; nothing is saved.
// → 200 with the fields, or 202 { jobId } to poll when it takes longer.
exports.myExtractInvoice = async (req, res) => {
  try {
    const r = await mine(req);
    if (!r) return bad(res, 404, 'Not found', 'المشروع غير موجود أو لم يُسند إليك');
    if (!activeOnly(res, r)) return;
    const fileId = typeof req.body?.fileId === 'string' ? req.body.fileId : '';
    const f = fileId && await ProjectFollowUpFile.findOne({ where: { fileId, requestId: r.requestId } });
    if (!f) return bad(res, 404, 'File not found', 'ارفع الفاتورة أولًا');
    if (!readAllowed(req.employee.employeeId)) return bad(res, 429, 'Too many readings', 'تجاوزت عدد القراءات الآلية في الساعة — أدخل البيانات يدويًا أو حاول لاحقًا');
    sweepJobs();
    const jobId = require('crypto').randomUUID();
    const job = { employeeId: req.employee.employeeId, status: 'running', at: Date.now() };
    readJobs.set(jobId, job);
    const work = runReading(r, f)
      .catch((err) => { console.error('project finance myExtractInvoice:', err); return { code: 500, body: { message: 'Server error', messageAr: 'تعذّرت قراءة الفاتورة — أدخل البيانات يدويًا' } }; })
      .then((out) => { Object.assign(job, { status: 'done', ...out }); return out; });
    const quick = await Promise.race([work, new Promise(z => setTimeout(() => z(null), READ_WAIT_MS))]);
    if (quick) { readJobs.delete(jobId); return res.status(quick.code).json(quick.body); }
    res.status(202).json({ jobId, messageAr: 'جارٍ قراءة الفاتورة…' });
  } catch (err) { fail(res, 'myExtractInvoice')(err); }
};

// GET /mine/:id/invoices/extract/:jobId — the reading, when it went on as a job.
exports.myExtractJob = async (req, res) => {
  const job = readJobs.get(req.params.jobId);
  if (!job || job.employeeId !== req.employee.employeeId) return bad(res, 404, 'Not found', 'انتهت صلاحية القراءة — اقرأ الفاتورة من جديد');
  if (job.status === 'running') return res.status(202).json({ jobId: req.params.jobId, messageAr: 'جارٍ قراءة الفاتورة…' });
  readJobs.delete(req.params.jobId);
  res.status(job.code).json(job.body);
};

// DELETE /mine/:id/invoices/:iid
exports.myDeleteInvoice = async (req, res) => {
  try {
    const r = await mine(req);
    if (!r) return bad(res, 404, 'Not found', 'المشروع غير موجود أو لم يُسند إليك');
    if (!activeOnly(res, r)) return;
    const iv = await ProjectInvoice.findOne({ where: { invoiceId: req.params.iid, requestId: r.requestId } });
    if (!iv) return bad(res, 404, 'Not found', 'الفاتورة غير موجودة');
    await sequelize.transaction(async (transaction) => {
      const ids = (iv.files || []).map(f => f.fileId);
      if (ids.length) await ProjectFollowUpFile.destroy({ where: { fileId: ids, requestId: r.requestId }, transaction });
      await iv.destroy({ transaction });
    });
    res.json({ ...(await financePayload(r)), messageAr: 'حُذفت الفاتورة' });
  } catch (err) { fail(res, 'myDeleteInvoice')(err); }
};

// ═════════════════════ Manager: the decision ═════════════════════

// POST /admin/:id/finance/:fid/decide { decision: approve | return | reject, note }
exports.adminDecide = async (req, res) => {
  try {
    const r = await managed(req);
    if (!r) return bad(res, 404, 'Not found', 'المشروع غير موجود');
    const fr = await ProjectFinanceRequest.findOne({ where: { financeId: req.params.fid, requestId: r.requestId } });
    if (!fr) return bad(res, 404, 'Not found', 'الطلب المالي غير موجود');
    if (fr.status !== 'submitted') return bad(res, 409, 'Not waiting', 'هذا الطلب ليس بانتظار قرارك');
    const decision = req.body?.decision;
    if (!['approve', 'return', 'reject'].includes(decision)) return bad(res, 400, 'Invalid decision', 'قرار غير صحيح');
    const note = str(req.body?.note, 3000);
    if (decision !== 'approve' && !note) return bad(res, 400, 'Write the reason', decision === 'return' ? 'اكتب ما المطلوب تعديله' : 'اكتب سبب الرفض');
    const status = decision === 'approve' ? 'approved' : decision === 'return' ? 'returned' : 'rejected';
    await fr.update({ status, decidedAt: new Date(), decidedBy: mgrName(req), decisionNote: note || null, seenByManagerAt: new Date(),
      history: pushHistory(fr, { by: mgrName(req), action: status, note: note || null }) });
    const no = pfrNo(fr.financeNumber);
    const title = r.projectTitle || who(r);
    const msg = {
      approved: [`اعتُمد الطلب المالي ${no} — ${title}`, `<p>مرحباً {name}،</p><p>اعتمد <b>${esc(mgrName(req))}</b> الطلب المالي <b>${no}</b> ${SRC.L(r).forThe} «${esc(title)}» بمبلغ <b>${sar(fr.total)}</b>. يمكنك الآن طلب القطع، ثم أضف فواتيرها في «المالية والفواتير» بالمشروع.</p>${commentBox('ملاحظة المدير:', note)}`],
      returned: [`مطلوب تعديل الطلب المالي ${no} — ${title}`, `<p>مرحباً {name}،</p><p>أعاد <b>${esc(mgrName(req))}</b> الطلب المالي <b>${no}</b> ${SRC.L(r).forThe} «${esc(title)}» لتعديله:</p>${commentBox('المطلوب:', note)}<p>عدّله من «المالية والفواتير» في المشروع ثم أعد إرساله.</p>`],
      rejected: [`رُفض الطلب المالي ${no} — ${title}`, `<p>مرحباً {name}،</p><p>رفض <b>${esc(mgrName(req))}</b> الطلب المالي <b>${no}</b> ${SRC.L(r).forThe} «${esc(title)}».</p>${commentBox('السبب:', note)}`]
    }[status];
    mailEmployee(r, msg[0], msg[1]).catch(() => {});
    res.json({ ...(await financePayload(r)), canEdit: false, messageAr: { approved: `اعتُمد ${no} — يمكن للمسؤول طلب القطع`, returned: `أُعيد ${no} للمسؤول للتعديل`, rejected: `رُفض ${no}` }[status] });
  } catch (err) { fail(res, 'adminDecide')(err); }
};

// POST /admin/:id/files — the manager uploads (the signed copy). Raw body.
exports.adminUpload = async (req, res) => {
  try {
    const r = await managed(req);
    if (!r) return bad(res, 404, 'Not found', 'المشروع غير موجود');
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || !buf.length) return bad(res, 400, 'Empty file', 'الملف فارغ');
    if (buf.length > 25 * 1048576) return bad(res, 413, 'File too large', 'الملف أكبر من 25 MB');
    let name = 'file';
    try { name = decodeURIComponent(String(req.get('X-File-Name') || 'file')); } catch { /* keep default */ }
    const f = await ProjectFollowUpFile.create({ requestId: r.requestId, name: name.slice(0, 250), mime: String(req.get('X-File-Type') || 'application/octet-stream').slice(0, 120), size: buf.length, content: buf });
    res.status(201).json({ fileId: f.fileId, name: f.name, size: f.size, mime: f.mime });
  } catch (err) { fail(res, 'adminUpload')(err); }
};

// ═════════════════════ Documents ═════════════════════

const send = async (req, res, html, fileName) => {
  if (req.query.format === 'pdf') {
    const pdf = await generatePdfFromHtml(html, { landscape: false, format: 'A4', timeout: 120000 });
    res.set('Content-Type', 'application/pdf');
    res.set('Content-Disposition', `attachment; filename="document.pdf"; filename*=UTF-8''${encodeURIComponent(fileName)}`);
    return res.send(pdf);
  }
  res.set('Content-Type', 'text/html; charset=utf-8');
  res.set('Cache-Control', 'no-store');
  return res.send(html);
};
const dataUri = (f) => `data:${f.mime || 'image/jpeg'};base64,${Buffer.from(f.content).toString('base64')}`;
const isImage = (f) => /^image\/(png|jpe?g|gif|webp)/i.test(String(f.mime || ''));

// GET …/:id/finance/:fid/document — the printable «نموذج طلب مالي» (signature lines).
const financeDocument = (side) => async (req, res) => {
  try {
    const r = side === 'mine' ? await mine(req) : await managed(req);
    if (!r) return bad(res, 404, 'Not found', 'المشروع غير موجود');
    const fr = await ProjectFinanceRequest.findOne({ where: { financeId: req.params.fid, requestId: r.requestId } });
    if (!fr) return bad(res, 404, 'Not found', 'الطلب المالي غير موجود');
    const { requests, invoices } = await loadFinance(r);
    const html = DOC.renderFinanceRequest({ ...r.toJSON(), number: SRC.noOf(r) }, financeJson(fr), { approvedBefore: r2(requests.filter(x => x.status === 'approved' && x.financeId !== fr.financeId).reduce((a, x) => a + Number(x.total), 0)), spent: r2(invoices.reduce((a, iv) => a + Number(iv.amount), 0)) });
    await send(req, res, html, `${pfrNo(fr.financeNumber)}.pdf`);
  } catch (err) { fail(res, 'financeDocument')(err); }
};
exports.myFinanceDocument = financeDocument('mine');
exports.adminFinanceDocument = financeDocument('admin');

// GET …/:id/report — the project's full file.
const report = (side) => async (req, res) => {
  try {
    const r = side === 'mine' ? await mine(req) : await managed(req);
    if (!r) return bad(res, 404, 'Not found', 'المشروع غير موجود');
    const [entries, files, fin, handover] = await Promise.all([
      ProjectFollowUpEntry.findAll({ where: { requestId: r.requestId }, order: [['stepDate', 'ASC'], ['createdAt', 'ASC']] }),
      ProjectFollowUpFile.findAll({ where: { requestId: r.requestId } }),
      loadFinance(r),
      ProjectHandover.findOne({ where: { requestId: r.requestId }, attributes: ['status', 'signedAt', 'receiverType', 'receiverName', 'managerSignedAt'] })
    ]);
    // A product's final file ends with its handover form (signed by the
    // beneficiary, the section head and the manager).
    const extraPages = SRC.isProduct(r) ? (await require('./projectHandoverController').pagesFor(r)).pages : [];
    const byId = new Map(files.map(f => [f.fileId, f]));
    const pic = (ids, limit = 8) => ids.map(id => byId.get(id)).filter(f => f && isImage(f)).slice(0, limit).map(f => ({ src: dataUri(f), name: f.name }));
    const other = (ids) => ids.map(id => byId.get(id)).filter(f => f && !isImage(f)).map(f => ({ name: f.name, size: f.size }));
    const html = DOC.renderProjectReport({ ...r.toJSON(), handoverSignedAt: handover?.status === 'signed' ? handover.signedAt : null, handoverManagerAt: handover?.managerSignedAt || null }, {
      entries: entries.map(e => ({ ...e.toJSON(), photos: pic((e.files || []).map(f => f.fileId)), docs: other((e.files || []).map(f => f.fileId)) })),
      requests: fin.requests.map(financeJson),
      invoices: fin.invoices.map(iv => ({ ...invoiceJson(iv), photos: pic((iv.files || []).map(f => f.fileId), 2), docs: other((iv.files || []).map(f => f.fileId)) })),
      summary: fin.summary,
      number: SRC.noOf(r),
      extraPages
    });
    await send(req, res, html, `${SRC.L(r).file} ${SRC.noOf(r)}.pdf`);
  } catch (err) { fail(res, 'report')(err); }
};
exports.myReport = report('mine');
exports.adminReport = report('admin');

exports.summaryOf = summaryOf;
exports.totals = totals;
