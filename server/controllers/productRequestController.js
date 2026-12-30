// Product requests (طلب إنشاء منتج): an employee designs a product to make
// in the FabLab — description, goal, purpose and basis, design images and
// links, materials and cost, and the plan to finish it — and sends it
// through the shared review flow: project manager, then manager. A
// reviewer can return it with notes for the employee to edit and re-send,
// and the employee may edit a sent / approved request and send it again.
// See reviewFlow.js.
const models = require('../models');
const { ProductRequest, ProductRequestVersion, ProductRequestFile } = models;
const { renderProductDocument, fmtProductNo } = require('../utils/productRequestDoc');
const { createReviewFlow } = require('./reviewFlow');

const titleOf = (data) => String(data?.header?.name || '').trim().slice(0, 250) || null;

// Every fileId the request refers to (images and attachments).
const fileIdsOf = (data) => {
  const ids = new Set();
  [...(Array.isArray(data?.images) ? data.images : []), ...(Array.isArray(data?.attachments) ? data.attachments : [])]
    .forEach(f => { if (f && typeof f.fileId === 'string' && f.fileId) ids.add(f.fileId); });
  return ids;
};

// Notifications for the PM's and the manager's «الإشعارات».
const EVENT = {
  submitted: { feeds: ['pm'], type: 'product_submitted', tone: 'info', title: (n, t) => `${n} أرسل طلب إنشاء منتج للمراجعة — ${t}` },
  pm_approved: { feeds: ['manager'], type: 'product_pm_approved', tone: 'info', title: (n, t) => `طلب منتج بانتظار اعتمادك: ${t} (${n})` },
  pm_returned: { feeds: ['manager'], type: 'product_returned', tone: 'warn', title: (n, t) => `أُعيد طلب منتج ${n} للتعديل من إدارة المشاريع — ${t}` },
  approved: { feeds: ['pm'], type: 'product_approved', tone: 'good', title: (n, t) => `اعتمد المدير منتج ${n} — ${t}` },
  returned: { feeds: ['pm'], type: 'product_returned', tone: 'warn', title: (n, t) => `أعاد المدير طلب منتج ${n} للتعديل — ${t}` }
};
const onEvent = async (type, { doc, comment, actor }) => {
  const e = EVENT[type];
  if (!e || !models.Notification) return;
  try {
    const author = doc.author || await models.Employee.findByPk(doc.employeeId, { attributes: ['name'] });
    await models.Notification.bulkCreate(e.feeds.map(audience => ({
      audience, type: e.type, title: e.title(author?.name || 'موظف', doc.title || fmtProductNo(doc.requestNumber)).slice(0, 300),
      body: comment || null, employeeId: doc.employeeId, actorName: actor || null, tone: e.tone
    })));
  } catch (err) { console.error('product notification failed:', err.message); }
};

const flow = createReviewFlow({
  Doc: ProductRequest,
  Version: ProductRequestVersion,
  File: ProductRequestFile,
  ID: 'requestId',
  NO: 'requestNumber',
  table: 'product_requests',
  lock: 'product-request-number',
  fmtNo: fmtProductNo,
  titleOf,
  fileIdsOf,
  validData: (data) => !!data.header && Array.isArray(data.materials),
  readyToSend: (data) => !!titleOf(data),
  meta: (d) => ({ amount: d.totalAmount != null ? Number(d.totalAmount) : null }),
  render: (o) => (o.part ? null : renderProductDocument(o)),
  zip: ({ data, byId, add, safeName }) => {
    (data.images || []).forEach(f => { const row = byId.get(f.fileId); if (row) add(`الصور/${safeName(row.name)}`, row.content); });
    (data.attachments || []).forEach(f => { const row = byId.get(f.fileId); if (row) add(`المرفقات/${safeName(row.name)}`, row.content); });
  },
  onEvent,
  // The manager's final approval starts the execution (تنفيذ المنتجات):
  // the author documents it step by step, then the handover and final file.
  onApproved: (o) => require('./productExecutionController').onApproved(o),
  // The author may edit a sent or approved request at any time and send it
  // again as a new version (with a note on what changed): it goes back to
  // the project manager, then the manager; the reviewers keep seeing the
  // sent version until then, and an approved one stays on record.
  editWindow: () => true,
  w: {
    m: true,
    the: 'طلب المنتج',
    the_: 'طلب إنشاء المنتج',
    a: 'طلب إنشاء منتج',
    one: 'طلب منتج',
    your: 'طلب المنتج الخاص بك',
    tab: 'المنتجات',
    mailTag: 'طلبات إنشاء المنتجات',
    logTag: 'product',
    zipName: 'product-request',
    notReady: 'اكتب اسم المنتج قبل الإرسال',
    approvedNote: '<p>يمكن البدء في تصنيع المنتج وفق الخطة والتكلفة المعتمدة. وثّق التنفيذ خطوة بخطوة من «إنشاء منتج ← تنفيذ المنتجات»: الخطوات والصور، والطلبات المالية والفواتير، ثم الصورة النهائية ونموذج استلام المستفيد.</p>'
  }
});

module.exports = flow;
