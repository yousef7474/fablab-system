const { Op } = require('sequelize');

// «تذكير قبل الاجتماع»: 15 minutes before an online meeting starts, an
// e-mail to every invited guest (their personal page — the join button is
// open by then) and to the host — the section's employee / person in
// charge — on their own address (the host's link opens the room). Checked
// every minute; each meeting is reminded once (reminderSentAt, claimed
// before sending so two server processes never both send).
const LEAD_MS = 15 * 60e3;
const GRACE_MS = 2 * 60e3; // a meeting that started a moment ago still gets it
const models = () => require('../models');

const remindDue = async (now = Date.now()) => {
  const { OnlineMeeting, OnlineMeetingGuest, Employee } = models();
  const { sendMeetingEmail } = require('./onlineMeetingEmail');
  const { guestLink, meetUrl } = require('../controllers/onlineMeetingController');
  const due = await OnlineMeeting.findAll({
    where: {
      status: 'scheduled', reminderSentAt: null, endedAt: null,
      startsAt: { [Op.gt]: new Date(now - GRACE_MS), [Op.lte]: new Date(now + LEAD_MS) }
    },
    order: [['startsAt', 'ASC']],
    limit: 50
  });
  const out = [];
  for (const m of due) {
    // eslint-disable-next-line no-await-in-loop
    const [claimed] = await OnlineMeeting.update({ reminderSentAt: new Date() }, { where: { meetingId: m.meetingId, reminderSentAt: null } });
    if (!claimed) continue;
    // eslint-disable-next-line no-await-in-loop
    const guests = await OnlineMeetingGuest.findAll({ where: { meetingId: m.meetingId } });
    const sent = { meetingId: m.meetingId, guests: 0, host: false };
    for (const g of guests) {
      try {
        // eslint-disable-next-line no-await-in-loop
        if (await sendMeetingEmail('remind', { to: g.email, name: g.name, meeting: m, link: guestLink(g) }) === 'sent') sent.guests++;
      } catch (err) { console.error('meeting reminder (guest) failed:', err.message); }
    }
    // eslint-disable-next-line no-await-in-loop
    const host = m.hostEmployeeId ? await Employee.findByPk(m.hostEmployeeId, { attributes: ['employeeId', 'name', 'email', 'isActive'] }) : null;
    if (host && host.isActive !== false) {
      try {
        const meeting = { ...m.get({ plain: true }), guestNames: guests.map(g => g.name).filter(Boolean) };
        // eslint-disable-next-line no-await-in-loop
        sent.host = await sendMeetingEmail('remind_host', { to: host.email, name: host.name, meeting, link: meetUrl(m, m.hostName) }) === 'sent';
      } catch (err) { console.error('meeting reminder (host) failed:', err.message); }
    }
    out.push(sent);
  }
  return out;
};

let timer = null;
const startReminders = () => {
  if (timer || process.env.MEETING_REMINDERS === 'off') return;
  timer = setInterval(() => { remindDue().catch(err => console.error('meeting reminders:', err.message)); }, 60e3);
  timer.unref();
};

module.exports = { remindDue, startReminders, LEAD_MS };
