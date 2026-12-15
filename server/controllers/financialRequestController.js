// Financial requests (طلب صرف مالي — the plan target's «الملف المالي
// التفصيلي»): the employee costs a programme up to «الضيافة والبنود
// الأخرى» and sends it straight to the manager (no project manager
// stage), who fills «التكلفة والتسعير» and «التمويل والصرف», may edit the
// human resources fully, then approves, prints and signs it. See
// reviewFlow.js (managerOnly, managerEdit).
const { FinancialRequest, FinancialRequestVersion, FinancialRequestFile } = require('../models');
const { renderFinanceDocument, fmtReqNo } = require('../utils/financialRequestDoc');
const { createReviewFlow } = require('./reviewFlow');

const titleOf = (data) => String(data?.header?.title || '').trim().slice(0, 250) || null;

const filled = (v) => v != null && String(v).trim() !== '';
// The manager's part, before approving (frModel.analyze's pricing / funding).
const managerMissing = (data) => {
  const p = data?.pricing || {}; const f = data?.funding || {};
  const out = [];
  if (!filled(p.incomeRate)) out.push('نسبة الدخل');
  if (!filled(p.fee)) out.push('قيمة تسجيل المستفيد بعد الخصم');
  if (!filled(f.source) || (f.source === 'أخرى' && !filled(f.sourceOther))) out.push('مصدر التمويل');
  if (!filled(f.method) || (f.method === 'أخرى' && !filled(f.methodOther))) out.push('طريقة الصرف');
  if (f.method === 'تحويل للمورد' && !filled(f.payee)) out.push('المستفيد من الصرف');
  if (!filled(f.neededBy)) out.push('تاريخ الحاجة للصرف');
  if (!filled(f.justification)) out.push('مبررات الطلب');
  return out;
};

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
  managerOnly: true,
  managerEdit: { keys: ['staff', 'pricing', 'funding'], check: managerMissing },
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
    managerEditNote: 'يعبّئ المدير «التكلفة والتسعير» و«التمويل والصرف»، ويمكنه تعديل بنود الموارد البشرية، ثم يعتمد الطلب.',
    approvedNote: '<p>يطبع المدير الطلب ويوقّعه ويختمه، ثم يُحال إلى الإدارة المالية للصرف.</p><p>يمكنك الآن ربطه بطلب التصميم: عند تعبئة طلب التصميم اختر هذا الطلب، فتُؤخذ منه تكلفة البرنامج وبياناته.</p>'
  }
});

module.exports = flow;
