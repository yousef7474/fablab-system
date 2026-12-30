// Training kits (الحقائب التدريبية): the employee fills the kit template
// (with its attachment forms) and sends it through the shared review flow
// — project manager, then manager; or the manager directly. Whoever opens
// a sent kit chooses who reviews it (themselves or the other). See
// reviewFlow.js.
const { Op } = require('sequelize');
const { TrainingKit, TrainingKitVersion, TrainingKitFile, Settings } = require('../models');
const { sequelize } = require('../config/database');
const { checkKitObjectives } = require('../utils/objectiveCheck');
const { aidsBlocking } = require('../utils/teachingAids');
const { renderKitDocument, renderKitPart } = require('../utils/trainingKitDoc');
const { fmtKitNo } = require('../utils/kitNo');
const { financeMissing } = require('../utils/trainingKitForms');
const { mediaMissing } = require('../utils/mediaFormDoc');
const { checkName, blockMessage } = require('../utils/marketingNames');
const { createReviewFlow, pmStatus, requirePM, adminSettings, adminSaveSettings, sendMail, commentBox, esc } = require('./reviewFlow');

const titleOf = (data) => String(data?.card?.name || '').trim().slice(0, 250) || null;

const FIN_LABEL = 'نموذج المالية للحقيبة';
const MEDIA_LABEL = 'نموذج التصميم الإعلامي للحقيبة';

// The media form in a kit: dates optional, the cost from the finance form.
const KIT_MEDIA = { datesOptional: true, costFromFinance: true };

// The kit's finance form (human resources, parts and materials — filled by
// the employee up to «الضيافة والبنود الأخرى») and media form are not
// approved with the kit: when a workshop request is sent from the approved
// kit, the finance form is issued to the manager as a financial request,
// and its approval opens the design request from the media form
// (workshopRequestController.issueFinance → financialRequestController).
//
// Both forms are required before a kit is sent (they are used for its
// workshops),
// and the objectives must follow the rules: each general objective written
// and detailed into two or more objectives, each a single measurable
// behaviour and not a manufacturing step (utils/objectiveCheck.js — the
// editor runs the same check). The marketing name is required and must not
// be the same as, or similar to, the name of a kit already sent
// (utils/marketingNames.js).
const checkSubmit = async (d) => {
  const oc = checkKitObjectives(d.data?.card);
  if (oc.blocking.length) {
    const first = oc.blocking.slice(0, 3).map(b => `• ${b.msg}`).join('\n');
    return { status: 400, message: 'Objectives need fixing', messageAr: `صحّح صياغة الأهداف قبل إرسال الحقيبة (${oc.blocking.length}):\n${first}` };
  }
  // «الوسائل التعليمية وأساليب التقديم»: evaluated after each workshop.
  const ab = aidsBlocking(d.data);
  if (ab.length) return { status: 400, message: 'Teaching aids needed', messageAr: ab[0] };
  const mname = String(d.data?.card?.marketingName || '').trim();
  if (!mname) return { status: 400, message: 'Marketing name required', messageAr: 'اختر المسمى التسويقي للحقيبة قبل إرسالها — يمكنك طلب 3 اقتراحات بالذكاء الاصطناعي بجانب الخانة' };
  const mc = await checkName(mname, await groupIds(d));
  if (mc.blocking) return { status: 409, message: 'Marketing name taken', messageAr: blockMessage(mc) };
  // «امتداد الأيام» (optional): the other day counts and why.
  const flex = d.data?.card?.flexDays;
  if (flex?.enabled) {
    const opts = (Array.isArray(flex.options) ? flex.options : []).map(Number).filter(n => Number.isInteger(n) && n > 0);
    if (!opts.length) return { status: 400, message: 'Flexible days incomplete', messageAr: 'حدد عدد الأيام الأخرى التي يمكن تقديم الحقيبة عليها (مثل 3 أو 5) أو ألغِ خيار «امتداد الأيام»' };
    if (String(flex.note || '').trim().length < 5) return { status: 400, message: 'Flexible days reason', messageAr: 'اكتب سبب امتداد الأيام وكيف تُحوَّل الحقيبة إلى عدد أيام أكثر أو أقل' };
  }
  // «منتج نهائي بأشكال مختلفة» (optional): the possible final looks, as designs.
  const vr = d.data?.variants;
  if (vr?.enabled) {
    const designs = (Array.isArray(vr.designs) ? vr.designs : []).filter(x => x && x.fileId);
    if (designs.length < 2) return { status: 400, message: 'Variant designs needed', messageAr: 'ارفع تصميمين على الأقل للأشكال النهائية المختلفة للمنتج (قسم «مخرجات البرنامج») أو ألغِ خيار «منتج نهائي بأشكال مختلفة»' };
  }
  // Attachments hosted online: checked again on sending — a link that no
  // longer opens for anyone can't count among the kit's attachments.
  const links = (Array.isArray(d.data?.attachments) ? d.data.attachments : [])
    .flatMap(a => (Array.isArray(a?.links) ? a.links : []).filter(l => l && l.url).map(l => ({ label: a.label, url: String(l.url) })));
  if (links.length > 30) return { status: 400, message: 'Too many links', messageAr: 'روابط المرفقات كثيرة (الحد 30) — احذف بعضها' };
  if (links.length) {
    const { checkLink } = require('../utils/linkCheck');
    const res = await Promise.all(links.map(l => checkLink(l.url).catch(() => ({ ok: false, reason: 'تعذّر التحقق' }))));
    const bad = links.map((l, i) => ({ ...l, r: res[i] })).filter(x => !x.r.ok);
    if (bad.length) {
      const list = bad.slice(0, 3).map(x => `• «${x.label}»: ${x.r.reason || 'الرابط لا يعمل'}`).join('\n');
      return { status: 400, message: 'Attachment link not working', messageAr: `رابط في مرفقات الحقيبة لا يعمل — أصلحه أو احذفه ثم أرسل:\n${list}` };
    }
  }
  const forms = d.data?.forms || {};
  const miss = [];
  if (financeMissing(forms.finance).length) miss.push(`«${FIN_LABEL}»`);
  if (mediaMissing(forms.media, KIT_MEDIA).length) miss.push(`«${MEDIA_LABEL}»`);
  if (!miss.length) return null;
  return { status: 400, message: 'Required forms are incomplete', messageAr: `أكمل ${miss.join(' و')} قبل إرسال الحقيبة — يُستخدمان عند إطلاق ورشة منها` };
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

// ── Temporary edit window (manager's switch; open unless closed) ──
// While open, employees may edit kits they already sent — under review or
// approved — and send them again as a new version for review.
const EDIT_WINDOW = 'training_kit_edit_window';
const readEditWindow = async () => {
  const s = await Settings.findByPk(EDIT_WINDOW);
  const v = s && s.value && typeof s.value === 'object' ? s.value : {};
  return { open: v.open !== false, by: v.by || null, at: v.at || null };
};
const editWindow = async () => (await readEditWindow()).open;

const categoryOf = (data) => (data?.card?.category === 'activity' ? 'activity' : 'training');

// ── Levels (models/TrainingKit.js) ──
const LEVEL_TOPICS = ['design', 'fabrication', 'programming', 'calculations', 'soldering', 'electronics', 'other'];
const LEVEL_TOPIC_AR = { design: 'التصميم', fabrication: 'التصنيع', programming: 'البرمجة', calculations: 'الحسابات', soldering: 'التلحيم', electronics: 'الإلكترونيات', other: 'أخرى' };
const rootIdOf = (d) => d.parentKitId || d.kitId;
// The ids of the kit's levels (the root and its levels) — one kit for the
// marketing name, the reviewer and the lists.
const groupIds = async (d) => {
  if (!d.parentKitId && !d.levelNo) return [d.kitId];
  const rows = await TrainingKit.findAll({ where: { [Op.or]: [{ kitId: rootIdOf(d) }, { parentKitId: rootIdOf(d) }] }, attributes: ['kitId'] });
  return rows.map(r => r.kitId);
};
const levelMeta = (d) => ({
  parentKitId: d.parentKitId || null, rootKitId: rootIdOf(d), levelNo: d.levelNo || null, groupNumber: d.groupNumber || null,
  levelTopic: d.levelTopic || null, levelTopicAr: d.levelTopic ? LEVEL_TOPIC_AR[d.levelTopic] || d.levelTopic : null, levelName: d.levelName || null,
  groupReviewBy: d.groupReviewBy || null, groupReviewName: d.groupReviewName || null
});
const reviewHold = (by, name) => ({ reviewLockBy: by, reviewLockName: name || null, reviewLockAt: new Date(), reviewLockVia: 'مراجع الحقيبة المختار' });
const kitRefuse = (status, message, messageAr) => Object.assign(new Error(message), { status, messageAr });

// A new level: POST /mine { data, parentKitId, levelTopic, levelName?, rootTopic? }
// (the author of the kit). The first level added makes the kit itself
// level 1 (rootTopic = what it covers).
const beforeCreate = async (req, transaction) => {
  const b = req.body || {};
  if (!b.parentKitId) return null;
  const given = await TrainingKit.findOne({ where: { kitId: String(b.parentKitId), employeeId: req.employee.employeeId }, transaction });
  if (!given) throw kitRefuse(404, 'Kit not found', 'الحقيبة غير موجودة أو ليست من إعدادك');
  const root = given.parentKitId ? await TrainingKit.findByPk(given.parentKitId, { transaction, lock: transaction.LOCK.UPDATE }) : given;
  if (!root) throw kitRefuse(404, 'Kit not found', 'الحقيبة الأصلية غير موجودة');
  const topic = String(b.levelTopic || '');
  if (!LEVEL_TOPICS.includes(topic)) throw kitRefuse(400, 'Choose the level topic', 'اختر مجال المستوى الجديد (تصميم، تصنيع، برمجة…)');
  const name = String(b.levelName || '').trim().slice(0, 150) || null;
  if (topic === 'other' && !name) throw kitRefuse(400, 'Name the level', 'اكتب اسم المستوى عند اختيار «أخرى»');
  if (!root.levelNo) {
    const rootTopic = String(b.rootTopic || '');
    if (!LEVEL_TOPICS.includes(rootTopic)) throw kitRefuse(400, 'Choose the first level topic', 'اختر مجال المستوى الأول (الحقيبة الحالية)');
    await root.update({ levelNo: 1, levelTopic: rootTopic, levelName: String(b.rootName || '').trim().slice(0, 150) || null, groupNumber: root.kitNumber }, { transaction });
  }
  const [row] = await sequelize.query('SELECT COALESCE(MAX("levelNo"), 1) AS m FROM training_kits WHERE "parentKitId" = :id OR "kitId" = :id',
    { replacements: { id: root.kitId }, transaction, type: sequelize.QueryTypes.SELECT });
  return {
    noNumber: true,
    cols: { parentKitId: root.kitId, levelNo: Number(row?.m || 1) + 1, levelTopic: topic, levelName: name, groupNumber: root.kitNumber }
  };
};

const flow = createReviewFlow({
  Doc: TrainingKit,
  trash: true,
  // Sent kits reach the PM and the manager together; the manager can
  // approve directly (see reviewFlow.js).
  directManager: true,
  // «سحب الاعتماد»: the manager may withdraw an approval for changes.
  withdraw: true,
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
  editWindow,
  extraCols: (data) => ({ category: categoryOf(data) }),
  meta: (d) => ({ category: d.category || 'training', activityNote: d.activityNote || null, ...levelMeta(d) }),
  label: (d) => fmtKitNo(d),
  beforeCreate,
  // The kit with levels: not while its levels are there (each its own kit).
  beforeDelete: async (d) => {
    if (d.parentKitId) return null;
    const n = await TrainingKit.count({ where: { parentKitId: d.kitId } });
    return n ? { status: 409, message: 'The kit has levels', messageAr: `للحقيبة ${n === 1 ? 'مستوى آخر' : `${n} مستويات أخرى`} — احذفها أولًا، فالمستوى الأول هو الحقيبة الأصلية` } : null;
  },
  // Levels: the other levels of the kit (number, topic, status) — every
  // screen shows them together.
  extraFull: async (d) => {
    if (!d.parentKitId && !d.levelNo) return null;
    const rows = await TrainingKit.findAll({
      where: { [Op.or]: [{ kitId: rootIdOf(d) }, { parentKitId: rootIdOf(d) }] },
      attributes: ['kitId', 'kitNumber', 'levelNo', 'groupNumber', 'levelTopic', 'levelName', 'title', 'status', 'currentVersion', 'approvedVersion', 'approvedAt'],
      order: [['levelNo', 'ASC']]
    });
    return { levels: rows.map(r => ({ id: r.kitId, kitId: r.kitId, label: fmtKitNo(r), levelNo: r.levelNo, levelTopic: r.levelTopic, levelTopicAr: LEVEL_TOPIC_AR[r.levelTopic] || null, levelName: r.levelName, title: r.title, status: r.status, currentVersion: r.currentVersion, approvedVersion: r.approvedVersion, approvedAt: r.approvedAt, current: r.kitId === d.kitId })) };
  },
  // The reviewer chosen for one level (or version) is the kit's: the other
  // levels waiting now and every one sent later are held for them.
  onClaimed: async ({ doc, target, holderName }) => {
    const rootId = rootIdOf(doc);
    await TrainingKit.update({ groupReviewBy: target, groupReviewName: holderName || null }, { where: { kitId: rootId } });
    await TrainingKit.update(reviewHold(target, holderName), { where: { [Op.or]: [{ kitId: rootId }, { parentKitId: rootId }], status: 'pm_review', reviewLockBy: null } });
  },
  onReleased: async ({ doc, stage }) => {
    const rootId = rootIdOf(doc);
    await TrainingKit.update({ groupReviewBy: null, groupReviewName: null }, { where: { kitId: rootId } });
    await TrainingKit.update({ reviewLockBy: null, reviewLockName: null, reviewLockAt: null, reviewLockVia: null }, { where: { [Op.or]: [{ kitId: rootId }, { parentKitId: rootId }], status: 'pm_review', reviewLockBy: stage } });
  },
  onSubmitted: async ({ doc, transaction }) => {
    const root = doc.parentKitId ? await TrainingKit.findByPk(doc.parentKitId, { attributes: ['groupReviewBy', 'groupReviewName'], transaction }) : doc;
    if (root?.groupReviewBy) await doc.update(reviewHold(root.groupReviewBy, root.groupReviewName), { transaction });
  },
  // Sent again after an activity conversion with changes → done.
  onEvent: (type, { doc }) => {
    if (type !== 'submitted' || !doc.activityNote || !doc.activityNote.changes || doc.activityNote.resentAt) return;
    TrainingKit.update({ activityNote: { ...doc.activityNote, resentAt: new Date().toISOString() } }, { where: { kitId: doc.kitId } }).catch(() => {});
  },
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
    // The possible final looks of the product («منتج نهائي بأشكال مختلفة»).
    (data.variants?.enabled ? data.variants.designs || [] : []).forEach((x, i) => {
      const row = x && byId.get(x.fileId);
      if (row) add(`الأشكال النهائية للمنتج/شكل ${i + 1} - ${safeName(row.name)}`, row.content);
    });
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
    approvedNote: '<p>أصبحت الحقيبة متاحة في «الحقائب التدريبية» لاستخدامها في طلب ورشة لاحقًا. عند إرسال طلب ورشة منها يصدر نموذج المالية للحقيبة تلقائيًا إلى المدير للاعتماد، وباعتماده يُفتح طلب تصميم الإعلان للمشرف العام على الإعلام.</p>'
  }
});

// ── «تحويل إلى حقيبة أنشطة» (PM / manager, while reviewing) ──
// body { reason, changes? }. The kit (its draft and the version under
// review) becomes an activity kit and the author is told why. With
// changes, it also goes back to the author for them — like «إعادة
// للموظف»: it can't be approved until they are made and it is sent again.
const refuse = (status, message, messageAr) => Object.assign(new Error(message), { status, messageAr });
const withCategory = (data) => (data && data.card ? { ...data, card: { ...data.card, category: 'activity' } } : data);
const activityFor = (role) => async (req, res) => {
  try {
    const reason = String(req.body?.reason || '').trim().slice(0, 2000);
    const changes = String(req.body?.changes || '').trim().slice(0, 4000);
    if (reason.length < 5) return res.status(400).json({ message: 'Write the reason', messageAr: 'اكتب سبب التحويل إلى حقيبة أنشطة — يصل لمُعدّ الحقيبة' });
    const reviewer = role === 'pm'
      ? { name: req.employee.name, id: req.employee.employeeId }
      : { name: req.admin.fullName || req.admin.username || 'المدير', id: req.admin.adminId };
    // Only while it waits for this reviewer, and not while the other holds it.
    const can = (k) => !!k && (role === 'pm'
      ? k.status === 'pm_review' && k.reviewLockBy !== 'manager'
      : k.status === 'manager_review' || (k.status === 'pm_review' && k.reviewLockBy !== 'pm'));
    const guard = (k) => {
      if (!k) throw refuse(404, 'Not found', 'الحقيبة غير موجودة');
      if (!can(k)) throw refuse(409, 'Not waiting for your review', k.reviewLockBy ? `الحقيبة قيد المراجعة عند ${k.reviewLockBy === 'pm' ? 'إدارة المشاريع' : 'المدير'}` : 'الحقيبة ليست بانتظار مراجعتك');
    };
    const d = await flow._reviewDoc(req.params.id);
    guard(d);
    if (d.category === 'activity' && !changes) throw refuse(409, 'Already an activity kit', 'الحقيبة حقيبة أنشطة بالفعل — اكتب التعديلات المطلوبة إن أردت إعادتها');
    const note = { by: reviewer.name, role, reason, changes: changes || null, from: d.category || 'training', at: new Date().toISOString(), seenAt: null, resentAt: null };
    await sequelize.transaction(async (transaction) => {
      const fresh = await TrainingKit.findByPk(d.kitId, { transaction, lock: transaction.LOCK.UPDATE });
      guard(fresh);
      const v = await TrainingKitVersion.findOne({ where: { kitId: d.kitId, versionNumber: fresh.currentVersion }, transaction });
      if (v) await v.update({ data: withCategory(v.data) }, { transaction });
      await fresh.update({ data: withCategory(fresh.data), category: 'activity', activityNote: note }, { transaction });
    });
    if (changes) {
      const comment = `حُوّلت الحقيبة إلى حقيبة أنشطة.\nالسبب: ${reason}\nالتعديلات المطلوبة: ${changes}`;
      await flow._decideOn({ d: await flow._reviewDoc(d.kitId), stage: role === 'pm' ? 'pm' : 'manager', decision: 'returned', comment, reviewer, guard });
    }
    const name = d.title || 'حقيبة تدريبية';
    sendMail('الحقائب التدريبية', d.author?.email, `حُوّلت حقيبتك إلى حقيبة أنشطة — ${name}`,
      `<p>مرحباً ${esc(d.author?.name)}،</p><p>حوّل <b>${esc(reviewer.name)}</b> حقيبتك <b>«${esc(name)}»</b> (${fmtKitNo(d)}) إلى <b>حقيبة أنشطة</b> أثناء مراجعتها.</p>
       ${commentBox('السبب:', reason)}${changes ? `${commentBox('التعديلات المطلوبة قبل الاعتماد:', changes)}<p>أُعيدت الحقيبة إليك: عدّلها ثم أعد إرسالها — لا تُعتمد قبل إجراء هذه التعديلات.</p>` : '<p>تستمر مراجعة الحقيبة كحقيبة أنشطة.</p>'}<p>تجد التفاصيل في «الحقائب التدريبية» بلوحة الموظف.</p>`);
    console.log(`kits ${fmtKitNo(d)} converted to an activity kit by ${role}${changes ? ' (returned for changes)' : ''}`);
    const fresh = await TrainingKit.findByPk(d.kitId);
    res.json({ ok: true, status: fresh.status, category: fresh.category, activityNote: fresh.activityNote, messageAr: changes ? 'حُوّلت إلى حقيبة أنشطة وأُعيدت لمُعدّها لإجراء التعديلات' : 'حُوّلت إلى حقيبة أنشطة وأُبلغ مُعدّها' });
  } catch (err) {
    if (err && err.status && err.messageAr) return res.status(err.status).json({ message: err.message, messageAr: err.messageAr });
    console.error('kits activity:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// The author read the conversion note.
const myActivitySeen = async (req, res) => {
  try {
    const d = await TrainingKit.findOne({ where: { kitId: req.params.id, employeeId: req.employee.employeeId } });
    if (!d || !d.activityNote) return res.status(404).json({ message: 'Not found', messageAr: 'لا توجد ملاحظة' });
    if (!d.activityNote.seenAt) await d.update({ activityNote: { ...d.activityNote, seenAt: new Date().toISOString() } });
    res.json({ ok: true });
  } catch (err) {
    console.error('kits activity seen:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// The author read the manager's «سحب الاعتماد» notes.
const myWithdrawalSeen = async (req, res) => {
  try {
    const d = await TrainingKit.findOne({ where: { kitId: req.params.id, employeeId: req.employee.employeeId } });
    if (!d || !d.withdrawal) return res.status(404).json({ message: 'Not found', messageAr: 'لا توجد ملاحظة' });
    if (!d.withdrawal.seenAt) await d.update({ withdrawal: { ...d.withdrawal, seenAt: new Date().toISOString() } });
    res.json({ ok: true });
  } catch (err) {
    console.error('kits withdrawal seen:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// Employee badge: activity conversions and withdrawn approvals not read yet.
const myActivityCount = async (req, res) => {
  try {
    const rows = await TrainingKit.findAll({ where: { employeeId: req.employee.employeeId }, attributes: ['activityNote', 'withdrawal'] });
    const activity = rows.filter(r => r.activityNote && !r.activityNote.seenAt).length;
    const withdrawn = rows.filter(r => r.withdrawal && !r.withdrawal.seenAt && !r.withdrawal.resentAt).length;
    res.json({ unseen: activity + withdrawn, activity, withdrawn });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

const adminEditWindow = async (req, res) => {
  try { res.json(await readEditWindow()); } catch (err) { console.error('kits edit window:', err); res.status(500).json({ message: 'Server error' }); }
};
const adminSaveEditWindow = async (req, res) => {
  try {
    const value = { open: req.body?.open === true, by: req.admin.fullName || req.admin.username || 'المدير', at: new Date().toISOString() };
    await Settings.upsert({ key: EDIT_WINDOW, value });
    console.log(`kits edit window ${value.open ? 'opened' : 'closed'} by admin ${req.admin.adminId}`);
    res.json(value);
  } catch (err) { console.error('kits edit window save:', err); res.status(500).json({ message: 'Server error' }); }
};

// ── Marketing name check (utils/marketingNames.js) ──
// The employee, as they type: POST /mine/:id/marketing-check { name }.
const myMarketingCheck = async (req, res) => {
  try {
    const d = await TrainingKit.findOne({ where: { kitId: req.params.id, employeeId: req.employee.employeeId }, attributes: ['kitId', 'parentKitId', 'levelNo'] });
    if (!d) return res.status(404).json({ message: 'Not found', messageAr: 'الحقيبة غير موجودة' });
    const r = await checkName(String(req.body?.name || '').slice(0, 200), await groupIds(d));
    res.json({ ...r, message: blockMessage(r) });
  } catch (err) { console.error('kits marketing check:', err); res.status(500).json({ message: 'Server error' }); }
};
// The reviewers (project manager, manager): the kit's current name.
const reviewMarketingCheck = async (req, res) => {
  try {
    const d = await TrainingKit.findByPk(req.params.id, { attributes: ['kitId', 'parentKitId', 'levelNo', 'data'] });
    if (!d) return res.status(404).json({ message: 'Not found', messageAr: 'الحقيبة غير موجودة' });
    const r = await checkName(d.data?.card?.marketingName, await groupIds(d));
    res.json({ ...r, message: blockMessage(r) });
  } catch (err) { console.error('kits marketing check:', err); res.status(500).json({ message: 'Server error' }); }
};

// PATCH /mine/:id/level { topic, name } — the level's topic / name (the author).
const myLevel = async (req, res) => {
  try {
    const d = await TrainingKit.findOne({ where: { kitId: req.params.id, employeeId: req.employee.employeeId } });
    if (!d || !d.levelNo) return res.status(404).json({ message: 'Not found', messageAr: 'المستوى غير موجود' });
    const b = req.body || {};
    const topic = String(b.levelTopic || b.topic || '');
    if (!LEVEL_TOPICS.includes(topic)) return res.status(400).json({ message: 'Invalid topic', messageAr: 'اختر مجال المستوى' });
    const name = String(b.levelName != null ? b.levelName : b.name || '').trim().slice(0, 150) || null;
    if (topic === 'other' && !name) return res.status(400).json({ message: 'Name the level', messageAr: 'اكتب اسم المستوى عند اختيار «أخرى»' });
    await d.update({ levelTopic: topic, levelName: name });
    res.json({ ok: true, ...levelMeta(d), label: fmtKitNo(d) });
  } catch (err) { console.error('kits level:', err); res.status(500).json({ message: 'Server error' }); }
};

// POST /mine/check-link { url } — an attachment whose content is online (a
// Drive / OneDrive / Canva / YouTube link…): checked that it opens for
// anyone before it counts among the kit's attachments.
const linkHits = new Map();
const checkLink = async (req, res) => {
  try {
    const id = req.employee.employeeId;
    const now = Date.now();
    const list = (linkHits.get(id) || []).filter(t => now - t < 10 * 60e3);
    if (list.length >= 40) return res.status(429).json({ message: 'Too many checks', messageAr: 'تحققات كثيرة — حاول بعد دقائق' });
    list.push(now);
    if (linkHits.size > 2000) linkHits.clear();
    linkHits.set(id, list);
    const r = await require('../utils/linkCheck').checkLink(req.body?.url);
    res.json({ ...r, checkedAt: new Date().toISOString() });
  } catch (err) {
    console.error('kit checkLink:', err);
    res.status(500).json({ message: 'Server error', messageAr: 'تعذّر التحقق من الرابط' });
  }
};

module.exports = {
  ...flow, pmStatus, requirePM, adminSettings, adminSaveSettings, myLevel, LEVEL_TOPIC_AR,
  pmActivity: activityFor('pm'), adminActivity: activityFor('manager'), myActivitySeen, myActivityCount, myWithdrawalSeen,
  adminEditWindow, adminSaveEditWindow, myMarketingCheck, reviewMarketingCheck, checkLink
};
