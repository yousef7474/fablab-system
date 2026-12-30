// «المحذوف مؤخرًا» — the manager's recycle bin.
//
// The manager's delete of a request is soft (deletedAt): the row, its
// versions, files and trail stay in the database. This lists the deleted
// ones of every type, newest first, and restores one as it was — same
// status, same holder — so it shows again for its employee (مسؤول القسم),
// project management and the manager, like before the delete.
//
// A design request created from an approved financial request
// (data.source.financeId) comes back with it.
const { Op } = require('sequelize');
const models = require('../models');
const { fmtReqNo } = require('../utils/financialRequestDoc');
const { fmtMediaNo } = require('../utils/mediaRequestDoc');
const { fmtWrNo } = require('../utils/workshopRequestDoc');
const { fmtProductNo } = require('../utils/productRequestDoc');
const { fmtMeetingNo } = require('../utils/meetingRequestDoc');
const { fmtPlanNo } = require('../utils/executionPlanDoc');
const { fmtKitNo } = require('../utils/kitNo');

// An approved plan's sessions were removed from the schedule on delete.
const resyncPlan = async (plan) => {
  if (!(plan.approvedVersion > 0)) return;
  const v = await models.ExecutionPlanVersion.findOne({ where: { planId: plan.planId, version: plan.approvedVersion } });
  if (v) await require('../utils/planSchedule').syncPlan({ plan, data: v.data });
};

const TYPES = {
  finance: { model: 'FinancialRequest', id: 'requestId', no: 'requestNumber', fmt: fmtReqNo, label: 'طلب صرف مالي', icon: '💰' },
  media: { model: 'MediaRequest', id: 'requestId', no: 'requestNumber', fmt: fmtMediaNo, label: 'طلب تصميم', icon: '🎨' },
  workshop: { model: 'WorkshopRequest', id: 'requestId', no: 'requestNumber', fmt: fmtWrNo, label: 'طلب ورشة', icon: '🛠' },
  product: { model: 'ProductRequest', id: 'requestId', no: 'requestNumber', fmt: fmtProductNo, label: 'طلب إنشاء منتج', icon: '🧩' },
  meeting: { model: 'MeetingRequest', id: 'requestId', no: 'requestNumber', fmt: fmtMeetingNo, label: 'مقترح لقاء', icon: '🤝' },
  plan: { model: 'ExecutionPlan', id: 'planId', no: 'planNumber', fmt: fmtPlanNo, label: 'خطة تنفيذية', icon: '🗓', afterRestore: resyncPlan },
  kit: { model: 'TrainingKit', id: 'kitId', no: 'kitNumber', fmt: (d) => fmtKitNo(d), label: 'حقيبة تدريبية', icon: '🎒' }
};

const STATUS_AR = {
  draft: 'مسودة', pm_review: 'لدى إدارة المشاريع', manager_review: 'لدى المدير للاعتماد',
  returned: 'معاد للتعديل', returned_employee: 'معاد لمنفذ الطلب', approved: 'معتمد',
  brief_pm: 'اعتماد مبدئي — لدى إدارة المشاريع', brief_manager: 'اعتماد مبدئي — لدى المدير',
  intake: 'في صفحة الإدارة', design: 'لدى المشرف العام على الإعلام', admin_check: 'التصميم لدى صفحة الإدارة',
  employee_check: 'لدى منفذ الطلب للتأكد من التصميم'
};

const bad = (res, status, message, messageAr) => res.status(status).json({ message, messageAr });
const money = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

const itemOf = (key, d, names) => {
  const t = TYPES[key];
  const src = key === 'media' ? (d.data?.source || {}) : {};
  const emp = names[d.employeeId] || {};
  return {
    type: key, typeLabel: t.label, icon: t.icon,
    id: d[t.id],
    number: key === 'kit' ? t.fmt(d) : t.fmt(d[t.no]),
    title: d.title || null,
    status: d.status, statusLabel: STATUS_AR[d.status] || d.status,
    amount: money(d.totalAmount),
    employeeId: d.employeeId, employeeName: emp.name || null, section: emp.section || null,
    deletedAt: d.deletedAt,
    deletedBy: d.deletedBy || null,
    approvedAt: d.approvedAt || null,
    financeId: src.financeId || null, financeNo: src.financeNo || null
  };
};

const deletedOf = async (key, where = {}) => {
  const t = TYPES[key];
  return models[t.model].findAll({
    where: { ...where, deletedAt: { [Op.ne]: null } },
    paranoid: false,
    // the form itself isn't needed — except a design request's link to its financial request
    attributes: { exclude: key === 'media' ? [] : ['data'] },
    order: [['deletedAt', 'DESC']]
  });
};

// GET /api/recently-deleted
exports.list = async (req, res) => {
  try {
    const rows = {};
    for (const key of Object.keys(TYPES)) rows[key] = await deletedOf(key);
    const ids = [...new Set(Object.values(rows).flat().map(d => d.employeeId).filter(Boolean))];
    const names = {};
    if (ids.length) {
      (await models.Employee.findAll({ where: { employeeId: ids }, attributes: ['employeeId', 'name', 'section'] }))
        .forEach(e => { names[e.employeeId] = { name: e.name, section: e.section }; });
    }
    const items = Object.entries(rows).flatMap(([key, list]) => list.map(d => itemOf(key, d, names)));
    // A deleted financial request lists the deleted design requests made from it.
    const byFinance = {};
    items.filter(i => i.type === 'media' && i.financeId).forEach(i => { (byFinance[i.financeId] = byFinance[i.financeId] || []).push({ id: i.id, number: i.number, title: i.title }); });
    const deletedFinance = new Set(items.filter(i => i.type === 'finance').map(i => i.id));
    items.forEach(i => {
      if (i.type === 'finance') i.linked = byFinance[i.id] || [];
      if (i.type === 'media' && i.financeId) i.financeDeleted = deletedFinance.has(i.financeId);
    });
    items.sort((a, b) => new Date(b.deletedAt) - new Date(a.deletedAt));
    const counts = {};
    items.forEach(i => { counts[i.type] = (counts[i.type] || 0) + 1; });
    res.json({ items, counts, types: Object.fromEntries(Object.entries(TYPES).map(([k, t]) => [k, { label: t.label, icon: t.icon }])) });
  } catch (err) {
    console.error('recentlyDeleted.list:', err);
    bad(res, 500, 'Server error', 'تعذّر تحميل المحذوفات');
  }
};

const restoreOne = async (key, d) => {
  const t = TYPES[key];
  await d.restore();
  if ('deletedBy' in models[t.model].rawAttributes && d.deletedBy) await d.update({ deletedBy: null });
  if (t.afterRestore) {
    try { await t.afterRestore(d); } catch (e) { console.error(`restore ${key} follow-up failed:`, e.message); }
  }
};

// POST /api/recently-deleted/:type/:id/restore — body { withLinked = true }
exports.restore = async (req, res) => {
  try {
    const key = req.params.type;
    const t = TYPES[key];
    if (!t) return bad(res, 404, 'Unknown type', 'نوع غير معروف');
    const d = await models[t.model].findOne({ where: { [t.id]: req.params.id }, paranoid: false });
    if (!d) return bad(res, 404, 'Not found', 'العنصر غير موجود');
    if (!d.deletedAt) return bad(res, 409, 'Not deleted', 'العنصر ليس محذوفًا — موجود في المنصة');
    await restoreOne(key, d);
    const restored = [{ type: key, id: d[t.id], number: key === 'kit' ? t.fmt(d) : t.fmt(d[t.no]), title: d.title || null }];
    // The design requests made from this financial request, deleted with it.
    if (key === 'finance' && req.body?.withLinked !== false) {
      const linked = (await deletedOf('media')).filter(m => m.data?.source?.financeId === d.requestId);
      for (const m of linked) {
        await restoreOne('media', m);
        restored.push({ type: 'media', id: m.requestId, number: fmtMediaNo(m.requestNumber), title: m.title || null });
      }
    }
    console.log(`recently-deleted: restored ${restored.map(r => `${r.number} (${r.id})`).join(', ')} by admin ${req.admin?.adminId}`);
    const what = restored.map(r => `${TYPES[r.type].label} ${r.number}`).join(' و');
    res.json({ ok: true, restored, messageAr: `استُرجع ${what} — ${restored.length > 1 ? 'عادت' : 'عاد'} كما كانت قبل الحذف لدى مسؤول القسم وإدارة المشاريع والمدير` });
  } catch (err) {
    console.error('recentlyDeleted.restore:', err);
    bad(res, 500, 'Server error', 'تعذّر الاسترجاع');
  }
};

exports.TYPES = TYPES;
