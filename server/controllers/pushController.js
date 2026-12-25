// The team's devices for Web Push: register / remove this device, list my
// devices, send myself a test. Either an employee or an admin token works.
const jwt = require('jsonwebtoken');
const { Employee, Admin, PushSubscription } = require('../models');
const webPush = require('../utils/webPush');

const pushAuth = async (req, res, next) => {
  try {
    const token = req.header('Authorization')?.replace('Bearer ', '');
    if (!token) return res.status(401).json({ message: 'No token, authorization denied' });
    const d = jwt.verify(token, process.env.JWT_SECRET);
    if (d.employeeId) {
      const e = await Employee.findByPk(d.employeeId);
      if (!e || !e.isActive) return res.status(401).json({ message: 'Employee not found or inactive' });
      req.pushUser = { userType: 'employee', userId: e.employeeId, user: e };
      return next();
    }
    if (d.adminId) {
      const a = await Admin.findByPk(d.adminId);
      if (!a || !a.isActive) return res.status(401).json({ message: 'Admin not found or inactive' });
      req.pushUser = { userType: 'admin', userId: a.adminId, user: a };
      return next();
    }
    return res.status(401).json({ message: 'Invalid token type' });
  } catch {
    return res.status(401).json({ message: 'Token is not valid' });
  }
};

const b64url = /^[A-Za-z0-9_-]+=*$/;
// Only the browsers' push services (Apple, Google/Chrome/Edge, Mozilla,
// Windows) — the server never posts to an arbitrary URL. Local mock
// endpoints are accepted outside production, for tests.
const PUSH_HOSTS = /(^|\.)(push\.apple\.com|googleapis\.com|mozilla\.com|mozaws\.net|notify\.windows\.com)$/i;
const allowedEndpoint = (u) => {
  if (u.protocol === 'https:' && PUSH_HOSTS.test(u.hostname)) return true;
  return process.env.NODE_ENV !== 'production' && u.protocol === 'https:' && ['localhost', '127.0.0.1'].includes(u.hostname);
};
const platformOf = (ua, given) => {
  const g = String(given || '').toLowerCase();
  if (['ios', 'android', 'desktop'].includes(g)) return g;
  if (/iphone|ipad|ipod/i.test(ua)) return 'ios';
  if (/android/i.test(ua)) return 'android';
  return 'desktop';
};

exports.pushAuth = pushAuth;

exports.config = async (req, res) => {
  try {
    res.json({ publicKey: await webPush.publicKey() });
  } catch (err) {
    console.error('push config:', err.message);
    res.status(500).json({ message: 'تعذّر تجهيز الإشعارات' });
  }
};

exports.subscribe = async (req, res) => {
  try {
    const sub = req.body && req.body.subscription;
    const endpoint = sub && String(sub.endpoint || '');
    const p256dh = sub && sub.keys && String(sub.keys.p256dh || '');
    const auth = sub && sub.keys && String(sub.keys.auth || '');
    let ok = false;
    try { ok = allowedEndpoint(new URL(endpoint)); } catch { ok = false; }
    if (!ok || endpoint.length > 2000 || !b64url.test(p256dh) || !b64url.test(auth) || p256dh.length > 200 || auth.length > 100) {
      return res.status(400).json({ message: 'اشتراك غير صالح' });
    }
    const ua = String(req.headers['user-agent'] || '').slice(0, 400);
    const { userType, userId } = req.pushUser;
    const values = { userType, userId, endpoint, p256dh, auth, userAgent: ua, platform: platformOf(ua, req.body.platform), failCount: 0 };
    const existing = await PushSubscription.findOne({ where: { endpoint } });
    if (existing) await existing.update(values);
    else await PushSubscription.create(values);
    const devices = await PushSubscription.count({ where: { userType, userId } });
    res.json({ ok: true, devices });
  } catch (err) {
    console.error('push subscribe:', err.message);
    res.status(500).json({ message: 'تعذّر تفعيل الإشعارات' });
  }
};

exports.unsubscribe = async (req, res) => {
  try {
    const endpoint = String((req.body && req.body.endpoint) || '');
    const { userType, userId } = req.pushUser;
    const n = endpoint ? await PushSubscription.destroy({ where: { endpoint, userType, userId } }) : 0;
    res.json({ ok: true, removed: n });
  } catch (err) {
    console.error('push unsubscribe:', err.message);
    res.status(500).json({ message: 'تعذّر إيقاف الإشعارات' });
  }
};

exports.mine = async (req, res) => {
  try {
    const { userType, userId } = req.pushUser;
    const rows = await PushSubscription.findAll({ where: { userType, userId }, order: [['createdAt', 'DESC']] });
    const endpoint = String(req.query.endpoint || '');
    res.json({
      devices: rows.map(r => ({ id: r.id, platform: r.platform, createdAt: r.createdAt, lastSuccessAt: r.lastSuccessAt, current: !!endpoint && r.endpoint === endpoint }))
    });
  } catch (err) {
    console.error('push mine:', err.message);
    res.status(500).json({ message: 'تعذّر جلب الأجهزة' });
  }
};

exports.test = async (req, res) => {
  try {
    const n = await webPush.pushToAccount(req.pushUser, {
      title: 'إشعار تجريبي — فاب لاب الأحساء',
      body: 'تم تفعيل الإشعارات على هذا الجهاز بنجاح. ستصلك هنا نفس الإشعارات التي تصل إلى بريدك.',
      tag: 'fablab-test',
      dedupe: false
    });
    res.json({ ok: n > 0, sent: n });
  } catch (err) {
    console.error('push test:', err.message);
    res.status(500).json({ message: 'تعذّر إرسال الإشعار التجريبي' });
  }
};
