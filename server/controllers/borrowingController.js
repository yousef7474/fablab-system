const { User, Borrowing, BorrowingFile, Employee, Admin, Notification, SectionAvailability } = require('../models');
const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const flowMail = require('../utils/borrowingFlowMail');
const { renderBorrowingDocument } = require('../utils/borrowingDoc');

// «الاستعارة» — the review chain:
//   the beneficiary describes the parts and picks a section (public form)
//   → section: the section's employees review it; they may forward it to
//     another section when the parts are not theirs, approve it
//     preliminarily, or reject it
//   → manager: final approval (or rejection)
//   → admin: hand-over — print the form, sign it with the beneficiary
//   → out: with the beneficiary (overdue warnings: utils/borrowingScheduler)
//   → closed: the admin documents the full return (or the request was
//     rejected / cancelled).
// Every step e-mails whoever is responsible next (utils/borrowingFlowMail).

// Phones with an Arabic keyboard type ١٠٩٩… (and Persian ۱۰۹۹…); spaces,
// dashes and a +966 prefix creep in too. Normalise before matching or
// saving, so a returning beneficiary is found instead of registered twice.
const digits = (v) => String(v == null ? '' : v).trim()
  .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
  .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
  .replace(/[\s()\-.]/g, '');
const phoneVariants = (p) => {
  const d = digits(p);
  if (!d) return [];
  const local = d.replace(/^(\+|00)?966/, '0').replace(/^5/, '05');
  return [...new Set([d, local, local.replace(/^0/, '+966'), local.replace(/^0/, '966')])];
};
const findUser = async ({ nationalId, phoneNumber, email }) => {
  const or = [];
  const id = digits(nationalId);
  if (id) or.push({ nationalId: id });
  const phones = phoneVariants(phoneNumber);
  if (phones.length) or.push({ phoneNumber: phones });
  const mail = String(email || '').trim().toLowerCase();
  if (mail) or.push({ email: { [Op.iLike]: mail } });
  return or.length ? User.findOne({ where: { [Op.or]: or } }) : null;
};
// Next free U#00000 id: the highest one, not the latest created (other
// sign-up paths number users too).
const nextUserId = async () => {
  const [[top]] = await sequelize.query(`SELECT MAX(CAST(SUBSTRING("userId" FROM 3) AS INTEGER)) AS n FROM users WHERE "userId" ~ '^U#[0-9]+$'`);
  let n = (Number(top?.n) || 0) + 1;
  let id = `U#${String(n).padStart(5, '0')}`;
  // eslint-disable-next-line no-await-in-loop
  while (await User.findByPk(id)) { n += 1; id = `U#${String(n).padStart(5, '0')}`; }
  return id;
};

// Check if user exists (reuse pattern from registrationController)
exports.checkUser = async (req, res) => {
  try {
    const id = digits(req.body?.identifier);
    if (!id) return res.json({ exists: false });
    const user = await User.findOne({
      where: {
        [Op.or]: [
          { nationalId: id },
          { phoneNumber: phoneVariants(id) }
        ]
      }
    });

    if (user) {
      return res.json({
        exists: true,
        user: {
          userId: user.userId,
          firstName: user.firstName,
          lastName: user.lastName,
          name: user.name,
          sex: user.sex,
          nationality: user.nationality,
          nationalId: user.nationalId,
          phoneNumber: user.phoneNumber,
          email: user.email
        }
      });
    }

    res.json({ exists: false });
  } catch (error) {
    console.error('Error checking user:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// ── Helpers ─────────────────────────────────────────────────────

class FlowError extends Error {
  constructor(status, message, messageAr) { super(message); this.status = status; this.messageAr = messageAr; }
}
const err = (status, en, ar) => new FlowError(status, en, ar);
const fail = (res, e, label) => {
  if (e instanceof FlowError) return res.status(e.status).json({ message: e.message, messageAr: e.messageAr });
  console.error(`borrowing ${label}:`, e);
  return res.status(500).json({ message: 'Server error', messageAr: 'تعذّر تنفيذ الطلب، حاول مرة أخرى' });
};
const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const SECTIONS = () => SectionAvailability.rawAttributes.section.values || [];
const riyadhToday = () => require('../utils/platformYear').riyadhToday();
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(v));
const dayDiff = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
const addDays = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const event = (type, by, role, note, extra = {}) => ({ type, at: new Date().toISOString(), by: by || null, role, note: note || null, ...extra });
const MAX_ITEMS = 30;
const MAX_PHOTOS = 6;
const MAX_PHOTO_BYTES = 6 * 1024 * 1024;
const MIME = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

const sectionsOf = (emp) => {
  const list = Array.isArray(emp?.sections) && emp.sections.length ? emp.sections : (emp?.section ? [emp.section] : []);
  return list.filter(s => SECTIONS().includes(s));
};
// The section's employees (who receive its borrowing requests).
const staffOf = async (section) => {
  const all = await Employee.findAll({ where: { isActive: true }, attributes: ['employeeId', 'name', 'email', 'section', 'sections'] });
  return all.filter(e => sectionsOf(e).includes(section));
};
const emailsOf = (list) => list.map(e => e.email).filter(Boolean);
const managerEmails = async () => (await Admin.findAll({ where: { role: 'manager', isActive: true }, attributes: ['email'] })).map(a => a.email).filter(Boolean);
const notifyManager = (title, body, tone = 'warn') => Notification.create({
  audience: 'manager', type: 'borrowing', title: String(title).slice(0, 300), body: body ? String(body).slice(0, 1000) : null, tone
}).catch(e => console.error('borrowing notification failed:', e.message));
const itemsText = (items) => items.map(i => `${i.name}${Number(i.quantity) > 1 ? ` ×${i.quantity}` : ''}`).join('، ');

const USER_ATTRS = ['userId', 'firstName', 'lastName', 'name', 'phoneNumber', 'email', 'nationalId', 'sex', 'nationality'];
// The list never carries the photos (the first version's base64 photo made
// every page heavy) — they load one by one from /files/:fileId.
const LIST_ATTRS = { exclude: ['componentPhotoBefore', 'componentPhotoAfter'] };
const FILE_ATTRS = ['fileId', 'kind', 'name', 'mime', 'size', 'uploadedBy', 'createdAt'];

const itemsOf = (b) => (Array.isArray(b.items) && b.items.length
  ? b.items
  : [{ key: 'legacy', name: b.componentDescription || '—', quantity: 1, notes: '' }]);
const shape = (row, { files = null } = {}) => {
  const b = row.toJSON ? row.toJSON() : row;
  return {
    ...b,
    items: itemsOf(b),
    legacyPhoto: !!b.hasLegacyPhoto,
    hasLegacyPhoto: undefined,
    files: files || (b.files || []).map(f => ({ ...f, content: undefined })),
    overdue: ['borrowed', 'overdue'].includes(b.status) && b.expectedReturnDate < riyadhToday()
  };
};
const legacyFlag = [sequelize.literal('("componentPhotoBefore" IS NOT NULL AND "componentPhotoBefore" <> \'\')'), 'hasLegacyPhoto'];
const listWhere = (where) => Borrowing.findAll({
  where,
  attributes: { ...LIST_ATTRS, include: [legacyFlag] },
  include: [{ model: User, as: 'user', attributes: USER_ATTRS }],
  order: [['createdAt', 'DESC']],
  limit: 1000
});
const getOne = async (id) => {
  const b = await Borrowing.findByPk(String(id), {
    attributes: { ...LIST_ATTRS, include: [legacyFlag] },
    include: [{ model: User, as: 'user', attributes: USER_ATTRS }, { model: BorrowingFile, as: 'files', attributes: FILE_ATTRS, separate: true, order: [['createdAt', 'ASC']] }]
  });
  if (!b) throw err(404, 'Not found', 'طلب الاستعارة غير موجود');
  return b;
};
// Update the row under a lock only if it is still at `stage`.
const advance = async (id, stage, patch) => sequelize.transaction(async (t) => {
  const b = await Borrowing.findByPk(String(id), { attributes: LIST_ATTRS, transaction: t, lock: t.LOCK.UPDATE });
  if (!b) throw err(404, 'Not found', 'طلب الاستعارة غير موجود');
  const stages = Array.isArray(stage) ? stage : [stage];
  if (!stages.includes(b.stage)) throw err(409, 'Already moved on', 'تغيّرت حالة الطلب — حدّث الصفحة');
  const p = typeof patch === 'function' ? patch(b) : patch;
  await b.update({ ...p, events: [...(b.events || []), ...(p.events || [])] }, { transaction: t });
  return b;
});

const nextId = async () => {
  const [[top]] = await sequelize.query(`SELECT MAX(CAST(SUBSTRING("borrowingId" FROM 3) AS INTEGER)) AS n FROM borrowings WHERE "borrowingId" ~ '^B#[0-9]+$'`);
  return `B#${String((Number(top?.n) || 0) + 1).padStart(5, '0')}`;
};

const cleanItems = (list) => {
  if (!Array.isArray(list) || !list.length) throw err(400, 'Add the parts', 'أضف القطع التي تحتاج استعارتها');
  if (list.length > MAX_ITEMS) throw err(400, 'Too many', `الحد الأقصى ${MAX_ITEMS} قطعة في الطلب الواحد`);
  return list.map((x, i) => {
    const name = str(x?.name, 200);
    if (!name) throw err(400, 'Name every part', `اكتب اسم القطعة رقم ${i + 1}`);
    const q = Math.round(Number(x?.quantity));
    return { key: `i${i + 1}`, name, quantity: Number.isFinite(q) && q >= 1 ? Math.min(q, 999) : 1, notes: str(x?.notes, 500) };
  });
};
const cleanPhoto = (dataUrl, i) => {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(String(dataUrl || ''));
  if (!m) throw err(400, 'Bad photo', `الصورة رقم ${i + 1} غير صالحة — استخدم JPG أو PNG`);
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length || buf.length > MAX_PHOTO_BYTES) throw err(400, 'Photo too large', `الصورة رقم ${i + 1} كبيرة جدًا`);
  return { mime: m[1], buf };
};

// Who may open a request: the admin page sees all; an employee sees their sections'.
const canSee = (req, b) => !!req.admin || sectionsOf(req.employee).includes(b.section)
  || (b.events || []).some(e => e.type === 'forwarded' && sectionsOf(req.employee).includes(e.from));

// ── Public ──────────────────────────────────────────────────────

// GET /sections — the sections a request can go to.
exports.sections = async (req, res) => {
  try {
    const all = await Employee.findAll({ where: { isActive: true }, attributes: ['section', 'sections'] });
    const covered = new Set(all.flatMap(sectionsOf));
    res.json({ sections: SECTIONS().map(s => ({ value: s, ar: flowMail.sectionAr(s), staffed: covered.has(s) })) });
  } catch (e) { fail(res, e, 'sections'); }
};

// POST /create
exports.createBorrowing = async (req, res) => {
  try {
    const b = req.body || {};
    const section = String(b.section || '');
    if (!SECTIONS().includes(section)) throw err(400, 'Pick the section', 'اختر القسم');
    const purpose = str(b.purpose, 3000);
    if (purpose.length < 5) throw err(400, 'Write the purpose', 'اكتب الغرض من الاستعارة');
    const items = cleanItems(b.items);
    const photos = (Array.isArray(b.photos) ? b.photos : []).slice(0, MAX_PHOTOS).map(cleanPhoto);
    const today = riyadhToday();
    let { borrowDate } = b;
    const { expectedReturnDate } = b;
    if (!isDay(borrowDate) || !isDay(expectedReturnDate)) throw err(400, 'Pick the dates', 'اختر تاريخ الاستلام وتاريخ الإرجاع');
    // A browser a few hours behind Riyadh may still say yesterday.
    if (borrowDate < today && dayDiff(borrowDate, today) <= 1) borrowDate = today;
    if (borrowDate < today) throw err(400, 'Date passed', 'تاريخ الاستلام مضى — اختر اليوم أو تاريخًا قادمًا');
    const span = dayDiff(borrowDate, expectedReturnDate);
    if (span < 1 || span > 30) throw err(400, 'Period 1–30 days', 'يجب أن تكون فترة الاستعارة بين 1 و 30 يومًا');
    const signature = str(b.signature, 200);
    if (!signature || !b.termsAccepted) throw err(400, 'Sign and accept the terms', 'وقّع ووافق على الشروط');

    let user;
    if (b.existingUserId) {
      user = await User.findByPk(String(b.existingUserId));
      if (!user) throw err(404, 'User not found', 'المستفيد غير موجود — ابحث مرة أخرى');
    } else {
      const { firstName, lastName, sex, nationality, nationalId, phoneNumber, email } = b;
      if (!str(firstName, 100) || !str(lastName, 100) || !digits(phoneNumber) || !str(email, 150)) {
        throw err(400, 'Personal information is required', 'أكمل البيانات الشخصية (الاسم والجوال والبريد)');
      }
      user = await findUser({ nationalId, phoneNumber, email });
      if (!user) {
        user = await User.create({
          userId: await nextUserId(),
          applicationType: 'Beneficiary',
          firstName: str(firstName, 100),
          lastName: str(lastName, 100),
          sex: ['Male', 'Female'].includes(sex) ? sex : null,
          nationality: nationality || null,
          nationalId: digits(nationalId) || null,
          phoneNumber: digits(phoneNumber),
          email: str(email, 150).toLowerCase(),
          name: `${str(firstName, 100)} ${str(lastName, 100)}`
        });
      }
    }

    const description = str(b.componentDescription, 3000);
    const row = await sequelize.transaction(async (t) => {
      await sequelize.query('SELECT pg_advisory_xact_lock(hashtext(\'borrowing_seq\'))', { transaction: t });
      const borrowingId = await nextId();
      const created = await Borrowing.create({
        borrowingId,
        userId: user.userId,
        section,
        purpose,
        componentDescription: [itemsText(items), description].filter(Boolean).join('\n').slice(0, 5000),
        items,
        photoCount: photos.length,
        borrowDate,
        expectedReturnDate,
        signature,
        termsAccepted: true,
        status: 'pending',
        stage: 'section',
        events: [event('created', `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.name, 'beneficiary')]
      }, { transaction: t });
      if (photos.length) {
        await BorrowingFile.bulkCreate(photos.map((p, i) => ({
          borrowingId, kind: 'request', name: `photo-${i + 1}.${MIME[p.mime]}`, mime: p.mime, size: p.buf.length, content: p.buf, uploadedBy: 'المستفيد'
        })), { transaction: t });
      }
      return created;
    });

    const staff = await staffOf(section);
    flowMail.toBeneficiary(user, row, 'received').catch(() => {});
    flowMail.toSection(emailsOf(staff), row, user).catch(() => {});
    // No one covers the section: the manager is told so the request isn't stranded.
    if (!staff.length) notifyManager(`${row.borrowingId} — طلب استعارة في قسم بلا مسؤول (${flowMail.sectionAr(section)})`, `${user.name || ''}: ${itemsText(items)}`);

    res.status(201).json({
      message: 'Borrowing request created successfully',
      messageAr: 'تم إرسال طلب الاستعارة بنجاح',
      borrowing: { borrowingId: row.borrowingId, userId: user.userId, section, borrowDate, expectedReturnDate, status: 'pending', stage: 'section' }
    });
  } catch (e) {
    if (e?.name === 'SequelizeUniqueConstraintError') {
      return res.status(409).json({
        message: 'This ID number, phone or email is already registered — search for it in the first step',
        messageAr: 'رقم الهوية أو الجوال أو البريد مسجّل مسبقًا — ابحث عنه في الخطوة الأولى بدل التسجيل من جديد'
      });
    }
    fail(res, e, 'create');
  }
};

// GET /user/:identifier — a beneficiary's own requests (public, by ID / phone).
exports.getMyBorrowings = async (req, res) => {
  try {
    const id = digits(req.params.identifier);
    if (!id) return res.json({ borrowings: [] });
    const user = await User.findOne({ where: { [Op.or]: [{ nationalId: id }, { phoneNumber: phoneVariants(id) }, { userId: String(req.params.identifier) }] } });
    if (!user) return res.json({ borrowings: [] });
    const borrowings = await Borrowing.findAll({
      where: { userId: user.userId },
      attributes: ['borrowingId', 'section', 'borrowDate', 'expectedReturnDate', 'actualReturnDate', 'status', 'stage', 'componentDescription'],
      order: [['createdAt', 'DESC']]
    });
    res.json({ borrowings });
  } catch (e) { fail(res, e, 'mine'); }
};

// ── Shared reads ────────────────────────────────────────────────

exports.get = async (req, res) => {
  try {
    const b = await getOne(req.params.id);
    if (!canSee(req, b)) throw err(403, 'Not your section', 'هذا الطلب لا يتبع قسمك');
    res.json({ borrowing: shape(b) });
  } catch (e) { fail(res, e, 'get'); }
};

exports.file = async (req, res) => {
  try {
    const f = await BorrowingFile.findByPk(String(req.params.fileId));
    if (!f) throw err(404, 'Not found', 'الملف غير موجود');
    const b = await Borrowing.findByPk(f.borrowingId, { attributes: ['borrowingId', 'section', 'events'] });
    if (!b || !canSee(req, b)) throw err(403, 'Not your section', 'هذا الطلب لا يتبع قسمك');
    res.set('Content-Type', f.mime || 'application/octet-stream');
    res.set('Cache-Control', 'private, max-age=86400');
    res.send(Buffer.from(f.content));
  } catch (e) { fail(res, e, 'file'); }
};

// The first version's single photo (base64 on the row).
exports.legacyPhoto = async (req, res) => {
  try {
    const b = await Borrowing.findByPk(String(req.params.id), { attributes: ['borrowingId', 'section', 'events', 'componentPhotoBefore'] });
    if (!b || !b.componentPhotoBefore) throw err(404, 'Not found', 'لا توجد صورة');
    if (!canSee(req, b)) throw err(403, 'Not your section', 'هذا الطلب لا يتبع قسمك');
    const m = /^data:([^;]+);base64,(.*)$/s.exec(b.componentPhotoBefore);
    res.set('Content-Type', m ? m[1] : 'image/jpeg');
    res.set('Cache-Control', 'private, max-age=86400');
    res.send(Buffer.from(m ? m[2] : b.componentPhotoBefore, 'base64'));
  } catch (e) { fail(res, e, 'legacy photo'); }
};

// ── Section (the section's employees, /api/borrowing/section) ───

exports.sectionList = async (req, res) => {
  try {
    const mine = sectionsOf(req.employee);
    if (!mine.length) return res.json({ borrowings: [], sections: [] });
    // Their sections' requests, and the ones they forwarded on (for the record).
    const rows = await listWhere({ [Op.or]: [{ section: mine }, sequelize.literal(`EXISTS (SELECT 1 FROM json_array_elements(COALESCE("Borrowing"."events", '[]'::json)) e WHERE e->>'type' = 'forwarded' AND e->>'from' IN (${mine.map(s => sequelize.escape(s)).join(',')}))`)] });
    res.json({ borrowings: rows.map(r => shape(r)), sections: mine });
  } catch (e) { fail(res, e, 'section list'); }
};

const mineAtSection = async (req) => {
  const b = await Borrowing.findByPk(String(req.params.id), { attributes: ['borrowingId', 'section', 'stage'] });
  if (!b) throw err(404, 'Not found', 'طلب الاستعارة غير موجود');
  if (!sectionsOf(req.employee).includes(b.section)) throw err(403, 'Not your section', 'هذا الطلب لا يتبع قسمك');
  if (b.stage !== 'section') throw err(409, 'Already reviewed', 'راجع القسم هذا الطلب مسبقًا');
  return b;
};

// POST /section/:id/forward { section, note }
exports.sectionForward = async (req, res) => {
  try {
    const cur = await mineAtSection(req);
    const to = String(req.body?.section || '');
    if (!SECTIONS().includes(to)) throw err(400, 'Pick the section', 'اختر القسم الذي تتوفر لديه القطع');
    if (to === cur.section) throw err(400, 'Same section', 'الطلب في هذا القسم أصلًا — اختر قسمًا آخر');
    const note = str(req.body?.note, 2000);
    if (note.length < 3) throw err(400, 'Write a note', 'اكتب ملاحظة لمسؤول القسم الآخر (لماذا حُوّل الطلب)');
    const by = req.employee.name;
    const from = cur.section;
    await advance(cur.borrowingId, 'section', { section: to, events: [event('forwarded', by, 'section', note, { from, to })] });
    const b = await getOne(cur.borrowingId);
    const staff = await staffOf(to);
    flowMail.toSection(emailsOf(staff), b, b.user, { forwardedFrom: from, by, note }).catch(() => {});
    flowMail.toBeneficiary(b.user, b, 'forwarded').catch(() => {});
    if (!staff.length) notifyManager(`${b.borrowingId} — حُوّل طلب استعارة إلى قسم بلا مسؤول (${flowMail.sectionAr(to)})`, note);
    res.json({ borrowing: shape(b), messageAr: `حُوّل الطلب إلى قسم ${flowMail.sectionAr(to)} وأُبلغ مسؤوله بالبريد` });
  } catch (e) { fail(res, e, 'forward'); }
};

// POST /section/:id/approve { note } — preliminary approval → the manager.
exports.sectionApprove = async (req, res) => {
  try {
    const cur = await mineAtSection(req);
    const note = str(req.body?.note, 2000) || null;
    const by = req.employee.name;
    await advance(cur.borrowingId, 'section', {
      stage: 'manager', sectionDecidedBy: by, sectionDecidedAt: new Date(), sectionNote: note,
      events: [event('section_approved', by, 'section', note)]
    });
    const b = await getOne(cur.borrowingId);
    flowMail.toManager(await managerEmails(), b, b.user, { by, note }).catch(() => {});
    notifyManager(`${b.borrowingId} — طلب استعارة بانتظار اعتمادك النهائي`, `${by} (${flowMail.sectionAr(b.section)}) وافق مبدئيًا · ${itemsText(itemsOf(b))}`);
    res.json({ borrowing: shape(b), messageAr: 'وافقت مبدئيًا — أُحيل الطلب للمدير للاعتماد النهائي' });
  } catch (e) { fail(res, e, 'section approve'); }
};

// POST /section/:id/reject { reason }
exports.sectionReject = async (req, res) => {
  try {
    const cur = await mineAtSection(req);
    const reason = str(req.body?.reason, 2000);
    if (reason.length < 3) throw err(400, 'Write the reason', 'اكتب سبب الرفض — يصل للمستفيد');
    const by = req.employee.name;
    await advance(cur.borrowingId, 'section', {
      stage: 'closed', status: 'rejected', rejectedStage: 'section', rejectionReason: reason,
      sectionDecidedBy: by, sectionDecidedAt: new Date(), events: [event('section_rejected', by, 'section', reason)]
    });
    const b = await getOne(cur.borrowingId);
    flowMail.toBeneficiary(b.user, b, 'rejected', { note: reason }).catch(() => {});
    res.json({ borrowing: shape(b), messageAr: 'رُفض الطلب وأُبلغ المستفيد بالسبب' });
  } catch (e) { fail(res, e, 'section reject'); }
};

// ── Manager (/api/borrowing/manager) ────────────────────────────

const mgrName = (req) => req.admin?.fullName || req.admin?.username || 'المدير';

// POST /manager/:id/approve { note } — final approval → the admin.
exports.managerApprove = async (req, res) => {
  try {
    const by = mgrName(req);
    const note = str(req.body?.note, 2000) || null;
    await advance(req.params.id, 'manager', {
      stage: 'admin', status: 'approved', managerDecidedBy: by, managerDecidedAt: new Date(), managerNote: note,
      approvedById: req.admin.adminId, approvedAt: new Date(), events: [event('manager_approved', by, 'manager', note)]
    });
    const b = await getOne(req.params.id);
    flowMail.toAdmin(b, b.user, { by, note }).catch(() => {});
    flowMail.toBeneficiary(b.user, b, 'approved', { note }).catch(() => {});
    staffOf(b.section).then(s => flowMail.stepToSection(emailsOf(s), b, b.user, 'manager_approved', { by, note })).catch(() => {});
    res.json({ borrowing: shape(b), messageAr: 'اعتُمد الطلب نهائيًا — أُحيل للإدارة للتسليم وأُبلغ المستفيد' });
  } catch (e) { fail(res, e, 'manager approve'); }
};

// POST /manager/:id/reject { reason }
exports.managerReject = async (req, res) => {
  try {
    const by = mgrName(req);
    const reason = str(req.body?.reason, 2000);
    if (reason.length < 3) throw err(400, 'Write the reason', 'اكتب سبب الرفض — يصل للمستفيد');
    await advance(req.params.id, 'manager', {
      stage: 'closed', status: 'rejected', rejectedStage: 'manager', rejectionReason: reason,
      managerDecidedBy: by, managerDecidedAt: new Date(), events: [event('manager_rejected', by, 'manager', reason)]
    });
    const b = await getOne(req.params.id);
    flowMail.toBeneficiary(b.user, b, 'rejected', { note: reason }).catch(() => {});
    staffOf(b.section).then(s => flowMail.stepToSection(emailsOf(s), b, b.user, 'manager_rejected', { by, note: reason })).catch(() => {});
    res.json({ borrowing: shape(b), messageAr: 'رُفض الطلب وأُبلغ المستفيد ومسؤول القسم' });
  } catch (e) { fail(res, e, 'manager reject'); }
};

// ── Admin page (/api/borrowing, admins and managers) ────────────

exports.list = async (req, res) => {
  try {
    const rows = await listWhere({});
    res.json({ borrowings: rows.map(r => shape(r)) });
  } catch (e) { fail(res, e, 'list'); }
};

const adminName = (req) => req.admin?.fullName || req.admin?.username || 'الإدارة';
// Nothing is printed or handed over before the manager's final approval
// (nor for a request the section or the manager rejected).
const printable = (b) => ['admin', 'out'].includes(b.stage) || b.status === 'returned' || (b.status === 'rejected' && b.rejectedStage === 'admin');

// GET /:id/document — the printable form (after the final approval).
exports.document = async (req, res) => {
  try {
    const b = await Borrowing.findByPk(String(req.params.id), { include: [{ model: User, as: 'user', attributes: USER_ATTRS }] });
    if (!b) throw err(404, 'Not found', 'طلب الاستعارة غير موجود');
    if (!printable(b)) {
      throw err(409, 'Not approved yet', 'يُطبع نموذج الاستعارة بعد الاعتماد النهائي من المدير');
    }
    const files = await BorrowingFile.findAll({ where: { borrowingId: b.borrowingId }, order: [['createdAt', 'ASC']] });
    const photos = files.filter(f => /^image\//.test(f.mime || '')).map(f => ({ kind: f.kind, src: `data:${f.mime};base64,${Buffer.from(f.content).toString('base64')}` }));
    if (b.componentPhotoBefore) photos.unshift({ kind: 'request', src: b.componentPhotoBefore });
    if (b.componentPhotoAfter) photos.push({ kind: 'return', src: b.componentPhotoAfter });
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.send(renderBorrowingDocument(b.toJSON(), b.user ? b.user.toJSON() : {}, photos));
  } catch (e) { fail(res, e, 'document'); }
};

// POST /:id/files?kind=handover|return|signed (raw image body)
exports.upload = async (req, res) => {
  try {
    const kind = ['handover', 'return', 'signed'].includes(req.query.kind) ? req.query.kind : null;
    if (!kind) throw err(400, 'Unknown kind', 'نوع الملف غير معروف');
    const b = await Borrowing.findByPk(String(req.params.id), { attributes: ['borrowingId', 'stage'] });
    if (!b) throw err(404, 'Not found', 'طلب الاستعارة غير موجود');
    if (!['admin', 'out'].includes(b.stage)) throw err(409, 'Not now', 'تُرفع الصور بعد الاعتماد النهائي وقبل إغلاق الطلب');
    const mime = String(req.headers['content-type'] || '').split(';')[0].trim();
    if (!/^image\//.test(mime) && !(kind === 'signed' && mime === 'application/pdf')) throw err(400, 'Images only', 'ارفع صورة (أو ملف PDF للنسخة الموقّعة)');
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || !buf.length) throw err(400, 'Empty file', 'الملف فارغ');
    if (buf.length > 15 * 1024 * 1024) throw err(400, 'Too large', 'الملف أكبر من 15 ميجابايت');
    const name = str(decodeURIComponent(String(req.headers['x-file-name'] || '')), 200) || `${kind}.${mime.split('/')[1] || 'jpg'}`;
    const f = await BorrowingFile.create({ borrowingId: b.borrowingId, kind, name, mime, size: buf.length, content: buf, uploadedBy: adminName(req) });
    await Borrowing.update({ photoCount: sequelize.literal('"photoCount" + 1') }, { where: { borrowingId: b.borrowingId } });
    res.status(201).json({ file: { fileId: f.fileId, kind, name, mime, size: f.size, uploadedBy: f.uploadedBy, createdAt: f.createdAt } });
  } catch (e) { fail(res, e, 'upload'); }
};

exports.removeFile = async (req, res) => {
  try {
    const f = await BorrowingFile.findByPk(String(req.params.fileId), { attributes: ['fileId', 'borrowingId', 'kind'] });
    if (!f || f.borrowingId !== String(req.params.id)) throw err(404, 'Not found', 'الملف غير موجود');
    if (f.kind === 'request') throw err(409, 'Beneficiary photo', 'صور المستفيد تبقى مع الطلب');
    const b = await Borrowing.findByPk(f.borrowingId, { attributes: ['stage'] });
    if (!['admin', 'out'].includes(b?.stage)) throw err(409, 'Closed', 'أُغلق الطلب — لا يمكن حذف صوره');
    await f.destroy();
    await Borrowing.update({ photoCount: sequelize.literal('GREATEST("photoCount" - 1, 0)') }, { where: { borrowingId: f.borrowingId } });
    res.json({ ok: true });
  } catch (e) { fail(res, e, 'remove file'); }
};

// POST /:id/handover { expectedReturnDate, note, signed } — the parts are
// handed over and the printed form is signed.
exports.handover = async (req, res) => {
  try {
    if (!req.body?.signed) throw err(400, 'Sign first', 'اطبع نموذج الاستعارة ووقّعه مع المستعير، ثم أكّد التوقيع');
    const today = riyadhToday();
    const by = adminName(req);
    const note = str(req.body?.note, 2000) || null;
    await advance(req.params.id, 'admin', (b) => {
      const ret = isDay(req.body?.expectedReturnDate) ? req.body.expectedReturnDate : b.expectedReturnDate;
      if (ret <= today) throw err(400, 'Return date passed', 'موعد الإرجاع يجب أن يكون بعد اليوم');
      if (dayDiff(today, ret) > 30) throw err(400, 'Max 30 days', `أقصى موعد للإرجاع ${addDays(today, 30)} (30 يومًا)`);
      return {
        stage: 'out', status: 'borrowed', borrowDate: today, expectedReturnDate: ret,
        handedOverBy: by, handedOverAt: new Date(), handoverNote: note,
        events: [event('handed_over', by, req.admin?.role === 'manager' ? 'manager' : 'admin', note)]
      };
    });
    const b = await getOne(req.params.id);
    flowMail.toBeneficiary(b.user, b, 'handed_over', { note }).catch(() => {});
    staffOf(b.section).then(s => flowMail.stepToSection(emailsOf(s), b, b.user, 'handed_over', { by, note })).catch(() => {});
    res.json({ borrowing: shape(b), messageAr: 'سُجّل التسليم — القطع الآن لدى المستعير' });
  } catch (e) { fail(res, e, 'handover'); }
};

// POST /:id/return { items: [{ key, returned, condition, note }], note } —
// the admin documents that every part came back.
exports.recordReturn = async (req, res) => {
  try {
    const by = adminName(req);
    const note = str(req.body?.note, 2000) || null;
    const got = new Map((Array.isArray(req.body?.items) ? req.body.items : []).map(x => [String(x?.key), x]));
    await advance(req.params.id, 'out', (b) => {
      const items = itemsOf(b).map(i => {
        const x = got.get(String(i.key)) || {};
        return { ...i, returned: !!x.returned, returnCondition: ['good', 'damaged', 'missing_parts'].includes(x.condition) ? x.condition : 'good', returnNote: str(x.note, 500) };
      });
      const missing = items.filter(i => !i.returned).map(i => i.name);
      if (missing.length) throw err(400, 'Not all returned', `لم تُؤكَّد إعادة: ${missing.join('، ')} — يُغلق الطلب عند إرجاع كل القطع`);
      if (items.some(i => i.returnCondition !== 'good') && !note && items.every(i => !i.returnNote)) {
        throw err(400, 'Describe the damage', 'اكتب ملاحظة عن القطع التالفة أو الناقصة');
      }
      return {
        stage: 'closed', status: 'returned', items, actualReturnDate: riyadhToday(),
        returnedByName: by, returnedAt: new Date(), returnNote: note, returnedById: req.admin.adminId,
        events: [event('returned', by, req.admin?.role === 'manager' ? 'manager' : 'admin', note)]
      };
    });
    const b = await getOne(req.params.id);
    flowMail.toBeneficiary(b.user, b, 'returned', { note }).catch(() => {});
    staffOf(b.section).then(s => flowMail.stepToSection(emailsOf(s), b, b.user, 'returned', { by, note })).catch(() => {});
    res.json({ borrowing: shape(b), messageAr: 'وُثّق إرجاع القطع كاملة وأُغلق الطلب' });
  } catch (e) { fail(res, e, 'return'); }
};

// POST /:id/cancel { reason } — approved but never collected.
exports.cancel = async (req, res) => {
  try {
    const by = adminName(req);
    const reason = str(req.body?.reason, 2000);
    if (reason.length < 3) throw err(400, 'Write the reason', 'اكتب سبب الإلغاء');
    await advance(req.params.id, 'admin', {
      stage: 'closed', status: 'rejected', rejectedStage: 'admin', rejectionReason: reason,
      events: [event('cancelled', by, req.admin?.role === 'manager' ? 'manager' : 'admin', reason)]
    });
    const b = await getOne(req.params.id);
    flowMail.toBeneficiary(b.user, b, 'rejected', { note: reason }).catch(() => {});
    staffOf(b.section).then(s => flowMail.stepToSection(emailsOf(s), b, b.user, 'cancelled', { by, note: reason })).catch(() => {});
    res.json({ borrowing: shape(b), messageAr: 'أُلغي الطلب وأُبلغ المستفيد' });
  } catch (e) { fail(res, e, 'cancel'); }
};

// Counts for the badges: { section, manager, admin, out, overdue }.
exports.counts = async (where = {}) => {
  const rows = await Borrowing.findAll({ where, attributes: ['stage', 'status', 'expectedReturnDate'], raw: true });
  const today = riyadhToday();
  const c = { section: 0, manager: 0, admin: 0, out: 0, overdue: 0 };
  rows.forEach(r => {
    if (c[r.stage] !== undefined) c[r.stage] += 1;
    if (r.stage === 'out' && r.expectedReturnDate < today) c.overdue += 1;
  });
  return c;
};
exports.adminCounts = async (req, res) => {
  try {
    const c = await exports.counts();
    res.json({ ...c, open: c.section + c.manager + c.admin + c.out });
  } catch (e) { fail(res, e, 'counts'); }
};
exports.sectionCounts = async (req, res) => {
  try {
    const mine = sectionsOf(req.employee);
    const c = mine.length ? await exports.counts({ section: mine }) : { section: 0, manager: 0, admin: 0, out: 0, overdue: 0 };
    res.json({ ...c, hasSection: mine.length > 0, open: c.section + c.manager + c.admin + c.out });
  } catch (e) { fail(res, e, 'section counts'); }
};

module.exports = exports;
