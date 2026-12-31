// «جلسات مع المدير» — in-person sessions with the manager, booked from a
// private link (not shown anywhere; the admin page shares it).
//
//   • The manager picks the dates he receives people on and the hours of
//     each date (no weekly days). Each session is 30 minutes, 30 minutes
//     apart; nothing may fall within 30 minutes of another session or of an
//     appointment in his schedule (kind 'busy', added by him or the admin
//     page). Official holidays of the year calendar are closed.
//   • A beneficiary fills in their details and the request, picks a free
//     slot — it is held at once, no other request can take it — and gets
//     "received — answered within 3 days".
//   • The admin page checks it against the manager's schedule and approves
//     it preliminarily (and tells the manager verbally), or rejects it.
//   • The manager approves it finally → the beneficiary's email with the
//     details and a QR code ("#" + 12 digits) shown at the entrance and
//     scanned at the attendance station — or rejects it.
//   • Reminders a day before and an hour before: the manager (email + his
//     notifications) and the beneficiary (email with the QR code) —
//     utils/managerSessionReminders.js. The desk can also send a reminder or
//     a message by hand, by email or WhatsApp (wa.me, from the staff's own
//     WhatsApp); everything sent is kept in the session's messages log.
const crypto = require('crypto');
const { Op } = require('sequelize');
const { ManagerSession, Settings, Admin, CalendarEvent, sequelize } = require('../models');
const { sendManagerSessionEmail, fmtNo, whenAr, dayAr, timeAr, TOPIC_AR } = require('../utils/managerSessionEmail');

const SETTING = 'manager_sessions';
const SLOT = 30; // the session
const GAP = 30; // between two sessions / appointments
const TOPICS = Object.keys(TOPIC_AR);
const OPEN = ['pending', 'admin_approved', 'approved'];
const CHECKOUT_COOLDOWN = 10 * 60e3;
const DAY_AR = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const DEFAULT_TITLE = 'مدير فاب لاب الأحساء';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const origin = () => process.env.PUBLIC_APP_URL
  || (process.env.NODE_ENV === 'production' ? 'https://fablabsahsa.com' : 'http://localhost:3000');
const bad = (res, status, message, messageAr, extra = {}) => res.status(status).json({ message, messageAr, ...extra });
const fail = (res, where) => (err) => { console.error(`managerSession ${where}:`, err); bad(res, 500, 'Server error', 'حدث خطأ في الخادم — حاول مرة أخرى'); };
const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const latinDigits = (v) => String(v == null ? '' : v).replace(/[٠-٩]/g, ch => '٠١٢٣٤٥٦٧٨٩'.indexOf(ch)).replace(/[۰-۹]/g, ch => '۰۱۲۳۴۵۶۷۸۹'.indexOf(ch));
const cleanPhone = (v) => {
  const d = latinDigits(v).replace(/[^\d+]/g, '');
  const digits = d.replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15 ? (d.startsWith('+') ? `+${digits}` : digits) : '';
};
const emailsIn = (v) => [...new Set(String(v || '').split(/[,;\s]+/).map(x => x.trim().toLowerCase()).filter(x => EMAIL_RE.test(x)))].slice(0, 8);
const actorOf = (req) => ({
  name: req.admin?.fullName || req.admin?.username || (req.admin?.role === 'manager' ? 'المدير' : 'الإدارة'),
  role: req.admin?.role === 'manager' ? 'manager' : 'admin'
});

// ─────────── time (Asia/Riyadh, +03:00) ───────────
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

// ─────────── settings: the private link, the schedule, the emails ───────────
const int = (v, def) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Math.round(Number(v)) : def);
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
// The schedule: the dates the manager receives people on, each with its
// hours — { 'YYYY-MM-DD': [{ from, to }] }. Past dates drop out; a date with
// no hours is not kept. strict → { error } for the first problem.
const MAX_DATES = 120;
const realDate = (d) => DATE_RE.test(String(d)) && new Date(`${d}T12:00:00Z`).toISOString().slice(0, 10) === d;
const dateLabel = (d) => `${DAY_AR[weekday(d)]} ${Number(d.slice(8))}/${Number(d.slice(5, 7))}`;
const readRanges = (list, label, strict) => {
  const ranges = [];
  for (const r of (Array.isArray(list) ? list.slice(0, 6) : [])) {
    const a = toMin(r?.from); const b = toMin(r?.to);
    if (a == null || b == null) { if (strict) return { error: `${label}: اكتب وقت البداية والنهاية` }; continue; }
    if (b <= a) { if (strict) return { error: `${label}: وقت النهاية يجب أن يكون بعد البداية` }; continue; }
    if (b - a < SLOT) { if (strict) return { error: `${label}: الفترة ${toHHMM(a)}–${toHHMM(b)} أقصر من مدة الجلسة (نصف ساعة)` }; continue; }
    ranges.push({ from: toHHMM(a), to: toHHMM(b) });
  }
  ranges.sort((x, y) => toMin(x.from) - toMin(y.from));
  for (let i = 1; i < ranges.length; i++) {
    if (toMin(ranges[i].from) < toMin(ranges[i - 1].to)) {
      if (strict) return { error: `${label}: فترتان متداخلتان` };
      ranges.splice(i, 1); i--;
    }
  }
  return { ranges };
};
const readSchedule = (v = {}, { strict = false } = {}) => {
  const out = { slotMin: SLOT, gapMin: GAP, leadDays: clamp(int(v.leadDays, 3), 1, 30), dates: {} };
  const src = v.dates && typeof v.dates === 'object' && !Array.isArray(v.dates) ? v.dates : {};
  const today = riyadhNow().date;
  const last = addDays(today, 366);
  let keys = Object.keys(src).filter(d => realDate(d) && d >= today && d <= last).sort();
  if (keys.length > MAX_DATES) {
    if (strict) return { error: `اختر ${MAX_DATES} تاريخًا على الأكثر` };
    keys = keys.slice(0, MAX_DATES);
  }
  for (const d of keys) {
    const { ranges, error } = readRanges(src[d], dateLabel(d), strict);
    if (error) return { error };
    if (ranges.length) out.dates[d] = ranges;
  }
  return strict ? { value: out } : out;
};
const newLinkToken = () => crypto.randomBytes(18).toString('base64url');
// Once: the old weekly schedule (days of the week + days off, open for
// horizonDays) becomes the dates it covered from today.
const fromWeekly = async (old) => {
  const today = riyadhNow().date;
  const to = addDays(today, clamp(int(old.horizonDays, 30), 7, 120));
  const off = new Set(Array.isArray(old.blocked) ? old.blocked : []);
  const closed = await holidays(today, to);
  const dates = {};
  for (let d = today; d <= to; d = addDays(d, 1)) {
    const list = old.days?.[weekday(d)];
    if (!off.has(d) && !closed.has(d) && Array.isArray(list) && list.length) dates[d] = list;
  }
  return readSchedule({ leadDays: old.leadDays, dates });
};
const loadSettings = async () => {
  const row = await Settings.findByPk(SETTING);
  let v = row?.value || {};
  if (!v.token) {
    v = { ...v, token: newLinkToken() };
    await Settings.upsert({ key: SETTING, value: v });
  }
  if (v.schedule && v.schedule.days && !v.schedule.dates) {
    v = { ...v, schedule: await fromWeekly(v.schedule) };
    await Settings.upsert({ key: SETTING, value: v });
  }
  return {
    token: v.token,
    schedule: readSchedule(v.schedule || {}),
    title: str(v.title, 120) || DEFAULT_TITLE,
    intro: str(v.intro, 1200),
    adminEmail: emailsIn(v.adminEmail).join(', '),
    managerEmail: emailsIn(v.managerEmail).join(', ')
  };
};
const saveSettings = async (patch) => {
  const row = await Settings.findByPk(SETTING);
  const value = { ...(row?.value || {}), ...patch };
  await Settings.upsert({ key: SETTING, value });
  return loadSettings();
};
const bookingLink = (S) => `${origin()}/manager-session/${S.token}`;
const statusLinkOf = (s) => `${origin()}/manager-session/request/${s.token}`;
const adminLink = () => `${origin()}/admin/dashboard`;
const managerAdmin = () => Admin.findOne({ where: { role: 'manager', isActive: true }, order: [['createdAt', 'ASC']] });
const managerName = (m) => m?.fullName || m?.username || 'المدير';
const keyOk = (S, key) => {
  const a = Buffer.from(String(key || '')); const b = Buffer.from(S.token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

// ─────────── slots and conflicts ───────────
const slotsFor = (sched, date, closed = new Set()) => {
  if (closed.has(date)) return [];
  const out = [];
  for (const r of sched.dates[date] || []) {
    for (let s = toMin(r.from); s + SLOT <= toMin(r.to); s += SLOT + GAP) out.push({ start: toHHMM(s), end: toHHMM(s + SLOT) });
  }
  return out;
};
// Another session or appointment within GAP minutes of [start, end).
const near = (a, b) => toMin(b.startTime) < toMin(a.end) + GAP && toMin(b.endTime) > toMin(a.start) - GAP;
const asSlot = (s) => ({ start: s.startTime, end: s.endTime });
const takenBetween = (from, to, { transaction, except } = {}) => ManagerSession.findAll({
  where: { status: OPEN, date: { [Op.between]: [from, to] }, ...(except ? { sessionId: { [Op.ne]: except } } : {}) },
  attributes: ['sessionId', 'sessionNumber', 'kind', 'name', 'date', 'startTime', 'endTime', 'status'],
  transaction
});
// Official holidays of the year calendar (التقويم السنوي) — closed days.
const holidays = async (from, to) => {
  const rows = await CalendarEvent.findAll({
    where: { category: 'holiday', startDate: { [Op.lte]: to }, [Op.or]: [{ endDate: { [Op.gte]: from } }, { endDate: null, startDate: { [Op.gte]: from } }] },
    attributes: ['startDate', 'endDate']
  });
  const out = new Set();
  for (const e of rows) {
    const end = e.endDate && e.endDate > e.startDate ? e.endDate : e.startDate;
    for (let d = e.startDate; d <= end && d <= to; d = addDays(d, 1)) if (d >= from) out.add(d);
  }
  return out;
};
// The manager's dates from the earliest bookable day (leadDays from today).
const availability = async (sched) => {
  const from = addDays(riyadhNow().date, sched.leadDays);
  const dates = Object.keys(sched.dates).filter(d => d >= from).sort();
  if (!dates.length) return [];
  const to = dates[dates.length - 1];
  const [taken, closed] = await Promise.all([takenBetween(from, to), holidays(from, to)]);
  const days = [];
  for (const date of dates) {
    const slots = slotsFor(sched, date, closed).filter(s => !taken.some(t => t.date === date && near(s, t)));
    if (slots.length) days.push({ date, slots });
  }
  return days;
};
const conflictText = (t) => (t.kind === 'busy' ? `موعد «${t.name}» ${timeAr(t.startTime)}–${timeAr(t.endTime)}` : `الجلسة ${fmtNo(t.sessionNumber)} (${t.name}) ${timeAr(t.startTime)}`);

// ─────────── public: /manager-session/:key ───────────
exports.publicInfo = async (req, res) => {
  try {
    const S = await loadSettings();
    if (!keyOk(S, req.params.key)) return bad(res, 404, 'Not found', 'الرابط غير صحيح أو انتهت صلاحيته');
    const m = await managerAdmin();
    res.json({
      available: true,
      manager: { name: managerName(m), title: S.title, intro: S.intro },
      slotMin: SLOT, gapMin: GAP, leadDays: S.schedule.leadDays,
      topics: TOPICS.map(k => ({ key: k, label: TOPIC_AR[k] })),
      days: await availability(S.schedule),
      now: new Date().toISOString()
    });
  } catch (err) { fail(res, 'publicInfo')(err); }
};

// A few requests per address per 10 minutes — the form is public.
const hits = new Map();
const limited = (req) => {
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
    const code = String(crypto.randomInt(1, 10)) + String(crypto.randomInt(0, 1e9)).padStart(9, '0') + String(crypto.randomInt(0, 100)).padStart(2, '0');
    if (!(await ManagerSession.findOne({ where: { cardCode: code }, attributes: ['sessionId'], transaction }))) return code;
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
  if (!topic) return { error: 'اختر موضوع الجلسة' };
  const subject = str(b.subject, 200);
  if (subject.length < 3) return { error: 'اكتب عنوان طلبك' };
  const details = str(b.details, 3000);
  if (details.length < 20) return { error: 'اكتب تفاصيل طلبك (20 حرفًا على الأقل)' };
  const attendees = int(b.attendees, 1);
  if (attendees < 1 || attendees > 5) return { error: 'عدد الحضور من 1 إلى 5' };
  if (!DATE_RE.test(String(b.date || '')) || toMin(b.startTime) == null) return { error: 'اختر موعد الجلسة' };
  if (b.ack !== true) return { error: 'أكّد أن الجلسة حضورية وأنك ستحضر في موعدها' };
  return {
    values: {
      name, nationalId, phone, email, entity: str(b.entity, 200) || null, jobTitle: str(b.jobTitle, 120) || null,
      topic, subject, details, attendees, date: b.date, startTime: toHHMM(toMin(b.startTime))
    }
  };
};

const mailLinks = async (S, s) => {
  const m = await managerAdmin();
  return { statusLink: s.token ? statusLinkOf(s) : null, bookLink: bookingLink(S), adminLink: adminLink(), managerName: managerName(m), managerTitle: S.title };
};

exports.publicCreate = async (req, res) => {
  try {
    if (limited(req)) return bad(res, 429, 'Too many requests', 'طلبات كثيرة من هذا الجهاز — حاول بعد دقائق');
    const S = await loadSettings();
    if (!keyOk(S, req.params.key)) return bad(res, 404, 'Not found', 'الرابط غير صحيح أو انتهت صلاحيته');
    const { values: v, error } = readRequest(req.body || {});
    if (error) return bad(res, 400, 'Invalid request', error);
    const tail = v.phone.replace(/\D/g, '').slice(-9);
    const open = await ManagerSession.findOne({
      where: { kind: 'booking', status: OPEN, startsAt: { [Op.gt]: new Date() }, [Op.or]: [{ nationalId: v.nationalId }, { phone: { [Op.like]: `%${tail}` } }] }
    });
    if (open) return bad(res, 409, 'Open request exists', `لديك طلب جلسة قائم (${fmtNo(open.sessionNumber)}) — تابعه من الرابط المرسل إلى بريدك`);
    const sched = S.schedule;
    const closed = await holidays(v.date, v.date);
    const row = await sequelize.transaction(async (transaction) => {
      // One booking at a time: the slot check and the insert never interleave.
      await sequelize.query("SELECT pg_advisory_xact_lock(hashtext('manager-session-booking'))", { transaction });
      const now = riyadhNow();
      if (v.date < addDays(now.date, sched.leadDays)) return null;
      const slot = slotsFor(sched, v.date, closed).find(s => s.start === v.startTime);
      if (!slot) return null;
      const taken = await takenBetween(v.date, v.date, { transaction });
      if (taken.some(t => near(slot, t))) return null;
      const max = await ManagerSession.max('sessionNumber', { transaction });
      return ManagerSession.create({
        ...v, kind: 'booking', status: 'pending', endTime: slot.end, startsAt: startsAtOf(v.date, slot.start), durationMin: SLOT,
        sessionNumber: (Number(max) || 0) + 1, token: newToken(), cardCode: await newCardCode(transaction)
      }, { transaction });
    });
    if (!row) return bad(res, 409, 'Slot taken', 'هذا الموعد لم يعد متاحًا — اختر موعدًا آخر');
    const L = await mailLinks(S, row);
    try {
      if ((await sendManagerSessionEmail('received', row, L)) === 'sent') await row.update({ receivedEmailAt: new Date() });
    } catch (err) { console.error('manager session received email:', err?.response?.body || err.message); }
    if (S.adminEmail) {
      sendManagerSessionEmail('new', row, L, S.adminEmail).catch(err => console.error('manager session admin email:', err?.response?.body || err.message));
    }
    res.status(201).json({ no: fmtNo(row.sessionNumber), token: row.token, statusLink: L.statusLink, emailed: !!row.receivedEmailAt });
  } catch (err) { fail(res, 'publicCreate')(err); }
};

exports.publicStatus = async (req, res) => {
  try {
    const token = String(req.params.token || '');
    const s = /^[A-Za-z0-9_-]{20,40}$/.test(token) ? await ManagerSession.findOne({ where: { token, kind: 'booking' } }) : null;
    if (!s) return bad(res, 404, 'Not found', 'الرابط غير صحيح أو انتهت صلاحيته');
    const S = await loadSettings();
    const m = await managerAdmin();
    const approved = s.status === 'approved';
    const closed = ['rejected', 'cancelled'].includes(s.status);
    res.json({
      no: fmtNo(s.sessionNumber), status: ['pending', 'admin_approved'].includes(s.status) ? 'review' : s.status,
      name: s.name, manager: { name: managerName(m), title: S.title },
      topic: s.topic, topicLabel: TOPIC_AR[s.topic] || '', subject: s.subject, attendees: s.attendees,
      date: s.date, startTime: s.startTime, endTime: s.endTime, startsAt: s.startsAt, durationMin: s.durationMin,
      note: approved ? s.note : null,
      reason: closed ? s.reason : null,
      bookLink: closed ? bookingLink(S) : null,
      card: approved ? { code: `#${s.cardCode}` } : null,
      checkInAt: s.checkInAt, createdAt: s.createdAt, now: new Date().toISOString()
    });
  } catch (err) { fail(res, 'publicStatus')(err); }
};

// ─────────── the admin page and the manager ───────────
const itemJson = (s, all = []) => {
  const open = OPEN.includes(s.status);
  const conflicts = open
    ? all.filter(t => t.sessionId !== s.sessionId && OPEN.includes(t.status) && t.date === s.date && near(asSlot(s), t)
      && !(s.kind === 'busy' && t.kind === 'busy')).map(conflictText)
    : [];
  return {
    id: s.sessionId, no: s.kind === 'busy' ? null : fmtNo(s.sessionNumber), kind: s.kind, status: s.status,
    name: s.name, nationalId: s.nationalId, phone: s.phone, email: s.email, entity: s.entity, jobTitle: s.jobTitle,
    topic: s.topic, topicLabel: TOPIC_AR[s.topic] || '', subject: s.subject, details: s.details, attendees: s.attendees,
    date: s.date, startTime: s.startTime, endTime: s.endTime, startsAt: s.startsAt, durationMin: s.durationMin,
    adminNote: s.adminNote, adminBy: s.adminBy, adminAt: s.adminAt,
    note: s.note, reason: s.reason, decidedAt: s.decidedAt, decidedByName: s.decidedByName, decidedByRole: s.decidedByRole,
    createdByName: s.createdByName, createdAt: s.createdAt,
    receivedEmailAt: s.receivedEmailAt, decisionEmailAt: s.decisionEmailAt, remindDayAt: s.remindDayAt, remindHourAt: s.remindHourAt,
    guestRemindDayAt: s.guestRemindDayAt, guestRemindHourAt: s.guestRemindHourAt,
    messages: (Array.isArray(s.messages) ? s.messages : []).slice(-60),
    checkInAt: s.checkInAt, checkOutAt: s.checkOutAt,
    statusLink: s.token ? statusLinkOf(s) : null,
    card: s.status === 'approved' && s.cardCode ? `#${s.cardCode}` : null,
    started: new Date(s.startsAt).getTime() <= Date.now(),
    past: new Date(s.startsAt).getTime() + s.durationMin * 60e3 < Date.now(),
    conflicts
  };
};

exports.list = async (req, res) => {
  try {
    const S = await loadSettings();
    const [rows, m, upcoming] = await Promise.all([
      ManagerSession.findAll({ order: [['startsAt', 'ASC']], limit: 5000 }),
      managerAdmin(),
      availability(S.schedule)
    ]);
    res.json({
      sessions: rows.map(s => itemJson(s, rows)),
      manager: { name: managerName(m), email: m?.email || null },
      settings: { title: S.title, intro: S.intro, adminEmail: S.adminEmail, managerEmail: S.managerEmail, mailEnabled: !!(process.env.SENDGRID_API_KEY && process.env.SENDGRID_FROM_EMAIL) },
      schedule: S.schedule,
      // Official holidays (closed) in the year ahead — the date picker greys them.
      closed: [...await holidays(riyadhNow().date, addDays(riyadhNow().date, 366))].sort(),
      bookingLink: bookingLink(S),
      freeSlots: upcoming.reduce((a, d) => a + d.slots.length, 0),
      nextFree: upcoming[0] ? { date: upcoming[0].date, start: upcoming[0].slots[0].start } : null,
      isManager: req.admin?.role === 'manager',
      canEditHours: ['manager', 'admin'].includes(req.admin?.role)
    });
  } catch (err) { fail(res, 'list')(err); }
};

exports.counts = async (req, res) => {
  try {
    const [pending, adminApproved] = await Promise.all([
      ManagerSession.count({ where: { kind: 'booking', status: 'pending' } }),
      ManagerSession.count({ where: { kind: 'booking', status: 'admin_approved' } })
    ]);
    res.json({ pending, adminApproved });
  } catch (err) { fail(res, 'counts')(err); }
};

// The manager chooses his dates and their hours.
exports.saveSchedule = async (req, res) => {
  try {
    const { value, error } = readSchedule(req.body || {}, { strict: true });
    if (error) return bad(res, 400, 'Invalid schedule', error);
    const S = await saveSettings({ schedule: value });
    const upcoming = await availability(S.schedule);
    res.json({ schedule: S.schedule, freeSlots: upcoming.reduce((a, d) => a + d.slots.length, 0), nextFree: upcoming[0] ? { date: upcoming[0].date, start: upcoming[0].slots[0].start } : null });
  } catch (err) { fail(res, 'saveSchedule')(err); }
};

// Emails, the title on the booking page, a new private link.
exports.saveSettingsReq = async (req, res) => {
  try {
    const b = req.body || {};
    const patch = {};
    if (b.title !== undefined) patch.title = str(b.title, 120);
    if (b.intro !== undefined) patch.intro = str(b.intro, 1200);
    for (const k of ['adminEmail', 'managerEmail']) {
      if (b[k] === undefined) continue;
      const list = emailsIn(b[k]);
      if (String(b[k]).trim() && !list.length) return bad(res, 400, 'Invalid email', k === 'adminEmail' ? 'بريد صفحة الإدارة غير صحيح' : 'بريد المدير غير صحيح');
      patch[k] = list.join(', ');
    }
    if (b.rotate === true) patch.token = newLinkToken();
    const S = await saveSettings(patch);
    res.json({ settings: { title: S.title, intro: S.intro, adminEmail: S.adminEmail, managerEmail: S.managerEmail }, bookingLink: bookingLink(S) });
  } catch (err) { fail(res, 'saveSettings')(err); }
};

const loadOne = async (req, res, kind = 'booking') => {
  const id = String(req.params.id || '');
  const s = UUID_RE.test(id) ? await ManagerSession.findOne({ where: { sessionId: id, kind } }) : null;
  if (!s) bad(res, 404, 'Not found', kind === 'busy' ? 'الموعد غير موجود' : 'طلب الجلسة غير موجود');
  return s;
};
const reply = async (res, s, extra = {}) => {
  const rows = await takenBetween(s.date, s.date);
  res.json({ ...itemJson(s, [s, ...rows]), ...extra });
};
// The email that goes with the current status; stamps it.
const KIND_OF = { pending: 'received', admin_approved: 'received', approved: 'approved', rejected: 'rejected', cancelled: 'cancelled' };
const mailFor = async (s) => {
  try {
    const S = await loadSettings();
    const r = await sendManagerSessionEmail(KIND_OF[s.status], s, await mailLinks(S, s));
    if (r === 'sent') await s.update(['pending', 'admin_approved'].includes(s.status) ? { receivedEmailAt: new Date() } : { decisionEmailAt: new Date() });
    return r;
  } catch (err) {
    console.error('manager session email:', err?.response?.body || err.message);
    return 'failed';
  }
};
// Another session / appointment near it now (a busy one added later).
const clashOf = async (s) => {
  const rows = await takenBetween(s.date, s.date, { except: s.sessionId });
  return rows.find(t => near(asSlot(s), t)) || null;
};

// Step 1 — the admin page: checked against the manager's schedule.
exports.preapprove = async (req, res) => {
  try {
    const s = await loadOne(req, res);
    if (!s) return;
    if (s.status !== 'pending') return bad(res, 409, 'Wrong state', 'تمت مراجعة هذا الطلب مسبقًا');
    if (new Date(s.startsAt).getTime() <= Date.now()) return bad(res, 409, 'Time passed', 'انقضى موعد هذا الطلب — ارفضه مع ذكر السبب');
    const clash = await clashOf(s);
    if (clash) return bad(res, 409, 'Conflict', `يتعارض مع ${conflictText(clash)} في جدول المدير (يلزم فاصل نصف ساعة) — ارفض الطلب مع ذكر السبب ليحجز المستفيد موعدًا آخر`);
    const by = actorOf(req);
    await s.update({ status: 'admin_approved', adminNote: str(req.body?.note, 2000) || null, adminBy: by.name, adminAt: new Date() });
    await reply(res, s);
  } catch (err) { fail(res, 'preapprove')(err); }
};

// Step 2 — the manager's final approval: the email with the QR code.
exports.approve = async (req, res) => {
  try {
    const s = await loadOne(req, res);
    if (!s) return;
    if (s.status !== 'admin_approved') return bad(res, 409, 'Wrong state', s.status === 'pending' ? 'يعتمده المدير بعد الموافقة المبدئية من صفحة الإدارة' : 'تم البتّ في هذا الطلب مسبقًا');
    if (new Date(s.startsAt).getTime() <= Date.now()) return bad(res, 409, 'Time passed', 'انقضى موعد هذا الطلب — ارفضه مع ذكر السبب');
    const clash = await clashOf(s);
    if (clash) return bad(res, 409, 'Conflict', `يتعارض مع ${conflictText(clash)} في جدولك (يلزم فاصل نصف ساعة)`);
    const by = actorOf(req);
    await s.update({ status: 'approved', note: str(req.body?.note, 2000) || null, reason: null, decidedAt: new Date(), decidedByName: by.name, decidedByRole: by.role });
    const mailed = await mailFor(s);
    await reply(res, s, { mailed });
  } catch (err) { fail(res, 'approve')(err); }
};

const decline = (status) => async (req, res) => {
  try {
    const s = await loadOne(req, res);
    if (!s) return;
    const from = status === 'rejected' ? ['pending', 'admin_approved'] : ['approved'];
    if (!from.includes(s.status)) return bad(res, 409, 'Wrong state', status === 'rejected' ? 'تم البتّ في هذا الطلب مسبقًا' : 'تُلغى الجلسة المعتمدة فقط');
    const reason = str(req.body?.reason, 2000);
    if (reason.length < 3) return bad(res, 400, 'Reason required', status === 'rejected' ? 'اكتب سبب الرفض — يصل للمستفيد' : 'اكتب سبب الإلغاء — يصل للمستفيد');
    const by = actorOf(req);
    await s.update({ status, reason, decidedAt: new Date(), decidedByName: by.name, decidedByRole: by.role });
    const mailed = await mailFor(s);
    await reply(res, s, { mailed });
  } catch (err) { fail(res, status)(err); }
};
exports.reject = decline('rejected');
exports.cancel = decline('cancelled');

exports.resendEmail = async (req, res) => {
  try {
    const s = await loadOne(req, res);
    if (!s) return;
    const mailed = await mailFor(s);
    await reply(res, s, { mailed });
  } catch (err) { fail(res, 'resendEmail')(err); }
};

// A reminder or a message to the beneficiary, sent by hand from the desk.
// channel 'email': sent here (the reminder email with the QR code, or the
// written text). channel 'whatsapp': the desk opened wa.me with the text —
// only logged here.
exports.message = async (req, res) => {
  try {
    const s = await loadOne(req, res);
    if (!s) return;
    const b = req.body || {};
    const channel = b.channel === 'whatsapp' ? 'whatsapp' : b.channel === 'email' ? 'email' : null;
    const kind = b.kind === 'reminder' ? 'reminder' : b.kind === 'custom' ? 'custom' : null;
    if (!channel || !kind) return bad(res, 400, 'Invalid message', 'اختر نوع الرسالة وطريقة الإرسال');
    const text = str(b.text, 2000);
    if (kind === 'custom' && text.length < 5) return bad(res, 400, 'Text required', 'اكتب نص الرسالة');
    const upcoming = new Date(s.startsAt).getTime() + s.durationMin * 60e3 > Date.now();
    if (kind === 'reminder' && !(s.status === 'approved' && upcoming)) return bad(res, 409, 'Not remindable', 'يُرسل التذكير للجلسات المعتمدة القادمة فقط');
    const by = actorOf(req);
    let result = 'opened';
    if (channel === 'email') {
      const S = await loadSettings();
      const L = await mailLinks(S, s);
      const { dayWordOf } = require('../utils/managerSessionReminders');
      const now = riyadhNow();
      try {
        result = kind === 'reminder'
          ? await sendManagerSessionEmail('guest_remind', s, { ...L, hour: false, dayWord: dayWordOf(s.date, now.date, addDays, dayAr) })
          : await sendManagerSessionEmail('custom', s, { ...L, text });
      } catch (err) {
        console.error('manager session message:', err?.response?.body || err.message);
        result = 'failed';
      }
    }
    const { logMessage } = require('../utils/managerSessionReminders');
    await logMessage(s.sessionId, { to: 'guest', channel, kind, auto: false, by: by.name, result, ...(kind === 'custom' ? { text: text.slice(0, 500) } : {}) });
    await s.reload();
    await reply(res, s, { mailed: channel === 'email' ? result : undefined });
  } catch (err) { fail(res, 'message')(err); }
};

// Another appointment in the manager's day (the admin page or the manager).
exports.addBusy = async (req, res) => {
  try {
    const b = req.body || {};
    const title = str(b.title, 200);
    if (title.length < 2) return bad(res, 400, 'Title required', 'اكتب عنوان الموعد');
    if (!DATE_RE.test(String(b.date || ''))) return bad(res, 400, 'Date required', 'اختر يوم الموعد');
    const a = toMin(b.startTime); const z = toMin(b.endTime);
    if (a == null || z == null || z <= a) return bad(res, 400, 'Bad time', 'وقت النهاية يجب أن يكون بعد البداية');
    const slot = { start: toHHMM(a), end: toHHMM(z) };
    const rows = await takenBetween(b.date, b.date);
    const clash = rows.find(t => t.kind === 'booking' && near(slot, t));
    if (clash) return bad(res, 409, 'Conflict', `يتعارض مع ${conflictText(clash)} — يلزم فاصل نصف ساعة. ألغِ الجلسة أو ارفضها أولًا إن لزم`);
    const by = actorOf(req);
    const s = await ManagerSession.create({
      kind: 'busy', status: 'approved', name: title, details: str(b.note, 1000) || null,
      date: b.date, startTime: slot.start, endTime: slot.end, startsAt: startsAtOf(b.date, slot.start), durationMin: z - a,
      createdByName: by.name
    });
    await reply(res, s);
  } catch (err) { fail(res, 'addBusy')(err); }
};
exports.removeBusy = async (req, res) => {
  try {
    const s = await loadOne(req, res, 'busy');
    if (!s) return;
    await s.destroy();
    res.json({ ok: true });
  } catch (err) { fail(res, 'removeBusy')(err); }
};

// ─────────── attendance station: the QR in the email ───────────
exports.scan = async (req, res) => {
  try {
    const raw = latinDigits(String(req.body?.code || '').trim());
    const m = /^FL:MGR:#?(\d{12})$/i.exec(raw) || /^#?(\d{12})$/.exec(raw);
    const s = m ? await ManagerSession.findOne({ where: { cardCode: m[1], kind: 'booking' } }) : null;
    if (!s) return bad(res, 404, 'No session', 'لم يتم العثور على جلسة بهذا الرمز');
    const mgr = managerName(await managerAdmin());
    const info = { no: fmtNo(s.sessionNumber), name: s.name, managerName: mgr, date: s.date, startTime: s.startTime, endTime: s.endTime, subject: s.subject, when: whenAr(s) };
    const deny = (messageAr, error) => bad(res, 403, error, messageAr, { name: s.name, session: info });
    if (s.status !== 'approved') {
      return deny({ pending: 'طلب الجلسة لم يُعتمد بعد', admin_approved: 'طلب الجلسة بانتظار اعتماد المدير', rejected: 'طلب الجلسة مرفوض', cancelled: 'الجلسة ملغاة' }[s.status] || 'الجلسة غير معتمدة', 'not_approved');
    }
    if (s.date !== riyadhNow().date) return deny(`موعد الجلسة مع ${mgr} ليس اليوم — موعدها ${dayAr(s.date)} الساعة ${timeAr(s.startTime)}`, 'not_today');
    const now = new Date();
    let action;
    if (!s.checkInAt) { await s.update({ checkInAt: now, checkOutAt: null }); action = 'checkin'; }
    else if (!s.checkOutAt) {
      if (now - new Date(s.checkInAt) < CHECKOUT_COOLDOWN) action = 'duplicate';
      else { await s.update({ checkOutAt: now }); action = 'checkout'; }
    } else action = 'already_done';
    res.json({ action, session: info, record: { checkInAt: s.checkInAt, checkOutAt: s.checkOutAt } });
  } catch (err) { fail(res, 'scan')(err); }
};

exports._test = { readSchedule, slotsFor, near, riyadhNow, addDays, availability, loadSettings };
