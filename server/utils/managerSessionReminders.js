const { Op } = require('sequelize');

// «جلسات مع المدير» — the manager's reminders of an approved session: a day
// before and again an hour before, by email (the address on the sessions'
// settings, else the manager's account). Checked every minute; each is
// claimed before sending, so two server processes never both send. A
// session approved less than an hour ahead gets only the hour reminder.
const DAY_MS = 24 * 3600e3;
const HOUR_MS = 3600e3;
const models = () => require('../models');

const remindDue = async (now = Date.now()) => {
  const { ManagerSession, Admin } = models();
  const { sendManagerSessionEmail } = require('./managerSessionEmail');
  const ctrl = require('../controllers/managerSessionController');
  const due = await ManagerSession.findAll({
    where: {
      kind: 'booking', status: 'approved',
      startsAt: { [Op.gt]: new Date(now), [Op.lte]: new Date(now + DAY_MS) },
      [Op.or]: [{ remindDayAt: null }, { remindHourAt: null }]
    },
    order: [['startsAt', 'ASC']],
    limit: 50
  });
  if (!due.length) return [];
  const S = await ctrl._test.loadSettings();
  const mgr = await Admin.findOne({ where: { role: 'manager', isActive: true }, order: [['createdAt', 'ASC']] });
  const to = S.managerEmail || mgr?.email || '';
  const today = ctrl._test.riyadhNow(new Date(now)).date;
  const out = [];
  for (const s of due) {
    const left = new Date(s.startsAt).getTime() - now;
    const kind = left <= HOUR_MS ? 'remind_hour' : 'remind_day';
    if (kind === 'remind_hour' && s.remindHourAt) continue;
    if (kind === 'remind_day' && s.remindDayAt) continue;
    const stamp = kind === 'remind_hour' ? { remindHourAt: new Date(), ...(s.remindDayAt ? {} : { remindDayAt: new Date() }) } : { remindDayAt: new Date() };
    // eslint-disable-next-line no-await-in-loop
    const [claimed] = await ManagerSession.update(stamp, { where: { sessionId: s.sessionId, [kind === 'remind_hour' ? 'remindHourAt' : 'remindDayAt']: null } });
    if (!claimed) continue;
    let mailed = 'skipped';
    try {
      // eslint-disable-next-line no-await-in-loop
      mailed = await sendManagerSessionEmail(kind, s, {
        managerName: mgr?.fullName || mgr?.username || 'المدير', adminLink: `${process.env.PUBLIC_APP_URL || (process.env.NODE_ENV === 'production' ? 'https://fablabsahsa.com' : 'http://localhost:3000')}/manager/dashboard`,
        dayWord: s.date === today ? 'اليوم' : 'غدًا'
      }, to);
    } catch (err) { mailed = 'failed'; console.error('manager session reminder failed:', err?.response?.body || err.message); }
    out.push({ sessionId: s.sessionId, kind, mailed });
  }
  return out;
};

let timer = null;
const startReminders = () => {
  if (timer || process.env.MANAGER_SESSION_REMINDERS === 'off') return;
  timer = setInterval(() => { remindDue().catch(err => console.error('manager session reminders:', err.message)); }, 60e3);
  timer.unref();
};

module.exports = { remindDue, startReminders };
