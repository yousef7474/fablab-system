// Workshop requests (طلب ورشة): the employee picks one of their approved
// training kits, fills the workshop's schedule / registration details and
// sends it through the shared review flow — project manager, then
// manager. The manager's approval creates the real Workshop in the
// workshops system. See reviewFlow.js.
//
// The manager's approval — when the kit becomes a workshop — also issues
// the kit's finance form as a financial request (issueFinance below): a
// draft for the section head, filled in from the kit and the workshop,
// which they check and send — project manager, then manager (who may edit
// the human resources). Its approval makes the design request from the
// kit's media form, a draft the section head sends to the admin page
// (financialRequestController.onApproved).
// A request only sent (still in review, returned, deleted) issues nothing.
const { literal } = require('sequelize');
const { WorkshopRequest, WorkshopRequestVersion, WorkshopRequestFile, TrainingKit, TrainingKitVersion, TrainingKitFile, Workshop, FinancialRequest, FinancialRequestFile, Employee, Settings, sequelize } = require('../models');
const { renderWorkshopRequestDocument, fmtWrNo, fmtKitNo } = require('../utils/workshopRequestDoc');
const { fmtReqNo } = require('../utils/financialRequestDoc');
const { financeMissing } = require('../utils/trainingKitForms');
const { itemsFromKit, aidsFromKit } = require('../utils/workshopObjectives');
const { goalAxes } = require('../utils/objectiveCheck');
const { createReviewFlow, sendMail, esc } = require('./reviewFlow');
const financeFlow = require('./financialRequestController');

const has = (v) => String(v == null ? '' : v).trim() !== '';
const num = (v) => (v === '' || v == null || !isFinite(+v) ? null : +v);
const int = (v) => { const n = num(v); return n == null ? null : Math.round(n); };

const titleOf = (data) => {
  const t = String(data?.title || '').trim();
  if (t) return t.slice(0, 250);
  const k = String(data?.kit?.kitTitle || '').trim();
  return k ? `ورشة من الحقيبة «${k}»`.slice(0, 250) : null;
};

// What the workshop needs to exist: a kit, a title, a presenter and a
// start date (the Workshop model's required columns).
const readyToSend = (data) => has(data?.kit?.kitId) && has(data?.title) && has(data?.presenter) && has(data?.startDate);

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

// The approved kit the request comes from (even if deleted since), and
// the workshop the approval created — for the printable document.
const prepare = async (data, doc) => {
  let kit = null;
  const kitId = data?.kit?.kitId;
  if (kitId) {
    const k = await TrainingKit.findByPk(kitId, { paranoid: false });
    if (k) {
      const v = k.approvedVersion ? await TrainingKitVersion.findOne({ where: { kitId, versionNumber: k.approvedVersion } }) : null;
      const d = (v && v.data) || k.data || {};
      const c = d.card || {};
      kit = {
        number: k.kitNumber,
        label: fmtKitNo(k),
        title: k.title,
        status: k.status,
        deleted: !!k.deletedAt,
        approvedAt: k.approvedAt,
        approvedVersion: k.approvedVersion,
        level: c.level,
        days: c.days,
        hours: c.hours,
        partMin: c.partMin,
        partMax: c.partMax,
        outputs: (d.outputs || []).map(o => o && o.name).filter(has)
      };
    }
  }
  let workshop = null;
  if (doc?.workshopId) {
    const w = await Workshop.findByPk(doc.workshopId, { attributes: ['workshopId', 'title', 'startDate', 'status', 'isPublic', 'isActive'] });
    if (w) workshop = w.toJSON();
  }
  return { kit, workshop };
};

// Only the author's own kit, and only once it has an approved version (an
// approved kit edited again under the edit window keeps its approved one).
const checkSubmit = async (doc, req) => {
  const kitId = doc.data?.kit?.kitId;
  const kit = kitId ? await TrainingKit.findOne({ where: { kitId, employeeId: req.employee.employeeId } }) : null;
  if (!kit) {
    return { status: 400, message: 'Choose one of your approved kits', messageAr: 'اختر حقيبة تدريبية معتمدة من حقائبك قبل إرسال الطلب' };
  }
  if (!kit.approvedVersion) {
    return { status: 409, message: 'The kit is not approved', messageAr: `الحقيبة ${fmtKitNo(kit)} غير معتمدة — لا يمكن طلب ورشة منها قبل اعتمادها` };
  }
  return null;
};

// ── The finance form, issued when the kit becomes a workshop ──

const ymd = (dt) => dt.toISOString().slice(0, 10);
const todayRiyadh = () => ymd(new Date(Date.now() + 3 * 3600e3));
const addDays = (s, n) => { const dt = new Date(`${s}T00:00:00Z`); dt.setUTCDate(dt.getUTCDate() + n); return ymd(dt); };
const clone = (v) => JSON.parse(JSON.stringify(v == null ? {} : v));

// The design brief: the kit's media form with the workshop's title, dates,
// times, seats and ages. The design is due a week before the start (today
// at the earliest); a workshop starting within two weeks is urgent.
const adFormFor = (media, d) => {
  const f = clone(media);
  if (has(d.title)) f.activity = String(d.title).trim();
  if (has(d.startDate)) {
    f.dateFrom = d.startDate;
    f.dateTo = has(d.endDate) ? d.endDate : d.startDate;
    const today = todayRiyadh();
    const due = addDays(d.startDate, -7);
    f.dueDate = due < today ? today : due;
    if (addDays(today, 14) >= d.startDate) f.urgency = 'مستعجل';
    else if (!has(f.urgency)) f.urgency = 'غير مستعجل';
  }
  if (has(d.startTime)) {
    f.timeFrom = d.startTime;
    f.dayPart = Number(String(d.startTime).slice(0, 2)) < 12 ? 'صباحًا' : 'مساءً';
  }
  if (has(d.endTime)) f.timeTo = d.endTime;
  if (int(d.maxParticipants)) f.beneficiaries = String(int(d.maxParticipants));
  if (has(d.minAge)) f.ageMin = String(d.minAge);
  if (has(d.maxAge)) f.ageMax = String(d.maxAge);
  f.cost = '';
  return f;
};

// Inside the manager's approval (the workshop is created in the same
// transaction): the approved kit version's finance form becomes a
// financial request at the manager (manager_review), with the
// registration fee (the workshop's price), the date it is needed by (the
// start date) and a justification filled in, and the design brief («طلب
// تصميم الإعلان») from the kit's media form — its images copied. Kits
// without a complete finance form (older ones) issue nothing: the employee
// can still send one by hand. `data` — the approved version's data.
const issueFinance = async ({ doc, data: wrData, employee, transaction }) => {
  if (doc.financeRequest?.id) {
    const still = await FinancialRequest.count({ where: { requestId: doc.financeRequest.id }, transaction });
    if (still) return;
  }
  const d = wrData || doc.data || {};
  const kit = await TrainingKit.findOne({ where: { kitId: d.kit?.kitId }, transaction });
  if (!kit || !kit.approvedVersion) return;
  const kv = await TrainingKitVersion.findOne({ where: { kitId: kit.kitId, versionNumber: kit.approvedVersion }, transaction });
  const kd = (kv && kv.data) || {};
  const fin = kd.forms?.finance;
  if (!fin || !fin.header || financeMissing(fin).length) return;
  const kitNo = fmtKitNo(kit);
  const wrNo = fmtWrNo(doc.requestNumber);
  const title = String(d.title || fin.header.title || kd.card?.name || '').trim();
  const data = clone(fin);
  data.v = data.v || 1;
  data.header = {
    ...data.header,
    title: title || data.header.title,
    requester: employee?.name || data.header.requester || '',
    startDate: has(d.startDate) ? d.startDate : (data.header.startDate || ''),
    endDate: has(d.endDate) ? d.endDate : (has(d.startDate) ? d.startDate : (data.header.endDate || '')),
    kitId: kit.kitId, kitNo, kitTitle: kd.card?.name || kit.title || ''
  };
  const price = num(d.price);
  // The income rate defaults to 30% as in the finance form (frModel).
  const pricing = data.pricing || {};
  data.pricing = { ...pricing, incomeRate: has(pricing.incomeRate) ? pricing.incomeRate : 30, ...(price != null ? { fee: String(price) } : {}) };
  const funding = data.funding || {};
  data.funding = {
    ...funding,
    neededBy: has(funding.neededBy) ? funding.neededBy : (has(d.startDate) ? d.startDate : ''),
    justification: has(funding.justification) ? funding.justification : `تنفيذ ورشة «${title}» من الحقيبة التدريبية المعتمدة ${kitNo} — طلب الورشة ${wrNo}.`
  };
  data.source = { kind: 'workshop', workshopRequestId: doc.requestId, wrNo, kitId: kit.kitId, kitNo };
  const media = kd.forms?.media;
  // The ad's axes are the kit's general objectives (objectiveCheck.goalAxes).
  const axes = media ? goalAxes(kd.card, media.axes) : [];
  const issued = { ...data, ad: media ? { wanted: 'yes', form: { ...adFormFor(media, d), ...(axes.length ? { axes } : {}), images: [] } } : { wanted: 'no' } };
  const fr = await financeFlow._issue({
    employeeId: doc.employeeId,
    data: issued,
    asDraft: true,
    note: `صدر تلقائيًا عند اعتماد طلب الورشة ${wrNo} من الحقيبة ${kitNo} وإنشاء الورشة.`,
    actorName: employee?.name || '',
    issuedVia: `طلب الورشة ${wrNo}`,
    transaction,
    // The media form's images, copied from the kit to the financial
    // request (the design request copies them again on approval).
    attach: async (frDoc, t) => {
      if (!media || !Array.isArray(media.images) || !media.images.length) return issued;
      const images = [];
      for (const im of media.images) {
        if (!im || !im.fileId) continue;
        const src = await TrainingKitFile.findOne({ where: { kitId: kit.kitId, fileId: im.fileId }, transaction: t });
        if (!src) continue;
        const row = await FinancialRequestFile.create({
          requestId: frDoc.requestId, kind: 'image', name: src.name, mime: src.mime, size: src.size, content: src.content, uploadedBy: doc.employeeId
        }, { transaction: t });
        images.push({ ...im, fileId: row.fileId, name: row.name, size: row.size, mime: row.mime || '' });
      }
      return { ...issued, ad: { ...issued.ad, form: { ...issued.ad.form, images } } };
    }
  });
  await doc.update({ financeRequest: { id: fr.requestId, no: fmtReqNo(fr.requestNumber) } }, { transaction });
  // The section head checks and sends it: an email once the approval is saved.
  const who = await Employee.findByPk(doc.employeeId, { attributes: ['name', 'email'], transaction });
  transaction.afterCommit(() => {
    if (!who?.email) return;
    sendMail('طلبات الصرف المالي', who.email, `نموذج المالية لورشة «${title}» جاهز للإرسال`.slice(0, 200),
      `<p>مرحباً ${esc(who.name || '')}،</p><p>اعتُمد طلب الورشة ${wrNo} وأُنشئت الورشة، وصدر <b>نموذج المالية</b> (${fmtReqNo(fr.requestNumber)}) من الحقيبة ${kitNo} معبأً ببيانات الورشة.</p>
       <p>افتح «الطلبات ← طلبات الصرف» في لوحة الموظف: راجعه ثم أرسله إلى مسؤول إدارة المشاريع، ثم يعتمده المدير. بعد اعتماده يصبح طلب التصميم جاهزًا لك.</p>`);
  });
};

// The manager's approval creates the workshop from the approved version,
// inside the same transaction (a failure leaves the request unapproved).
const onApproved = async ({ doc, version, reviewer, transaction }) => {
  const d = version.data || {};
  if (!readyToSend(d)) {
    const e = new Error('Workshop data incomplete');
    e.status = 400;
    e.messageAr = 'بيانات الورشة ناقصة (العنوان أو المقدم أو تاريخ البداية) — أعد الطلب للموظف لاستكمالها';
    throw e;
  }
  let photo = null;
  if (d.cover?.fileId) {
    const f = await WorkshopRequestFile.findOne({ where: { requestId: doc.requestId, fileId: d.cover.fileId }, transaction });
    if (f) photo = `data:${f.mime || 'image/jpeg'};base64,${Buffer.from(f.content).toString('base64')}`;
  }
  const origin = `أُنشئت من طلب الورشة ${fmtWrNo(doc.requestNumber)}${has(d.kit?.kitNo) ? ` — الحقيبة ${d.kit.kitNo}` : ''}`;
  // The kit's objectives (general → detailed) and teaching aids, to be
  // evaluated after the workshop (utils/workshopObjectives.js).
  let objectivesEval = null;
  if (has(d.kit?.kitId)) {
    const kit = await TrainingKit.findByPk(d.kit.kitId, { paranoid: false, transaction });
    const vn = Number(d.kit.approvedVersion) || kit?.approvedVersion;
    const kv = vn ? await TrainingKitVersion.findOne({ where: { kitId: d.kit.kitId, versionNumber: vn }, transaction }) : null;
    const kd = (kv && kv.data && kv.data.card) ? kv.data : kit?.data;
    const items = itemsFromKit(kd?.card, kd);
    if (items.length) objectivesEval = { items, aids: aidsFromKit(kd) };
  }
  const price = num(d.price);
  const workshop = await Workshop.create({
    title: String(d.title).trim(),
    description: has(d.description) ? d.description : null,
    presenter: String(d.presenter).trim(),
    assignedEmployeeId: doc.employeeId,
    startDate: d.startDate,
    endDate: has(d.endDate) ? d.endDate : null,
    startTime: has(d.startTime) ? d.startTime : null,
    endTime: has(d.endTime) ? d.endTime : null,
    totalHours: num(d.totalHours),
    content: has(d.content) ? d.content : null,
    objectives: has(d.objectives) ? d.objectives : null,
    photo,
    maxParticipants: int(d.maxParticipants),
    price: price == null ? 0 : price,
    status: 'upcoming',
    isActive: true,
    isPublic: d.isPublic !== false,
    isEducation: false,
    room: has(d.room) ? String(d.room).trim().slice(0, 120) : null,
    registrationEnabled: true,
    registrationForceOpen: false,
    notes: [origin, has(d.notes) ? String(d.notes).trim() : ''].filter(Boolean).join('\n'),
    color: '#1a56db',
    minAge: int(d.minAge),
    maxAge: int(d.maxAge),
    objectivesEval,
    createdById: reviewer.id
  }, { transaction });
  await doc.update({ workshopId: workshop.workshopId }, { transaction });
  // The kit is now a workshop: its finance form, a draft for the section head.
  const author = await Employee.findByPk(doc.employeeId, { attributes: ['employeeId', 'name'], transaction });
  await issueFinance({ doc, data: d, employee: author, transaction });
};

// Once (Settings flag): the finance forms an earlier version issued when a
// workshop request was only SENT — before it was approved and became a
// workshop — are removed (soft delete, recoverable from the database) and
// unlinked from their request; approving the request issues it again.
// Kept: those already approved, and those whose request was approved.
const EARLY_FINANCE_KEY = 'cleanup_early_kit_finance_v1';
const removeEarlyFinance = async () => {
  if (await Settings.findByPk(EARLY_FINANCE_KEY)) return;
  const frs = await FinancialRequest.findAll({ where: literal(`"FinancialRequest"."data"#>>'{source,kind}' = 'workshop'`) });
  const removed = [];
  const kept = [];
  for (const fr of frs) {
    const no = fmtReqNo(fr.requestNumber);
    const wrId = fr.data?.source?.workshopRequestId;
    const wr = wrId ? await WorkshopRequest.findByPk(wrId, { paranoid: false }) : null;
    if (fr.status === 'approved' || (wr && !wr.deletedAt && wr.status === 'approved')) { kept.push(no); continue; }
    await sequelize.transaction(async (transaction) => {
      await fr.destroy({ transaction });
      if (wr && wr.financeRequest?.id === fr.requestId) await wr.update({ financeRequest: null }, { transaction, hooks: false });
    });
    removed.push(`${no}${wr ? ` (${fmtWrNo(wr.requestNumber)} — ${wr.status})` : ''}`);
  }
  await Settings.upsert({ key: EARLY_FINANCE_KEY, value: { at: new Date().toISOString(), removed, kept } });
  console.log(`🧹 Early kit finance requests: removed ${removed.length}${removed.length ? ` [${removed.join(', ')}]` : ''}; kept ${kept.length}`);
};

const flow = createReviewFlow({
  Doc: WorkshopRequest,
  Version: WorkshopRequestVersion,
  File: WorkshopRequestFile,
  ID: 'requestId',
  NO: 'requestNumber',
  table: 'workshop_requests',
  lock: 'workshop-request-number',
  fmtNo: fmtWrNo,
  titleOf,
  fileIdsOf,
  validData: (data) => !!data.kit && typeof data.kit === 'object',
  readyToSend,
  checkSubmit,
  prepare,
  onApproved,
  meta: (doc) => ({ workshopId: doc.workshopId || null, financeRequest: doc.financeRequest || null }),
  // A workshop request has no separate parts — ?part= is a 404.
  render: (o) => (o.part ? null : renderWorkshopRequestDocument({ ...o, request: o.doc })),
  zip: ({ data, byId, add, safeName }) => {
    const row = data.cover?.fileId && byId.get(data.cover.fileId);
    if (row) add(`صورة الغلاف/${safeName(row.name)}`, row.content);
  },
  w: {
    m: true,
    the: 'الطلب',
    the_: 'طلب الورشة',
    a: 'طلب ورشة',
    one: 'طلب',
    your: 'طلبك لورشة',
    tab: 'الطلبات',
    mailTag: 'طلبات الورش',
    logTag: 'workshop-requests',
    zipName: 'workshop-request',
    notReady: 'اختر الحقيبة المعتمدة وأكمل عنوان الورشة والمقدم وتاريخ البداية قبل الإرسال',
    approvedNote: '<p>أُنشئت الورشة في نظام الورش التدريبية بفاب لاب، وتظهر للتسجيل حسب إعداد الظهور في الطلب.</p>'
  }
});

module.exports = flow;
module.exports.removeEarlyFinance = removeEarlyFinance;
