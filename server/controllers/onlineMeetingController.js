// Online meetings (الاجتماعات الأونلاين) on Jitsi Meet.
//
// The host — the engineer or person in charge — schedules a meeting from
// the employee dashboard (or the admin does, choosing the host). Each
// invited beneficiary gets a personal page /meet/:token (sent by email or
// WhatsApp) with the time, a «join» button that opens the Jitsi room with
// their name, and — once the meeting has started — a 1–5 rating of the host
// with a comment. Jitsi has no cloud recording on the free service: the
// host records with Jitsi's «local recording» and uploads the file here in
// chunks (kept on disk in storage/meetings), or pastes a link; it can be
// shared with the beneficiaries' pages.
//
// The same handlers serve /mine/* (employee: meetings they host or
// created) and /admin/* (admin: every meeting).
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const {
  OnlineMeeting, OnlineMeetingGuest, Employee, Registration, User, FabForm, FabFormResponse, sequelize
} = require('../models');
const { sendMeetingEmail, canMail } = require('../utils/onlineMeetingEmail');
const { respondentOf } = require('../utils/fabForms');

const STORE = process.env.MEETING_STORAGE_DIR || path.join(__dirname, '..', 'storage', 'meetings');
const JITSI = String(process.env.JITSI_BASE_URL || 'https://meet.jit.si').replace(/\/+$/, '');
const origin = () => process.env.PUBLIC_APP_URL
  || (process.env.NODE_ENV === 'production' ? 'https://fablabsahsa.com' : 'http://localhost:3000');
const CHUNK_MAX = 12 * 1024 * 1024; // one uploaded piece (the client sends 8 MB)
const RECORDING_MAX = 2 * 1024 * 1024 * 1024; // 2 GB
const JOIN_EARLY = 30 * 60e3; // the join button opens 30 minutes before
const AFTER = 60 * 60e3; // …and stays open an hour after the planned end
const RATE_DAYS = 30;

const bad = (res, status, message, messageAr, extra = {}) => res.status(status).json({ message, messageAr, ...extra });
const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// Phone digits only (Arabic-Indic digits too), '' when too short / long.
const cleanPhone = (v) => {
  const d = String(v || '').replace(/[٠-٩]/g, ch => '٠١٢٣٤٥٦٧٨٩'.indexOf(ch)).replace(/[^\d+]/g, '');
  const digits = d.replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15 ? (d.startsWith('+') ? `+${digits}` : digits) : '';
};
const newToken = () => crypto.randomBytes(18).toString('base64url');
const newRoom = (n) => {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  const tail = [...crypto.randomBytes(10)].map(b => abc[b % abc.length]).join('');
  return `FabLabAhsa-${n || 'meet'}-${tail}`;
};
const fmtNo = (n) => (n == null ? 'OM-—' : `OM-${String(n).padStart(3, '0')}`);
const meetUrl = (m, name) => {
  const hash = [
    name ? `userInfo.displayName=${encodeURIComponent(JSON.stringify(String(name)))}` : '',
    `config.subject=${encodeURIComponent(JSON.stringify(m.title))}`,
    'config.prejoinConfig.enabled=true'
  ].filter(Boolean).join('&');
  return `${JITSI}/${m.room}#${hash}`;
};
const guestLink = (g) => `${origin()}/meet/${g.token}`;

// before | live | after | cancelled
const phaseOf = (m, now = Date.now()) => {
  if (m.status === 'cancelled') return 'cancelled';
  const start = new Date(m.startsAt).getTime();
  const end = start + (m.durationMin || 60) * 60e3;
  if (m.endedAt || now > end + AFTER) return 'after';
  if (now < start - JOIN_EARLY) return 'before';
  return now >= end ? 'after' : 'live';
};
const canRate = (m, now = Date.now()) => m.status !== 'cancelled'
  && now >= new Date(m.startsAt).getTime() && now <= new Date(m.startsAt).getTime() + RATE_DAYS * 864e5;

const ratingOf = (guests) => {
  const r = guests.filter(g => g.rating);
  const dist = [1, 2, 3, 4, 5].map(n => r.filter(g => g.rating === n).length);
  return { count: r.length, avg: r.length ? Math.round((r.reduce((a, g) => a + g.rating, 0) / r.length) * 10) / 10 : null, dist };
};

const guestJSON = (g) => ({
  id: g.guestId, name: g.name, email: g.email, phone: g.phone, token: g.token, link: guestLink(g),
  source: g.source, sourceId: g.sourceId,
  inviteEmailAt: g.inviteEmailAt, inviteWaAt: g.inviteWaAt, rateEmailAt: g.rateEmailAt, rateWaAt: g.rateWaAt,
  openedAt: g.openedAt, joinedAt: g.joinedAt, joinCount: g.joinCount, rating: g.rating, comment: g.comment, ratedAt: g.ratedAt,
  canEmail: canMail(g.email)
});
const summary = (m, guests = m.guests || []) => ({
  id: m.meetingId,
  number: m.meetingNumber,
  no: fmtNo(m.meetingNumber),
  title: m.title,
  description: m.description,
  hostEmployeeId: m.hostEmployeeId,
  hostName: m.hostName,
  createdByType: m.createdByType,
  startsAt: m.startsAt,
  durationMin: m.durationMin,
  status: m.status,
  phase: phaseOf(m),
  endedAt: m.endedAt,
  hostUrl: meetUrl(m, m.hostName),
  roomUrl: `${JITSI}/${m.room}`,
  recording: m.recordingFile ? { name: m.recordingName, size: Number(m.recordingSize) || 0, mime: m.recordingMime, at: m.recordingAt } : null,
  recordingUrl: m.recordingUrl || null,
  shareRecording: !!m.shareRecording,
  source: m.source || null,
  guestCount: guests.length,
  invited: guests.filter(g => g.inviteEmailAt || g.inviteWaAt).length,
  joined: guests.filter(g => g.joinedAt).length,
  rating: ratingOf(guests),
  createdAt: m.createdAt,
  updatedAt: m.updatedAt
});

const isAdmin = (req) => !!req.admin;
const scopeWhere = (req) => (isAdmin(req) ? {} : {
  [Op.or]: [{ hostEmployeeId: req.employee.employeeId }, { createdByType: 'employee', createdById: req.employee.employeeId }]
});
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const load = async (req, res, { guests = true } = {}) => {
  if (!UUID_RE.test(String(req.params.id || '')) || (req.params.gid && !UUID_RE.test(String(req.params.gid)))) { bad(res, 404, 'Meeting not found', 'الاجتماع غير موجود'); return null; }
  const m = await OnlineMeeting.findOne({
    where: { meetingId: req.params.id, ...scopeWhere(req) },
    include: guests ? [{ model: OnlineMeetingGuest, as: 'guests' }] : []
  });
  if (!m) { bad(res, 404, 'Meeting not found', 'الاجتماع غير موجود'); return null; }
  if (guests) m.guests.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt) || a.name.localeCompare(b.name, 'ar'));
  return m;
};
const full = (m) => ({ ...summary(m), guests: m.guests.map(guestJSON) });

// Validated meeting fields from a body → { values } | { error }.
const readMeeting = async (req, body, { creating }) => {
  const v = {};
  if (creating || body.title !== undefined) {
    v.title = str(body.title, 200);
    if (!v.title) return { error: 'اكتب عنوان الاجتماع' };
  }
  if (body.description !== undefined) v.description = str(body.description, 4000) || null;
  if (creating || body.startsAt !== undefined) {
    const d = new Date(body.startsAt);
    if (!body.startsAt || Number.isNaN(d.getTime())) return { error: 'حدد تاريخ الاجتماع ووقته' };
    v.startsAt = d;
  }
  if (creating || body.durationMin !== undefined) {
    const n = Math.round(Number(body.durationMin || 60));
    if (!Number.isFinite(n) || n < 10 || n > 600) return { error: 'مدة الاجتماع بين 10 دقائق و10 ساعات' };
    v.durationMin = n;
  }
  if (body.shareRecording !== undefined) v.shareRecording = !!body.shareRecording;
  if (body.recordingUrl !== undefined) {
    const u = str(body.recordingUrl, 2000);
    if (u && !/^https?:\/\/\S+\.\S+/i.test(u)) return { error: 'رابط التسجيل غير صحيح — يبدأ بـ https://' };
    v.recordingUrl = u || null;
  }
  // The host: an employee creating hosts it; the admin picks one (or a name).
  if (isAdmin(req) && (creating || body.hostEmployeeId !== undefined || body.hostName !== undefined)) {
    if (body.hostEmployeeId) {
      const e = await Employee.findByPk(body.hostEmployeeId, { attributes: ['employeeId', 'name', 'isActive'] });
      if (!e) return { error: 'اختر المسؤول عن الاجتماع' };
      v.hostEmployeeId = e.employeeId; v.hostName = e.name;
    } else {
      v.hostEmployeeId = null; v.hostName = str(body.hostName, 200);
      if (!v.hostName) return { error: 'اختر المسؤول عن الاجتماع أو اكتب اسمه' };
    }
  }
  return { values: v };
};

const nextNumber = async (transaction) => {
  await sequelize.query("SELECT pg_advisory_xact_lock(hashtext('online-meeting-number'))", { transaction });
  const max = await OnlineMeeting.max('meetingNumber', { transaction });
  return (Number(max) || 0) + 1;
};

// ─────────── host / admin ───────────

exports.list = async (req, res) => {
  try {
    const rows = await OnlineMeeting.findAll({
      where: scopeWhere(req),
      include: [{ model: OnlineMeetingGuest, as: 'guests', attributes: ['guestId', 'inviteEmailAt', 'inviteWaAt', 'joinedAt', 'rating'] }],
      order: [['startsAt', 'DESC']]
    });
    const meetings = rows.map(m => summary(m));
    // Ratings of the host(s): the employee's own, or each host's for the admin.
    const byHost = {};
    rows.forEach(m => {
      const k = m.hostEmployeeId || `name:${m.hostName}`;
      (byHost[k] = byHost[k] || { hostEmployeeId: m.hostEmployeeId, hostName: m.hostName, guests: [], meetings: 0 }).guests.push(...m.guests);
      byHost[k].meetings++;
    });
    const hosts = Object.values(byHost).map(h => ({ hostEmployeeId: h.hostEmployeeId, hostName: h.hostName, meetings: h.meetings, rating: ratingOf(h.guests) }))
      .sort((a, b) => b.meetings - a.meetings);
    const mine = isAdmin(req) ? null : ratingOf(rows.filter(m => m.hostEmployeeId === req.employee.employeeId).flatMap(m => m.guests));
    res.json({ meetings, hosts, rating: mine, jitsi: JITSI });
  } catch (err) {
    console.error('online meetings list:', err);
    bad(res, 500, 'Server error', 'تعذّر تحميل الاجتماعات');
  }
};

exports.get = async (req, res) => {
  try {
    const m = await load(req, res);
    if (m) res.json(full(m));
  } catch (err) {
    console.error('online meeting get:', err);
    bad(res, 500, 'Server error', 'تعذّر فتح الاجتماع');
  }
};

exports.create = async (req, res) => {
  try {
    const { values, error } = await readMeeting(req, req.body || {}, { creating: true });
    if (error) return bad(res, 400, 'Invalid meeting', error);
    if (!isAdmin(req)) { values.hostEmployeeId = req.employee.employeeId; values.hostName = req.employee.name; }
    const m = await sequelize.transaction(async (transaction) => {
      const n = await nextNumber(transaction);
      return OnlineMeeting.create({
        ...values, meetingNumber: n, room: newRoom(n),
        createdByType: isAdmin(req) ? 'admin' : 'employee',
        createdById: isAdmin(req) ? req.admin.adminId : req.employee.employeeId
      }, { transaction });
    });
    m.guests = [];
    res.status(201).json(full(m));
  } catch (err) {
    console.error('online meeting create:', err);
    bad(res, 500, 'Server error', 'تعذّر إنشاء الاجتماع');
  }
};

exports.update = async (req, res) => {
  try {
    const m = await load(req, res);
    if (!m) return;
    if (m.status === 'cancelled') return bad(res, 409, 'Cancelled', 'الاجتماع ملغى');
    const { values, error } = await readMeeting(req, req.body || {}, { creating: false });
    if (error) return bad(res, 400, 'Invalid meeting', error);
    // A new time reopens a meeting that was marked ended.
    // A new time: not ended, and the 15-minute reminder goes again before it.
    if (values.startsAt && new Date(values.startsAt).getTime() !== new Date(m.startsAt).getTime()) { values.endedAt = null; values.reminderSentAt = null; }
    await m.update(values);
    res.json(full(m));
  } catch (err) {
    console.error('online meeting update:', err);
    bad(res, 500, 'Server error', 'تعذّر حفظ الاجتماع');
  }
};

// «إنهاء الاجتماع» — opens the rating at once (else it opens at the start).
exports.end = async (req, res) => {
  try {
    const m = await load(req, res);
    if (!m) return;
    if (m.status === 'cancelled') return bad(res, 409, 'Cancelled', 'الاجتماع ملغى');
    await m.update({ endedAt: m.endedAt || new Date() });
    res.json(full(m));
  } catch (err) {
    console.error('online meeting end:', err);
    bad(res, 500, 'Server error', 'تعذّر إنهاء الاجتماع');
  }
};

// Cancel: kept (with its guests) and marked; optionally emails them.
exports.cancel = async (req, res) => {
  try {
    const m = await load(req, res);
    if (!m) return;
    await m.update({ status: 'cancelled' });
    let mailed = null;
    if (req.body?.notify) mailed = await mailGuests(m, m.guests.filter(g => g.inviteEmailAt || g.inviteWaAt), 'cancel');
    res.json({ ...full(m), mailed });
  } catch (err) {
    console.error('online meeting cancel:', err);
    bad(res, 500, 'Server error', 'تعذّر إلغاء الاجتماع');
  }
};

const removeRecordingFile = (m) => {
  if (!m.recordingFile) return;
  fs.promises.unlink(path.join(STORE, m.recordingFile)).catch(() => {});
};

// An upload that was stopped (or its tab closed) leaves its .part behind.
// A meeting's old pieces go when a new upload starts or the meeting is
// deleted; any piece untouched for a day goes in the hourly sweep.
const clearParts = async (meetingId, keep) => {
  const names = await fs.promises.readdir(STORE).catch(() => []);
  await Promise.all(names.filter(n => n.startsWith(`${meetingId}.`) && n.endsWith('.part') && n !== keep)
    .map(n => fs.promises.rm(path.join(STORE, n), { force: true })));
};
const PART_TTL = 24 * 3600e3;
const sweepParts = async () => {
  const names = await fs.promises.readdir(STORE).catch(() => []);
  let n = 0;
  for (const name of names.filter(x => x.endsWith('.part'))) {
    const st = await fs.promises.stat(path.join(STORE, name)).catch(() => null);
    if (st && Date.now() - st.mtimeMs > PART_TTL) { await fs.promises.rm(path.join(STORE, name), { force: true }); n++; }
  }
  return n;
};
setTimeout(() => sweepParts().catch(() => {}), 60e3).unref();
setInterval(() => sweepParts().catch(() => {}), 3600e3).unref();

exports.remove = async (req, res) => {
  try {
    const m = await load(req, res, { guests: false });
    if (!m) return;
    removeRecordingFile(m);
    clearParts(m.meetingId).catch(() => {});
    await OnlineMeetingGuest.destroy({ where: { meetingId: m.meetingId } });
    await m.destroy();
    res.json({ ok: true });
  } catch (err) {
    console.error('online meeting delete:', err);
    bad(res, 500, 'Server error', 'تعذّر حذف الاجتماع');
  }
};

// ─────────── guests ───────────

// body: { guests: [{ name, email, phone, source, sourceId }] } — people
// already on the list (same email, phone or source row) are skipped.
exports.addGuests = async (req, res) => {
  try {
    const m = await load(req, res);
    if (!m) return;
    const list = Array.isArray(req.body?.guests) ? req.body.guests.slice(0, 1000) : [];
    if (!list.length) return bad(res, 400, 'No guests', 'أضف مستفيدًا واحدًا على الأقل');
    const seen = new Set();
    m.guests.forEach(g => {
      if (g.email) seen.add(`e:${g.email.toLowerCase()}`);
      if (g.phone) seen.add(`p:${g.phone.replace(/\D/g, '').slice(-9)}`);
      if (g.sourceId) seen.add(`s:${g.source}:${g.sourceId}`);
    });
    const rows = []; let skipped = 0; const invalid = [];
    list.forEach((x, i) => {
      const name = str(x?.name, 200);
      const email = str(x?.email, 200).toLowerCase();
      const phone = cleanPhone(x?.phone);
      if (!name) { invalid.push(`السطر ${i + 1}: الاسم مطلوب`); return; }
      if (email && !EMAIL_RE.test(email)) { invalid.push(`${name}: البريد غير صحيح`); return; }
      if (!email && !phone) { invalid.push(`${name}: أضف بريدًا أو رقم جوال`); return; }
      const source = ['registration', 'form'].includes(x?.source) ? x.source : 'manual';
      const sourceId = x?.sourceId ? str(x.sourceId, 120) : null;
      const keys = [email && `e:${email}`, phone && `p:${phone.replace(/\D/g, '').slice(-9)}`, sourceId && `s:${source}:${sourceId}`].filter(Boolean);
      if (keys.some(k => seen.has(k))) { skipped++; return; }
      keys.forEach(k => seen.add(k));
      rows.push({ meetingId: m.meetingId, name, email: email || null, phone: phone || null, token: newToken(), source, sourceId });
    });
    if (invalid.length && !rows.length) return bad(res, 400, 'Invalid guests', invalid.slice(0, 5).join(' · '), { invalid });
    if (rows.length) await OnlineMeetingGuest.bulkCreate(rows);
    const fresh = await load(req, res);
    if (fresh) res.json({ ...full(fresh), added: rows.length, skipped, invalid });
  } catch (err) {
    console.error('online meeting add guests:', err);
    bad(res, 500, 'Server error', 'تعذّر إضافة المستفيدين');
  }
};

exports.updateGuest = async (req, res) => {
  try {
    const m = await load(req, res, { guests: false });
    if (!m) return;
    const g = await OnlineMeetingGuest.findOne({ where: { guestId: req.params.gid, meetingId: m.meetingId } });
    if (!g) return bad(res, 404, 'Guest not found', 'المستفيد غير موجود');
    const v = {};
    if (req.body?.name !== undefined) { v.name = str(req.body.name, 200); if (!v.name) return bad(res, 400, 'Name', 'الاسم مطلوب'); }
    if (req.body?.email !== undefined) {
      v.email = str(req.body.email, 200).toLowerCase() || null;
      if (v.email && !EMAIL_RE.test(v.email)) return bad(res, 400, 'Email', 'البريد غير صحيح');
    }
    if (req.body?.phone !== undefined) v.phone = cleanPhone(req.body.phone) || null;
    if ((v.email === null || (v.email === undefined && !g.email)) && (v.phone === null || (v.phone === undefined && !g.phone))) return bad(res, 400, 'Contact', 'أضف بريدًا أو رقم جوال');
    await g.update(v);
    res.json(guestJSON(g));
  } catch (err) {
    console.error('online meeting update guest:', err);
    bad(res, 500, 'Server error', 'تعذّر حفظ المستفيد');
  }
};

exports.removeGuest = async (req, res) => {
  try {
    const m = await load(req, res, { guests: false });
    if (!m) return;
    const n = await OnlineMeetingGuest.destroy({ where: { guestId: req.params.gid, meetingId: m.meetingId } });
    if (!n) return bad(res, 404, 'Guest not found', 'المستفيد غير موجود');
    res.json({ ok: true });
  } catch (err) {
    console.error('online meeting remove guest:', err);
    bad(res, 500, 'Server error', 'تعذّر حذف المستفيد');
  }
};

const mailGuests = async (m, guests, kind) => {
  const out = { sent: 0, skipped: 0, failed: [] };
  const stamp = kind === 'invite' ? 'inviteEmailAt' : kind === 'rate' ? 'rateEmailAt' : null;
  for (const g of guests) {
    try {
      const r = await sendMeetingEmail(kind, { to: g.email, name: g.name, meeting: m, link: guestLink(g) });
      if (r === 'sent') { out.sent++; if (stamp) await g.update({ [stamp]: new Date() }); } else out.skipped++;
    } catch (err) {
      console.error('online meeting email:', err.response?.body || err.message);
      out.failed.push(g.name);
    }
  }
  return out;
};

// body: { kind: 'invite' | 'rate', guestIds?: [], onlyNew?: bool }
exports.email = async (req, res) => {
  try {
    const m = await load(req, res);
    if (!m) return;
    const kind = req.body?.kind === 'rate' ? 'rate' : req.body?.kind === 'invite' ? 'invite' : null;
    if (!kind) return bad(res, 400, 'Kind', 'اختر نوع الرسالة');
    if (m.status === 'cancelled') return bad(res, 409, 'Cancelled', 'الاجتماع ملغى');
    if (kind === 'rate' && !canRate(m)) return bad(res, 409, 'Not yet', 'يُفتح التقييم عند بدء الاجتماع');
    let list = m.guests;
    if (Array.isArray(req.body?.guestIds) && req.body.guestIds.length) list = list.filter(g => req.body.guestIds.includes(g.guestId));
    if (req.body?.onlyNew) list = list.filter(g => (kind === 'invite' ? !g.inviteEmailAt : !g.rateEmailAt && !g.rating));
    if (kind === 'rate') list = list.filter(g => !g.rating);
    const out = await mailGuests(m, list, kind);
    const fresh = await load(req, res);
    if (fresh) res.json({ ...full(fresh), mailed: out });
  } catch (err) {
    console.error('online meeting email:', err);
    bad(res, 500, 'Server error', 'تعذّر إرسال الرسائل');
  }
};

// The WhatsApp message is opened in the host's own WhatsApp (wa.me); this
// logs it. body: { kind: 'invite' | 'rate' }
exports.logWhatsApp = async (req, res) => {
  try {
    const m = await load(req, res, { guests: false });
    if (!m) return;
    const g = await OnlineMeetingGuest.findOne({ where: { guestId: req.params.gid, meetingId: m.meetingId } });
    if (!g) return bad(res, 404, 'Guest not found', 'المستفيد غير موجود');
    await g.update(req.body?.kind === 'rate' ? { rateWaAt: new Date() } : { inviteWaAt: new Date() });
    res.json(guestJSON(g));
  } catch (err) {
    console.error('online meeting whatsapp log:', err);
    bad(res, 500, 'Server error', 'تعذّر الحفظ');
  }
};

// ─────────── recording ───────────

// POST …/recording/chunk?upload=<id>&index=<i>&total=<n>&name=&type=&size=
// raw body ≤ 12 MB. The pieces are appended to a temporary file; the last
// one makes it the meeting's recording (replacing an older one).
const UP_RE = /^[A-Za-z0-9_-]{8,64}$/;
exports.uploadChunk = async (req, res) => {
  try {
    const m = await load(req, res, { guests: false });
    if (!m) return;
    const upload = String(req.query.upload || '');
    const index = Number(req.query.index); const total = Number(req.query.total);
    const size = Number(req.query.size);
    if (!UP_RE.test(upload) || !Number.isInteger(index) || !Number.isInteger(total) || index < 0 || total < 1 || index >= total) return bad(res, 400, 'Bad chunk', 'تعذّر رفع جزء من الملف');
    if (!Number.isFinite(size) || size <= 0 || size > RECORDING_MAX) return bad(res, 413, 'Too large', 'حجم التسجيل أكبر من 2 جيجابايت');
    const name = str(req.query.name, 200) || 'recording.webm';
    const type = str(req.query.type, 100) || 'video/webm';
    if (!/^(video|audio)\//.test(type) && !/\.(webm|mp4|mkv|mov|m4a|mp3|ogg)$/i.test(name)) return bad(res, 415, 'Not a recording', 'ارفع ملف فيديو أو صوت (WebM أو MP4…)');
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (!buf.length) return bad(res, 400, 'Empty chunk', 'جزء فارغ من الملف');
    await fs.promises.mkdir(STORE, { recursive: true });
    const tmp = path.join(STORE, `${m.meetingId}.${upload}.part`);
    if (index === 0) {
      await clearParts(m.meetingId, path.basename(tmp));
      await fs.promises.writeFile(tmp, buf);
    } else {
      const st = await fs.promises.stat(tmp).catch(() => null);
      if (!st) return bad(res, 409, 'Upload expired', 'انقطع الرفع — ابدأ من جديد');
      if (st.size + buf.length > size) return bad(res, 400, 'Too much data', 'تعذّر رفع جزء من الملف');
      await fs.promises.appendFile(tmp, buf);
    }
    if (index < total - 1) return res.json({ received: index + 1, total });
    const st = await fs.promises.stat(tmp);
    if (st.size !== size) {
      await fs.promises.unlink(tmp).catch(() => {});
      return bad(res, 400, 'Size mismatch', 'لم يكتمل رفع الملف — حاول مرة أخرى');
    }
    const ext = (path.extname(name).toLowerCase().match(/^\.[a-z0-9]{1,5}$/) || ['.webm'])[0];
    const file = `${m.meetingId}-${Date.now()}${ext}`;
    await fs.promises.rename(tmp, path.join(STORE, file));
    removeRecordingFile(m);
    await m.update({ recordingFile: file, recordingName: name, recordingMime: type, recordingSize: size, recordingAt: new Date() });
    const fresh = await load(req, res);
    if (fresh) res.json(full(fresh));
  } catch (err) {
    console.error('online meeting recording chunk:', err);
    bad(res, 500, 'Server error', 'تعذّر رفع التسجيل');
  }
};

const sendRecording = (req, res, m) => {
  const abs = path.join(STORE, m.recordingFile || '');
  if (!m.recordingFile || !fs.existsSync(abs)) return bad(res, 404, 'No recording', 'لا يوجد تسجيل');
  const disp = req.query.inline === '1' ? 'inline' : 'attachment';
  res.setHeader('Content-Disposition', `${disp}; filename*=UTF-8''${encodeURIComponent(m.recordingName || 'recording.webm')}`);
  return res.sendFile(abs, { headers: { 'Content-Type': m.recordingMime || 'video/webm' } });
};

exports.recording = async (req, res) => {
  try {
    const m = await load(req, res, { guests: false });
    if (m) sendRecording(req, res, m);
  } catch (err) {
    console.error('online meeting recording:', err);
    bad(res, 500, 'Server error', 'تعذّر تنزيل التسجيل');
  }
};

// A signed link valid for 15 minutes, so the browser downloads (or plays)
// a large recording itself instead of through script memory.
const sign = (id, exp) => crypto.createHmac('sha256', String(process.env.JWT_SECRET || 'fablab')).update(`rec:${id}:${exp}`).digest('base64url');
const apiBase = () => process.env.PUBLIC_API_URL || (process.env.NODE_ENV === 'production' ? `${origin()}/api` : 'http://localhost:5000/api');
exports.recordingLink = async (req, res) => {
  try {
    const m = await load(req, res, { guests: false });
    if (!m) return;
    if (!m.recordingFile) return bad(res, 404, 'No recording', 'لا يوجد تسجيل');
    const exp = Date.now() + 15 * 60e3;
    const q = `exp=${exp}&sig=${sign(m.meetingId, exp)}`;
    res.json({ url: `${apiBase()}/online-meetings/file/${m.meetingId}?${q}`, play: `${apiBase()}/online-meetings/file/${m.meetingId}?${q}&inline=1` });
  } catch (err) {
    console.error('online meeting recording link:', err);
    bad(res, 500, 'Server error', 'تعذّر تجهيز الرابط');
  }
};
exports.signedRecording = async (req, res) => {
  try {
    const id = String(req.params.id || ''); const exp = Number(req.query.exp); const sig = String(req.query.sig || '');
    const good = sign(id, exp);
    if (!UUID_RE.test(id) || !(exp > Date.now()) || sig.length !== good.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return bad(res, 403, 'Link expired', 'انتهت صلاحية الرابط — افتحه من جديد');
    const m = await OnlineMeeting.findByPk(id);
    if (!m) return bad(res, 404, 'No recording', 'لا يوجد تسجيل');
    sendRecording(req, res, m);
  } catch (err) {
    console.error('online meeting signed recording:', err);
    bad(res, 500, 'Server error', 'تعذّر تنزيل التسجيل');
  }
};

exports.removeRecording = async (req, res) => {
  try {
    const m = await load(req, res);
    if (!m) return;
    removeRecordingFile(m);
    await m.update({ recordingFile: null, recordingName: null, recordingMime: null, recordingSize: null, recordingAt: null });
    res.json(full(m));
  } catch (err) {
    console.error('online meeting remove recording:', err);
    bad(res, 500, 'Server error', 'تعذّر حذف التسجيل');
  }
};

// ─────────── where guests come from ───────────

const REG_SECTIONS = () => Registration.rawAttributes.fablabSection.values || [];
const userName = (u) => (u ? (u.name || [u.firstName, u.lastName].filter(Boolean).join(' ')).trim() : '');

// Beneficiaries' registrations: the employee's sections, or all (admin).
exports.sourceRegistrations = async (req, res) => {
  try {
    const where = {};
    if (!isAdmin(req)) {
      const e = req.employee;
      const secs = (Array.isArray(e.sections) && e.sections.length ? e.sections : [e.section]).filter(s => REG_SECTIONS().includes(s));
      if (!secs.length) return res.json([]);
      where.fablabSection = { [Op.in]: secs };
    }
    const rows = await Registration.findAll({
      where,
      attributes: ['registrationId', 'fablabSection', 'requiredServices', 'appointmentDate', 'status', 'createdAt'],
      include: [{ model: User, as: 'user', attributes: ['userId', 'name', 'firstName', 'lastName', 'email', 'phoneNumber'] }],
      order: [['createdAt', 'DESC']],
      limit: 400
    });
    res.json(rows.map(r => ({
      id: r.registrationId, name: userName(r.user), email: r.user?.email || '', phone: r.user?.phoneNumber || '',
      section: r.fablabSection, services: r.requiredServices, day: r.appointmentDate, status: r.status, at: r.createdAt
    })).filter(r => r.name));
  } catch (err) {
    console.error('online meeting source registrations:', err);
    bad(res, 500, 'Server error', 'تعذّر تحميل طلبات التسجيل');
  }
};

// FabLab forms (admin): the forms, then a form's respondents.
exports.sourceForms = async (req, res) => {
  try {
    const forms = await FabForm.findAll({ attributes: ['formId', 'title', 'createdAt'], order: [['createdAt', 'DESC']], limit: 200 });
    const counts = await FabFormResponse.findAll({ attributes: ['formId', [sequelize.fn('COUNT', sequelize.col('responseId')), 'n']], group: ['formId'], raw: true });
    const n = Object.fromEntries(counts.map(c => [c.formId, Number(c.n)]));
    res.json(forms.map(f => ({ id: f.formId, title: f.title, responses: n[f.formId] || 0 })).filter(f => f.responses));
  } catch (err) {
    console.error('online meeting source forms:', err);
    bad(res, 500, 'Server error', 'تعذّر تحميل النماذج');
  }
};
const PHONE_LABEL = /جوال|هاتف|موبايل|واتس|رقم التواصل|phone|mobile|whats/i;
exports.sourceFormPeople = async (req, res) => {
  try {
    if (!UUID_RE.test(String(req.params.formId || ''))) return bad(res, 404, 'Form not found', 'النموذج غير موجود');
    const rows = await FabFormResponse.findAll({ where: { formId: req.params.formId }, order: [['createdAt', 'ASC']], limit: 2000 });
    res.json(rows.map(r => {
      const f = r.fieldsSnapshot || [];
      const who = respondentOf(f, r.answers || {});
      const val = (c) => String(r.answers?.[c.id] ?? '').trim();
      const ph = who.phone ? null : f.find(c => ['short', 'number'].includes(c.type) && PHONE_LABEL.test(c.label || '') && val(c));
      return {
        id: r.responseId, name: r.respondentName || who.name || '', email: r.respondentEmail || who.email || '',
        phone: who.phone ? String(who.phone) : (ph ? val(ph) : ''), reference: r.reference, attendance: r.attendance || null
      };
    }).filter(p => p.name));
  } catch (err) {
    console.error('online meeting source form people:', err);
    bad(res, 500, 'Server error', 'تعذّر تحميل المسجلين');
  }
};

exports.hosts = async (req, res) => {
  try {
    const rows = await Employee.findAll({ where: { isActive: true }, attributes: ['employeeId', 'name', 'section'], order: [['name', 'ASC']] });
    res.json(rows.map(e => ({ id: e.employeeId, name: e.name, section: e.section })));
  } catch (err) {
    console.error('online meeting hosts:', err);
    bad(res, 500, 'Server error', 'تعذّر تحميل الموظفين');
  }
};

// ─────────── the beneficiary's page (/meet/:token, no sign-in) ───────────

const guestByToken = async (req, res) => {
  const token = String(req.params.token || '');
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) { bad(res, 404, 'Not found', 'الرابط غير صحيح'); return null; }
  const g = await OnlineMeetingGuest.findOne({ where: { token }, include: [{ model: OnlineMeeting, as: 'meeting' }] });
  if (!g || !g.meeting) { bad(res, 404, 'Not found', 'الرابط غير صحيح أو انتهت صلاحيته'); return null; }
  return g;
};
const guestView = (g) => {
  const m = g.meeting;
  return {
    name: g.name,
    meeting: {
      no: fmtNo(m.meetingNumber), title: m.title, description: m.description, hostName: m.hostName,
      startsAt: m.startsAt, durationMin: m.durationMin, phase: phaseOf(m), status: m.status,
      opensAt: new Date(new Date(m.startsAt).getTime() - JOIN_EARLY)
    },
    canRate: canRate(m),
    rating: g.rating, comment: g.comment, ratedAt: g.ratedAt,
    joinedAt: g.joinedAt,
    recording: m.shareRecording && m.status !== 'cancelled'
      ? { file: !!m.recordingFile, name: m.recordingName, size: Number(m.recordingSize) || 0, url: m.recordingUrl || null }
      : null,
    now: new Date()
  };
};

exports.guestInfo = async (req, res) => {
  try {
    const g = await guestByToken(req, res);
    if (!g) return;
    if (!g.openedAt) await g.update({ openedAt: new Date() });
    res.json(guestView(g));
  } catch (err) {
    console.error('meet guest info:', err);
    bad(res, 500, 'Server error', 'تعذّر تحميل الاجتماع');
  }
};

exports.guestJoin = async (req, res) => {
  try {
    const g = await guestByToken(req, res);
    if (!g) return;
    const phase = phaseOf(g.meeting);
    if (phase === 'cancelled') return bad(res, 409, 'Cancelled', 'أُلغي هذا الاجتماع');
    if (phase === 'before') return bad(res, 409, 'Too early', 'لم يحن موعد الاجتماع بعد — يُفتح الدخول قبل الموعد بنصف ساعة');
    if (phase === 'after') return bad(res, 409, 'Ended', 'انتهى الاجتماع');
    await g.update({ joinedAt: g.joinedAt || new Date(), joinCount: (g.joinCount || 0) + 1 });
    res.json({ url: meetUrl(g.meeting, g.name) });
  } catch (err) {
    console.error('meet guest join:', err);
    bad(res, 500, 'Server error', 'تعذّر الانضمام');
  }
};

exports.guestRate = async (req, res) => {
  try {
    const g = await guestByToken(req, res);
    if (!g) return;
    if (!canRate(g.meeting)) return bad(res, 409, 'Not open', g.meeting.status === 'cancelled' ? 'أُلغي هذا الاجتماع' : 'يُفتح التقييم بعد بدء الاجتماع');
    if (g.rating) return bad(res, 409, 'Already rated', 'شكرًا لك — سبق أن قيّمت هذا الاجتماع');
    const rating = Math.round(Number(req.body?.rating));
    if (!(rating >= 1 && rating <= 5)) return bad(res, 400, 'Rating', 'اختر تقييمًا من 1 إلى 5 نجوم');
    await g.update({ rating, comment: str(req.body?.comment, 2000) || null, ratedAt: new Date() });
    res.json(guestView(g));
  } catch (err) {
    console.error('meet guest rate:', err);
    bad(res, 500, 'Server error', 'تعذّر حفظ التقييم');
  }
};

exports.guestRecording = async (req, res) => {
  try {
    const g = await guestByToken(req, res);
    if (!g) return;
    if (!g.meeting.shareRecording || g.meeting.status === 'cancelled') return bad(res, 404, 'No recording', 'التسجيل غير متاح');
    sendRecording(req, res, g.meeting);
  } catch (err) {
    console.error('meet guest recording:', err);
    bad(res, 500, 'Server error', 'تعذّر تنزيل التسجيل');
  }
};

// ─────────── used by other features ───────────

// An accepted remote consultation gets its own meeting: the engineer hosts
// it, the beneficiary is its only guest (personal /meet/ link, then the
// rating like any meeting). Returns { meeting, guest, guestLink, hostUrl }.
exports.createLinkedMeeting = async ({ title, description, startsAt, durationMin, host, guest, source, sourceId, createdBy }) => {
  const { meeting, g } = await sequelize.transaction(async (transaction) => {
    const n = await nextNumber(transaction);
    const meeting = await OnlineMeeting.create({
      title: str(title, 200), description: str(description, 4000) || null, startsAt, durationMin,
      hostEmployeeId: host?.employeeId || null, hostName: host?.name || 'فاب لاب الأحساء',
      meetingNumber: n, room: newRoom(n),
      createdByType: createdBy?.type === 'admin' ? 'admin' : 'employee', createdById: createdBy?.id || host?.employeeId || null,
      source: { kind: source, id: sourceId }
    }, { transaction });
    const g = await OnlineMeetingGuest.create({
      meetingId: meeting.meetingId, name: str(guest.name, 200), email: guest.email || null, phone: cleanPhone(guest.phone) || null,
      token: newToken(), source, sourceId
    }, { transaction });
    return { meeting, g };
  });
  return { meeting, guest: g, guestLink: guestLink(g), hostUrl: meetUrl(meeting, host?.name) };
};
// The meeting's links for a consultation already accepted.
exports.linkedMeetingLinks = async (meetingId, guestId) => {
  const meeting = meetingId ? await OnlineMeeting.findByPk(meetingId) : null;
  const g = guestId ? await OnlineMeetingGuest.findByPk(guestId) : null;
  if (!meeting) return null;
  return { meeting, guestLink: g ? guestLink(g) : null, hostUrl: meetUrl(meeting, meeting.hostName), phase: phaseOf(meeting) };
};
exports.guestLink = guestLink;
exports.meetUrl = meetUrl;
exports.cancelLinkedMeeting = async (meetingId) => {
  if (!meetingId) return;
  await OnlineMeeting.update({ status: 'cancelled' }, { where: { meetingId } });
};

exports._test = { phaseOf, canRate, meetUrl, cleanPhone, fmtNo, CHUNK_MAX, sweepParts, STORE };
