// What an execution-plan target can stand on besides a training kit
// («المحتوى المعتمد»), with the files that come with it:
//
//   workshop — a workshop request (طلب ورشة, WR-###) from an approved kit.
//              Its approval issues the kit's finance form as a financial
//              request (FR-###), and that one's approval opens the design
//              request (MR-###): the target's financial and media files
//              are those two, linked by themselves.
//   product  — a product request (طلب إنشاء منتج, PD-###): its materials
//              and cost are the target's financial file (no other
//              financial request) and it needs no advertisement.
//
// Used by the plan editor (GET /execution-plans/mine/sources) and the
// plan document (executionPlanController.prepare), so both read the same
// live chain.
const { Op, literal } = require('sequelize');
const models = require('../models');

const pad = (p, n) => (n == null ? `${p}-—` : `${p}-${String(n).padStart(3, '0')}`);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ids = (list) => [...new Set((list || []).filter(v => typeof v === 'string' && UUID.test(v)))];

const frOut = (r) => r && ({
  id: r.requestId, number: r.requestNumber, label: pad('FR', r.requestNumber), title: r.title, status: r.status,
  approvedAt: r.approvedAt, amount: r.totalAmount != null ? Number(r.totalAmount) : null
});
const mrOut = (r) => r && ({
  id: r.requestId, number: r.requestNumber, label: pad('MR', r.requestNumber), title: r.title, status: r.status,
  approvedAt: r.approvedAt, designVersion: r.designVersion
});

/**
 * Workshop requests with their chain: { [wrId]: { id, number, label, title,
 * status, approvedAt, workshopId, startDate, kit, finance, media } } —
 * finance / media are null until issued. `where` narrows the requests
 * (by ids, or by the employee).
 */
const workshopChains = async (where) => {
  const { WorkshopRequest, FinancialRequest, MediaRequest } = models;
  if (!WorkshopRequest) return {};
  const wrs = await WorkshopRequest.findAll({ where, order: [['createdAt', 'DESC']] });
  if (!wrs.length) return {};
  const wrIds = wrs.map(w => w.requestId);
  // Financial requests: the one the approval issued (financeRequest.id),
  // else any issued from that workshop request (data.source).
  const frs = FinancialRequest ? await FinancialRequest.findAll({
    where: {
      [Op.or]: [
        { requestId: ids(wrs.map(w => w.financeRequest && w.financeRequest.id)) },
        literal(`"FinancialRequest"."data"#>>'{source,workshopRequestId}' IN (${wrIds.map(x => `'${x}'`).join(',')})`)
      ]
    },
    attributes: ['requestId', 'requestNumber', 'title', 'status', 'approvedAt', 'totalAmount', 'data', 'createdAt'],
    order: [['createdAt', 'DESC']]
  }) : [];
  const frIds = frs.map(r => r.requestId);
  // Design requests opened from the workshop's financial request.
  const conds = [`"MediaRequest"."data"#>>'{source,workshopRequestId}' IN (${wrIds.map(x => `'${x}'`).join(',')})`];
  if (frIds.length) conds.push(`"MediaRequest"."data"#>>'{source,financeId}' IN (${frIds.map(x => `'${x}'`).join(',')})`);
  const mrs = MediaRequest ? await MediaRequest.findAll({
    where: literal(`(${conds.join(' OR ')})`),
    attributes: ['requestId', 'requestNumber', 'title', 'status', 'approvedAt', 'designVersion', 'data', 'createdAt'],
    order: [['createdAt', 'DESC']]
  }) : [];
  const out = {};
  wrs.forEach(w => {
    const d = w.data || {};
    const fr = frs.find(r => w.financeRequest && r.requestId === w.financeRequest.id)
      || frs.find(r => r.data?.source?.workshopRequestId === w.requestId) || null;
    const mr = mrs.find(r => fr && r.data?.source?.financeId === fr.requestId)
      || mrs.find(r => r.data?.source?.workshopRequestId === w.requestId) || null;
    const k = d.kit || {};
    out[w.requestId] = {
      id: w.requestId, number: w.requestNumber, label: pad('WR', w.requestNumber), title: w.title, status: w.status,
      approvedAt: w.approvedAt, workshopId: w.workshopId || null, startDate: d.startDate || '', endDate: d.endDate || '',
      kit: k.kitId ? { kitId: k.kitId, kitNo: k.kitNo || '', kitTitle: k.kitTitle || '' } : null,
      finance: frOut(fr), media: mrOut(mr)
    };
  });
  return out;
};

/** Product requests: { [id]: { id, number, label, title, status, approved, approvedAt, amount } }. */
const products = async (where) => {
  const { ProductRequest } = models;
  if (!ProductRequest) return {};
  const rows = await ProductRequest.findAll({
    where, order: [['createdAt', 'DESC']],
    attributes: ['requestId', 'requestNumber', 'title', 'status', 'approvedAt', 'approvedVersion', 'currentVersion', 'totalAmount']
  });
  const out = {};
  rows.forEach(p => {
    out[p.requestId] = {
      id: p.requestId, number: p.requestNumber, label: pad('PD', p.requestNumber), title: p.title, status: p.status,
      // An approved product edited and sent again keeps its approval on record.
      approved: p.status === 'approved' || Number(p.approvedVersion) > 0,
      approvedAt: p.approvedAt, amount: p.totalAmount != null ? Number(p.totalAmount) : null
    };
  });
  return out;
};

/** The employee's own workshop requests and product requests, for the plan editor. */
const sourcesFor = async (employeeId) => {
  const [w, p] = await Promise.all([workshopChains({ employeeId }), products({ employeeId })]);
  return { workshops: Object.values(w), products: Object.values(p) };
};

/** The ones a plan's targets link (by id), for the plan document. */
const sourcesOfTargets = async (targets) => {
  const t = Array.isArray(targets) ? targets : [];
  const wrIds = ids(t.filter(x => x?.content?.kind === 'workshop').map(x => x.content.wrId));
  const prIds = ids(t.filter(x => x?.content?.kind === 'product').map(x => x.content.productId));
  const [w, p] = await Promise.all([
    wrIds.length ? workshopChains({ requestId: wrIds }) : {},
    prIds.length ? products({ requestId: prIds }) : {}
  ]);
  return { workshops: w, products: p };
};

module.exports = { workshopChains, products, sourcesFor, sourcesOfTargets };
