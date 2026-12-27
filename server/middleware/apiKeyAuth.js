/**
 * The external read-only API's gate: the API key (X-API-Key or
 * "Authorization: Bearer"), the client's IP allow-list, its per-minute rate
 * limit, a brute-force guard per IP, and the access log of every call.
 */
const crypto = require('crypto');
const { Op } = require('sequelize');

const hashKey = (key) => crypto.createHash('sha256').update(String(key)).digest('hex');
const clientIp = (req) => {
  // Behind nginx the last X-Forwarded-For entry is the address nginx saw.
  const ip = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.ip || req.socket?.remoteAddress || '';
  return ip.replace(/^::ffff:/, '');
};
const fail = (res, status, error, message, messageAr, extra = {}) => {
  res.locals.apiError = error;
  return res.status(status).json({ error, message, messageAr, ...extra });
};

// Per client: fixed one-minute windows.
const windows = new Map(); // clientId -> { start, count }
// Per IP: failed keys in the last 15 minutes.
const failures = new Map(); // ip -> [timestamps]
const FAIL_MAX = 20;
const FAIL_WINDOW = 15 * 60 * 1000;
const noteFailure = (ip) => {
  const now = Date.now();
  const list = (failures.get(ip) || []).filter(t => now - t < FAIL_WINDOW);
  list.push(now);
  failures.set(ip, list);
  if (failures.size > 5000) for (const [k, v] of failures) if (!v.some(t => now - t < FAIL_WINDOW)) failures.delete(k);
};
const blocked = (ip) => (failures.get(ip) || []).filter(t => Date.now() - t < FAIL_WINDOW).length >= FAIL_MAX;

let lastPrune = 0;
const LOG_DAYS = 180;

const apiKeyAuth = async (req, res, next) => {
  const { ApiClient, ApiAccessLog } = require('../models');
  const started = Date.now();
  const ip = clientIp(req);
  res.set('Cache-Control', 'no-store');
  res.on('finish', () => {
    const c = req.apiClient || res.locals.knownClient;
    const raw = String(req.get('x-api-key') || (req.get('authorization') || '').replace(/^Bearer\s+/i, '') || '');
    ApiAccessLog.create({
      clientId: c ? c.clientId : null,
      keyPrefix: c ? c.keyPrefix : (raw ? raw.slice(0, 12) : null),
      method: req.method,
      path: String(req.originalUrl || '').slice(0, 300),
      dataset: res.locals.dataset || null,
      status: res.statusCode,
      rows: res.locals.rows ?? null,
      ms: Date.now() - started,
      ip: ip.slice(0, 64),
      userAgent: String(req.get('user-agent') || '').slice(0, 200),
      error: res.locals.apiError || null
    }).catch(() => {});
    if (Date.now() - lastPrune > 3600 * 1000) {
      lastPrune = Date.now();
      ApiAccessLog.destroy({ where: { createdAt: { [Op.lt]: new Date(Date.now() - LOG_DAYS * 86400000) } } }).catch(() => {});
    }
  });

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return fail(res, 405, 'read_only', 'This API is read-only: GET requests only.', 'هذه الواجهة للقراءة فقط: طلبات GET فقط.');
  }
  if (blocked(ip)) {
    res.set('Retry-After', '900');
    return fail(res, 429, 'too_many_failures', 'Too many requests with an invalid key from this address. Try again later.', 'محاولات كثيرة بمفتاح غير صحيح من هذا العنوان — حاول لاحقًا.');
  }
  const key = String(req.get('x-api-key') || (req.get('authorization') || '').replace(/^Bearer\s+/i, '') || '').trim();
  if (!key) return fail(res, 401, 'missing_api_key', 'Send the API key in the X-API-Key header.', 'أرسل مفتاح الواجهة في الترويسة X-API-Key.');
  let client;
  try {
    client = await ApiClient.findOne({ where: { keyHash: hashKey(key) } });
  } catch (e) {
    return fail(res, 500, 'server_error', 'Server error.', 'خطأ في الخادم.');
  }
  if (!client) { noteFailure(ip); return fail(res, 401, 'invalid_api_key', 'Invalid API key.', 'مفتاح الواجهة غير صحيح.'); }
  res.locals.knownClient = client; // a paused / revoked / expired key is logged under its client
  if (!client.isActive || client.revokedAt) { noteFailure(ip); return fail(res, 401, 'key_disabled', 'This API key is disabled.', 'هذا المفتاح موقوف.'); }
  if (client.expiresAt && new Date(client.expiresAt) < new Date()) { noteFailure(ip); return fail(res, 401, 'key_expired', 'This API key has expired.', 'انتهت صلاحية هذا المفتاح.'); }
  req.apiClient = client;
  const allow = Array.isArray(client.allowedIps) ? client.allowedIps.filter(Boolean) : [];
  if (allow.length && !allow.includes(ip)) {
    return fail(res, 403, 'ip_not_allowed', `Requests from ${ip} are not allowed for this key.`, `الطلبات من العنوان ${ip} غير مسموحة لهذا المفتاح.`);
  }
  // Rate limit.
  const limit = Math.max(1, Number(client.rateLimit) || 120);
  const now = Date.now();
  let w = windows.get(client.clientId);
  if (!w || now - w.start >= 60000) { w = { start: now, count: 0 }; windows.set(client.clientId, w); }
  w.count += 1;
  const reset = Math.ceil((w.start + 60000 - now) / 1000);
  res.set('X-RateLimit-Limit', String(limit));
  res.set('X-RateLimit-Remaining', String(Math.max(0, limit - w.count)));
  res.set('X-RateLimit-Reset', String(reset));
  if (w.count > limit) {
    res.set('Retry-After', String(reset));
    return fail(res, 429, 'rate_limited', `Rate limit: ${limit} requests per minute.`, `تجاوزت الحد: ${limit} طلبًا في الدقيقة.`, { retryAfter: reset });
  }
  ApiClient.update({ lastUsedAt: new Date(), lastIp: ip.slice(0, 64), requestCount: client.sequelize.literal('"requestCount" + 1') }, { where: { clientId: client.clientId }, hooks: false }).catch(() => {});
  return next();
};

module.exports = { apiKeyAuth, hashKey, clientIp };
