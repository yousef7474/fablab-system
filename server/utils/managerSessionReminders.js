const { Op } = require('sequelize');

// «جلسات مع المدير» — reminders of an approved session, a day before and
// again an hour before:
//   • the manager: by email (the address on the sessions' settings, else
//     his account) and in «الإشعارات» of his dashboard (with a push);
//   • the beneficiary: by email, with the time, the place and the QR code.
//     A session approved within the last day skips the beneficiary's day
//     reminder (the approval email has just come).
// Checked every minute; each reminder is claimed before sending, so two
// server processes never both send. A session approved less than an hour
// ahead gets only the hour reminders. Every send goes into the session's
// messages log.
const DAY_MS = 24 * 3600e3;
const HOUR_MS = 3600e3;
const models = () => require('../models');
const origin = () => process.env.PUBLIC_APP_URL || (process.env.NODE_ENV === 'production' ? 'https://fablabsahsa.com' : 'http://localhost:3000');

// Appends one entry to a session's messages log (atomic — two senders
// never lose each other's entry).
const logMessage = async (sessionId, entry) => {
  const { sequelize } = models();
  await sequelize.query(
    `UPDATE manager_sessions SET messages = (COALESCE(messages::jsonb, '[]'::jsonb) || CAST(:entry AS jsonb))::json WHERE "sessionId" = :id`,
    { replacements: { id: sessionId, entry: JSON.stringify([{ at: new Date().toISOString(), ...entry }]) } }
  );
};

// «غدًا» / «اليوم» / «يوم الأحد 4 يناير 2027» — from `today` (Riyadh date).
const dayWordOf = (date, today, addDays, dayAr) => (date === today ? 'اليوم' : date === addDays(today, 1) ? 'غدًا' : `يوم ${dayAr(date)}`);

// Claims one reminder column; true when this process got it.
const claim = async (s, col, extra = {}) => {
  const { ManagerSession } = models();
  const [n] = await ManagerSession.update({ [col]: new Date(), ...extra }, { where: { sessionId: s.sessionId, [col]: null } });
  return n > 0;
};

const remindDue = async (now = Date.now()) => {
  const { ManagerSession, Admin, Notification } = models();
  const { sendManagerSessionEmail, dayAr, timeAr } = require('./managerSessionEmail');
  const ctrl = require('../controllers/managerSessionController');
  const due = await ManagerSession.findAll({
    where: {
      kind: 'booking', status: 'approved',
      startsAt: { [Op.gt]: new Date(now), [Op.lte]: new Date(now + DAY_MS) },
      [Op.or]: [{ remindDayAt: null }, { remindHourAt: null }, { guestRemindDayAt: null }, { guestRemindHourAt: null }]
    },
    order: [['startsAt', 'ASC']],
    limit: 50
  });
  if (!due.length) return [];
  const S = await ctrl._test.loadSettings();
  const mgr = await Admin.findOne({ where: { role: 'manager', isActive: true }, order: [['createdAt', 'ASC']] });
  const managerName = mgr?.fullName || mgr?.username || 'المدير';
  const to = S.managerEmail || mgr?.email || '';
  const today = ctrl._test.riyadhNow(new Date(now)).date;
  const out = [];
  /* eslint-disable no-await-in-loop */
  for (const s of due) {
    const startsAt = new Date(s.startsAt).getTime();
    const hour = startsAt - now <= HOUR_MS;
    const kind = hour ? 'remind_hour' : 'remind_day';
    const dayWord = dayWordOf(s.date, today, ctrl._test.addDays, dayAr);

    // ── the manager ──
    const mCol = hour ? 'remindHourAt' : 'remindDayAt';
    if (!s[mCol] && await claim(s, mCol, hour && !s.remindDayAt ? { remindDayAt: new Date() } : {})) {
      let mailed = 'skipped';
      try {
        mailed = await sendManagerSessionEmail(kind, s, { managerName, adminLink: `${origin()}/manager/dashboard`, dayWord }, to);
      } catch (err) { mailed = 'failed'; console.error('manager session reminder failed:', err?.response?.body || err.message); }
      try {
        await Notification.create({
          audience: 'manager', type: 'manager_session', tone: hour ? 'warn' : 'info', actorName: 'المنصة',
          title: (hour ? `⏰ بعد ساعة: جلسة مع ${s.name} — ${timeAr(s.startTime)}` : `🔔 تذكير: جلسة ${dayWord} مع ${s.name} — ${timeAr(s.startTime)}`).slice(0, 300),
          body: `${dayAr(s.date)} · ${s.subject || ''}${s.entity ? ` · ${s.entity}` : ''}`.slice(0, 1000)
        });
      } catch (err) { console.error('manager session reminder notification:', err.message); }
      await logMessage(s.sessionId, { to: 'manager', channel: 'email', kind, auto: true, by: 'المنصة', result: mailed });
      out.push({ sessionId: s.sessionId, to: 'manager', kind, mailed });
    }

    // ── the beneficiary ──
    const gCol = hour ? 'guestRemindHourAt' : 'guestRemindDayAt';
    if (!s[gCol] && await claim(s, gCol, hour && !s.guestRemindDayAt ? { guestRemindDayAt: new Date() } : {})) {
      // Approved within the last day: the approval email has just come.
      if (!hour && s.decidedAt && new Date(s.decidedAt).getTime() > startsAt - DAY_MS) continue;
      let mailed = 'skipped';
      try {
        mailed = await sendManagerSessionEmail('guest_remind', s, { managerName, managerTitle: S.title, statusLink: s.token ? `${origin()}/manager-session/request/${s.token}` : null, hour, dayWord });
      } catch (err) { mailed = 'failed'; console.error('manager session guest reminder failed:', err?.response?.body || err.message); }
      await logMessage(s.sessionId, { to: 'guest', channel: 'email', kind, auto: true, by: 'المنصة', result: mailed });
      out.push({ sessionId: s.sessionId, to: 'guest', kind, mailed });
    }
  }
  /* eslint-enable no-await-in-loop */
  return out;
};

let timer = null;
const startReminders = () => {
  if (timer || process.env.MANAGER_SESSION_REMINDERS === 'off') return;
  timer = setInterval(() => { remindDue().catch(err => console.error('manager session reminders:', err.message)); }, 60e3);
  timer.unref();
};

module.exports = { remindDue, startReminders, logMessage, dayWordOf };
