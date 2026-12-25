const JSZip = require('jszip');
const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const { Employee, Admin, ChatConversation, ChatMember, ChatMessage, ChatFile } = require('../models');
const { MANAGER_ROLES } = require('../middleware/chatAuth');
const { pmEmployee } = require('./reviewFlow');
const { renderChatTranscript } = require('../utils/chatExportDoc');
const { generatePdfFromHtml } = require('../utils/pdfGenerator');
const chatPush = require('../utils/chatPush');

// «المحادثات» — chat between employees and the manager: private
// conversations and groups, any file type, saved history, PDF / ZIP export.
// Clients poll for new messages (GET …/messages?since=…), so no socket
// set-up is needed.
//
// A participant is an employee (employeeId) or a manager login (Admin
// adminId); both are UUIDs, kept in chat_members.employeeId and
// chat_messages.senderId, and resolved to names by `directory`.

const MAX_FILE = 50 * 1024 * 1024;
const MAX_THUMB = 400 * 1024;
const MAX_TEXT = 5000;
const DELETE_WINDOW_MS = 60 * 60 * 1000; // a sender can delete a message within an hour

const bad = (status, message, messageAr) => Object.assign(new Error(message), { status, messageAr });
const fail = (res, e, tag) => {
  if (e.status) return res.status(e.status).json({ message: e.message, messageAr: e.messageAr });
  console.error(`chat ${tag}:`, e);
  return res.status(500).json({ message: 'Server error', messageAr: 'خطأ في الخادم، حاول مرة أخرى' });
};
const me = (req) => req.chat.id;
const myName = (req) => req.chat.name;
const str = (v, max) => String(v == null ? '' : v).trim().slice(0, max);
const hdr = (req, name) => { try { return decodeURIComponent(String(req.get(name) || '')); } catch { return String(req.get(name) || ''); } };
const isImage = (mime) => /^image\/(png|jpe?g|gif|webp|bmp|svg\+xml)$/i.test(mime || '');

const MIME_BY_EXT = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml',
  dxf: 'image/vnd.dxf', dwg: 'image/vnd.dwg', stl: 'model/stl', obj: 'model/obj', step: 'model/step', stp: 'model/step', '3mf': 'model/3mf',
  ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  zip: 'application/zip', rar: 'application/vnd.rar', txt: 'text/plain', mp4: 'video/mp4', mp3: 'audio/mpeg'
};
const guessMime = (name, given) => {
  const g = String(given || '').toLowerCase().slice(0, 150);
  if (g && g !== 'application/octet-stream') return g;
  return MIME_BY_EXT[String(name).split('.').pop().toLowerCase()] || 'application/octet-stream';
};
const safeFile = (s) => String(s || 'file').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 150);
const disposition = (kind, name) => `${kind}; filename="${safeFile(name).replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(safeFile(name))}`;

const empAttrs = ['employeeId', 'name', 'section', 'sections', 'isActive'];
const MANAGER_TITLE = 'المدير';
const PM_TITLE = 'مسؤول إدارة المشاريع';

// id → { name, section, sections, title, kind, isActive } for employees and managers.
const directory = async (ids) => {
  const u = [...new Set(ids.filter(Boolean).map(String))];
  const out = new Map();
  if (!u.length) return out;
  const [emps, admins, pm] = await Promise.all([
    Employee.findAll({ where: { employeeId: u }, attributes: empAttrs }),
    Admin.findAll({ where: { adminId: u }, attributes: ['adminId', 'fullName', 'username', 'isActive'] }),
    pmEmployee().catch(() => null)
  ]);
  emps.forEach(e => out.set(e.employeeId, {
    name: e.name, section: e.section || null, sections: e.sections || [], kind: 'employee',
    title: pm && pm.employeeId === e.employeeId ? PM_TITLE : null, isActive: e.isActive !== false
  }));
  admins.forEach(a => out.set(a.adminId, {
    name: a.fullName || a.username, section: null, sections: [], kind: 'manager', title: MANAGER_TITLE, isActive: a.isActive !== false
  }));
  return out;
};
const dirOfConvs = (convs) => directory(convs.flatMap(c => (c.members || []).map(x => x.employeeId)));
const dirOfMsgs = (rows) => directory(rows.map(m => m.senderId));

// Active people one can chat with, by id (employees and manager logins).
const findPeople = async (ids) => {
  const u = [...new Set(ids.filter(Boolean).map(String))];
  if (!u.length) return [];
  const [emps, admins] = await Promise.all([
    Employee.findAll({ where: { employeeId: u, isActive: true }, attributes: ['employeeId', 'name'] }),
    Admin.findAll({ where: { adminId: u, isActive: true, role: MANAGER_ROLES }, attributes: ['adminId', 'fullName', 'username'] })
  ]);
  return [
    ...admins.map(a => ({ id: a.adminId, name: a.fullName || a.username })),
    ...emps.map(e => ({ id: e.employeeId, name: e.name }))
  ];
};

// The caller's active membership, or 404.
const membership = async (conversationId, employeeId) => {
  const m = await ChatMember.findOne({ where: { conversationId: String(conversationId), employeeId, leftAt: null } });
  if (!m) throw bad(404, 'Conversation not found', 'المحادثة غير موجودة أو لم تعد عضوًا فيها');
  return m;
};

const loadConv = (conversationId) => ChatConversation.findByPk(conversationId, {
  include: [{ model: ChatMember, as: 'members' }]
});
// One conversation, ready to send.
const convView = async (conversationId, myId) => {
  const conv = await loadConv(conversationId);
  return convOut(conv, myId, 0, await dirOfConvs([conv]));
};

const titleFor = (conv, myId, dir) => {
  if (conv.type === 'group') return conv.title || 'مجموعة';
  const other = (conv.members || []).find(x => x.employeeId !== myId);
  return dir.get(other?.employeeId)?.name || 'محادثة';
};

const convOut = (conv, myId, unread, dir) => {
  const mine = (conv.members || []).find(x => x.employeeId === myId);
  return {
    id: conv.conversationId,
    type: conv.type,
    title: titleFor(conv, myId, dir),
    groupTitle: conv.title,
    createdById: conv.createdById,
    myRole: mine?.role || 'member',
    muted: !!mine?.muted,
    members: (conv.members || [])
      .map(x => {
        const p = dir.get(x.employeeId);
        return {
          employeeId: x.employeeId, name: p?.name || '—', section: p?.section || null, title: p?.title || null, kind: p?.kind || 'employee',
          role: x.role, lastReadAt: x.lastReadAt, active: !x.leftAt && p?.isActive !== false, joinedAt: x.joinedAt
        };
      })
      .sort((a, b) => (b.active - a.active) || (a.role === 'admin' ? -1 : b.role === 'admin' ? 1 : 0) || a.name.localeCompare(b.name, 'ar')),
    lastMessageAt: conv.lastMessageAt,
    lastPreview: conv.lastPreview,
    lastSenderName: conv.lastSenderName,
    createdAt: conv.createdAt,
    unread: unread || 0
  };
};

const msgOut = (m, dir) => ({
  id: m.messageId,
  conversationId: m.conversationId,
  senderId: m.senderId,
  senderName: dir?.get(m.senderId)?.name || m.senderName || null,
  kind: m.kind,
  body: m.deletedAt ? null : m.body,
  file: m.fileId && !m.deletedAt ? { id: m.fileId, name: m.fileName, mime: m.fileMime, size: m.fileSize, hasThumb: m.hasThumb, isImage: isImage(m.fileMime) } : null,
  replyToId: m.replyToId,
  deleted: !!m.deletedAt,
  createdAt: m.createdAt,
  updatedAt: m.updatedAt
});

const preview = (m) => (m.kind === 'file' ? `📎 ${m.fileName}${m.body ? ` — ${m.body}` : ''}` : String(m.body || '')).replace(/\s+/g, ' ').slice(0, 200);

const touch = async (conversationId, msg, senderName, t) => {
  await ChatConversation.update(
    { lastMessageAt: msg.createdAt, lastPreview: preview(msg), lastSenderName: msg.kind === 'system' ? null : senderName },
    { where: { conversationId }, transaction: t }
  );
};
const systemLine = async (conversationId, body, t) => {
  const m = await ChatMessage.create({ conversationId, kind: 'system', body }, { transaction: t });
  await touch(conversationId, m, null, t);
  return m;
};
const markRead = (conversationId, employeeId, t) => ChatMember.update({ lastReadAt: new Date() }, { where: { conversationId, employeeId }, transaction: t });

// Unread counts of the caller's conversations: { conversationId: n }.
const unreadMap = async (employeeId) => {
  const rows = await sequelize.query(`
    SELECT msg."conversationId" AS id, COUNT(*)::int AS n
      FROM chat_messages msg
      JOIN chat_members mem ON mem."conversationId" = msg."conversationId" AND mem."employeeId" = :me AND mem."leftAt" IS NULL
     WHERE msg."createdAt" > COALESCE(mem."lastReadAt", mem."joinedAt")
       AND msg."kind" <> 'system'
       AND (msg."senderId" IS NULL OR msg."senderId" <> :me)
       AND msg."deletedAt" IS NULL
     GROUP BY msg."conversationId"`, { replacements: { me: employeeId }, type: sequelize.QueryTypes.SELECT });
  return Object.fromEntries(rows.map(r => [r.id, r.n]));
};

// ── People & conversations ─────────────────────────────────────────

// GET /people — colleagues to start a chat with.
exports.people = async (req, res) => {
  try {
    const [emps, admins, pm] = await Promise.all([
      Employee.findAll({ where: { isActive: true, employeeId: { [Op.ne]: me(req) } }, attributes: ['employeeId', 'name', 'section', 'sections'], order: [['name', 'ASC']] }),
      Admin.findAll({ where: { isActive: true, role: MANAGER_ROLES, adminId: { [Op.ne]: me(req) } }, attributes: ['adminId', 'fullName', 'username'], order: [['fullName', 'ASC']] }),
      pmEmployee().catch(() => null)
    ]);
    // The manager and the project manager first, then everyone by name.
    const people = [
      ...admins.map(a => ({ employeeId: a.adminId, name: a.fullName || a.username, section: null, sections: [], kind: 'manager', title: MANAGER_TITLE })),
      ...emps.map(e => ({ employeeId: e.employeeId, name: e.name, section: e.section, sections: e.sections || [], kind: 'employee', title: pm && pm.employeeId === e.employeeId ? PM_TITLE : null }))
    ].sort((a, b) => (!!b.title - !!a.title));
    res.json({ people });
  } catch (e) { fail(res, e, 'people'); }
};

// GET /conversations
exports.list = async (req, res) => {
  try {
    const mine = await ChatMember.findAll({ where: { employeeId: me(req), leftAt: null }, attributes: ['conversationId'] });
    const ids = mine.map(x => x.conversationId);
    const [convs, unread] = await Promise.all([
      ids.length ? ChatConversation.findAll({
        where: { conversationId: ids },
        include: [{ model: ChatMember, as: 'members' }]
      }) : [],
      unreadMap(me(req))
    ]);
    const dir = await dirOfConvs(convs);
    const out = convs.map(c => convOut(c, me(req), unread[c.conversationId] || 0, dir))
      // A private chat nobody wrote in yet stays out of the list.
      .filter(c => c.type === 'group' || c.lastMessageAt)
      .sort((a, b) => new Date(b.lastMessageAt || b.createdAt) - new Date(a.lastMessageAt || a.createdAt));
    res.json({ me: { employeeId: me(req), name: myName(req), kind: req.chat.kind }, conversations: out });
  } catch (e) { fail(res, e, 'list'); }
};

// GET /unread — total for the dashboard badge.
exports.unread = async (req, res) => {
  try {
    const map = await unreadMap(me(req));
    res.json({ total: Object.values(map).reduce((a, n) => a + n, 0), conversations: Object.keys(map).length });
  } catch (e) { fail(res, e, 'unread'); }
};

// POST /conversations/direct { employeeId } — open (or create) a private chat.
exports.openDirect = async (req, res) => {
  try {
    const [other] = await findPeople([String(req.body?.employeeId || '')]);
    if (!other || other.id === me(req)) throw bad(400, 'Pick a colleague', 'اختر زميلًا لبدء المحادثة');
    const key = [me(req), other.id].sort().join(':');
    let conv = await ChatConversation.findOne({ where: { directKey: key } });
    if (!conv) {
      try {
        conv = await sequelize.transaction(async (t) => {
          const c = await ChatConversation.create({ type: 'direct', directKey: key, createdById: me(req) }, { transaction: t });
          await ChatMember.bulkCreate([
            { conversationId: c.conversationId, employeeId: me(req), role: 'member', lastReadAt: new Date() },
            { conversationId: c.conversationId, employeeId: other.id, role: 'member' }
          ], { transaction: t });
          return c;
        });
      } catch (err) {
        if (err.name !== 'SequelizeUniqueConstraintError') throw err;
        conv = await ChatConversation.findOne({ where: { directKey: key } }); // opened at the same moment by the other side
      }
    }
    res.json({ conversation: await convView(conv.conversationId, me(req)) });
  } catch (e) { fail(res, e, 'openDirect'); }
};

// POST /conversations/group { title, memberIds }
exports.createGroup = async (req, res) => {
  try {
    const title = str(req.body?.title, 120);
    if (!title) throw bad(400, 'Name the group', 'اكتب اسم المجموعة');
    const ids = [...new Set((Array.isArray(req.body?.memberIds) ? req.body.memberIds : []).map(String))].filter(x => x !== me(req)).slice(0, 200);
    const people = await findPeople(ids);
    if (!people.length) throw bad(400, 'Add members', 'أضف عضوًا واحدًا على الأقل إلى المجموعة');
    const conv = await sequelize.transaction(async (t) => {
      const c = await ChatConversation.create({ type: 'group', title, createdById: me(req) }, { transaction: t });
      await ChatMember.bulkCreate([
        { conversationId: c.conversationId, employeeId: me(req), role: 'admin', lastReadAt: new Date() },
        ...people.map(p => ({ conversationId: c.conversationId, employeeId: p.id, role: 'member' }))
      ], { transaction: t });
      await systemLine(c.conversationId, `أنشأ ${myName(req)} المجموعة «${title}»`, t);
      return c;
    });
    chatPush.pushAdded({ conversationId: conv.conversationId, title, ids: people.map(p => p.id), byName: myName(req) });
    res.status(201).json({ conversation: await convView(conv.conversationId, me(req)) });
  } catch (e) { fail(res, e, 'createGroup'); }
};

// GET /conversations/:id
exports.get = async (req, res) => {
  try {
    await membership(req.params.id, me(req));
    res.json({ conversation: await convView(req.params.id, me(req)) });
  } catch (e) { fail(res, e, 'get'); }
};

const requireAdmin = async (req) => {
  const m = await membership(req.params.id, me(req));
  const conv = await ChatConversation.findByPk(m.conversationId);
  if (conv.type !== 'group') throw bad(400, 'Not a group', 'هذه محادثة خاصة وليست مجموعة');
  if (m.role !== 'admin') throw bad(403, 'Admins only', 'هذا الإجراء لمشرف المجموعة فقط');
  return conv;
};

// PATCH /conversations/:id { title } — rename a group (its admin).
exports.rename = async (req, res) => {
  try {
    const conv = await requireAdmin(req);
    const title = str(req.body?.title, 120);
    if (!title) throw bad(400, 'Name the group', 'اكتب اسم المجموعة');
    if (title !== conv.title) {
      await sequelize.transaction(async (t) => {
        await conv.update({ title }, { transaction: t });
        await systemLine(conv.conversationId, `غيّر ${myName(req)} اسم المجموعة إلى «${title}»`, t);
      });
    }
    res.json({ conversation: await convView(conv.conversationId, me(req)) });
  } catch (e) { fail(res, e, 'rename'); }
};

// POST /conversations/:id/members { employeeIds } — add people (admin).
exports.addMembers = async (req, res) => {
  try {
    const conv = await requireAdmin(req);
    const ids = [...new Set((Array.isArray(req.body?.employeeIds) ? req.body.employeeIds : []).map(String))].slice(0, 200);
    const people = await findPeople(ids);
    if (!people.length) throw bad(400, 'Pick people', 'اختر من تريد إضافته');
    const addedIds = [];
    await sequelize.transaction(async (t) => {
      const added = [];
      for (const p of people) {
        // eslint-disable-next-line no-await-in-loop
        const ex = await ChatMember.findOne({ where: { conversationId: conv.conversationId, employeeId: p.id }, transaction: t });
        if (ex && !ex.leftAt) continue;
        // eslint-disable-next-line no-await-in-loop
        if (ex) await ex.update({ leftAt: null, role: 'member', joinedAt: new Date(), lastReadAt: null }, { transaction: t });
        // eslint-disable-next-line no-await-in-loop
        else await ChatMember.create({ conversationId: conv.conversationId, employeeId: p.id, role: 'member' }, { transaction: t });
        added.push(p.name);
        addedIds.push(p.id);
      }
      if (added.length) await systemLine(conv.conversationId, `أضاف ${myName(req)}: ${added.join('، ')}`, t);
    });
    if (addedIds.length) chatPush.pushAdded({ conversationId: conv.conversationId, title: conv.title, ids: addedIds, byName: myName(req) });
    res.json({ conversation: await convView(conv.conversationId, me(req)) });
  } catch (e) { fail(res, e, 'addMembers'); }
};

// DELETE /conversations/:id/members/:employeeId — remove (admin) or leave (self).
exports.removeMember = async (req, res) => {
  try {
    const mine = await membership(req.params.id, me(req));
    const conv = await ChatConversation.findByPk(mine.conversationId);
    if (conv.type !== 'group') throw bad(400, 'Not a group', 'لا يمكن مغادرة محادثة خاصة');
    const target = String(req.params.employeeId);
    const self = target === me(req);
    if (!self && mine.role !== 'admin') throw bad(403, 'Admins only', 'إزالة الأعضاء لمشرف المجموعة فقط');
    const m = await ChatMember.findOne({ where: { conversationId: conv.conversationId, employeeId: target, leftAt: null } });
    if (!m) throw bad(404, 'Not a member', 'ليس عضوًا في المجموعة');
    await sequelize.transaction(async (t) => {
      await m.update({ leftAt: new Date() }, { transaction: t });
      await systemLine(conv.conversationId, self ? `غادر ${myName(req)} المجموعة` : `أزال ${myName(req)} ${(await directory([target])).get(target)?.name || 'عضوًا'} من المجموعة`, t);
      // A group never stays without an admin: the longest-standing member takes over.
      if (m.role === 'admin') {
        const admins = await ChatMember.count({ where: { conversationId: conv.conversationId, leftAt: null, role: 'admin' }, transaction: t });
        if (!admins) {
          const next = await ChatMember.findOne({ where: { conversationId: conv.conversationId, leftAt: null }, order: [['joinedAt', 'ASC']], transaction: t });
          if (next) await next.update({ role: 'admin' }, { transaction: t });
        }
      }
    });
    res.json({ ok: true, left: self });
  } catch (e) { fail(res, e, 'removeMember'); }
};

// POST /conversations/:id/admins/:employeeId — make a member an admin.
exports.makeAdmin = async (req, res) => {
  try {
    const conv = await requireAdmin(req);
    const m = await ChatMember.findOne({ where: { conversationId: conv.conversationId, employeeId: String(req.params.employeeId), leftAt: null } });
    if (!m) throw bad(404, 'Not a member', 'ليس عضوًا في المجموعة');
    await m.update({ role: 'admin' });
    res.json({ conversation: await convView(conv.conversationId, me(req)) });
  } catch (e) { fail(res, e, 'makeAdmin'); }
};

// ── Messages ──────────────────────────────────────────────────────


// GET /conversations/:id/messages
//   ?before=ISO&limit=40  → an older page (newest last)
//   ?since=ISO            → everything new or changed (deleted) since then
// Always returns the members' read marks for the ✓✓ ticks, and `cursor`
// for the next poll.
exports.messages = async (req, res) => {
  try {
    const mine = await membership(req.params.id, me(req));
    const where = { conversationId: mine.conversationId };
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 40, 1), 100);
    let rows; let hasMore = false;
    const cursor = new Date(Date.now() - 5000); // overlap a few seconds; the client de-duplicates
    if (req.query.since) {
      chatPush.markViewing(mine.conversationId, me(req)); // the thread polls only while it is on screen
      const since = new Date(req.query.since);
      if (Number.isNaN(since.getTime())) throw bad(400, 'Bad since', 'طلب غير صالح');
      rows = await ChatMessage.findAll({ where: { ...where, updatedAt: { [Op.gte]: since } }, order: [['createdAt', 'ASC']], limit: 300 });
    } else {
      if (req.query.before) where.createdAt = { [Op.lt]: new Date(req.query.before) };
      rows = await ChatMessage.findAll({ where, order: [['createdAt', 'DESC']], limit: limit + 1 });
      hasMore = rows.length > limit;
      rows = rows.slice(0, limit).reverse();
    }
    const members = await ChatMember.findAll({ where: { conversationId: mine.conversationId }, attributes: ['employeeId', 'lastReadAt', 'leftAt'] });
    const dir = await dirOfMsgs(rows);
    res.json({
      messages: rows.map(m => msgOut(m, dir)),
      hasMore,
      cursor,
      reads: members.filter(x => !x.leftAt).map(x => ({ employeeId: x.employeeId, lastReadAt: x.lastReadAt }))
    });
  } catch (e) { fail(res, e, 'messages'); }
};

// POST /conversations/:id/messages { body, replyToId }
exports.send = async (req, res) => {
  try {
    const mine = await membership(req.params.id, me(req));
    const body = String(req.body?.body == null ? '' : req.body.body).replace(/\s+$/, '').slice(0, MAX_TEXT);
    if (!body.trim()) throw bad(400, 'Empty message', 'اكتب رسالة');
    const replyToId = req.body?.replyToId ? String(req.body.replyToId) : null;
    const msg = await sequelize.transaction(async (t) => {
      const m = await ChatMessage.create({ conversationId: mine.conversationId, senderId: me(req), kind: 'text', body, replyToId }, { transaction: t });
      await touch(mine.conversationId, m, myName(req), t);
      await markRead(mine.conversationId, me(req), t);
      return m;
    });
    msg.senderName = myName(req);
    res.status(201).json({ message: msgOut(msg) });
    chatPush.pushMessage({ conversationId: mine.conversationId, msg, senderId: me(req), senderName: myName(req) });
  } catch (e) { fail(res, e, 'send'); }
};

// POST /conversations/:id/files — raw body = the file (any type).
// Headers: X-File-Name, X-File-Type, X-Caption (URI-encoded).
exports.upload = async (req, res) => {
  try {
    const mine = await membership(req.params.id, me(req));
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || !buf.length) throw bad(400, 'Empty file', 'الملف فارغ');
    if (buf.length > MAX_FILE) throw bad(413, 'File too large', `الحد الأقصى للملف ${MAX_FILE / 1048576} MB`);
    const name = str(hdr(req, 'X-File-Name'), 255) || 'file';
    const mime = guessMime(name, req.get('X-File-Type'));
    const caption = str(hdr(req, 'X-Caption'), MAX_TEXT) || null;
    const msg = await sequelize.transaction(async (t) => {
      const f = await ChatFile.create({ conversationId: mine.conversationId, uploadedBy: me(req), name, mime, size: buf.length, content: buf }, { transaction: t });
      const m = await ChatMessage.create({
        conversationId: mine.conversationId, senderId: me(req), kind: 'file', body: caption,
        fileId: f.fileId, fileName: name, fileMime: mime, fileSize: buf.length
      }, { transaction: t });
      await touch(mine.conversationId, m, myName(req), t);
      await markRead(mine.conversationId, me(req), t);
      return m;
    });
    msg.senderName = myName(req);
    res.status(201).json({ message: msgOut(msg) });
    chatPush.pushMessage({ conversationId: mine.conversationId, msg, senderId: me(req), senderName: myName(req) });
  } catch (e) { fail(res, e, 'upload'); }
};

// POST /files/:fileId/thumb — raw JPEG preview of an image (its uploader).
exports.thumb = async (req, res) => {
  try {
    const f = await ChatFile.findByPk(String(req.params.fileId), { attributes: ['fileId', 'uploadedBy', 'mime', 'conversationId'] });
    if (!f || f.uploadedBy !== me(req)) throw bad(404, 'File not found', 'الملف غير موجود');
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || !buf.length || buf.length > MAX_THUMB) throw bad(400, 'Bad preview', 'معاينة غير صالحة');
    await ChatFile.update({ thumb: buf }, { where: { fileId: f.fileId } });
    await ChatMessage.update({ hasThumb: true }, { where: { fileId: f.fileId } });
    res.json({ ok: true });
  } catch (e) { fail(res, e, 'thumb'); }
};

// GET /files/:fileId[?thumb=1][&inline=1] — download a shared file.
exports.file = async (req, res) => {
  try {
    const wantThumb = req.query.thumb === '1';
    const meta = await ChatFile.findByPk(String(req.params.fileId), { attributes: ['fileId', 'conversationId', 'name', 'mime', 'size'] });
    if (!meta) throw bad(404, 'File not found', 'الملف غير موجود');
    await membership(meta.conversationId, me(req));
    const msg = await ChatMessage.findOne({ where: { fileId: meta.fileId }, attributes: ['deletedAt'] });
    if (msg?.deletedAt) throw bad(410, 'Deleted', 'حُذف هذا الملف');
    const row = await ChatFile.findByPk(meta.fileId, { attributes: wantThumb ? ['thumb', 'content'] : ['content'] });
    const thumbOk = wantThumb && row.thumb && row.thumb.length;
    const data = thumbOk ? row.thumb : row.content;
    res.set('Content-Type', thumbOk ? 'image/jpeg' : (meta.mime || 'application/octet-stream'));
    res.set('Content-Length', String(data.length));
    res.set('Cache-Control', 'private, max-age=86400');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Content-Disposition', disposition(req.query.inline === '1' && isImage(meta.mime) && meta.mime !== 'image/svg+xml' ? 'inline' : 'attachment', meta.name));
    res.send(data);
  } catch (e) { fail(res, e, 'file'); }
};

// GET /conversations/:id/files — every file shared in a conversation.
exports.files = async (req, res) => {
  try {
    const mine = await membership(req.params.id, me(req));
    const rows = await ChatMessage.findAll({
      where: { conversationId: mine.conversationId, kind: 'file', deletedAt: null },
      order: [['createdAt', 'DESC']], limit: 500
    });
    const dir = await dirOfMsgs(rows);
    res.json({ files: rows.map(m => msgOut(m, dir)) });
  } catch (e) { fail(res, e, 'files'); }
};

// POST /conversations/:id/read
exports.read = async (req, res) => {
  try {
    const mine = await membership(req.params.id, me(req));
    await markRead(mine.conversationId, me(req));
    chatPush.markViewing(mine.conversationId, me(req));
    res.json({ ok: true });
  } catch (e) { fail(res, e, 'read'); }
};

// POST /conversations/:id/mute { muted } — this member's phone
// notifications for the conversation (the history and unread count stay).
exports.mute = async (req, res) => {
  try {
    const mine = await membership(req.params.id, me(req));
    const muted = req.body?.muted === true || req.body?.muted === 'true';
    await mine.update({ muted });
    res.json({ muted });
  } catch (e) { fail(res, e, 'mute'); }
};

// DELETE /messages/:id — the sender, within an hour: the message stays in
// the history as «حُذفت هذه الرسالة» and its file is removed.
exports.removeMessage = async (req, res) => {
  try {
    const m = await ChatMessage.findByPk(String(req.params.id));
    if (!m) throw bad(404, 'Not found', 'الرسالة غير موجودة');
    await membership(m.conversationId, me(req));
    if (m.senderId !== me(req)) throw bad(403, 'Not yours', 'يمكنك حذف رسائلك فقط');
    if (m.deletedAt) return res.json({ ok: true });
    if (Date.now() - new Date(m.createdAt).getTime() > DELETE_WINDOW_MS) throw bad(409, 'Too late', 'يمكن حذف الرسالة خلال ساعة من إرسالها فقط');
    await sequelize.transaction(async (t) => {
      await m.update({ deletedAt: new Date(), body: null }, { transaction: t });
      if (m.fileId) await ChatFile.destroy({ where: { fileId: m.fileId }, transaction: t });
      const conv = await ChatConversation.findByPk(m.conversationId, { transaction: t });
      if (conv && new Date(conv.lastMessageAt).getTime() === new Date(m.createdAt).getTime()) {
        await conv.update({ lastPreview: 'حُذفت هذه الرسالة' }, { transaction: t });
      }
    });
    res.json({ ok: true });
  } catch (e) { fail(res, e, 'removeMessage'); }
};

// ── Export ────────────────────────────────────────────────────────

// GET /conversations/:id/export?format=pdf|zip&from=YYYY-MM-DD&to=YYYY-MM-DD
//   pdf — the formatted transcript (image previews included)
//   zip — المحادثة.html + المحادثة.pdf + every shared file in «الملفات/»
exports.exportChat = async (req, res) => {
  try {
    const mine = await membership(req.params.id, me(req));
    const conv = await loadConv(mine.conversationId);
    const format = req.query.format === 'zip' ? 'zip' : 'pdf';
    const where = { conversationId: conv.conversationId };
    const from = /^\d{4}-\d{2}-\d{2}$/.test(req.query.from || '') ? new Date(`${req.query.from}T00:00:00+03:00`) : null;
    const to = /^\d{4}-\d{2}-\d{2}$/.test(req.query.to || '') ? new Date(`${req.query.to}T23:59:59.999+03:00`) : null;
    if (from || to) where.createdAt = { ...(from ? { [Op.gte]: from } : {}), ...(to ? { [Op.lte]: to } : {}) };
    const rows = await ChatMessage.findAll({ where, order: [['createdAt', 'ASC']], limit: 20000 });
    const [dir, mdir] = await Promise.all([dirOfConvs([conv]), dirOfMsgs(rows)]);
    const messages = rows.map(m => msgOut(m, mdir));
    const view = convOut(conv, me(req), 0, dir);
    // A private chat's transcript names both people.
    if (view.type === 'direct') view.title = `محادثة ${view.members.map(x => x.name).join(' و ')}`;
    const fileMsgs = messages.filter(m => m.file);
    const base = safeFile(view.type === 'direct' ? view.title : `محادثة - ${view.title}`);

    // Previews for the PDF: the stored thumbnail, or the image itself when small.
    const previews = {};
    const imgs = fileMsgs.filter(m => m.file.isImage).slice(-150);
    if (imgs.length) {
      const blobs = await ChatFile.findAll({ where: { fileId: imgs.map(m => m.file.id) }, attributes: ['fileId', 'thumb', 'mime', 'size', sequelize.literal('CASE WHEN "size" <= 2097152 THEN "content" ELSE NULL END AS "small"')] });
      blobs.forEach(b => {
        const small = b.get('small');
        if (b.thumb && b.thumb.length) previews[b.fileId] = `data:image/jpeg;base64,${Buffer.from(b.thumb).toString('base64')}`;
        else if (small && b.mime !== 'image/svg+xml') previews[b.fileId] = `data:${b.mime};base64,${Buffer.from(small).toString('base64')}`;
      });
    }
    const common = { exportedBy: myName(req), from, to, me: me(req) };
    const pdfHtml = renderChatTranscript(view, messages, { ...common, imageSrc: (m) => previews[m.file.id] || null });

    if (format === 'pdf') {
      const pdf = await generatePdfFromHtml(pdfHtml, { landscape: false, format: 'A4', timeout: 120000 });
      res.set('Content-Type', 'application/pdf');
      res.set('Content-Disposition', disposition('attachment', `${base}.pdf`));
      return res.send(pdf);
    }

    // ZIP: transcript (HTML + PDF) and every file, named in order.
    const zip = new JSZip();
    const names = {};
    const used = new Set();
    fileMsgs.forEach((m, i) => {
      let n = `${String(i + 1).padStart(3, '0')} - ${safeFile(m.file.name)}`;
      while (used.has(n)) n = `_${n}`;
      used.add(n);
      names[m.file.id] = `الملفات/${n}`;
    });
    let totalBytes = 0;
    for (let i = 0; i < fileMsgs.length; i += 20) {
      // eslint-disable-next-line no-await-in-loop
      const chunk = await ChatFile.findAll({ where: { fileId: fileMsgs.slice(i, i + 20).map(m => m.file.id) }, attributes: ['fileId', 'content'] });
      chunk.forEach(f => { totalBytes += f.content.length; zip.file(names[f.fileId], f.content); });
      if (totalBytes > 1024 * 1024 * 1024) throw bad(413, 'Too large', 'الملفات أكبر من 1GB — صدّر فترة أقصر');
    }
    const htmlForZip = renderChatTranscript(view, messages, {
      ...common,
      fileHref: (m) => encodeURI(names[m.file.id] || ''),
      imageSrc: (m) => (m.file.isImage ? encodeURI(names[m.file.id] || '') : null)
    });
    zip.file('المحادثة.html', htmlForZip);
    try {
      zip.file('المحادثة.pdf', await generatePdfFromHtml(pdfHtml, { landscape: false, format: 'A4', timeout: 120000 }));
    } catch (err) {
      console.error('chat export pdf (zip):', err.message); // the HTML transcript is still there
    }
    const out = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 5 } });
    res.set('Content-Type', 'application/zip');
    res.set('Content-Disposition', disposition('attachment', `${base}.zip`));
    res.send(out);
  } catch (e) { fail(res, e, 'export'); }
};
