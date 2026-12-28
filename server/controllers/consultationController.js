// استشارات براءات الاختراع وأصالة الفكرة — consultations with the
// consultation engineer (chosen by the manager like the project manager;
// until then the employee named فوزي العيسى).
//
//   • The engineer sets his weekly schedule (days, time ranges, consultation
//     length, how early people can book, days off) from his dashboard.
//   • A beneficiary books a free slot on /consultation, remote or in
//     person, and gets a "received — reviewed within 3 working days" email.
//   • The engineer accepts (may switch the mode, adds a note that goes in
//     the email) or rejects with a reason (the email offers to book again).
//     An accepted remote consultation gets an online meeting with the
//     beneficiary as guest; an in-person one a consultation card whose QR
//     ("#" + 10 digits) is scanned at the attendance station.
const crypto = require('crypto');
const { Op } = require('sequelize');
const { Consultation, Employee, Settings, User, OnlineMeeting, OnlineMeetingGuest, ProjectSupportRequest, sequelize } = require('../models');
const { sendConsultationEmail, fmtNo, whenAr, dayAr, timeAr, TOPIC_AR } = require('../utils/consultationEmail');
const { canMail } = require('../utils/onlineMeetingEmail');
const meetings = require('./onlineMeetingController');

const SETTING = 'consultation_engineer';
const schedKey = (id) => `consultation_schedule:${id}`;
const photoKey = (id) => `consultation_photo:${id}`;
const TOPICS = ['patent_holder', 'patent_apply', 'originality'];
const MODES = ['remote', 'onsite'];
const OPEN = ['pending', 'accepted'];
const CHECKOUT_COOLDOWN = 15 * 60e3;
const PHOTO_MAX = 3 * 1024 * 1024;
const DAY_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const DEFAULT_TITLE = 'مستشار براءات الاختراع وأصالة الأفكار';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const origin = () => process.env.PUBLIC_APP_URL
  || (process.env.NODE_ENV === 'production' ? 'https://fablabsahsa.com' : 'http://localhost:3000');
const bad = (res, status, message, messageAr, extra = {}) => res.status(status).json({ message, messageAr, ...extra });
const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const latinDigits = (v) => String(v == null ? '' : v).replace(/[٠-٩]/g, ch => '٠١٢٣٤٥٦٧٨٩'.indexOf(ch)).replace(/[۰-۹]/g, ch => '۰۱۲۳۴۵۶۷۸۹'.indexOf(ch));
const cleanPhone = (v) => {
  const d = latinDigits(v).replace(/[^\d+]/g, '');
  const digits = d.replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15 ? (d.startsWith('+') ? `+${digits}` : digits) : '';
};
const isAdmin = (req) => !!req.admin;
const actor = (req) => (isAdmin(req)
  ? { type: 'admin', id: req.admin.adminId, name: req.admin.fullName || req.admin.username || 'الإدارة' }
  : { type: 'employee', id: req.employee.employeeId, name: req.employee.name });

// ─────────── time (Asia/Riyadh, no DST: +03:00) ───────────
const riyadhNow = (d = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Riyadh', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
  }).formatToParts(d);
  const get = (t) => parts.find(p => p.type === t)?.value;
  return { date: `${get('year')}-${get('month')}-${get('day')}`, minutes: (Number(get('hour')) % 24) * 60 + Number(get('minute')) };
};
const addDays = (date, n) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const weekday = (date) => new Date(`${date}T12:00:00Z`).getUTCDay();
const toMin = (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '')); return m && +m[1] < 24 && +m[2] < 60 ? (+m[1]) * 60 + (+m[2]) : null; };
const pad = (n) => String(n).padStart(2, '0');
const toHHMM = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
const startsAtOf = (date, time) => new Date(`${date}T${time}:00+03:00`);

// ─────────── the engineer ───────────
const consultant = async () => {
  const row = await Settings.findByPk(SETTING);
  const id = row?.value?.employeeId;
  if (id) {
    const e = await Employee.findByPk(id);
    if (e && e.isActive) return e;
  }
  return Employee.findOne({ where: { isActive: true, [Op.and]: [{ name: { [Op.iLike]: '%فوزي%' } }, { name: { [Op.iLike]: '%العيسى%' } }] } });
};
const isConsultant = async (employee) => {
  const c = await consultant();
  return !!(c && employee && c.employeeId === employee.employeeId);
};
const requireConsultant = async (req, res, next) => {
  try {
    if (!(await isConsultant(req.employee))) return bad(res, 403, 'Consultation engineer only', 'هذه الصفحة مخصصة لمهندس الاستشارات');
    next();
  } catch (err) {
    bad(res, 500, 'Server error', 'تعذّر التحقق من الصلاحية');
  }
};

// ─────────── schedule ───────────
const emptyDays = () => Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [d, []]));
const int = (v, def) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Math.round(Number(v)) : def);
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
// Reads a stored / sent schedule. With strict, returns { error } for the
// first problem (bad, reversed, overlapping or too-short ranges).
const readScheduleValue = (v = {}, { strict = false } = {}) => {
  const slotMin = clamp(int(v.slotMin, 60), 15, 240);
  const out = {
    slotMin,
    leadDays: clamp(int(v.leadDays, 3), 1, 30), // never the same day
    horizonDays: clamp(int(v.horizonDays, 45), 7, 120),
    days: emptyDays(),
    blocked: [],
    title: str(v.title, 120) || DEFAULT_TITLE,
    bio: str(v.bio, 1200)
  };
  for (let d = 0; d < 7; d++) {
    const list = Array.isArray(v.days?.[d]) ? v.days[d].slice(0, 8) : [];
    const ranges = [];
    for (const r of list) {
      const a = toMin(r?.from); const b = toMin(r?.to);
      if (a == null || b == null) { if (strict) return { error: `${DAY_AR[d]}: اكتب وقت البداية والنهاية` }; continue; }
      if (b <= a) { if (strict) return { error: `${DAY_AR[d]}: وقت النهاية يجب أن يكون بعد البداية` }; continue; }
      if (b - a < slotMin) { if (strict) return { error: `${DAY_AR[d]}: الفترة ${toHHMM(a)}–${toHHMM(b)} أقصر من مدة الاستشارة (${slotMin} دقيقة)` }; continue; }
      ranges.push({ from: toHHMM(a), to: toHHMM(b) });
    }
    ranges.sort((x, y) => toMin(x.from) - toMin(y.from));
    for (let i = 1; i < ranges.length; i++) {
      if (toMin(ranges[i].from) < toMin(ranges[i - 1].to)) {
        if (strict) return { error: `${DAY_AR[d]}: فترتان متداخلتان` };
        ranges.splice(i, 1); i--;
      }
    }
    out.days[d] = ranges;
  }
  out.blocked = [...new Set((Array.isArray(v.blocked) ? v.blocked : []).filter(x => DATE_RE.test(String(x))))].sort().slice(-200);
  return strict ? { value: out } : out;
};
const readSchedule = async (employeeId) => {
  const row = employeeId ? await Settings.findByPk(schedKey(employeeId)) : null;
  return readScheduleValue(row?.value || {});
};
const photoOf = async (employeeId) => {
  const row = employeeId ? await Settings.findByPk(photoKey(employeeId)) : null;
  return row?.value?.data ? `/consultations/public/photo?v=${encodeURIComponent(row.value.at || '1')}` : null;
};

const slotsFor = (sched, date) => {
  if (sched.blocked.includes(date)) return [];
  const out = [];
  for (const r of sched.days[weekday(date)] || []) {
    for (let s = toMin(r.from); s + sched.slotMin <= toMin(r.to); s += sched.slotMin) out.push({ start: toHHMM(s), end: toHHMM(s + sched.slotMin) });
  }
  return out;
};
const overlaps = (s, t) => s.start < t.endTime && s.end > t.startTime;
// Free slots from the first bookable day (today + leadDays) to the horizon.
const availability = async (employee, sched) => {
  const now = riyadhNow();
  const from = addDays(now.date, sched.leadDays);
  const to = addDays(now.date, sched.horizonDays);
  const taken = [
    ...(await Consultation.findAll({
      where: { consultantEmployeeId: employee.employeeId, status: OPEN, date: { [Op.between]: [from, to] } },
      attributes: ['date', 'startTime', 'endTime']
    })),
    // The consultant's approved execution-plan time and timed tasks.
    ...(await require('../utils/planSchedule').employeeBusy({ employeeId: employee.employeeId, from, to }))
  ];
  const days = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const slots = slotsFor(sched, date)
      .filter(s => !(date === now.date && toMin(s.start) <= now.minutes))
      .filter(s => !taken.some(t => t.date === date && overlaps(s, t)));
    if (slots.length) days.push({ date, slots });
  }
  return days;
};

// ─────────── public: /consultation ───────────
exports.publicInfo = async (req, res) => {
  try {
    const c = await consultant();
    if (!c) return res.json({ available: false });
    const sched = await readSchedule(c.employeeId);
    const base = {
      available: true,
      consultant: { name: c.name, title: sched.title, bio: sched.bio, photo: await photoOf(c.employeeId) },
      slotMin: sched.slotMin,
      leadDays: sched.leadDays
    };
    if (req.query.brief) return res.json(base);
    res.json({ ...base, days: await availability(c, sched), now: new Date().toISOString() });
  } catch (err) {
    console.error('consultation publicInfo:', err);
    bad(res, 500, 'Server error', 'تعذّر تحميل المواعيد');
  }
};

exports.publicPhoto = async (req, res) => {
  try {
    const c = await consultant();
    const row = c ? await Settings.findByPk(photoKey(c.employeeId)) : null;
    if (!row?.value?.data) return res.status(404).end();
    res.set('Content-Type', row.value.mime || 'image/jpeg');
    res.set('Cache-Control', 'public, max-age=86400');
    res.set('Cross-Origin-Resource-Policy', 'cross-origin');
    res.send(Buffer.from(row.value.data, 'base64'));
  } catch (err) {
    res.status(500).end();
  }
};

// A few requests per address per 10 minutes — the form is public.
const hits = new Map();
const limited = (req) => {
  // The proxy (Nginx) appends the real address last; earlier entries are the client's own.
  const ip = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.ip || '';
  const now = Date.now();
  const list = (hits.get(ip) || []).filter(t => now - t < 10 * 60e3);
  list.push(now);
  if (hits.size > 5000) hits.clear();
  hits.set(ip, list);
  return list.length > 8;
};

const newToken = () => crypto.randomBytes(18).toString('base64url');
const newCardCode = async (transaction) => {
  for (let i = 0; i < 20; i++) {
    const code = String(crypto.randomInt(1, 10)) + String(crypto.randomInt(0, 1e9)).padStart(9, '0');
    if (!(await Consultation.findOne({ where: { cardCode: code }, attributes: ['consultationId'], transaction }))) return code;
  }
  throw new Error('no free card code');
};

const readRequest = (b) => {
  const name = str(b.name, 120).replace(/\s+/g, ' ');
  if (name.length < 3) return { error: 'اكتب اسمك الكامل' };
  const nationalId = latinDigits(b.nationalId).replace(/\D/g, '');
  if (!/^\d{7,15}$/.test(nationalId)) return { error: 'رقم الهوية أو الإقامة غير صحيح' };
  const phone = cleanPhone(b.phone);
  if (!phone) return { error: 'رقم الجوال غير صحيح' };
  const email = str(b.email, 200).toLowerCase();
  if (!EMAIL_RE.test(email)) return { error: 'البريد الإلكتروني غير صحيح — عليه يصلك الرد' };
  const topic = TOPICS.includes(b.topic) ? b.topic : null;
  if (!topic) return { error: 'اختر موضوع الاستشارة' };
  const ideaTitle = str(b.ideaTitle, 200);
  if (ideaTitle.length < 3) return { error: 'اكتب عنوان فكرتك أو ابتكارك' };
  const ideaSummary = str(b.ideaSummary, 2000);
  if (ideaSummary.length < 20) return { error: 'صف فكرتك باختصار (20 حرفًا على الأقل)' };
  const mode = MODES.includes(b.mode) ? b.mode : null;
  if (!mode) return { error: 'اختر نوع الاستشارة: حضوري أو عن بعد' };
  if (!DATE_RE.test(String(b.date || '')) || toMin(b.startTime) == null) return { error: 'اختر موعد الاستشارة' };
  if (b.ack !== true) return { error: 'أكّد أن طلبك يخص براءات الاختراع أو أصالة الفكرة' };
  return {
    values: {
      name, nationalId, phone, email, entity: str(b.entity, 200) || null, topic,
      patentNumber: topic === 'patent_holder' ? (str(b.patentNumber, 80) || null) : null,
      ideaTitle, ideaSummary, mode, date: b.date, startTime: toHHMM(toMin(b.startTime))
    }
  };
};

exports.publicCreate = async (req, res) => {
  try {
    if (limited(req)) return bad(res, 429, 'Too many requests', 'طلبات كثيرة من هذا الجهاز — حاول بعد دقائق');
    const c = await consultant();
    if (!c) return bad(res, 409, 'No consultant', 'خدمة الاستشارات غير متاحة حاليًا');
    const { values: v, error } = readRequest(req.body || {});
    if (error) return bad(res, 400, 'Invalid request', error);
    const tail = v.phone.replace(/\D/g, '').slice(-9);
    const open = await Consultation.findOne({
      where: { status: OPEN, startsAt: { [Op.gt]: new Date() }, [Op.or]: [{ nationalId: v.nationalId }, { phone: { [Op.like]: `%${tail}` } }] }
    });
    if (open) return bad(res, 409, 'Open request exists', `لديك طلب استشارة قائم (${fmtNo(open.consultationNumber)}) — تابعه من الرابط المرسل إلى بريدك`);
    const sched = await readSchedule(c.employeeId);
    const row = await sequelize.transaction(async (transaction) => {
      await sequelize.query("SELECT pg_advisory_xact_lock(hashtext('consultation-booking'))", { transaction });
      const now = riyadhNow();
      if (v.date < addDays(now.date, sched.leadDays) || v.date > addDays(now.date, sched.horizonDays)) return null;
      const slot = slotsFor(sched, v.date).find(s => s.start === v.startTime);
      if (!slot || (v.date === now.date && toMin(slot.start) <= now.minutes)) return null;
      const clash = await Consultation.findOne({
        where: { consultantEmployeeId: c.employeeId, date: v.date, status: OPEN, startTime: { [Op.lt]: slot.end }, endTime: { [Op.gt]: slot.start } },
        transaction
      });
      if (clash) return null;
      const busy = await require('../utils/planSchedule').employeeBusy({ employeeId: c.employeeId, from: v.date, to: v.date });
      if (busy.some(t => overlaps(slot, t))) return null;
      const max = await Consultation.max('consultationNumber', { transaction });
      const user = await User.findOne({ where: { [Op.or]: [{ nationalId: v.nationalId }, { phoneNumber: v.phone }] }, attributes: ['userId'], transaction });
      return Consultation.create({
        ...v, requestedMode: v.mode, endTime: slot.end, startsAt: startsAtOf(v.date, slot.start), durationMin: sched.slotMin,
        consultationNumber: (Number(max) || 0) + 1, token: newToken(), cardCode: await newCardCode(transaction),
        consultantEmployeeId: c.employeeId, consultantName: c.name, userId: user?.userId || null
      }, { transaction });
    });
    if (!row) return bad(res, 409, 'Slot taken', 'هذا الموعد لم يعد متاحًا — اختر موعدًا آخر');
    const statusLink = `${origin()}/consultation/${row.token}`;
    try {
      if ((await sendConsultationEmail('received', row, { statusLink })) === 'sent') await row.update({ receivedEmailAt: new Date() });
    } catch (err) { console.error('consultation received email:', err?.response?.body || err.message); }
    sendConsultationEmail('new', row, { deskLink: `${origin()}/employee/dashboard` }, c.email)
      .catch(err => console.error('consultation engineer email:', err?.response?.body || err.message));
    res.status(201).json({ no: fmtNo(row.consultationNumber), token: row.token, statusLink, emailed: !!row.receivedEmailAt });
  } catch (err) {
    console.error('consultation publicCreate:', err);
    bad(res, 500, 'Server error', 'تعذّر إرسال الطلب');
  }
};

exports.publicStatus = async (req, res) => {
  try {
    const token = String(req.params.token || '');
    const c = /^[A-Za-z0-9_-]{20,40}$/.test(token) ? await Consultation.findOne({ where: { token } }) : null;
    if (!c) return bad(res, 404, 'Not found', 'الرابط غير صحيح أو انتهت صلاحيته');
    const accepted = c.status === 'accepted';
    const links = accepted && c.mode === 'remote' ? await meetings.linkedMeetingLinks(c.onlineMeetingId, c.meetGuestId) : null;
    const sched = await readSchedule(c.consultantEmployeeId);
    res.json({
      no: fmtNo(c.consultationNumber), status: c.status, name: c.name,
      consultant: { name: c.consultantName, title: sched.title, photo: await photoOf(c.consultantEmployeeId) },
      topic: c.topic, ideaTitle: c.ideaTitle, requestedMode: c.requestedMode, mode: c.mode,
      date: c.date, startTime: c.startTime, endTime: c.endTime, startsAt: c.startsAt, durationMin: c.durationMin,
      note: accepted ? c.note : null,
      reason: ['rejected', 'cancelled'].includes(c.status) ? c.reason : null,
      meetLink: links?.guestLink || null,
      card: accepted && c.mode === 'onsite' ? { code: `#${c.cardCode}` } : null,
      checkInAt: c.checkInAt, createdAt: c.createdAt, now: new Date().toISOString()
    });
  } catch (err) {
    console.error('consultation publicStatus:', err);
    bad(res, 500, 'Server error', 'تعذّر تحميل الطلب');
  }
};

// ─────────── the engineer's desk / the admin ───────────
// The project it was turned into (after the consultation): its number and stage.
const PROJECT_STAGE = (p) => {
  if (!p) return null;
  if (p.approvalStatus === 'review') return { key: 'review', label: 'بانتظار تأكيد المدير' };
  if (p.approvalStatus === 'rejected') return { key: 'rejected', label: 'لم يعتمده المدير' };
  if (p.approvalStatus === 'approved' && !p.followEmployeeId) return { key: 'assign', label: 'اعتمده المدير — بانتظار إسناده لموظف' };
  if (p.followStatus === 'success') return { key: 'done', label: `اكتمل — قصة نجاح (${p.followEmployeeName || 'الموظف'})` };
  if (['completed', 'closed'].includes(p.followStatus)) return { key: 'done', label: `اكتمل التنفيذ (${p.followEmployeeName || 'الموظف'})` };
  return { key: 'active', label: `قيد التنفيذ — يتابعه ${p.followEmployeeName || 'الموظف'}` };
};
const itemJson = (c, meetingMap = {}, guestMap = {}, projectMap = {}) => {
  const m = c.onlineMeetingId ? meetingMap[c.onlineMeetingId] : null;
  const g = c.meetGuestId ? guestMap[c.meetGuestId] : null;
  const p = c.projectRequestId ? projectMap[c.projectRequestId] : null;
  return {
    id: c.consultationId, no: fmtNo(c.consultationNumber), status: c.status,
    name: c.name, nationalId: c.nationalId, phone: c.phone, email: c.email, entity: c.entity, userId: c.userId,
    topic: c.topic, patentNumber: c.patentNumber, ideaTitle: c.ideaTitle, ideaSummary: c.ideaSummary,
    requestedMode: c.requestedMode, mode: c.mode, date: c.date, startTime: c.startTime, endTime: c.endTime,
    startsAt: c.startsAt, durationMin: c.durationMin, consultantName: c.consultantName,
    note: c.note, reason: c.reason, decidedAt: c.decidedAt, decidedByName: c.decidedByName, createdAt: c.createdAt,
    statusLink: `${origin()}/consultation/${c.token}`,
    onlineMeetingId: c.onlineMeetingId,
    meetLink: g ? meetings.guestLink(g) : null,
    hostUrl: m && m.status !== 'cancelled' ? meetings.meetUrl(m, m.hostName) : null,
    meetingRating: g?.rating || null, meetingComment: g?.comment || null,
    receivedEmailAt: c.receivedEmailAt, decisionEmailAt: c.decisionEmailAt, decisionWaAt: c.decisionWaAt,
    checkInAt: c.checkInAt, checkOutAt: c.checkOutAt,
    canEmail: canMail(c.email),
    past: new Date(c.startsAt).getTime() + c.durationMin * 60e3 < Date.now(),
    // pending: when the platform accepts it on its own (utils/autoAccept.js)
    autoAcceptAt: c.status === 'pending' && new Date(c.startsAt).getTime() > Date.now() ? require('../utils/autoAccept').windowOf(c.createdAt, c.startsAt).deadline : null,
    autoAccepted: !!c.autoAccepted,
    started: new Date(c.startsAt).getTime() <= Date.now(),
    project: c.projectRequestId ? {
      id: c.projectRequestId, at: c.projectAt, note: c.projectNote, by: c.projectBy,
      no: p ? `PSR-${String(p.requestNumber).padStart(3, '0')}` : null,
      stage: PROJECT_STAGE(p)
    } : null
  };
};
const withMeetings = async (rows) => {
  const mIds = rows.map(r => r.onlineMeetingId).filter(Boolean);
  const gIds = rows.map(r => r.meetGuestId).filter(Boolean);
  const pIds = rows.map(r => r.projectRequestId).filter(Boolean);
  const [ms, gs, ps] = await Promise.all([
    mIds.length ? OnlineMeeting.findAll({ where: { meetingId: mIds } }) : [],
    gIds.length ? OnlineMeetingGuest.findAll({ where: { guestId: gIds } }) : [],
    pIds.length ? ProjectSupportRequest.findAll({ where: { requestId: pIds }, attributes: ['requestId', 'requestNumber', 'approvalStatus', 'followEmployeeId', 'followEmployeeName', 'followStatus'] }) : []
  ]);
  const mm = Object.fromEntries(ms.map(m => [m.meetingId, m]));
  const gm = Object.fromEntries(gs.map(g => [g.guestId, g]));
  const pm = Object.fromEntries(ps.map(x => [x.requestId, x]));
  return rows.map(r => itemJson(r, mm, gm, pm));
};
const one = async (c) => (await withMeetings([c]))[0];

// Whose schedule / photo the request edits: the engineer himself, or (admin)
// the current engineer.
const ownerOf = async (req) => (isAdmin(req) ? consultant() : req.employee);

exports.consultantStatus = async (req, res) => {
  try {
    const yes = await isConsultant(req.employee);
    const pending = yes ? await Consultation.count({ where: { consultantEmployeeId: req.employee.employeeId, status: 'pending' } }) : 0;
    // Project support requests waiting for his review (he reviews them first).
    const supportPending = yes ? await ProjectSupportRequest.count({ where: { approvalStatus: ['draft', 'pending'] } }) : 0;
    res.json({ isConsultant: yes, pending, supportPending });
  } catch (err) {
    bad(res, 500, 'Server error', 'تعذّر التحقق');
  }
};

exports.list = async (req, res) => {
  try {
    const owner = await ownerOf(req);
    const where = isAdmin(req) ? {} : { consultantEmployeeId: req.employee.employeeId };
    const rows = await Consultation.findAll({ where, order: [['startsAt', 'ASC']], limit: 2000 });
    const sched = owner ? await readSchedule(owner.employeeId) : readScheduleValue({});
    const items = await withMeetings(rows);
    const upcoming = owner ? await availability(owner, sched) : [];
    res.json({
      consultations: items,
      consultant: owner ? { id: owner.employeeId, name: owner.name, title: sched.title, bio: sched.bio, photo: await photoOf(owner.employeeId) } : null,
      schedule: sched,
      freeSlots: upcoming.reduce((a, d) => a + d.slots.length, 0),
      nextFree: upcoming[0] ? { date: upcoming[0].date, start: upcoming[0].slots[0].start } : null,
      bookingLink: `${origin()}/consultation`
    });
  } catch (err) {
    console.error('consultation list:', err);
    bad(res, 500, 'Server error', 'تعذّر تحميل الاستشارات');
  }
};

exports.saveSchedule = async (req, res) => {
  try {
    const owner = await ownerOf(req);
    if (!owner) return bad(res, 409, 'No consultant', 'لم يُحدَّد مهندس الاستشارات بعد');
    const { value, error } = readScheduleValue(req.body || {}, { strict: true });
    if (error) return bad(res, 400, 'Invalid schedule', error);
    await Settings.upsert({ key: schedKey(owner.employeeId), value });
    const upcoming = await availability(owner, value);
    res.json({ schedule: value, freeSlots: upcoming.reduce((a, d) => a + d.slots.length, 0), nextFree: upcoming[0] ? { date: upcoming[0].date, start: upcoming[0].slots[0].start } : null });
  } catch (err) {
    console.error('consultation saveSchedule:', err);
    bad(res, 500, 'Server error', 'تعذّر حفظ الجدول');
  }
};

const IMAGE_SIG = [
  ['image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8],
  ['image/png', (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47],
  ['image/webp', (b) => b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP']
];
exports.savePhoto = async (req, res) => {
  try {
    const owner = await ownerOf(req);
    if (!owner) return bad(res, 409, 'No consultant', 'لم يُحدَّد مهندس الاستشارات بعد');
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const kind = IMAGE_SIG.find(([, ok]) => buf.length > 12 && ok(buf));
    if (!kind) return bad(res, 415, 'Not an image', 'ارفع صورة JPG أو PNG أو WebP');
    if (buf.length > PHOTO_MAX) return bad(res, 413, 'Too large', 'الصورة أكبر من 3 ميجابايت');
    const at = Date.now().toString(36);
    await Settings.upsert({ key: photoKey(owner.employeeId), value: { data: buf.toString('base64'), mime: kind[0], at } });
    res.json({ photo: await photoOf(owner.employeeId) });
  } catch (err) {
    console.error('consultation savePhoto:', err);
    bad(res, 500, 'Server error', 'تعذّر حفظ الصورة');
  }
};
exports.removePhoto = async (req, res) => {
  try {
    const owner = await ownerOf(req);
    if (owner) await Settings.destroy({ where: { key: photoKey(owner.employeeId) } });
    res.json({ photo: null });
  } catch (err) {
    bad(res, 500, 'Server error', 'تعذّر حذف الصورة');
  }
};

const loadOne = async (req, res) => {
  const id = String(req.params.id || '');
  const c = UUID_RE.test(id)
    ? await Consultation.findOne({ where: { consultationId: id, ...(isAdmin(req) ? {} : { consultantEmployeeId: req.employee.employeeId }) } })
    : null;
  if (!c) bad(res, 404, 'Not found', 'طلب الاستشارة غير موجود');
  return c;
};

// Sends the email that goes with the current status; stamps decisionEmailAt.
const KIND_OF = { pending: 'received', accepted: 'accepted', rejected: 'rejected', cancelled: 'cancelled' };
const mailFor = async (c, { modeChanged = false } = {}) => {
  const statusLink = `${origin()}/consultation/${c.token}`;
  let meetLink = null;
  if (c.status === 'accepted' && c.mode === 'remote') meetLink = (await meetings.linkedMeetingLinks(c.onlineMeetingId, c.meetGuestId))?.guestLink || null;
  try {
    const r = await sendConsultationEmail(KIND_OF[c.status], c, { statusLink, meetLink, bookLink: `${origin()}/consultation`, modeChanged });
    if (r === 'sent') {
      await c.update(c.status === 'pending' ? { receivedEmailAt: new Date() } : { decisionEmailAt: new Date() });
      if (meetLink && c.meetGuestId) await OnlineMeetingGuest.update({ inviteEmailAt: new Date() }, { where: { guestId: c.meetGuestId } });
    }
    return r;
  } catch (err) {
    console.error('consultation email:', err?.response?.body || err.message);
    return 'failed';
  }
};

// Accepts a pending consultation (the consultant, the admin page, or the
// platform after the 3-day review window — utils/autoAccept.js): the remote
// meeting, the status, the beneficiary's email. Returns the mail result.
const acceptConsultation = async (c, { mode, note = null, by, extra = {} }) => {
  let link = { meetingId: null, guestId: null };
  if (mode === 'remote') {
    const host = c.consultantEmployeeId ? await Employee.findByPk(c.consultantEmployeeId) : null;
    const r = await meetings.createLinkedMeeting({
      title: `استشارة: ${c.ideaTitle}`,
      description: `استشارة ${fmtNo(c.consultationNumber)} في براءات الاختراع وأصالة الأفكار\nالموضوع: ${TOPIC_AR[c.topic]}`,
      startsAt: c.startsAt, durationMin: c.durationMin,
      host: host || { employeeId: null, name: c.consultantName },
      guest: { name: c.name, email: c.email, phone: c.phone },
      source: 'consultation', sourceId: c.consultationId, createdBy: by
    });
    link = { meetingId: r.meeting.meetingId, guestId: r.guest.guestId };
  }
  await c.update({
    status: 'accepted', mode, note, reason: null, decidedAt: new Date(), decidedByType: by.type, decidedByName: by.name,
    onlineMeetingId: link.meetingId, meetGuestId: link.guestId, ...extra
  });
  return mailFor(c, { modeChanged: mode !== c.requestedMode });
};
exports.acceptConsultation = acceptConsultation;

exports.accept = async (req, res) => {
  try {
    const c = await loadOne(req, res);
    if (!c) return;
    if (c.status !== 'pending') return bad(res, 409, 'Already decided', 'تم البتّ في هذا الطلب مسبقًا');
    if (new Date(c.startsAt).getTime() <= Date.now()) return bad(res, 409, 'Time passed', 'انقضى موعد هذا الطلب — ارفضه مع ذكر السبب ليحجز المستفيد موعدًا جديدًا');
    const mode = MODES.includes(req.body?.mode) ? req.body.mode : c.requestedMode;
    const note = str(req.body?.note, 2000) || null;
    const mailed = await acceptConsultation(c, { mode, note, by: actor(req) });
    res.json({ ...(await one(c)), mailed });
  } catch (err) {
    console.error('consultation accept:', err);
    bad(res, 500, 'Server error', 'تعذّر قبول الطلب');
  }
};

const decline = (status) => async (req, res) => {
  try {
    const c = await loadOne(req, res);
    if (!c) return;
    const from = status === 'rejected' ? 'pending' : 'accepted';
    if (c.status !== from) return bad(res, 409, 'Wrong state', status === 'rejected' ? 'تم البتّ في هذا الطلب مسبقًا' : 'يُلغى الطلب المقبول فقط');
    const reason = str(req.body?.reason, 2000);
    if (reason.length < 3) return bad(res, 400, 'Reason required', status === 'rejected' ? 'اكتب سبب الرفض — يصل للمستفيد' : 'اكتب سبب الإلغاء — يصل للمستفيد');
    const by = actor(req);
    if (status === 'cancelled') await meetings.cancelLinkedMeeting(c.onlineMeetingId);
    await c.update({ status, reason, decidedAt: new Date(), decidedByType: by.type, decidedByName: by.name });
    const mailed = await mailFor(c);
    res.json({ ...(await one(c)), mailed });
  } catch (err) {
    console.error(`consultation ${status}:`, err);
    bad(res, 500, 'Server error', 'تعذّر حفظ القرار');
  }
};
exports.reject = decline('rejected');
exports.cancel = decline('cancelled');

// POST /desk/:id/to-project { projectTitle, description, supportTypes, note }
// After the consultation the engineer turns the idea into a project to
// execute, with his notes for the manager. It becomes a project support
// request waiting for the manager's confirmation (then assignment to an
// employee and the usual steps). Once per consultation.
exports.toProject = async (req, res) => {
  try {
    const c = await loadOne(req, res);
    if (!c) return;
    if (c.projectRequestId) return bad(res, 409, 'Already converted', 'حُوّلت هذه الفكرة للتنفيذ مسبقًا');
    if (c.status !== 'accepted') return bad(res, 409, 'Not accepted', 'تُحوَّل للتنفيذ الاستشارة المقبولة فقط');
    if (new Date(c.startsAt).getTime() > Date.now()) return bad(res, 409, 'Not held yet', 'حوّل الفكرة للتنفيذ بعد انعقاد الاستشارة');
    const projectTitle = str(req.body?.projectTitle, 300) || c.ideaTitle;
    if (projectTitle.length < 3) return bad(res, 400, 'Title required', 'اكتب عنوان المشروع');
    const description = str(req.body?.description, 5000);
    if (description.length < 20) return bad(res, 400, 'Description required', 'صف المشروع المطلوب تنفيذه (20 حرفًا على الأقل)');
    const note = str(req.body?.note, 4000);
    if (note.length < 5) return bad(res, 400, 'Notes required', 'اكتب ملاحظاتك للمدير — ما الذي يُنفَّذ ولماذا');
    if (!c.email || !c.phone || !c.nationalId) return bad(res, 409, 'Contact missing', 'بيانات المستفيد ناقصة (الهوية أو الجوال أو البريد)');
    // Claim the consultation first, so a double click makes one project.
    const now = new Date();
    const [claimed] = await Consultation.update({ projectAt: now, projectBy: req.employee.name, projectNote: note },
      { where: { consultationId: c.consultationId, projectRequestId: null, projectAt: null } });
    if (!claimed) return bad(res, 409, 'Already converted', 'حُوّلت هذه الفكرة للتنفيذ مسبقًا');
    let made;
    try {
      made = await require('./projectSupportRequestController').createFromConsultation({
        c, engineer: req.employee, projectTitle, description, supportTypes: req.body?.supportTypes, note, ref: fmtNo(c.consultationNumber)
      });
    } catch (e) {
      await Consultation.update({ projectAt: null, projectBy: null, projectNote: null }, { where: { consultationId: c.consultationId } });
      throw e;
    }
    await c.reload();
    await c.update({ projectRequestId: made.row.requestId });
    res.json({
      ...(await one(c)),
      messageAr: `حُوّلت الفكرة للتنفيذ (${made.no}) وأُحيلت للمدير ليؤكدها ويسندها لموظف${made.overQuota ? ' — تنبيه: للمستفيد طلب دعم آخر هذا العام، والقرار للمدير' : ''}`
    });
  } catch (err) {
    console.error('consultation toProject:', err);
    bad(res, 500, 'Server error', 'تعذّر تحويل الفكرة للتنفيذ');
  }
};

exports.resendEmail = async (req, res) => {
  try {
    const c = await loadOne(req, res);
    if (!c) return;
    const mailed = await mailFor(c, { modeChanged: c.status === 'accepted' && c.mode !== c.requestedMode });
    res.json({ ...(await one(c)), mailed });
  } catch (err) {
    bad(res, 500, 'Server error', 'تعذّر إرسال البريد');
  }
};

exports.logWhatsApp = async (req, res) => {
  try {
    const c = await loadOne(req, res);
    if (!c) return;
    await c.update({ decisionWaAt: new Date() });
    if (c.status === 'accepted' && c.meetGuestId) await OnlineMeetingGuest.update({ inviteWaAt: new Date() }, { where: { guestId: c.meetGuestId } });
    res.json(await one(c));
  } catch (err) {
    bad(res, 500, 'Server error', 'تعذّر الحفظ');
  }
};

// The manager chooses the engineer (like the project manager).
exports.adminSettings = async (req, res) => {
  try {
    const [row, c, employees] = await Promise.all([
      Settings.findByPk(SETTING),
      consultant(),
      Employee.findAll({ where: { isActive: true }, attributes: ['employeeId', 'name', 'section'], order: [['name', 'ASC']] })
    ]);
    res.json({ consultant: c ? { employeeId: c.employeeId, name: c.name } : null, chosen: !!row?.value?.employeeId, employees });
  } catch (err) {
    bad(res, 500, 'Server error', 'تعذّر التحميل');
  }
};
exports.adminSaveSettings = async (req, res) => {
  try {
    const id = String(req.body?.employeeId || '');
    const e = UUID_RE.test(id) ? await Employee.findByPk(id) : null;
    if (!e || !e.isActive) return bad(res, 400, 'Choose an active employee', 'اختر موظفًا نشطًا');
    await Settings.upsert({ key: SETTING, value: { employeeId: e.employeeId } });
    res.json({ consultant: { employeeId: e.employeeId, name: e.name }, chosen: true });
  } catch (err) {
    bad(res, 500, 'Server error', 'تعذّر الحفظ');
  }
};

// ─────────── attendance station: the consultation card ───────────
const scanInfo = (c) => ({
  no: fmtNo(c.consultationNumber), name: c.name, consultantName: c.consultantName, mode: c.mode,
  date: c.date, startTime: c.startTime, endTime: c.endTime, durationMin: c.durationMin, when: whenAr(c)
});
exports.scan = async (req, res) => {
  try {
    const raw = latinDigits(String(req.body?.code || '').trim());
    const m = /^FL:CONSULT:#?(\d{10})$/i.exec(raw) || /^#?(\d{10})$/.exec(raw);
    const c = m ? await Consultation.findOne({ where: { cardCode: m[1] } }) : null;
    if (!c) return bad(res, 404, 'No consultation', 'لم يتم العثور على استشارة بهذه البطاقة');
    const info = scanInfo(c);
    const deny = (messageAr, error) => bad(res, 403, error, messageAr, { name: c.name, consultation: info });
    if (c.status !== 'accepted') {
      return deny({ pending: 'طلب الاستشارة لم يُقبل بعد', rejected: 'طلب الاستشارة مرفوض', cancelled: 'الاستشارة ملغاة' }[c.status] || 'الاستشارة غير مقبولة', 'not_accepted');
    }
    if (c.mode === 'remote') return deny('هذه الاستشارة عن بعد — رابطها في بريد المستفيد', 'remote');
    const today = riyadhNow().date;
    if (c.date !== today) {
      return deny(`موعد الاستشارة مع ${c.consultantName} ليس اليوم — موعدها ${dayAr(c.date)} الساعة ${timeAr(c.startTime)}`, 'not_today');
    }
    const now = new Date();
    let action;
    if (!c.checkInAt) { await c.update({ checkInAt: now, checkOutAt: null }); action = 'checkin'; }
    else if (!c.checkOutAt) {
      if (now - new Date(c.checkInAt) < CHECKOUT_COOLDOWN) action = 'duplicate';
      else { await c.update({ checkOutAt: now }); action = 'checkout'; }
    } else action = 'already_done';
    res.json({ action, consultation: info, record: { checkInAt: c.checkInAt, checkOutAt: c.checkOutAt } });
  } catch (err) {
    console.error('consultation scan:', err);
    bad(res, 500, 'Server error', 'تعذّر المسح');
  }
};
exports.today = async (req, res) => {
  try {
    const date = riyadhNow().date;
    const rows = await Consultation.findAll({ where: { date, status: 'accepted', mode: 'onsite', checkInAt: { [Op.ne]: null } }, order: [['checkInAt', 'ASC']] });
    res.json({
      date,
      consultations: rows.map(c => ({
        id: c.consultationId, no: fmtNo(c.consultationNumber), name: c.name, phone: c.phone, consultantName: c.consultantName,
        appointmentTime: c.startTime, endTime: c.endTime, checkInAt: c.checkInAt, checkOutAt: c.checkOutAt,
        status: c.checkOutAt ? 'checked_out' : 'checked_in'
      }))
    });
  } catch (err) {
    bad(res, 500, 'Server error', 'تعذّر التحميل');
  }
};
exports.clearToday = async (req, res) => {
  try {
    const [count] = await Consultation.update({ checkInAt: null, checkOutAt: null }, { where: { date: riyadhNow().date, checkInAt: { [Op.ne]: null } } });
    res.json({ count });
  } catch (err) {
    bad(res, 500, 'Server error', 'تعذّر الحذف');
  }
};

exports.requireConsultant = requireConsultant;
exports.consultant = consultant;
exports._test = { readScheduleValue, slotsFor, addDays, weekday, riyadhNow, availability, readSchedule };
