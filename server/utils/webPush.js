// Web Push for the team's installed app (iPhone / Android / desktop).
//
// - VAPID keys: VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY from .env when set,
//   otherwise generated once and kept in Settings «web_push_vapid», so a
//   deploy needs no manual step.
// - Mail mirror: @sendgrid/mail's send() is wrapped once at boot. Every
//   e-mail the platform sends to an address that belongs to an active
//   employee or admin account is also pushed to that account's devices —
//   same subject, a short plain-text body, and the e-mail's own link (when
//   it points to the platform) as the tap target. Customers have no
//   accounts, so nothing changes for them.
const webpush = require('web-push');
const sgMail = require('@sendgrid/mail');
const { Op, fn, col, where: sqlWhere } = require('sequelize');

const SETTINGS_KEY = 'web_push_vapid';
const SITE_HOSTS = new Set(['fablabsahsa.com', 'www.fablabsahsa.com']);
try { const h = new URL(process.env.CLIENT_URL || '').host; if (h) SITE_HOSTS.add(h); } catch { /* no CLIENT_URL */ }

let keys = null;            // { publicKey, privateKey }
let keysPromise = null;

const models = () => require('../models');

const subject = () => {
  if (process.env.VAPID_SUBJECT) return process.env.VAPID_SUBJECT;
  const from = process.env.SENDGRID_FROM_EMAIL;
  return from && /@/.test(from) ? `mailto:${from}` : 'https://fablabsahsa.com';
};

const ensureKeys = async () => {
  if (keys) return keys;
  if (keysPromise) return keysPromise;
  keysPromise = (async () => {
    let k = null;
    if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
      k = { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
    } else {
      const { Settings } = models();
      const row = await Settings.findByPk(SETTINGS_KEY);
      if (row && row.value && row.value.publicKey && row.value.privateKey) k = row.value;
      else {
        k = webpush.generateVAPIDKeys();
        await Settings.upsert({ key: SETTINGS_KEY, value: { publicKey: k.publicKey, privateKey: k.privateKey, createdAt: new Date().toISOString() } });
        console.log('🔔 Web Push: generated VAPID keys (kept in settings)');
      }
    }
    webpush.setVapidDetails(subject(), k.publicKey, k.privateKey);
    keys = { publicKey: k.publicKey, privateKey: k.privateKey };
    return keys;
  })();
  try { return await keysPromise; } finally { keysPromise = null; }
};

const publicKey = async () => (await ensureKeys()).publicKey;

/* ---------- mail → text ---------- */
const ENT = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", rlm: '', lrm: '', zwnj: '', middot: '·', laquo: '«', raquo: '»', hellip: '…', mdash: '—', ndash: '–' };
const decode = (s) => String(s)
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => { try { return String.fromCodePoint(parseInt(h, 16)); } catch { return ''; } })
  .replace(/&#(\d+);/g, (_, d) => { try { return String.fromCodePoint(Number(d)); } catch { return ''; } })
  .replace(/&([a-z]+);/gi, (m, n) => (ENT[n.toLowerCase()] ?? m));

const htmlToLines = (html) => decode(String(html || '')
  .replace(/<(head|style|script|title)[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<br\s*\/?>/gi, '\n')
  .replace(/<\/(p|div|tr|li|h[1-6]|table|section|td)>/gi, '\n')
  .replace(/<[^>]+>/g, ' '))
  .split('\n').map(l => l.replace(/[ \t\u00a0]+/g, ' ').trim()).filter(Boolean);

const BRAND = /^(fab ?lab|فاب ?لاب)/i;
const GREETING = /^(مرحب|أهل|اهل|السلام|عزيز|حيّاك|حياك|hello|hi\b|dear)/i;
const anchorTexts = (html) => {
  const out = new Set();
  const re = /<a\b[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(String(html || '')))) {
    const t = decode(m[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    if (t && t.length <= 40) out.add(t);
  }
  return out;
};
const summarize = (msg, subj) => {
  const s = String(subj || '').trim();
  let lines = msg.text ? String(msg.text).split('\n').map(l => l.trim()).filter(Boolean) : htmlToLines(msg.html);
  const buttons = msg.text ? new Set() : anchorTexts(msg.html);
  // Drop the template header (brand line, the subject repeated as a title),
  // a bare greeting line and the buttons' own words.
  lines = lines.filter((l, i) => !(i < 4 && (BRAND.test(l) || l === s)))
    .filter(l => !(l.length <= 40 && GREETING.test(l)) && !buttons.has(l));
  const body = lines.join(' · ').replace(/\s+/g, ' ').trim();
  return body.length > 220 ? `${body.slice(0, 217).trim()}…` : body;
};

// First link in the e-mail that points to the platform → its path.
const linkOf = (html) => {
  const re = /href\s*=\s*["']([^"']+)["']/gi;
  let m;
  while ((m = re.exec(String(html || '')))) {
    try {
      const u = new URL(decode(m[1]));
      if (/^https?:$/.test(u.protocol) && SITE_HOSTS.has(u.host)) return `${u.pathname}${u.search}${u.hash}` || '/';
    } catch { /* relative / mailto / tel */ }
  }
  return null;
};

const homeOf = (userType, user) => (userType === 'employee'
  ? '/employee/dashboard'
  : (user && user.role === 'manager' ? '/manager/dashboard' : '/admin/dashboard'));

/* ---------- recipients ---------- */
const emailsOf = (msg) => {
  const out = [];
  const add = (v) => {
    if (!v) return;
    if (Array.isArray(v)) return v.forEach(add);
    if (typeof v === 'string') return v.split(',').forEach(x => { const e = x.replace(/^.*<|>.*$/g, '').trim().toLowerCase(); if (/@/.test(e)) out.push(e); });
    if (typeof v === 'object' && v.email) return add(String(v.email));
    return undefined;
  };
  add(msg.to); add(msg.cc); add(msg.bcc);
  if (Array.isArray(msg.personalizations)) msg.personalizations.forEach(p => { add(p.to); add(p.cc); add(p.bcc); });
  return [...new Set(out)];
};

const accountsFor = async (emails) => {
  if (!emails.length) return [];
  const { Employee, Admin } = models();
  const lower = { [Op.in]: emails };
  const [emps, admins] = await Promise.all([
    Employee.findAll({ where: { isActive: true, [Op.and]: [sqlWhere(fn('lower', col('email')), lower)] }, attributes: ['employeeId', 'email'] }),
    Admin.findAll({ where: { isActive: true, [Op.and]: [sqlWhere(fn('lower', col('email')), lower)] }, attributes: ['adminId', 'email', 'role'] })
  ]);
  return [
    ...emps.map(e => ({ userType: 'employee', userId: e.employeeId, user: e })),
    ...admins.map(a => ({ userType: 'admin', userId: a.adminId, user: a }))
  ];
};

/* ---------- sending ---------- */
const sendTo = async (sub, payload) => {
  try {
    await webpush.sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify(payload),
      { TTL: 2 * 24 * 60 * 60, urgency: 'high' }
    );
    await sub.update({ lastSuccessAt: new Date(), failCount: 0 });
    return true;
  } catch (err) {
    const code = err && err.statusCode;
    // 404/410: the device unsubscribed or the app was removed.
    if (code === 404 || code === 410) await sub.destroy().catch(() => {});
    else {
      await sub.update({ failCount: (sub.failCount || 0) + 1 }).catch(() => {});
      if ((sub.failCount || 0) >= 20) await sub.destroy().catch(() => {});
      console.error('web push failed:', code || '', (err && (err.body || err.message)) || err);
    }
    return false;
  }
};

// The same event often reaches the manager twice — a bell notification and
// an e-mail with the same title. One push per account+title per 3 minutes.
const DEDUPE_MS = 3 * 60 * 1000;
const recent = new Map();
const seenRecently = (key) => {
  const now = Date.now();
  for (const [k, t] of recent) if (now - t > DEDUPE_MS) recent.delete(k);
  if (recent.has(key)) return true;
  recent.set(key, now);
  return false;
};

// payload: { title, body, url?, tag?, dedupe? } — url defaults to the
// account's board; dedupe:false for an explicit test.
const pushToAccount = async ({ userType, userId, user }, payload) => {
  const { PushSubscription } = models();
  const subs = await PushSubscription.findAll({ where: { userType, userId } });
  if (!subs.length) return 0;
  const norm = String(payload.title || '').replace(/\s+/g, ' ').trim();
  if (payload.dedupe !== false && norm && seenRecently(`${userType}:${userId}:${norm}`)) return 0;
  await ensureKeys();
  const full = {
    title: String(payload.title || 'فاب لاب الأحساء').slice(0, 120),
    body: String(payload.body || '').slice(0, 240),
    url: payload.url || homeOf(userType, user),
    tag: payload.tag || undefined
  };
  const ok = await Promise.all(subs.map(s => sendTo(s, full)));
  return ok.filter(Boolean).length;
};

const pushToEmails = async (emails, payload) => {
  const accounts = await accountsFor(emails);
  let n = 0;
  for (const a of accounts) n += await pushToAccount(a, payload);
  return n;
};

const mirrorMail = async (msg) => {
  const list = Array.isArray(msg) ? msg : [msg];
  let n = 0;
  for (const m of list) {
    if (!m || typeof m !== 'object') continue;
    const emails = emailsOf(m);
    if (!emails.length) continue;
    const accounts = await accountsFor(emails);
    if (!accounts.length) continue;
    const title = String(m.subject || (m.personalizations && m.personalizations[0] && m.personalizations[0].subject) || 'فاب لاب الأحساء');
    const body = summarize(m, title);
    const url = linkOf(m.html);
    for (const a of accounts) n += await pushToAccount(a, { title, body, url: url || undefined });
  }
  return n;
};

// Wrap sgMail.send once (sendMultiple goes through this.send, so it is
// covered too). The push never delays or breaks the e-mail: it starts after
// the call and swallows its own errors.
let installed = false;
const installMailMirror = () => {
  if (installed) return;
  installed = true;
  const orig = sgMail.send;
  if (typeof orig !== 'function') return;
  sgMail.send = function mirrored(data, ...rest) {
    const result = orig.call(this, data, ...rest);
    Promise.resolve().then(() => mirrorMail(data)).catch(err => console.error('push mirror failed:', err.message));
    return result;
  };
};

// Bell notifications → phones. Audience 'manager' (the manager board) goes
// to every active manager account; audience 'pm' (the project manager's
// board) to the project manager chosen in the settings. Hooks on the model,
// so every place that creates one is covered (create / bulkCreate); inside
// a transaction it waits for the commit.
const BELL = {
  manager: {
    url: '/manager/dashboard?tab=notifications',
    accounts: async () => {
      const { Admin } = models();
      const list = await Admin.findAll({ where: { role: 'manager', isActive: true }, attributes: ['adminId', 'role'] });
      return list.map(a => ({ userType: 'admin', userId: a.adminId, user: a }));
    }
  },
  pm: {
    url: '/projects?type=notifications',
    accounts: async () => {
      const pm = await require('../controllers/reviewFlow').pmEmployee();
      return pm ? [{ userType: 'employee', userId: pm.employeeId, user: pm }] : [];
    }
  }
};
const bellText = (v) => String(v || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const pushBell = async (rows) => {
  let n = 0;
  for (const audience of Object.keys(BELL)) {
    const list = rows.filter(r => r && r.audience === audience);
    if (!list.length) continue;
    const accounts = await BELL[audience].accounts();
    for (const r of list) {
      const body = bellText(r.body) || (r.actorName ? `من ${r.actorName}` : '');
      for (const a of accounts) {
        n += await pushToAccount(a, {
          title: bellText(r.title) || 'إشعار جديد',
          body: body.length > 220 ? `${body.slice(0, 217).trim()}…` : body,
          url: BELL[audience].url
        });
      }
    }
  }
  return n;
};
let bellInstalled = false;
const installBellMirror = () => {
  if (bellInstalled) return;
  bellInstalled = true;
  const { Notification } = models();
  const later = (rows, options) => {
    const go = () => pushBell(rows).catch(err => console.error('bell push failed:', err.message));
    const t = options && options.transaction;
    if (t && typeof t.afterCommit === 'function') t.afterCommit(() => { go(); });
    else setImmediate(go);
  };
  Notification.addHook('afterCreate', 'pushBell', (row, options) => later([row], options));
  Notification.addHook('afterBulkCreate', 'pushBellBulk', (rows, options) => later(rows, options));
};

module.exports = {
  ensureKeys, publicKey, installMailMirror, installBellMirror, pushBell, mirrorMail, pushToAccount, pushToEmails, homeOf,
  _test: { summarize, linkOf, emailsOf, htmlToLines }
};
