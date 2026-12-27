const { Op } = require('sequelize');

// «استشارة عن بعد» on the registration form → an online meeting, scheduled
// automatically at the time the beneficiary picked: hosted by the section's
// employee (the one who receives the section's registrations), with the
// beneficiary as its guest. It shows at once in «الاجتماعات الأونلاين»
// (the host's and the admin's) and gets the 15-minute reminder like every
// meeting (utils/meetingReminders.js).
//   rejected  → the meeting is cancelled (the rejection e-mail says why)
//   approved  → the beneficiary gets the meeting invitation (personal link)
//               — and a cancelled meeting is scheduled again
const ONLINE = 'Online consultation';
const models = () => require('../models');
const meetings = () => require('../controllers/onlineMeetingController');

const wantsMeeting = (reg) => Array.isArray(reg.requiredServices) && reg.requiredServices.includes(ONLINE)
  && !!reg.appointmentDate && !!reg.appointmentTime;

// Riyadh wall time → Date (Saudi Arabia has no DST: UTC+3).
const startsAtOf = (reg) => {
  const t = String(reg.appointmentTime).slice(0, 5);
  const d = new Date(`${reg.appointmentDate}T${t}:00+03:00`);
  return Number.isNaN(d.getTime()) ? null : d;
};

// The section's employee: its primary section first (as the registration
// e-mail does), else anyone who covers it.
const hostFor = async (section) => {
  const { Employee } = models();
  const attrs = ['employeeId', 'name', 'email', 'section', 'sections'];
  const main = await Employee.findOne({ where: { section, isActive: true }, attributes: attrs, order: [['createdAt', 'ASC']] });
  if (main) return main;
  const all = await Employee.findAll({ where: { isActive: true }, attributes: attrs, order: [['createdAt', 'ASC']] });
  return all.find(e => Array.isArray(e.sections) && e.sections.includes(section)) || null;
};

const durationOf = (reg) => Math.min(Math.max(parseInt(reg.appointmentDuration, 10) || 60, 15), 480);
const userName = (u) => (u ? (u.firstName && u.lastName ? `${u.firstName} ${u.lastName}` : (u.name || '')).trim() : '');

// Creates the meeting (once per registration). Returns the meeting or null.
const scheduleFor = async (reg, user) => {
  const { Registration, OnlineMeetingGuest } = models();
  if (!wantsMeeting(reg) || reg.onlineMeetingId) return null;
  const startsAt = startsAtOf(reg);
  if (!startsAt) return null;
  // An employee may already have invited this registration by hand.
  const handMade = await OnlineMeetingGuest.findOne({ where: { source: 'registration', sourceId: reg.registrationId }, attributes: ['meetingId'] });
  if (handMade) {
    await Registration.update({ onlineMeetingId: handMade.meetingId }, { where: { registrationId: reg.registrationId }, hooks: false });
    return null;
  }
  const host = await hostFor(reg.fablabSection);
  const { translateSection } = require('./emailService');
  const name = userName(user) || 'مستفيد';
  const r = await meetings().createLinkedMeeting({
    title: `استشارة عن بعد — ${name}`,
    description: [`طلب التسجيل ${reg.registrationId} · قسم ${translateSection ? translateSection(reg.fablabSection) : reg.fablabSection}`, reg.serviceDetails || ''].filter(Boolean).join('\n'),
    startsAt,
    durationMin: durationOf(reg),
    host: host ? { employeeId: host.employeeId, name: host.name } : null,
    guest: { name, email: user?.email || null, phone: user?.phoneNumber || null },
    source: 'registration',
    sourceId: reg.registrationId,
    createdBy: { type: 'employee', id: host?.employeeId || null }
  });
  await Registration.update({ onlineMeetingId: r.meeting.meetingId }, { where: { registrationId: reg.registrationId }, hooks: false });
  reg.onlineMeetingId = r.meeting.meetingId;
  return r.meeting;
};

// After a status change (admin or the section's employee).
const syncStatus = async (reg) => {
  const { OnlineMeeting, OnlineMeetingGuest, User } = models();
  if (!wantsMeeting(reg)) return;
  const user = reg.user || await User.findByPk(reg.userId);
  if (!reg.onlineMeetingId) {
    if (reg.status === 'rejected') return;
    await scheduleFor(reg, user);
  }
  if (!reg.onlineMeetingId) return;
  const m = await OnlineMeeting.findByPk(reg.onlineMeetingId);
  if (!m) return;
  if (reg.status === 'rejected') {
    if (m.status !== 'cancelled') await m.update({ status: 'cancelled' });
    return;
  }
  if (m.status === 'cancelled') await m.update({ status: 'scheduled' });
  if (reg.status !== 'approved') return;
  // Approved: the invitation with the personal link (once).
  const { sendMeetingEmail } = require('./onlineMeetingEmail');
  const guests = await OnlineMeetingGuest.findAll({ where: { meetingId: m.meetingId, source: 'registration', sourceId: reg.registrationId, inviteEmailAt: null } });
  for (const g of guests) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const r = await sendMeetingEmail('invite', { to: g.email, name: g.name, meeting: m, link: meetings().guestLink(g) });
      // eslint-disable-next-line no-await-in-loop
      if (r === 'sent') await g.update({ inviteEmailAt: new Date() });
    } catch (err) { console.error('registration meeting invite failed:', err.message); }
  }
};

// After the admin edits a registration: the meeting follows its time,
// duration and services (no longer «عن بعد» → cancelled; newly → scheduled).
const syncDetails = async (reg) => {
  const { OnlineMeeting, User } = models();
  if (!reg.onlineMeetingId) {
    if (reg.status !== 'rejected' && wantsMeeting(reg)) await scheduleFor(reg, reg.user || await User.findByPk(reg.userId));
    return;
  }
  const m = await OnlineMeeting.findByPk(reg.onlineMeetingId);
  if (!m || m.endedAt) return;
  if (!wantsMeeting(reg)) {
    if (m.status !== 'cancelled') await m.update({ status: 'cancelled' });
    return;
  }
  const patch = {};
  const startsAt = startsAtOf(reg);
  if (startsAt && startsAt.getTime() !== new Date(m.startsAt).getTime()) { patch.startsAt = startsAt; patch.reminderSentAt = null; }
  if (durationOf(reg) !== m.durationMin) patch.durationMin = durationOf(reg);
  if (reg.status !== 'rejected' && m.status === 'cancelled') patch.status = 'scheduled';
  if (Object.keys(patch).length) await m.update(patch);
};

// Before registrations are deleted: their upcoming meetings are cancelled
// (no reminder, no join) — never fails the deletion.
const cancelFor = async (where) => {
  try {
    const { Registration, OnlineMeeting } = models();
    const rows = await Registration.findAll({ where: { ...where, onlineMeetingId: { [Op.ne]: null } }, attributes: ['onlineMeetingId'] });
    const ids = rows.map(r => r.onlineMeetingId);
    if (ids.length) await OnlineMeeting.update({ status: 'cancelled' }, { where: { meetingId: { [Op.in]: ids }, status: 'scheduled', endedAt: null } });
    return ids.length;
  } catch (err) {
    console.error('registration meetings cancel:', err.message);
    return 0;
  }
};

// At boot: upcoming online consultations registered before this existed.
const backfill = async () => {
  const { Registration, User } = models();
  const today = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
  const rows = await Registration.findAll({
    where: { status: { [Op.in]: ['pending', 'approved', 'on-hold'] }, onlineMeetingId: null, appointmentDate: { [Op.gte]: today } },
    include: [{ model: User, as: 'user' }]
  });
  let n = 0;
  for (const reg of rows) {
    if (!wantsMeeting(reg) || (startsAtOf(reg) || 0) < Date.now()) continue;
    try {
      // eslint-disable-next-line no-await-in-loop
      if (await scheduleFor(reg, reg.user)) n++;
    } catch (err) { console.error('registration meeting backfill:', reg.registrationId, err.message); }
  }
  if (n) console.log(`📅 Scheduled ${n} upcoming online consultation(s) from registrations`);
  return n;
};

module.exports = { scheduleFor, syncStatus, syncDetails, backfill, cancelFor, wantsMeeting, startsAtOf, hostFor };
