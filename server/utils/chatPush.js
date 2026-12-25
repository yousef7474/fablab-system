const { Op } = require('sequelize');
const { pushToAccount } = require('./webPush');

// «المحادثات» on the phone: a new chat message goes, as a push notification,
// to every member of the conversation who has the app's notifications on —
// except its sender, members who muted the conversation, and anyone who has
// it open on screen right now (their thread polls every 3 s while visible).
// One notification per conversation on the device: the next message
// replaces it (tag), with the unread count in the title.

const models = () => require('../models');
const VIEW_MS = 10 * 1000;
const viewing = new Map(); // `${memberId}:${conversationId}` → last poll time

const markViewing = (conversationId, memberId) => {
  const now = Date.now();
  if (viewing.size > 5000) for (const [k, t] of viewing) if (now - t > VIEW_MS) viewing.delete(k);
  viewing.set(`${memberId}:${conversationId}`, now);
};
const isViewing = (conversationId, memberId) => Date.now() - (viewing.get(`${memberId}:${conversationId}`) || 0) < VIEW_MS;

const oneLine = (s, max) => {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};
const preview = (msg) => {
  if (msg.kind === 'file') {
    // Pictures only (DXF / DWG are stored as image/vnd.* — they are files).
    const what = /^image\/(png|jpe?g|gif|webp|bmp|svg\+xml)$/i.test(msg.fileMime || '') ? '📷 صورة' : `📎 ${oneLine(msg.fileName, 60)}`;
    return msg.body ? `${what} — ${oneLine(msg.body, 120)}` : what;
  }
  return oneLine(msg.body, 180);
};
const countAr = (n) => (n === 2 ? 'رسالتان جديدتان' : n <= 10 ? `${n} رسائل جديدة` : `${n} رسالة جديدة`);

// The people behind member ids: employees and manager logins, active only.
const accountsOf = async (ids) => {
  const { Employee, Admin } = models();
  if (!ids.length) return [];
  const [emps, admins] = await Promise.all([
    Employee.findAll({ where: { employeeId: ids, isActive: true }, attributes: ['employeeId'] }),
    Admin.findAll({ where: { adminId: ids, isActive: true }, attributes: ['adminId', 'role'] })
  ]);
  return [
    ...emps.map(e => ({ id: e.employeeId, account: { userType: 'employee', userId: e.employeeId, user: e } })),
    ...admins.map(a => ({ id: a.adminId, account: { userType: 'admin', userId: a.adminId, user: a } }))
  ];
};
const linkFor = (account, conversationId) => `${account.userType === 'admin' ? '/manager/dashboard' : '/employee/dashboard'}?tab=chat&chat=${conversationId}`;

// After a text or file message is saved (and committed).
const notifyMessage = async ({ conversationId, msg, senderId, senderName }) => {
  const { ChatConversation, ChatMember, ChatMessage } = models();
  const conv = await ChatConversation.findByPk(conversationId, { attributes: ['conversationId', 'type', 'title'] });
  if (!conv) return 0;
  const members = await ChatMember.findAll({
    where: { conversationId, leftAt: null, employeeId: { [Op.ne]: senderId } },
    attributes: ['employeeId', 'lastReadAt', 'joinedAt', 'muted']
  });
  const targets = members.filter(m => !m.muted && !isViewing(conversationId, m.employeeId));
  if (!targets.length) return 0;
  const byId = new Map(targets.map(m => [m.employeeId, m]));
  const people = await accountsOf([...byId.keys()]);
  const text = preview(msg);
  const isGroup = conv.type === 'group';
  let sent = 0;
  for (const { id, account } of people) {
    const m = byId.get(id);
    // eslint-disable-next-line no-await-in-loop
    const unread = await ChatMessage.count({
      where: {
        conversationId, kind: { [Op.ne]: 'system' }, deletedAt: null,
        senderId: { [Op.ne]: id },
        createdAt: { [Op.gt]: m.lastReadAt || m.joinedAt || new Date(0) }
      }
    });
    const head = isGroup ? (conv.title || 'مجموعة') : senderName;
    // eslint-disable-next-line no-await-in-loop
    sent += await pushToAccount(account, {
      title: unread > 1 ? `${head} (${countAr(unread)})` : head,
      body: isGroup ? `${senderName}: ${text}` : text,
      url: linkFor(account, conversationId),
      tag: `chat-${conversationId}`,
      dedupe: false
    });
  }
  return sent;
};

// People just added to a group (or to a new group).
const notifyAdded = async ({ conversationId, title, ids, byName }) => {
  const people = await accountsOf(ids);
  let sent = 0;
  for (const { account } of people) {
    // eslint-disable-next-line no-await-in-loop
    sent += await pushToAccount(account, {
      title: title || 'مجموعة',
      body: `أضافك ${byName} إلى المجموعة — اضغط لفتح المحادثة`,
      url: linkFor(account, conversationId),
      tag: `chat-${conversationId}`,
      dedupe: false
    });
  }
  return sent;
};

// Fire and forget: the sender's request never waits for, or fails on, a push.
const later = (fn, args) => setImmediate(() => { fn(args).catch(err => console.error('chat push failed:', err.message)); });

module.exports = {
  markViewing,
  isViewing,
  pushMessage: (args) => later(notifyMessage, args),
  pushAdded: (args) => later(notifyAdded, args),
  notifyMessage,
  notifyAdded,
  _test: { preview, countAr }
};
