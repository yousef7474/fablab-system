// Where an execution's parent comes from. The execution screens of
// «دعم تنفيذ المشاريع» (finance requests, invoices, the handover form, the
// project's file) also serve an approved product (طلب إنشاء منتج): the
// routes under /api/product-executions set req.execKind = 'product', and
// mine() / managed() then return the product shaped like a supported
// project (the fields those controllers and documents read).
// The routes under /api/handovers set req.execKind = 'standalone': a
// standalone handover form (no request behind it) is its own parent —
// its subject shaped like a project (asStandalone).
const { Op } = require('sequelize');
const { ProductRequest, ProductRequestVersion, ProductExecution, ProjectSupportRequest, Employee, ProjectHandover } = require('../models');
const { fmtProductNo, computeProduct } = require('./productRequestDoc');
// (required lazily: the controllers require this file)
const formatRequestNumber = (n) => require('../controllers/projectSupportRequestController').formatRequestNumber(n);

const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const ymd = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
const dayDiff = (a, b) => (a && b ? Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5) + 1 : 0);

// The approved plan of a product version: its phases as steps, its costs.
const planOf = (data) => {
  const d = data || {};
  const phases = Array.isArray(d.plan?.phases) ? d.plan.phases : [];
  const c = computeProduct(d);
  const startDate = ymd(d.plan?.start);
  const endDate = ymd(d.plan?.end);
  return {
    steps: phases.filter(p => p && str(p.task, 300)).map((p, i) => ({
      id: `s${i + 1}`, title: str(p.task, 300), desc: str(p.output, 1000),
      days: dayDiff(ymd(p.start), ymd(p.end) || ymd(p.start)) || 0
    })),
    startDate, endDate, durationDays: dayDiff(startDate, endDate || startDate),
    total: Math.round(c.total * 100) / 100,
    costs: [
      ...(Array.isArray(d.materials) ? d.materials : []).filter(m => m && str(m.item, 300)).map((m, i) => ({ id: `m${i + 1}`, item: str(m.item, 300), qty: Number(m.qty) || 0, unitCost: Number(m.unitCost) || 0, fromStock: !!m.fromStock })),
      ...(Array.isArray(d.otherCosts) ? d.otherCosts : []).filter(o => o && str(o.item, 300)).map((o, i) => ({ id: `o${i + 1}`, item: str(o.item, 300), qty: 1, unitCost: Number(o.amount) || 0 }))
    ],
    needs: null
  };
};

const approvedData = async (pr, transaction) => {
  if (!(pr.approvedVersion > 0)) return pr.data || {};
  const v = await ProductRequestVersion.findOne({ where: { requestId: pr.requestId, versionNumber: pr.approvedVersion }, attributes: ['data', 'managerName', 'managerAt'], transaction });
  return v ? Object.assign(v.data || {}, { __managerName: v.managerName, __managerAt: v.managerAt }) : (pr.data || {});
};

// The execution row of an approved product (created on approval; for the
// products approved before this feature, on first use). A re-approved
// version refreshes the plan.
const ensure = async (pr, transaction) => {
  let ex = await ProductExecution.findByPk(pr.requestId, { transaction });
  if (ex && ex.approvedVersion === pr.approvedVersion) return ex;
  const data = await approvedData(pr, transaction);
  if (ex) return ex.update({ plan: planOf(data), approvedVersion: pr.approvedVersion }, { transaction });
  const author = await Employee.findByPk(pr.employeeId, { attributes: ['name'], transaction });
  return ProductExecution.create({
    requestId: pr.requestId, employeeId: pr.employeeId, employeeName: author?.name || null,
    status: 'active', plan: planOf(data), approvedVersion: pr.approvedVersion, startedAt: pr.approvedAt || new Date()
  }, { transaction }).catch(async (err) => {
    // created meanwhile by another request
    if (err?.name === 'SequelizeUniqueConstraintError') return ProductExecution.findByPk(pr.requestId, { transaction });
    throw err;
  });
};

// The product, shaped like a supported project.
const asProject = (pr, ex, data = {}) => {
  const h = data.header || {};
  const o = {
    kind: 'product',
    requestId: pr.requestId,
    requestNumber: pr.requestNumber,
    number: fmtProductNo(pr.requestNumber),
    projectTitle: pr.title || str(h.name, 250) || fmtProductNo(pr.requestNumber),
    description: str(data.idea?.description, 3000) || null,
    createdAt: pr.createdAt,
    approvedAt: pr.approvedAt,
    // execution
    followStatus: ex.status,
    followEmployeeId: ex.employeeId,
    followEmployeeName: ex.employeeName,
    followAssignedAt: ex.startedAt,
    followAssignedBy: null,
    followPlan: ex.plan || {},
    followPlanApprovedAt: pr.approvedAt,
    followPlanApprovedBy: data.__managerName || null,
    followOutcome: ex.outcome,
    followAwards: null,
    followCompletedAt: ex.completedAt,
    followReturnNote: ex.returnNote,
    successAt: ex.acceptedAt,
    acceptedBy: ex.acceptedBy,
    successTitle: null, successStory: null,
    supportTypes: [],
    // the beneficiary (who receives the product)
    firstName: ex.benName,
    lastName: null,
    nationalId: ex.benNationalId,
    phoneNumber: ex.benPhone,
    email: ex.benEmail,
    city: ex.benCity,
    entity: ex.benEntity,
    nationality: null,
    // the product
    product: { kind: str(h.kind, 100) || null, section: str(h.section, 100) || null, quantity: h.quantity ?? null, audience: str(h.audience, 300) || null, approvedVersion: pr.approvedVersion }
  };
  Object.defineProperty(o, 'toJSON', { value: () => ({ ...o }), enumerable: false });
  return o;
};

// A standalone handover form, shaped like a project. Always open: the form
// itself says whether it can still be edited (draft) or is signed.
const asStandalone = (h) => {
  const s = h.subject || {};
  const o = {
    kind: 'standalone',
    standalone: true,
    asProduct: s.itemType === 'product',
    requestId: h.requestId,
    handoverId: h.handoverId,
    refNo: str(s.refNo, 40) || null,
    projectTitle: str(s.title, 250) || null,
    description: str(s.description, 600) || null,
    createdAt: h.createdAt,
    followStatus: 'active',
    followEmployeeId: h.employeeId,
    followEmployeeName: h.employeeName,
    firstName: str(s.name, 200) || null,
    lastName: null,
    nationalId: str(s.nationalId, 30) || null,
    nationality: str(s.nationality, 60) || null,
    phoneNumber: str(s.phone, 30) || null,
    email: str(s.email, 200) || null,
    city: str(s.city, 100) || null,
    entity: str(s.entity, 200) || null
  };
  Object.defineProperty(o, 'toJSON', { value: () => ({ ...o }), enumerable: false });
  return o;
};
const loadStandalone = async (where) => {
  const h = await ProjectHandover.findOne({ where: { ...where, standalone: true } });
  return h ? asStandalone(h) : null;
};

const approvedWhere = { approvedVersion: { [Op.gt]: 0 } };
const loadProduct = async (where) => {
  const pr = await ProductRequest.findOne({ where: { ...where, ...approvedWhere } });
  if (!pr) return null;
  const ex = await ensure(pr);
  return asProject(pr, ex, await approvedData(pr));
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const mine = (req) => (req.execKind === 'standalone'
  ? (UUID.test(req.params.id) ? loadStandalone({ handoverId: req.params.id, employeeId: req.employee.employeeId }) : null)
  : req.execKind === 'product'
    ? loadProduct({ requestId: req.params.id, employeeId: req.employee.employeeId })
    : ProjectSupportRequest.findOne({ where: { requestId: req.params.id, followEmployeeId: req.employee.employeeId, approvalStatus: 'approved' } }));
const managed = (req) => (req.execKind === 'standalone'
  ? (UUID.test(req.params.id) ? loadStandalone({ handoverId: req.params.id }) : null)
  : req.execKind === 'product'
    ? loadProduct({ requestId: req.params.id })
    : ProjectSupportRequest.findOne({ where: { requestId: req.params.id, approvalStatus: 'approved' } }));

// Wording that differs between a supported project and a product.
const isProduct = (r) => r?.kind === 'product';
const isStandalone = (r) => r?.kind === 'standalone';
const noOf = (r) => (isStandalone(r) ? r.refNo || '' : isProduct(r) ? r.number : formatRequestNumber(r.requestNumber));
const L = (r) => (isStandalone(r) ? {
  forThe: r.asProduct ? 'لمنتج' : 'لمشروع', the: r.asProduct ? 'المنتج' : 'المشروع', aProject: r.asProduct ? 'منتج' : 'مشروع',
  where: '«الاعتمادات والطلبات ← نماذج الاستلام المستقلة»',
  board: '«نماذج الاستلام»',
  file: 'نموذج الاستلام', notFound: 'نموذج الاستلام غير موجود'
} : isProduct(r) ? {
  forThe: 'لتنفيذ المنتج', the: 'المنتج', aProject: 'منتج',
  where: '«الاعتمادات والطلبات ← المنتجات ← تنفيذ المنتجات»',
  board: '«المنتجات ← تنفيذ المنتجات»',
  file: 'ملف تنفيذ المنتج', notFound: 'المنتج غير موجود أو ليس من طلباتك المعتمدة'
} : {
  forThe: 'لمشروع', the: 'المشروع', aProject: 'مشروع',
  where: '«الاعتمادات والطلبات ← دعم تنفيذ المشاريع»',
  board: '«دعم تنفيذ المشاريع»',
  file: 'ملف المشروع', notFound: 'المشروع غير موجود أو لم يُسند إليك'
});

module.exports = { mine, managed, ensure, asProject, asStandalone, approvedData, planOf, isProduct, isStandalone, noOf, L };
