// Training kits (الحقائب التدريبية): the employee fills the kit template
// (with its attachment forms) and sends it through the shared review flow
// — project manager, then manager; or the manager directly. Whoever opens
// a sent kit chooses who reviews it (themselves or the other). See
// reviewFlow.js.
const { TrainingKit, TrainingKitVersion, TrainingKitFile } = require('../models');
const { createApprovedDesign } = require('./mediaRequestController');
const { renderKitDocument, renderKitPart, fmtKitNo } = require('../utils/trainingKitDoc');
const { computeFinance, managerMissing, feeText } = require('../utils/financialRequestDoc');
const { financeMissing } = require('../utils/trainingKitForms');
const { mediaMissing } = require('../utils/mediaFormDoc');
const { createReviewFlow, pmStatus, requirePM, adminSettings, adminSaveSettings } = require('./reviewFlow');

const titleOf = (data) => String(data?.card?.name || '').trim().slice(0, 250) || null;

const FIN_LABEL = 'نموذج المالية للحقيبة';
const MEDIA_LABEL = 'نموذج التصميم الإعلامي للحقيبة';

// The media form in a kit: dates optional, the cost from the finance form.
const KIT_MEDIA = { datesOptional: true, costFromFinance: true };

// The kit's finance form is filled by the employee up to «الضيافة والبنود
// الأخرى»; the manager fills pricing and funding (and may edit the human
// resources) while reviewing the kit, before approving it. Kits without
// the form (older ones) have nothing to fill.
const kitManagerMissing = (data) => {
  const fin = data?.forms?.finance;
  return fin && fin.header ? managerMissing(fin, { datesOptional: true }) : [];
};

// Both forms are required before a kit is sent (they are approved with it).
const checkSubmit = async (d) => {
  const forms = d.data?.forms || {};
  const miss = [];
  if (financeMissing(forms.finance).length) miss.push(`«${FIN_LABEL}»`);
  if (mediaMissing(forms.media, KIT_MEDIA).length) miss.push(`«${MEDIA_LABEL}»`);
  if (!miss.length) return null;
  return { status: 400, message: 'Required forms are incomplete', messageAr: `أكمل ${miss.join(' و')} قبل إرسال الحقيبة — يُعتمدان معها` };
};

// On the manager's final approval the kit's media form becomes a design
// request approved with the kit, that goes straight to the media
// supervisor (mediaRequestController.createApprovedDesign); its images are
// copied from the kit. The kit's dates and times are optional: without
// them the request waits as a draft in the employee's «طلبات التصميم» —
// they add the dates and send it, and it goes straight to the supervisor.
// After the design: صفحة الإدارة ← مسؤول إدارة المشاريع ← المدير.
const onApproved = async ({ doc, version, reviewer, transaction }) => {
  const data = version?.data || doc.data || {};
  const media = data.forms?.media;
  if (!media || mediaMissing(media, KIT_MEDIA).length) return; // older kits without the form
  // The program's cost: the registration fee the manager approved in the
  // kit's finance form.
  const fin = data.forms?.finance;
  const fee = fin && fin.header ? computeFinance(fin).fee : null;
  const form = fee != null ? { ...media, cost: feeText(fee) } : { ...media };
  const kitNo = fmtKitNo(doc.kitNumber);
  const files = [];
  for (const im of (Array.isArray(media.images) ? media.images : [])) {
    if (!im || !im.fileId) continue;
    const src = await TrainingKitFile.findOne({ where: { kitId: doc.kitId, fileId: im.fileId }, transaction });
    if (src) files.push({ name: src.name, mime: src.mime, size: src.size, content: src.content, caption: im.caption || '' });
  }
  await createApprovedDesign({
    employeeId: doc.employeeId,
    authorName: doc.author?.name || null,
    title: form.activity || data.card?.name || '',
    form: { ...form, images: [] },
    files,
    source: { planId: '', planNo: '', planTitle: '', targetId: '', targetName: '', kitId: doc.kitId, kitNo, kitTitle: data.card?.name || '', kitApproved: true },
    via: `الحقيبة التدريبية ${kitNo}`,
    reviewerName: reviewer?.name,
    transaction
  });
};

// Every fileId the kit data refers to — reference images, attachment
// files and anything the attachment forms hold (illustrations, …).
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
  Doc: TrainingKit,
  trash: true,
  // Sent kits reach the PM and the manager together; the manager can
  // approve directly (see reviewFlow.js).
  directManager: true,
  Version: TrainingKitVersion,
  File: TrainingKitFile,
  ID: 'kitId',
  NO: 'kitNumber',
  table: 'training_kits',
  lock: 'training-kit-number',
  fmtNo: fmtKitNo,
  titleOf,
  fileIdsOf,
  validData: (data) => !!data.card,
  readyToSend: (data) => !!titleOf(data),
  checkSubmit,
  onApproved,
  managerEdit: { at: 'forms.finance', keys: ['staff', 'hospitality', 'pricing', 'funding'], check: kitManagerMissing },
  render: (o) => (o.part ? renderKitPart({ ...o, kit: o.doc }) : renderKitDocument({ ...o, kit: o.doc })),
  zip: ({ data, byId, add, safeName, renderPart }) => {
    (data.attachments || []).forEach(a => (a.files || []).forEach(f => {
      const row = byId.get(f.fileId);
      if (row) add(`المرفقات/${safeName(a.label)}/${safeName(row.name)}`, row.content);
    }));
    const outputs = data.outputs || [];
    (data.images || []).forEach(im => {
      const row = byId.get(im.fileId);
      if (!row) return;
      const i = outputs.findIndex(o => o.id === im.outputId);
      add(`الصور المرجعية/${i >= 0 ? `م${i + 1} - ` : ''}${safeName(row.name)}`, row.content);
    });
    // Illustrations added inside the scientific-content form, by day.
    (data.plan || []).forEach((p, i) => (data.forms?.content?.days?.[p.id]?.images || []).forEach(im => {
      const row = byId.get(im.fileId);
      if (row) add(`المرفقات/المحتوى العلمي التدريبي/الصور/اليوم ${i + 1} - ${safeName(row.name)}`, row.content);
    }));
    // The media form's ad images and the finance form's quotations.
    (data.forms?.media?.images || []).forEach(im => {
      const row = byId.get(im.fileId);
      if (row) add(`المرفقات/نموذج التصميم الإعلامي للحقيبة/${safeName(row.name)}`, row.content);
    });
    (data.forms?.finance?.quotes || []).forEach(q => {
      const row = byId.get(q.fileId);
      if (row) add(`المرفقات/نموذج المالية للحقيبة/${safeName(row.name)}`, row.content);
    });
    // Each attachment form as its own printable page (tests twice: the
    // participant's copy without answers and the trainer's key).
    (renderKitPart.partsOf ? renderKitPart.partsOf(data) : []).forEach(p => {
      const html = renderPart(p.key, p.audience || null);
      if (html) add(`المرفقات/${safeName(p.file)}.html`, html);
    });
  },
  w: {
    the: 'الحقيبة',
    the_: 'الحقيبة التدريبية',
    a: 'حقيبة تدريبية',
    one: 'حقيبة',
    your: 'حقيبتك',
    tab: 'الحقائب التدريبية',
    mailTag: 'الحقائب التدريبية',
    logTag: 'kits',
    zipName: 'kit',
    notReady: 'اكتب اسم البرنامج التدريبي قبل الإرسال',
    approvedNote: '<p>أصبحت الحقيبة متاحة في «الحقائب التدريبية» لاستخدامها في طلب ورشة لاحقًا.</p>'
  }
});

module.exports = { ...flow, pmStatus, requirePM, adminSettings, adminSaveSettings };
