// Financial requests (طلب صرف مالي — the plan target's «الملف المالي
// التفصيلي»): the employee costs a programme up to «الضيافة والبنود
// الأخرى», says whether it needs an advertisement and fills its design
// request («طلب تصميم الإعلان», data.ad), and sends it straight to the
// manager (no project manager stage), who fills «التكلفة والتسعير» and
// «التمويل والصرف», may edit the human resources and hospitality fully,
// then approves, prints and signs it.
// A training kit's finance form is issued here when the kit becomes a
// workshop (workshopRequestController issueFinance → _issue, asDraft;
// data.source.kind 'workshop'): a draft the section head checks and sends
// to the project manager, then the manager approves it.
// On approval the design request is made from data.ad, filled in with the
// approved programme cost, as a draft for the section head to send to the
// admin page (mediaRequestController.createApprovedDesign).
// See reviewFlow.js (managerOnly, managerEdit).
const { FinancialRequestVersion, FinancialRequest, FinancialRequestFile } = require('../models');
const { renderFinanceDocument, fmtReqNo, managerMissing, computeFinance, feeText } = require('../utils/financialRequestDoc');
const { mediaMissing } = require('../utils/mediaFormDoc');
const { createReviewFlow } = require('./reviewFlow');
const { createApprovedDesign } = require('./mediaRequestController');

const titleOf = (data) => String(data?.header?.title || '').trim().slice(0, 250) || null;

// Every fileId the request refers to (quotations and other documents).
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

// «طلب تصميم الإعلان»: wanted 'yes' | 'no'; the form's cost is the
// registration fee the manager approves.
const AD_OPTS = { costFromFinance: true };
const adMissing = (data) => {
  const ad = data?.ad;
  if (!ad || !['yes', 'no'].includes(ad.wanted)) return ['حدد هل يحتاج البرنامج إعلانًا'];
  return ad.wanted === 'yes' ? mediaMissing(ad.form, AD_OPTS) : [];
};
const checkSubmit = async (d) => {
  const miss = adMissing(d.data);
  if (!miss.length) return null;
  return { status: 400, message: 'The advertisement part is incomplete', messageAr: `أكمل «طلب تصميم الإعلان» قبل الإرسال: ${miss.slice(0, 4).join('، ')}${miss.length > 4 ? '…' : ''}` };
};

// On the manager's approval: the design request, made from the financial
// request (cost = the approved registration fee), as a draft its author
// checks — and completes (a workshop's times may be missing) — then sends
// to the admin page (createApprovedDesign).
const fromWorkshop = (data) => data?.source?.kind === 'workshop';
const onApproved = async ({ doc, version, reviewer, transaction }) => {
  const data = version?.data || doc.data || {};
  const ad = data.ad;
  const opts = fromWorkshop(data) ? { ...AD_OPTS, datesOptional: true } : AD_OPTS;
  if (!ad || ad.wanted !== 'yes' || mediaMissing(ad.form, opts).length) return;
  const C = computeFinance(data);
  const no = fmtReqNo(doc.requestNumber);
  const files = [];
  for (const im of (Array.isArray(ad.form.images) ? ad.form.images : [])) {
    if (!im || !im.fileId) continue;
    const src = await FinancialRequestFile.findOne({ where: { requestId: doc.requestId, fileId: im.fileId }, transaction });
    if (src) files.push({ name: src.name, mime: src.mime, size: src.size, content: src.content, caption: im.caption || '' });
  }
  const h = data.header || {};
  await createApprovedDesign({
    employeeId: doc.employeeId,
    authorName: doc.author?.name || null,
    title: ad.form.activity || h.title || '',
    form: { ...ad.form, cost: feeText(C.fee) || ad.form.cost || '', images: [] },
    files,
    source: {
      planId: h.planId || '', planNo: h.planNo || '', planTitle: '', targetId: h.targetId || '', targetName: h.targetName || '',
      kitId: h.kitId || '', kitNo: h.kitNo || '', kitTitle: h.kitTitle || '',
      ...(fromWorkshop(data) ? { workshopRequestId: data.source.workshopRequestId || '', wrNo: data.source.wrNo || '' } : {}),
      financeId: doc.requestId, financeNo: no, financeTitle: doc.title || h.title || '', financeFee: C.fee, financeApproved: true
    },
    via: `طلب الصرف ${no}`,
    reviewerName: reviewer?.name,
    transaction
  });
};

const flow = createReviewFlow({
  Doc: FinancialRequest,
  Version: FinancialRequestVersion,
  File: FinancialRequestFile,
  ID: 'requestId',
  NO: 'requestNumber',
  table: 'financial_requests',
  lock: 'financial-request-number',
  fmtNo: fmtReqNo,
  titleOf,
  fileIdsOf,
  validData: (data) => !!data.header && Array.isArray(data.projects),
  // Issued from a workshop request (the kit's finance form): through the
  // project manager first. The others go straight to the manager.
  managerOnly: (data) => data?.source?.kind !== 'workshop',
  pmScopeSql: `"FinancialRequest"."data"#>>'{source,kind}' = 'workshop'`,
  managerEdit: { keys: ['staff', 'hospitality', 'pricing', 'funding'], check: managerMissing },
  checkSubmit,
  onApproved,
  readyToSend: (data) => !!titleOf(data),
  // The requested amount, for lists (kept in step with the data).
  meta: (d) => ({ amount: d.totalAmount != null ? Number(d.totalAmount) : null }),
  // A request has no separate parts — ?part= is a 404.
  render: (o) => (o.part ? null : renderFinanceDocument({ ...o, req: o.doc })),
  zip: ({ data, byId, add, safeName }) => {
    (data.quotes || []).forEach(q => {
      const row = byId.get(q.fileId);
      if (row) add(`عروض الأسعار والمستندات/${safeName(row.name)}`, row.content);
    });
  },
  w: {
    m: true,
    the: 'طلب الصرف',
    the_: 'طلب الصرف المالي',
    a: 'طلب صرف مالي',
    one: 'طلب صرف',
    your: 'طلب الصرف الخاص بك',
    tab: 'الطلبات',
    mailTag: 'طلبات الصرف المالي',
    logTag: 'finance',
    zipName: 'finance-request',
    notReady: 'اكتب اسم البرنامج أو النشاط قبل الإرسال',
    managerEditNote: 'يعبّئ المدير «التكلفة والتسعير» و«التمويل والصرف» (ما لم يُعبّأ منها)، ويمكنه تعديل بنود الموارد البشرية والضيافة، ثم يعتمد الطلب.',
    approvedNote: (d) => `<p>يطبع المدير الطلب ويوقّعه ويختمه، ثم يُحال إلى الإدارة المالية للصرف.</p>${d.data?.ad?.wanted === 'yes'
      ? '<p>وأصبح «طلب التصميم» جاهزًا في «الطلبات ← طلبات التصميم»: مرتبط بطلب الصرف ومعبأ ببيانات البرنامج وتكلفته المعتمدة — راجعه وأكمل ما ينقصه ثم أرسله إلى صفحة الإدارة.</p>'
      : '<p>يمكنك ربطه بطلب تصميم: عند تعبئة طلب التصميم اختر هذا الطلب، فتُؤخذ منه تكلفة البرنامج وبياناته.</p>'}`
  }
});

module.exports = flow;
