// «سجل العملية» of a 3D printing request / store order (models/ServiceEvent.js).
//
//   log(kind, refId, { action, title, actor, note, data, email })  — fire-and-forget
//   actorOf(req)                         — who acted: employee / manager / admin
//   timeline(kind, ref, assignment)      — every step, oldest first: the stored
//     events, the assignment's history (assigned / accepted / done with its
//     proof / delivered with its proof), and — for requests older than the
//     log — the steps rebuilt from the request's own dates.
const models = () => require('../models');

const P3D_STATUS_AR = { submitted: 'جديد', quoted: 'أُرسل عرض السعر', accepted: 'وافق العميل على العرض', rejected: 'رفض العميل العرض', printing: 'قيد الطباعة', ready: 'جاهز للاستلام', completed: 'سُلّم — مكتمل', cancelled: 'ملغى' };
const STORE_STATUS_AR = { pending: 'جديد', confirmed: 'مؤكد — قيد التجهيز', ready: 'جاهز للاستلام', completed: 'سُلّم — مكتمل', cancelled: 'ملغى' };
const statusAr = (kind, s) => (kind === 'print3d' ? P3D_STATUS_AR : STORE_STATUS_AR)[s] || s;
const PAY_AR = { pending: 'بانتظار المراجعة', verified: 'مدفوع — تم التحقق', rejected: 'إثبات الدفع مرفوض' };

const actorOf = (req) => {
  if (req?.employee) return { type: 'employee', name: req.employee.name };
  if (req?.admin) return { type: req.admin.role === 'manager' ? 'manager' : 'admin', name: req.admin.fullName || req.admin.username || 'الإدارة' };
  return { type: 'system', name: null };
};

const log = (kind, refId, { action, title, actor, note, data, email } = {}) => {
  if (!kind || !refId || !action) return Promise.resolve(null);
  const { ServiceEvent } = models();
  return ServiceEvent.create({
    kind, refId, action,
    actorType: actor?.type || 'system',
    actorName: actor?.name ? String(actor.name).slice(0, 200) : null,
    title: String(title || action).slice(0, 300),
    note: note ? String(note).slice(0, 4000) : null,
    data: data || null,
    emailTo: email?.to ? String(email.to).slice(0, 200) : null,
    emailSubject: email?.subject ? String(email.subject).slice(0, 300) : null,
    emailOk: email ? !!email.ok : null
  }).catch((err) => { console.error('service log:', err.message); return null; });
};

// An e-mail to the beneficiary, recorded with its outcome.
const logEmail = (kind, refId, { to, subject, ok, reason, actor, title }) => log(kind, refId, {
  action: 'email', actor: actor || { type: 'system' },
  title: title || `📧 بريد إلى المستفيد: ${subject}`,
  note: ok ? null : `لم يُرسل${reason ? ` (${reason === 'no-api-key' ? 'خدمة البريد غير مفعّلة' : reason})` : ''}`,
  email: { to, subject, ok }
});

const ASSIGN_TITLE = {
  assigned: (h) => `أُسند الطلب${h.note ? ` إلى ${h.note}` : ''}`,
  accepted: () => 'قبل الموظف الطلب وبدأ العمل عليه',
  rejected: () => 'اعتذر الموظف عن الطلب',
  done: () => 'أنهى التنفيذ وأرفق الإثبات',
  delivered: () => 'سُلّم للمستفيد مع إثبات التسليم'
};

const timeline = async (kind, ref, assignment) => {
  const { ServiceEvent } = models();
  const refId = kind === 'print3d' ? ref.requestId : ref.orderId;
  const stored = await ServiceEvent.findAll({ where: { kind, refId }, order: [['createdAt', 'ASC']] });
  const out = stored.map(e => ({
    at: e.createdAt, action: e.action, actorType: e.actorType, actorName: e.actorName, title: e.title, note: e.note, data: e.data || null,
    email: e.emailTo || e.emailSubject ? { to: e.emailTo, subject: e.emailSubject, ok: e.emailOk } : null
  }));
  const has = (action, pred = () => true) => out.some(e => e.action === action && pred(e));
  const add = (at, e) => { if (at) out.push({ at: new Date(at), actorType: 'system', actorName: null, note: null, data: null, email: null, rebuilt: true, ...e }); };

  // Requests older than the log: the steps from their own dates.
  if (!has('submitted')) add(ref.createdAt, { action: 'submitted', actorType: 'customer', actorName: ref.customerName, title: kind === 'print3d' ? 'قدّم المستفيد طلب الطباعة' : 'قدّم المستفيد طلب المتجر' });
  if (kind === 'print3d') {
    if (!has('quoted') && ref.quotedAt) {
      add(ref.quotedAt, { action: 'quoted', title: 'أُرسل عرض السعر للمستفيد', data: { weight: ref.estimatedWeight != null ? Number(ref.estimatedWeight) : null, total: ref.estimatedCost != null ? Number(ref.estimatedCost) : null } });
    }
    if (!has('quote_accepted') && ref.acceptedAt) add(ref.acceptedAt, { action: 'quote_accepted', actorType: 'customer', actorName: ref.customerName, title: 'وافق المستفيد على عرض السعر', note: ref.customerDecisionMessage || null });
    if (!has('quote_rejected') && ref.rejectedAt) add(ref.rejectedAt, { action: 'quote_rejected', actorType: 'customer', actorName: ref.customerName, title: 'رفض المستفيد عرض السعر', note: ref.customerDecisionMessage || null });
  }
  if (!has('paid') && !has('payment', e => e.data?.paymentStatus === 'verified') && ref.paidAt) add(ref.paidAt, { action: 'paid', title: 'سُجّل الدفع' });
  if (!has('status', e => e.data?.to === 'completed') && ref.completedAt) add(ref.completedAt, { action: 'status', title: `الحالة: ${statusAr(kind, 'completed')}`, data: { to: 'completed' } });
  if (!has('status', e => e.data?.to === 'cancelled') && ref.cancelledAt) add(ref.cancelledAt, { action: 'status', title: `الحالة: ${statusAr(kind, 'cancelled')}`, data: { to: 'cancelled' } });

  // The assignment's own steps.
  for (const h of (Array.isArray(assignment?.history) ? assignment.history : [])) {
    const files = h.action === 'done' ? (assignment.proofs || []) : h.action === 'delivered' ? (assignment.deliveryProofs || []) : null;
    out.push({
      at: new Date(h.at), action: `assign_${h.action}`, actorType: h.action === 'assigned' ? 'manager' : 'employee', actorName: h.by || null,
      title: (ASSIGN_TITLE[h.action] || (() => h.action))(h), note: h.action === 'assigned' ? null : (h.note || null),
      data: h.action === 'assigned' && h.note ? { note: h.note } : null, email: null, files: files && files.length ? files : null
    });
  }
  return out.sort((a, b) => new Date(a.at) - new Date(b.at));
};

module.exports = { log, logEmail, actorOf, timeline, statusAr, PAY_AR, P3D_STATUS_AR, STORE_STATUS_AR };
