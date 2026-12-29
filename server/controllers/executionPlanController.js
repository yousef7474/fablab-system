// Execution plans (الخطة التنفيذية): each employee fills the plan template
// for a month or a quarter and sends it through the shared review flow —
// project manager, then manager. See reviewFlow.js.
const models = require('../models');
const { renderPlanDocument, renderPlanPart, planParts, fmtPlanNo, periodLabel } = require('../utils/executionPlanDoc');

const { ExecutionPlan, ExecutionPlanVersion, ExecutionPlanFile, TrainingKit } = models;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const { createReviewFlow } = require('./reviewFlow');
const { addedForPlan } = require('../utils/planAdded');
const { syncPlan, removePlan } = require('../utils/planSchedule');
const { sourcesFor, sourcesOfTargets } = require('../utils/planSources');

// The approved plan goes on the schedule (its phases and sessions).
const onApproved = async ({ doc, version, transaction }) => {
  await syncPlan({ plan: doc, data: version.data, transaction });
};
const onDeleted = async (doc) => {
  try { await removePlan(doc.planId); } catch (e) { console.error('plan schedule cleanup failed:', e.message); }
};

// Notifications for the PM's and the manager's «الإشعارات».
const EVENT = {
  submitted: { feeds: ['pm'], type: 'plan_submitted', tone: 'info', title: (n, d) => `${n} أرسل خطة تنفيذية للمراجعة — ${d}` },
  pm_approved: { feeds: ['manager'], type: 'plan_pm_approved', tone: 'info', title: (n, d) => `خطة بانتظار اعتمادك: ${d} (${n})` },
  pm_returned: { feeds: ['manager'], type: 'plan_returned', tone: 'warn', title: (n, d) => `أُعيدت خطة ${n} للتعديل من إدارة المشاريع — ${d}` },
  approved: { feeds: ['pm'], type: 'plan_approved', tone: 'good', title: (n, d) => `اعتمد المدير خطة ${n} — ${d}` },
  returned: { feeds: ['pm'], type: 'plan_returned', tone: 'warn', title: (n, d) => `أعاد المدير خطة ${n} للتعديل — ${d}` }
};
const onEvent = async (type, { doc, comment, actor }) => {
  const e = EVENT[type];
  if (!e || !models.Notification) return;
  try {
    const author = doc.author || await models.Employee.findByPk(doc.employeeId, { attributes: ['name'] });
    await models.Notification.bulkCreate(e.feeds.map(audience => ({
      audience, type: e.type, title: e.title(author?.name || 'موظف', doc.title || fmtPlanNo(doc.planNumber)).slice(0, 300),
      body: comment || null, employeeId: doc.employeeId, actorName: actor || null, tone: e.tone
    })));
  } catch (err) { console.error('plan notification failed:', err.message); }
};

const hasPeriod = (data) => !!periodLabel(data?.header) && /\d{4}/.test(String(data?.header?.year || ''));

const titleOf = (data) => {
  if (!hasPeriod(data)) return null;
  const section = String(data.header.section || '').trim();
  return `الخطة التنفيذية — ${periodLabel(data.header)}${section ? ` · ${section}` : ''}`.slice(0, 250);
};

// Every fileId the plan refers to (each target's content / financial /
// media / volunteer files).
const fileIdsOf = (data) => {
  const ids = new Set();
  const walk = (v) => {
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (!v || typeof v !== 'object') return;
    if (typeof v.fileId === 'string' && v.fileId) ids.add(v.fileId);
    Object.values(v).forEach(walk);
  };
  walk(data);
  return ids;
};

const BLOCKS = [['content', 'المحتوى المعتمد'], ['finance', 'الملف المالي التفصيلي'], ['media', 'المتطلبات الإعلامية'], ['volunteer', 'تصاميم الفرص التطوعية']];

// Live status of the documents the targets link — the content's training
// kit, the financial request and the media design request each move on
// their own path, so the plan document shows where they are now. A deleted
// one is simply absent.
// A target standing on a workshop request or a product request
// (utils/planSources.js) reads that chain live: the workshop's financial
// and design requests count as the target's files even before the plan
// stored them.
const prepare = async (data, doc) => {
  const targets = Array.isArray(data?.targets) ? data.targets : [];
  const src = await sourcesOfTargets(targets);
  const chainIds = (k) => Object.values(src.workshops).map(w => w[k] && w[k].id).filter(Boolean);
  const ids = (key, field, more = []) => [...new Set([...targets.map(t => t?.[key]?.[field]), ...more].filter(v => typeof v === 'string' && UUID.test(v)))];
  const kitIds = ids('content', 'kitId');
  const reqIds = ids('finance', 'requestId', chainIds('finance'));
  const mediaIds = ids('media', 'requestId', chainIds('media'));
  const kits = {}; const finance = {}; const media = {};
  if (kitIds.length) {
    const { fmtKitNo } = require('../utils/kitNo');
    (await TrainingKit.findAll({ where: { kitId: kitIds }, attributes: ['kitId', 'kitNumber', 'levelNo', 'groupNumber', 'title', 'status', 'approvedAt'] }))
      .forEach(k => { kits[k.kitId] = { number: k.kitNumber, label: fmtKitNo(k), title: k.title, status: k.status, approvedAt: k.approvedAt }; });
  }
  // FinancialRequest comes with the financial-requests module.
  const FR = models.FinancialRequest;
  if (reqIds.length && FR) {
    (await FR.findAll({ where: { requestId: reqIds }, attributes: ['requestId', 'requestNumber', 'title', 'status', 'approvedAt'] }))
      .forEach(r => { finance[r.requestId] = { number: r.requestNumber, title: r.title, status: r.status, approvedAt: r.approvedAt }; });
  }
  // MediaRequest comes with the media design-request module.
  const MR = models.MediaRequest;
  if (mediaIds.length && MR) {
    (await MR.findAll({ where: { requestId: mediaIds }, attributes: ['requestId', 'requestNumber', 'title', 'status', 'approvedAt', 'designVersion'] }))
      .forEach(r => { media[r.requestId] = { number: r.requestNumber, title: r.title, status: r.status, approvedAt: r.approvedAt, designVersion: r.designVersion }; });
  }
  // An approved plan also lists the targets added on top of it in its period.
  const added = await addedForPlan(doc, data).catch((e) => { console.error('plan added targets:', e.message); return []; });
  return { live: { kits, finance: FR ? finance : undefined, media: MR ? media : undefined, workshops: src.workshops, products: src.products }, added };
};

// GET /mine/sources — the employee's workshop requests (each with its
// financial and design requests) and product requests, to link as a
// target's content in the plan editor.
const mySources = async (req, res) => {
  try {
    res.json(await sourcesFor(req.employee.employeeId));
  } catch (err) {
    console.error('plan sources:', err);
    res.status(500).json({ message: 'Server error', messageAr: 'تعذّر تحميل الورش والمنتجات' });
  }
};

const flow = createReviewFlow({
  Doc: ExecutionPlan,
  Version: ExecutionPlanVersion,
  File: ExecutionPlanFile,
  ID: 'planId',
  NO: 'planNumber',
  table: 'execution_plans',
  lock: 'execution-plan-number',
  fmtNo: fmtPlanNo,
  titleOf,
  fileIdsOf,
  validData: (data) => !!data.header && Array.isArray(data.targets),
  onApproved,
  onDeleted,
  onEvent,
  readyToSend: hasPeriod,
  // The section head may edit a plan under review and send it again
  // (a new version) until it is approved.
  editInReview: true,
  resentType: 'plan_submitted',
  prepare,
  // ?part=media-<targetId> / volunteer-<targetId> prints one form alone.
  render: (o) => (o.part ? renderPlanPart({ ...o, plan: o.doc }) : renderPlanDocument({ ...o, plan: o.doc })),
  zip: ({ data, byId, add, safeName, renderPart }) => {
    (data.targets || []).forEach((t, i) => {
      const dir = `المستهدف ${i + 1} - ${safeName(t.name || 'بلا اسم')}`;
      BLOCKS.forEach(([key, label]) => (t[key]?.files || []).forEach(f => {
        const row = byId.get(f.fileId);
        if (row) add(`${dir}/${label}/${safeName(row.name)}`, row.content);
      }));
      // Ad images of an embedded media form (older plans); a linked design
      // request carries its own files.
      (t.media?.status === 'لا يتطلب' || t.media?.requestId ? [] : (t.media?.form?.images || [])).forEach(im => {
        const row = byId.get(im.fileId);
        if (row) add(`${dir}/المتطلبات الإعلامية/صور الإعلان/${safeName(row.name)}`, row.content);
      });
    });
    planParts(data).forEach(p => {
      const html = renderPart(p.key);
      if (html) add(`النماذج/${safeName(p.file)}.html`, html);
    });
  },
  w: {
    the: 'الخطة',
    the_: 'الخطة التنفيذية',
    a: 'خطة تنفيذية',
    one: 'خطة',
    your: 'خطتك التنفيذية',
    tab: 'الخطة التنفيذية',
    mailTag: 'الخطة التنفيذية',
    logTag: 'plans',
    zipName: 'plan',
    notReady: 'حدد فترة الخطة (الشهر أو الربع، والسنة) قبل الإرسال',
    approvedNote: '<p>حُفظت الخطة المعتمدة في «الخطط التنفيذية» بلوحة المدير، وتبقى متاحة لك في «الخطة التنفيذية» بلوحة الموظف.</p>'
  }
});

module.exports = flow;
module.exports.mySources = mySources;
