// إسناد طلبات المتجر والطباعة ثلاثية الأبعاد (models/ServiceAssignment.js).
//
// A beneficiary's store order or 3D printing request reaches the manager
// first («الاعتمادات والطلبات ← المتجر والطباعة»). He assigns it to an
// employee — by default 3D printing → سعد السلمان and store → يوسف علي
// (changeable per request and as the defaults). The employee accepts it, or
// rejects it with a reason that goes back to the manager; once accepted he
// executes it and presses «الانتهاء» with proof of completion (photos /
// files) — the request becomes ready and the manager is notified.
// Requests submitted before this flow started (Settings service_assign_since)
// stay with the old handling in the admin page.
const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const { ServiceAssignment, ServiceAssignmentFile, Print3DRequest, StoreOrder, Employee, Settings, Notification } = require('../models');
const { sendMail, commentBox, esc } = require('./reviewFlow');
const { canMail } = require('../utils/onlineMeetingEmail');
const SL = require('../utils/serviceLog');

const KINDS = ['print3d', 'store'];
const KIND_AR = { print3d: 'طلب طباعة ثلاثية الأبعاد', store: 'طلب متجر' };
const SINCE_KEY = 'service_assign_since';
const DEFAULTS_KEY = 'service_assignees';
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_PROOFS = 10;
const TAG = 'إسناد طلبات المتجر والطباعة';
const INITIAL = { print3d: 'submitted', store: 'pending' };
const CLOSED = { print3d: ['completed', 'cancelled', 'rejected'], store: ['completed', 'cancelled'] };
const P3D_STATUS_AR = { submitted: 'جديد', quoted: 'أُرسل عرض السعر', accepted: 'وافق العميل على العرض', rejected: 'رفض العميل العرض', printing: 'قيد الطباعة', ready: 'جاهز للاستلام', completed: 'مكتمل', cancelled: 'ملغى' };
const STORE_STATUS_AR = { pending: 'جديد', confirmed: 'مؤكد', ready: 'جاهز للاستلام', completed: 'مكتمل', cancelled: 'ملغى' };
const ASSIGN_AR = { awaiting: 'بانتظار قبول الموظف', accepted: 'قيد التنفيذ', rejected: 'رفضه الموظف', done: 'نُفّذ' };

const bad = (res, status, message, messageAr, extra = {}) => res.status(status).json({ message, messageAr, ...extra });
const fail = (res, fn) => (err) => { console.error(`service-assign ${fn}:`, err); res.status(500).json({ message: 'Server error', messageAr: 'حدث خطأ في الخادم' }); };
const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const mgrName = (req) => req.admin?.fullName || req.admin?.username || 'المدير';
const notify = (o) => Notification.create({ audience: 'manager', ...o, title: String(o.title).slice(0, 300) }).catch(() => {});
const p3dNo = (n) => (n == null ? '—' : `P3D-${String(n).padStart(4, '0')}`);
const storeNo = (n) => (n == null ? '—' : `INV-${String(n).padStart(4, '0')}`);
const pushHistory = (a, h) => [...(Array.isArray(a?.history) ? a.history : []), { at: new Date().toISOString(), ...h }].slice(-40);

// ── When the flow started: requests before it keep the old handling ──
let sinceCache = null;
const since = async () => {
  if (sinceCache) return sinceCache;
  const row = await Settings.findByPk(SINCE_KEY);
  sinceCache = row?.value?.at ? new Date(row.value.at) : null;
  return sinceCache;
};
exports.ensureSince = async () => {
  const row = await Settings.findByPk(SINCE_KEY);
  if (!row?.value?.at) {
    await Settings.upsert({ key: SINCE_KEY, value: { at: new Date().toISOString() } });
    console.log('🧾 Store / 3D printing requests: assignment by the manager starts now');
  }
  sinceCache = null;
};

// ── Default assignees ──
const byName = (parts) => Employee.findOne({ where: { isActive: true, [Op.and]: parts.map(p => ({ name: { [Op.iLike]: `%${p}%` } })) }, attributes: ['employeeId', 'name', 'email', 'section'] });
const FALLBACK = { print3d: ['سعد', 'السلمان'], store: ['يوسف علي'] };
const defaults = async () => {
  const row = await Settings.findByPk(DEFAULTS_KEY);
  const out = {};
  for (const k of KINDS) {
    const id = row?.value?.[k];
    let e = id ? await Employee.findByPk(id, { attributes: ['employeeId', 'name', 'email', 'section', 'isActive'] }) : null;
    if (!e || !e.isActive) e = await byName(FALLBACK[k]);
    out[k] = e ? { employeeId: e.employeeId, name: e.name } : null;
  }
  return out;
};
exports.defaults = defaults;

// ── The requests, summarized (nothing heavy: no file bytes) ──
const P3D_ATTRS = ['requestId', 'requestNumber', 'customerName', 'customerPhone', 'customerEmail', 'deliveryAddress', 'material', 'colorMode', 'singleColor', 'multiColorParts', 'notes', 'status', 'estimatedCost', 'fileName', 'fileSize', 'createdAt',
  'estimatedWeight', 'materialRate', 'setupFee', 'multiColorFee', 'subtotal', 'couponCode', 'discountPercent', 'discountAmount', 'printHours', 'readyBy',
  'quotedAt', 'acceptedAt', 'rejectedAt', 'customerDecisionMessage', 'paidAt', 'completedAt', 'cancelledAt', 'adminNotes'];
const STORE_ATTRS = ['orderId', 'orderNumber', 'customerName', 'customerPhone', 'customerEmail', 'deliveryAddress', 'notes', 'items', 'total', 'status', 'paymentMethod', 'paymentStatus', 'createdAt',
  'subtotal', 'couponCode', 'discountAmount', 'paidAt', 'completedAt', 'cancelledAt', 'adminNotes'];
const num = (v) => (v == null ? null : Number(v));
const summary = (kind, r) => (kind === 'print3d'
  ? {
    kind, refId: r.requestId, no: p3dNo(r.requestNumber), customerName: r.customerName, customerPhone: r.customerPhone, customerEmail: r.customerEmail,
    deliveryAddress: r.deliveryAddress, notes: r.notes, status: r.status, statusAr: P3D_STATUS_AR[r.status] || r.status, createdAt: r.createdAt,
    material: r.material, colorMode: r.colorMode, singleColor: r.singleColor, multiColorParts: r.multiColorParts || [], fileName: r.fileName, fileSize: r.fileSize,
    amount: r.estimatedCost != null ? Number(r.estimatedCost) : null,
    coupon: r.couponCode || null, discountPercent: r.discountPercent || null,
    quote: r.quotedAt || r.estimatedWeight != null ? {
      weight: num(r.estimatedWeight), materialRate: num(r.materialRate), setupFee: num(r.setupFee), multiColorFee: num(r.multiColorFee),
      subtotal: num(r.subtotal), coupon: r.couponCode || null, discountPercent: r.discountPercent || null, discountAmount: num(r.discountAmount),
      total: num(r.estimatedCost), printHours: num(r.printHours), readyBy: r.readyBy || null, quotedAt: r.quotedAt || null
    } : null,
    decision: r.acceptedAt ? { accepted: true, at: r.acceptedAt, message: r.customerDecisionMessage || null } : r.rejectedAt ? { accepted: false, at: r.rejectedAt, message: r.customerDecisionMessage || null } : null,
    paidAt: r.paidAt || null, completedAt: r.completedAt || null, cancelledAt: r.cancelledAt || null
  }
  : {
    kind, refId: r.orderId, no: storeNo(r.orderNumber), customerName: r.customerName, customerPhone: r.customerPhone, customerEmail: r.customerEmail,
    deliveryAddress: r.deliveryAddress, notes: r.notes, status: r.status, statusAr: STORE_STATUS_AR[r.status] || r.status, createdAt: r.createdAt,
    items: (Array.isArray(r.items) ? r.items : []).map(i => ({ name: i.nameAr || i.name || i.title || '—', quantity: i.quantity || i.qty || 1, price: i.price != null ? Number(i.price) : null })),
    paymentMethod: r.paymentMethod, paymentStatus: r.paymentStatus, amount: r.total != null ? Number(r.total) : null,
    subtotal: num(r.subtotal), coupon: r.couponCode || null, discountAmount: num(r.discountAmount),
    paidAt: r.paidAt || null, completedAt: r.completedAt || null, cancelledAt: r.cancelledAt || null
  });
const assignmentJson = (a) => (a ? {
  assignmentId: a.assignmentId, employeeId: a.employeeId, employeeName: a.employeeName, assignedAt: a.assignedAt, assignedBy: a.assignedBy,
  managerNote: a.managerNote, status: a.status, statusAr: ASSIGN_AR[a.status], reason: a.reason, respondedAt: a.respondedAt,
  doneAt: a.doneAt, doneNote: a.doneNote, proofs: a.proofs || [], history: a.history || [], seenByManagerAt: a.seenByManagerAt,
  deliveredAt: a.deliveredAt || null, deliveryNote: a.deliveryNote || null, deliveryProofs: a.deliveryProofs || []
} : null);
const model = (kind) => (kind === 'print3d' ? Print3DRequest : StoreOrder);
const pk = (kind) => (kind === 'print3d' ? 'requestId' : 'orderId');
const attrs = (kind) => (kind === 'print3d' ? P3D_ATTRS : STORE_ATTRS);

// Every request since the flow started, with its assignment.
const allRows = async () => {
  const from = await since();
  if (!from) return [];
  const [p3d, orders, assigns] = await Promise.all([
    Print3DRequest.findAll({ where: { createdAt: { [Op.gte]: from } }, attributes: P3D_ATTRS, order: [['createdAt', 'DESC']] }),
    StoreOrder.findAll({ where: { createdAt: { [Op.gte]: from } }, attributes: STORE_ATTRS, order: [['createdAt', 'DESC']] }),
    ServiceAssignment.findAll()
  ]);
  const byRef = new Map(assigns.map(a => [`${a.kind}:${a.refId}`, a]));
  const rows = [
    ...p3d.map(r => ({ ...summary('print3d', r), assignment: assignmentJson(byRef.get(`print3d:${r.requestId}`)) })),
    ...orders.map(r => ({ ...summary('store', r), assignment: assignmentJson(byRef.get(`store:${r.orderId}`)) }))
  ];
  return rows.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
};
// waiting: no one assigned yet (and still open), or the employee rejected it.
const stateOf = (r) => {
  const a = r.assignment;
  if (!a) return CLOSED[r.kind].includes(r.status) ? 'closed' : 'unassigned';
  return a.status; // awaiting | accepted | rejected | done
};
const isWaiting = (r) => ['unassigned', 'rejected'].includes(stateOf(r));
// Where the request stands end to end (the board's steps and filters):
//   unassigned | awaiting (the employee's answer) | emp_rejected |
//   print3d: quote (to price) → customer (quote sent) → to_print → printing → ready → delivered
//            (customer_rejected / cancelled close it)
//   store:   confirm → preparing → ready → delivered (cancelled)
const P3D_STAGE = { submitted: 'quote', quoted: 'customer', accepted: 'to_print', rejected: 'customer_rejected', printing: 'printing', ready: 'ready', completed: 'delivered', cancelled: 'cancelled' };
const STORE_STAGE = { pending: 'confirm', confirmed: 'preparing', ready: 'ready', completed: 'delivered', cancelled: 'cancelled' };
const stageOf = (r) => {
  const a = r.assignment;
  if (r.status === 'cancelled') return 'cancelled';
  if (r.status === 'completed') return 'delivered';
  if (!a) return CLOSED[r.kind].includes(r.status) ? (r.kind === 'print3d' && r.status === 'rejected' ? 'customer_rejected' : 'cancelled') : 'unassigned';
  if (a.status === 'rejected') return 'emp_rejected';
  if (a.status === 'awaiting') return 'awaiting';
  return (r.kind === 'print3d' ? P3D_STAGE : STORE_STAGE)[r.status] || 'awaiting';
};
const withStage = (r) => ({ ...r, state: stateOf(r), stage: stageOf(r) });

// ═════════════════════ Hooks (public submit) ═════════════════════

// A new request: the manager's feed (he assigns it). Fire-and-forget.
exports.onSubmitted = (kind, r) => {
  const s = summary(kind, r);
  notify({
    type: `svc_new_${kind}`, tone: 'info', actorName: s.customerName,
    title: `${KIND_AR[kind]} جديد ${s.no} — ${s.customerName}`,
    body: 'أسنده لموظف من «الاعتمادات والطلبات ← المتجر والطباعة».'
  });
};

// ═════════════════════ Manager ═════════════════════

// GET /admin?scope=waiting|active|done|all
exports.adminList = async (req, res) => {
  try {
    const scope = String(req.query.scope || 'all');
    let rows = await allRows();
    if (scope === 'waiting') rows = rows.filter(isWaiting);
    else if (scope === 'active') rows = rows.filter(r => ['awaiting', 'accepted'].includes(stateOf(r)));
    else if (scope === 'done') rows = rows.filter(r => stateOf(r) === 'done');
    res.set('Cache-Control', 'no-store');
    res.json({ rows: rows.map(withStage), defaults: await defaults(), since: await since() });
  } catch (err) { fail(res, 'adminList')(err); }
};

// GET /admin/counts — the hub badge.
exports.adminCounts = async (req, res) => {
  try {
    const rows = await allRows();
    res.set('Cache-Control', 'no-store');
    // open: everything not finally closed (delivered / cancelled / declined by the beneficiary).
    const open = rows.filter(r => !['delivered', 'cancelled', 'customer_rejected'].includes(stageOf(r))).length;
    res.json({ waiting: rows.filter(isWaiting).length, active: rows.filter(r => ['awaiting', 'accepted'].includes(stateOf(r))).length, open });
  } catch (err) { fail(res, 'adminCounts')(err); }
};

// GET /admin/employees — who can be assigned + the defaults.
exports.adminEmployees = async (req, res) => {
  try {
    const list = await Employee.findAll({ where: { isActive: true }, attributes: ['employeeId', 'name', 'section'], order: [['name', 'ASC']] });
    res.json({ employees: list, defaults: await defaults() });
  } catch (err) { fail(res, 'adminEmployees')(err); }
};

// PUT /admin/defaults { print3d, store } — the default assignee of each kind (manager only).
exports.adminSetDefaults = async (req, res) => {
  try {
    if (req.admin?.role !== 'manager') return bad(res, 403, 'Manager only', 'تحديد الموظف الافتراضي للمدير فقط');
    const row = await Settings.findByPk(DEFAULTS_KEY);
    const value = { ...(row?.value || {}) };
    for (const k of KINDS) {
      if (req.body?.[k] === undefined) continue;
      if (!req.body[k]) { delete value[k]; continue; }
      const e = await Employee.findByPk(req.body[k]);
      if (!e || !e.isActive) return bad(res, 400, 'Choose an active employee', 'اختر موظفًا نشطًا');
      value[k] = e.employeeId;
    }
    await Settings.upsert({ key: DEFAULTS_KEY, value });
    res.json({ defaults: await defaults(), messageAr: 'حُفظ الموظف الافتراضي' });
  } catch (err) { fail(res, 'adminSetDefaults')(err); }
};

const loadRef = async (kind, id) => {
  if (!KINDS.includes(kind)) return null;
  return model(kind).findByPk(id, { attributes: attrs(kind) });
};

// GET /admin/:kind/:id — the request + its assignment (opening it marks a
// rejection / completion seen).
exports.adminGet = async (req, res) => {
  try {
    const r = await loadRef(req.params.kind, req.params.id);
    if (!r) return bad(res, 404, 'Not found', 'الطلب غير موجود');
    const a = await ServiceAssignment.findOne({ where: { kind: req.params.kind, refId: req.params.id } });
    if (a && !a.seenByManagerAt && ['rejected', 'done'].includes(a.status)) await a.update({ seenByManagerAt: new Date() });
    const row = { ...summary(req.params.kind, r), assignment: assignmentJson(a) };
    res.set('Cache-Control', 'no-store');
    res.json({ ...withStage(row), timeline: await SL.timeline(req.params.kind, r, a) });
  } catch (err) { fail(res, 'adminGet')(err); }
};

// POST /admin/:kind/:id/assign { employeeId, note } — (re)assign; the
// employee gets an email and the request in «طلبات المتجر والطباعة».
exports.adminAssign = async (req, res) => {
  try {
    const { kind, id } = req.params;
    const r = await loadRef(kind, id);
    if (!r) return bad(res, 404, 'Not found', 'الطلب غير موجود');
    if (CLOSED[kind].includes(r.status)) return bad(res, 409, 'Closed', 'هذا الطلب مكتمل أو ملغى');
    const emp = req.body?.employeeId ? await Employee.findByPk(req.body.employeeId) : null;
    if (!emp || !emp.isActive) return bad(res, 400, 'Choose an active employee', 'اختر موظفًا نشطًا لتنفيذ الطلب');
    const note = str(req.body?.note, 3000) || null;
    let a = await ServiceAssignment.findOne({ where: { kind, refId: id } });
    if (a && a.status === 'done') return bad(res, 409, 'Done', 'نُفّذ هذا الطلب');
    const patch = {
      employeeId: emp.employeeId, employeeName: emp.name, assignedAt: new Date(), assignedBy: mgrName(req), managerNote: note,
      status: 'awaiting', reason: null, respondedAt: null, seenByManagerAt: null
    };
    if (a) await a.update({ ...patch, history: pushHistory(a, { by: mgrName(req), action: 'assigned', note: `${emp.name}${note ? ` — ${note}` : ''}` }) });
    else a = await ServiceAssignment.create({ kind, refId: id, ...patch, history: pushHistory(null, { by: mgrName(req), action: 'assigned', note: `${emp.name}${note ? ` — ${note}` : ''}` }) });
    const s = summary(kind, r);
    if (canMail(emp.email)) {
      sendMail(TAG, emp.email, `${KIND_AR[kind]} أُسند إليك — ${s.no}`,
        `<p>مرحباً ${esc(emp.name)}،</p><p>أسند إليك <b>${esc(mgrName(req))}</b> ${KIND_AR[kind]} <b>${esc(s.no)}</b> للعميل ${esc(s.customerName)}.</p>
         ${commentBox('ملاحظة المدير:', note)}
         <p>افتح «طلبات المتجر والطباعة» في لوحة الموظف: اقبل الطلب ثم نفّذه واضغط «الانتهاء» مع إثبات التنفيذ — أو ارفضه مع ذكر السبب ليصل للمدير.</p>`);
    }
    console.log(`service ${kind} ${s.no} assigned to ${emp.employeeId} by admin ${req.admin.adminId}`);
    const row = { ...s, assignment: assignmentJson(a) };
    res.json({ ...withStage(row), messageAr: `أُسند الطلب إلى ${emp.name}` });
  } catch (err) { fail(res, 'adminAssign')(err); }
};

const sendFile = (res, f) => {
  res.set('Content-Type', f.mime || 'application/octet-stream');
  res.set('Content-Disposition', `attachment; filename="file"; filename*=UTF-8''${encodeURIComponent(f.name)}`);
  res.send(Buffer.from(f.content));
};
exports.adminFile = async (req, res) => {
  try {
    const f = await ServiceAssignmentFile.findByPk(req.params.fileId);
    if (!f) return bad(res, 404, 'File not found', 'الملف غير موجود');
    sendFile(res, f);
  } catch (err) { fail(res, 'adminFile')(err); }
};

// ═════════════════════ Employee ═════════════════════

const mineOne = (req) => ServiceAssignment.findOne({ where: { assignmentId: req.params.id, employeeId: req.employee.employeeId } });
const withRef = async (a) => {
  const r = await model(a.kind).findByPk(a.refId, { attributes: attrs(a.kind) });
  if (!r) return null;
  const row = { ...summary(a.kind, r), assignment: assignmentJson(a) };
  return { ...row, state: a.status, stage: stageOf(row) };
};

// GET /mine — the requests assigned to me (a rejected one leaves my list
// once the manager reassigns it).
exports.myList = async (req, res) => {
  try {
    const list = await ServiceAssignment.findAll({ where: { employeeId: req.employee.employeeId }, order: [['updatedAt', 'DESC']] });
    const rows = (await Promise.all(list.map(withRef))).filter(Boolean);
    res.set('Cache-Control', 'no-store');
    res.json(rows);
  } catch (err) { fail(res, 'myList')(err); }
};

// GET /mine/count — the tab badge: to answer + to finish.
exports.myCount = async (req, res) => {
  try {
    const [awaiting, accepted, total, done] = await Promise.all([
      ServiceAssignment.count({ where: { employeeId: req.employee.employeeId, status: 'awaiting' } }),
      ServiceAssignment.count({ where: { employeeId: req.employee.employeeId, status: 'accepted' } }),
      ServiceAssignment.count({ where: { employeeId: req.employee.employeeId } }),
      ServiceAssignment.findAll({ where: { employeeId: req.employee.employeeId, status: 'done', deliveredAt: null }, attributes: ['kind', 'refId'] })
    ]);
    // Ready and waiting for the beneficiary to collect it (to hand over with proof).
    let toDeliver = 0;
    for (const a of done) {
      // eslint-disable-next-line no-await-in-loop
      const r = await model(a.kind).findByPk(a.refId, { attributes: ['status'] });
      if (r?.status === 'ready') toDeliver++;
    }
    res.set('Cache-Control', 'no-store');
    res.json({ awaiting, accepted, total, toDeliver, todo: awaiting + accepted + toDeliver });
  } catch (err) { fail(res, 'myCount')(err); }
};

// GET /mine/:id — one request with the 3D model file names.
exports.myGet = async (req, res) => {
  try {
    const a = await mineOne(req);
    if (!a) return bad(res, 404, 'Not found', 'الطلب غير موجود أو لم يُسند إليك');
    const row = await withRef(a);
    if (!row) return bad(res, 404, 'Not found', 'الطلب غير موجود');
    if (a.kind === 'print3d') {
      const full = await Print3DRequest.findByPk(a.refId, { attributes: ['files', 'fileName', 'fileSize'] });
      const files = Array.isArray(full.files) && full.files.length ? full.files : (full.fileName ? [{ fileName: full.fileName, fileSize: full.fileSize }] : []);
      row.modelFiles = files.map((f, index) => ({ index, fileName: f.fileName, fileSize: f.fileSize }));
    }
    const ref = await model(a.kind).findByPk(a.refId, { attributes: attrs(a.kind) });
    row.timeline = await SL.timeline(a.kind, ref, a);
    res.set('Cache-Control', 'no-store');
    res.json(row);
  } catch (err) { fail(res, 'myGet')(err); }
};

// GET /mine/:id/model/:index — the customer's 3D model (to print it).
exports.myModel = async (req, res) => {
  try {
    const a = await mineOne(req);
    if (!a || a.kind !== 'print3d' || a.status === 'rejected') return bad(res, 404, 'Not found', 'الملف غير متاح');
    const r = await Print3DRequest.findByPk(a.refId, { attributes: ['files', 'fileName', 'fileType', 'fileSize', 'fileData'] });
    const files = Array.isArray(r?.files) && r.files.length ? r.files : (r?.fileName && r?.fileData ? [{ fileName: r.fileName, fileData: r.fileData }] : []);
    const f = files[Number(req.params.index) || 0];
    if (!f) return bad(res, 404, 'File not found', 'الملف غير موجود');
    const raw = String(f.fileData || '');
    const buf = Buffer.from(raw.includes(',') ? raw.split(',').pop() : raw, 'base64');
    res.set('Content-Type', 'application/octet-stream');
    res.set('Content-Disposition', `attachment; filename="file"; filename*=UTF-8''${encodeURIComponent(f.fileName || 'model')}`);
    res.send(buf);
  } catch (err) { fail(res, 'myModel')(err); }
};

// POST /mine/:id/respond { accept, reason } — accept, or reject with a reason (to the manager).
exports.myRespond = async (req, res) => {
  try {
    const a = await mineOne(req);
    if (!a) return bad(res, 404, 'Not found', 'الطلب غير موجود أو لم يُسند إليك');
    if (a.status !== 'awaiting') return bad(res, 409, 'Already answered', a.status === 'rejected' ? 'رفضتَ هذا الطلب — بانتظار المدير' : 'قبلتَ هذا الطلب مسبقًا');
    const accept = req.body?.accept === true;
    const reason = str(req.body?.reason, 3000);
    if (!accept && reason.length < 5) return bad(res, 400, 'Write the reason', 'اكتب سبب الرفض ليصل للمدير');
    await a.update({
      status: accept ? 'accepted' : 'rejected', reason: accept ? null : reason, respondedAt: new Date(), seenByManagerAt: null,
      history: pushHistory(a, { by: req.employee.name, action: accept ? 'accepted' : 'rejected', note: accept ? null : reason })
    });
    const row = await withRef(a);
    if (!accept) {
      notify({ type: 'svc_rejected', tone: 'warn', actorName: req.employee.name, employeeId: req.employee.employeeId,
        title: `${req.employee.name} رفض ${KIND_AR[a.kind]} ${row?.no || ''} — أعد إسناده`, body: `السبب: ${reason.slice(0, 400)}` });
    }
    res.json({ ...row, messageAr: accept ? 'قبلتَ الطلب — نفّذه ثم اضغط «الانتهاء» مع إثبات التنفيذ' : 'رُفض الطلب ووصل السبب للمدير' });
  } catch (err) { fail(res, 'myRespond')(err); }
};

// POST /mine/:id/files — raw body; name in X-File-Name (URI-encoded), type in X-File-Type.
exports.myUpload = async (req, res) => {
  try {
    const a = await mineOne(req);
    if (!a) return bad(res, 404, 'Not found', 'الطلب غير موجود أو لم يُسند إليك');
    if (!['accepted', 'done'].includes(a.status) || a.deliveredAt) return bad(res, 409, 'Not in progress', a.deliveredAt ? 'سُلّم هذا الطلب' : 'يُرفع إثبات التنفيذ بعد قبول الطلب');
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || !buf.length) return bad(res, 400, 'Empty file', 'الملف فارغ');
    if (buf.length > MAX_FILE_BYTES) return bad(res, 413, 'File too large', `الملف أكبر من ${MAX_FILE_BYTES / 1048576} MB`);
    let name = 'file';
    try { name = decodeURIComponent(String(req.get('X-File-Name') || 'file')); } catch { /* keep default */ }
    const f = await ServiceAssignmentFile.create({
      assignmentId: a.assignmentId, name: name.slice(0, 250), mime: String(req.get('X-File-Type') || 'application/octet-stream').slice(0, 120),
      size: buf.length, content: buf, uploadedBy: req.employee.employeeId
    });
    res.status(201).json({ fileId: f.fileId, name: f.name, size: f.size, mime: f.mime });
  } catch (err) { fail(res, 'myUpload')(err); }
};

exports.myFile = async (req, res) => {
  try {
    const f = await ServiceAssignmentFile.findByPk(req.params.fileId);
    const a = f && await ServiceAssignment.findOne({ where: { assignmentId: f.assignmentId, employeeId: req.employee.employeeId }, attributes: ['assignmentId'] });
    if (!f || !a) return bad(res, 404, 'File not found', 'الملف غير موجود');
    sendFile(res, f);
  } catch (err) { fail(res, 'myFile')(err); }
};

// POST /mine/:id/done { note, fileIds, notifyCustomer } — «الانتهاء»: proof
// of completion (at least one file); the request becomes ready.
exports.myDone = async (req, res) => {
  try {
    const a = await mineOne(req);
    if (!a) return bad(res, 404, 'Not found', 'الطلب غير موجود أو لم يُسند إليك');
    if (a.status !== 'accepted') return bad(res, 409, 'Not in progress', a.status === 'done' ? 'أنهيتَ هذا الطلب مسبقًا' : 'اقبل الطلب أولًا');
    if (a.kind === 'print3d') {
      const cur = await Print3DRequest.findByPk(a.refId, { attributes: ['status'] });
      if (cur && ['submitted', 'quoted'].includes(cur.status)) return bad(res, 409, 'Quote not accepted', cur.status === 'submitted' ? 'أرسل عرض السعر للمستفيد أولًا — تبدأ الطباعة بعد موافقته' : 'بانتظار موافقة المستفيد على عرض السعر');
      if (cur && ['rejected', 'cancelled', 'completed'].includes(cur.status)) return bad(res, 409, 'Closed', 'هذا الطلب مغلق');
    }
    const ids = (Array.isArray(req.body?.fileIds) ? req.body.fileIds : []).filter(x => typeof x === 'string').slice(0, MAX_PROOFS);
    const files = ids.length ? await ServiceAssignmentFile.findAll({ where: { fileId: ids, assignmentId: a.assignmentId }, attributes: ['fileId', 'name', 'mime', 'size'] }) : [];
    if (!files.length) return bad(res, 400, 'Attach the proof', 'أرفق إثبات التنفيذ (صورة أو ملف واحد على الأقل)');
    const note = str(req.body?.note, 3000) || null;
    const proofs = files.map(f => ({ fileId: f.fileId, name: f.name, mime: f.mime, size: f.size }));
    let ready = false;
    await sequelize.transaction(async (transaction) => {
      await ServiceAssignmentFile.update({ attached: true }, { where: { fileId: proofs.map(p => p.fileId) }, transaction });
      await a.update({ status: 'done', doneAt: new Date(), doneNote: note, proofs: [...(a.proofs || []), ...proofs], seenByManagerAt: null,
        history: pushHistory(a, { by: req.employee.name, action: 'done', note }) }, { transaction });
    });
    const ref = await model(a.kind).findByPk(a.refId);
    try {
      ready = a.kind === 'print3d'
        ? await require('./print3DController').markReady(ref, req.body?.notifyCustomer === true, SL.actorOf(req))
        : await require('./storeOrderController').markReady(ref, req.body?.notifyCustomer === true, SL.actorOf(req));
    } catch (e) { console.error('service markReady:', e.message); }
    const row = await withRef(a);
    notify({ type: 'svc_done', tone: 'success', actorName: req.employee.name, employeeId: req.employee.employeeId,
      title: `${req.employee.name} أنهى ${KIND_AR[a.kind]} ${row?.no || ''}${ready ? ' — جاهز للاستلام' : ''}`,
      body: `${proofs.length} ${proofs.length === 1 ? 'ملف إثبات' : 'ملفات إثبات'}${note ? ` — ${note.slice(0, 300)}` : ''}` });
    res.json({ ...row, ready, messageAr: ready ? 'سُجّل الانتهاء وصار الطلب جاهزًا للاستلام' : 'سُجّل الانتهاء مع الإثبات' });
  } catch (err) { fail(res, 'myDone')(err); }
};

// ── The steps of the work itself, from the same card («طلبات المتجر والطباعة») ──
const refFull = (a) => model(a.kind).findByPk(a.refId);
const reply = async (res, a, messageAr) => {
  await a.reload();
  const row = await withRef(a);
  const ref = await model(a.kind).findByPk(a.refId, { attributes: attrs(a.kind) });
  res.json({ ...row, timeline: ref ? await SL.timeline(a.kind, ref, a) : [], messageAr });
};
const working = async (req, res) => {
  const a = await mineOne(req);
  if (!a) { bad(res, 404, 'Not found', 'الطلب غير موجود أو لم يُسند إليك'); return null; }
  if (!['accepted', 'done'].includes(a.status)) { bad(res, 409, 'Accept it first', a.status === 'awaiting' ? 'اقبل الطلب أولًا' : 'الطلب ليس قيد التنفيذ'); return null; }
  return a;
};

// GET /mine/:id/rates — the price list for the quote form (3D printing).
exports.myRates = async (req, res) => {
  try {
    const a = await mineOne(req);
    if (!a || a.kind !== 'print3d') return bad(res, 404, 'Not found', 'الطلب غير موجود أو لم يُسند إليك');
    res.json(await require('./print3DController').loadRates());
  } catch (err) { fail(res, 'myRates')(err); }
};

// POST /mine/:id/quote { estimatedWeight, materialRate?, setupFee?, multiColorFee?, printHours, readyBy, sendEmail }
exports.myQuote = async (req, res) => {
  try {
    const a = await working(req, res);
    if (!a) return;
    if (a.kind !== 'print3d') return bad(res, 400, 'Print requests only', 'عرض السعر لطلبات الطباعة');
    const r = await refFull(a);
    if (!r || !['submitted', 'quoted'].includes(r.status)) return bad(res, 409, 'Quote closed', 'لا يمكن تعديل عرض السعر بعد قرار المستفيد');
    const P = require('./print3DController');
    try {
      await P.applyQuote(r, req.body, SL.actorOf(req));
    } catch (e) {
      if (e instanceof P.QuoteError) return bad(res, 400, e.message, e.messageAr);
      throw e;
    }
    await reply(res, a, req.body?.sendEmail === false ? 'حُفظ عرض السعر' : 'أُرسل عرض السعر للمستفيد بالبريد');
  } catch (err) { fail(res, 'myQuote')(err); }
};

// POST /mine/:id/coupon { code } — a discount code on the assigned print
// request (before the beneficiary's decision); an empty code removes it.
exports.myCoupon = async (req, res) => {
  try {
    const a = await working(req, res);
    if (!a) return;
    if (a.kind !== 'print3d') return bad(res, 400, 'Print requests only', 'كود الخصم لطلبات الطباعة');
    const C = require('./print3DCouponController');
    let r;
    try {
      r = await C.applyTo({ requestId: a.refId }, req.body?.code, { allowed: ['submitted', 'quoted'] });
    } catch (e) {
      if (e instanceof C.CouponError) return bad(res, e.status || 400, e.message, e.messageAr);
      throw e;
    }
    SL.log('print3d', r.requestId, {
      action: 'coupon', actor: SL.actorOf(req),
      title: r.couponCode ? `طُبّق كود الخصم ${r.couponCode} (${r.discountPercent}%)` : 'أُزيل كود الخصم',
      data: { coupon: r.couponCode || null, percent: r.discountPercent || null, total: r.estimatedCost != null ? Number(r.estimatedCost) : null }
    });
    await reply(res, a, r.couponCode ? `طُبّق كود الخصم (${r.discountPercent}%)` : 'أُزيل كود الخصم');
  } catch (err) { fail(res, 'myCoupon')(err); }
};

// POST /mine/:id/status { status, note, notifyCustomer } — the steps between
// the quote and «جاهز»: 3D printing → «قيد الطباعة»; store → «مؤكد».
const EMP_STEPS = { print3d: { printing: ['accepted'] }, store: { confirmed: ['pending'] } };
exports.myStatus = async (req, res) => {
  try {
    const a = await working(req, res);
    if (!a) return;
    const status = String(req.body?.status || '');
    const from = EMP_STEPS[a.kind][status];
    if (!from) return bad(res, 400, 'Invalid step', 'خطوة غير صحيحة');
    const r = await refFull(a);
    if (!r || !from.includes(r.status)) return bad(res, 409, 'Not now', a.kind === 'print3d' ? 'تبدأ الطباعة بعد موافقة المستفيد على عرض السعر' : 'هذا الطلب مؤكد مسبقًا');
    const note = str(req.body?.note, 3000);
    const notifyCustomer = req.body?.notifyCustomer === true;
    if (a.kind === 'print3d') {
      await require('./print3DController').setStatus(r, { status, ...(note ? { adminNotes: note } : {}), notifyCustomer, includeNote: !!note }, SL.actorOf(req));
    } else {
      await require('./storeOrderController').setStatus(r, { status, ...(note ? { adminNotes: note } : {}), notifyCustomer }, SL.actorOf(req));
    }
    await reply(res, a, status === 'printing' ? 'بدأت الطباعة — سُجّلت في سجل العملية' : 'أُكّد الطلب');
  } catch (err) { fail(res, 'myStatus')(err); }
};

// POST /mine/:id/paid — payment received.
exports.myPaid = async (req, res) => {
  try {
    const a = await working(req, res);
    if (!a) return;
    const r = await refFull(a);
    if (!r || r.status === 'cancelled') return bad(res, 409, 'Closed', 'هذا الطلب ملغى');
    const first = a.kind === 'print3d'
      ? await require('./print3DController').markPaidFor(r, SL.actorOf(req))
      : await require('./storeOrderController').markPaidFor(r, SL.actorOf(req));
    await reply(res, a, first ? 'سُجّل الدفع' : 'الدفع مسجّل مسبقًا');
  } catch (err) { fail(res, 'myPaid')(err); }
};

// POST /mine/:id/delivered { note, fileIds, notifyCustomer } — «تم التسليم»:
// handed over to the beneficiary with proof (photo / receipt); the request
// is completed (and paid), the manager is notified.
exports.myDelivered = async (req, res) => {
  try {
    const a = await mineOne(req);
    if (!a) return bad(res, 404, 'Not found', 'الطلب غير موجود أو لم يُسند إليك');
    if (a.deliveredAt) return bad(res, 409, 'Delivered', 'سُجّل تسليم هذا الطلب مسبقًا');
    if (!['accepted', 'done'].includes(a.status)) return bad(res, 409, 'Not ready', a.status === 'awaiting' ? 'اقبل الطلب أولًا' : 'الطلب ليس قيد التنفيذ');
    const r = await refFull(a);
    if (!r || r.status !== 'ready') return bad(res, 409, 'Not ready', 'اضغط «جاهز للاستلام» أولًا مع إثبات التنفيذ');
    const ids = (Array.isArray(req.body?.fileIds) ? req.body.fileIds : []).filter(x => typeof x === 'string').slice(0, MAX_PROOFS);
    const files = ids.length ? await ServiceAssignmentFile.findAll({ where: { fileId: ids, assignmentId: a.assignmentId }, attributes: ['fileId', 'name', 'mime', 'size'] }) : [];
    if (!files.length) return bad(res, 400, 'Attach the proof', 'أرفق إثبات التسليم (صورة التسليم أو سند الاستلام)');
    const note = str(req.body?.note, 3000) || null;
    const proofs = files.map(f => ({ fileId: f.fileId, name: f.name, mime: f.mime, size: f.size }));
    await sequelize.transaction(async (transaction) => {
      await ServiceAssignmentFile.update({ attached: true }, { where: { fileId: proofs.map(p => p.fileId) }, transaction });
      await a.update({ deliveredAt: new Date(), deliveryNote: note, deliveryProofs: proofs, seenByManagerAt: null,
        ...(a.status === 'accepted' ? { status: 'done', doneAt: new Date() } : {}),
        history: pushHistory(a, { by: req.employee.name, action: 'delivered', note }) }, { transaction });
    });
    const actor = SL.actorOf(req);
    const notifyCustomer = req.body?.notifyCustomer === true;
    if (a.kind === 'print3d') {
      const P = require('./print3DController');
      await P.markPaidFor(r, actor);
      await P.setStatus(r, { status: 'completed', notifyCustomer }, actor);
    } else {
      await require('./storeOrderController').setStatus(r, { status: 'completed', notifyCustomer }, actor);
    }
    const row = await withRef(a);
    notify({ type: 'svc_delivered', tone: 'success', actorName: req.employee.name, employeeId: req.employee.employeeId,
      title: `${req.employee.name} سلّم ${KIND_AR[a.kind]} ${row?.no || ''} للمستفيد`,
      body: `${proofs.length} ${proofs.length === 1 ? 'ملف إثبات' : 'ملفات إثبات'} للتسليم${note ? ` — ${note.slice(0, 300)}` : ''}` });
    await reply(res, a, 'سُجّل التسليم — اكتمل الطلب');
  } catch (err) { fail(res, 'myDelivered')(err); }
};

// Uploads never attached (the employee did not press «الانتهاء») after a day.
exports.sweepOrphans = () => ServiceAssignmentFile.destroy({ where: { attached: false, createdAt: { [Op.lt]: new Date(Date.now() - 864e5) } } }).catch(() => {});
