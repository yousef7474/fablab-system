/**
 * «ربط المنصات (API)» — the manager's side of the external read-only API:
 * create a client (its key is shown once — only a hash is kept), choose its
 * scope, IP allow-list, rate limit and expiry, pause / rotate / revoke it,
 * read the access log, and print the integration guide for the partner.
 */
const crypto = require('crypto');
const { Op, fn, col } = require('sequelize');
const { ApiClient, ApiAccessLog } = require('../models');
const { datasets } = require('../utils/externalData');
const { hashKey } = require('../middleware/apiKeyAuth');
const { renderApiDocs } = require('../utils/apiDocsDoc');
const { generatePdfFromHtml } = require('../utils/pdfGenerator');

const IP_RE = /^(\d{1,3}(\.\d{1,3}){3}|[0-9a-f:]{2,39})$/i;
const who = (req) => req.admin?.fullName || req.admin?.username || 'المدير';
const baseUrl = () => `${String(process.env.API_PUBLIC_URL || process.env.CLIENT_URL || 'https://fablabsahsa.com').replace(/\/+$/, '')}/api/v1/external`;
const newKey = () => {
  const key = `fbl_${crypto.randomBytes(24).toString('base64url')}`;
  return { key, keyHash: hashKey(key), keyPrefix: key.slice(0, 12) };
};
const safe = (c) => {
  const o = c.toJSON ? c.toJSON() : { ...c };
  delete o.keyHash;
  o.requestCount = Number(o.requestCount || 0);
  o.status = o.revokedAt ? 'revoked' : !o.isActive ? 'paused' : (o.expiresAt && new Date(o.expiresAt) < new Date() ? 'expired' : 'active');
  return o;
};

// Validate the editable settings; returns { values } or { error }.
const settingsFrom = (body, partial) => {
  const v = {};
  if (!partial || body.name !== undefined) {
    const name = String(body.name || '').trim();
    if (!name) return { error: 'اكتب اسم المنصة أو الجهة' };
    v.name = name.slice(0, 120);
  }
  if (body.notes !== undefined) v.notes = String(body.notes || '').slice(0, 2000) || null;
  if (body.datasets !== undefined) {
    if (body.datasets === '*' || body.datasets == null) v.datasets = '*';
    else if (Array.isArray(body.datasets)) {
      const known = datasets();
      const list = [...new Set(body.datasets.map(String))].filter(n => known.has(n));
      if (!list.length) return { error: 'اختر مجموعة بيانات واحدة على الأقل' };
      v.datasets = list;
    } else return { error: 'نطاق غير صحيح' };
  }
  if (body.includePrivate !== undefined) v.includePrivate = !!body.includePrivate;
  if (body.maskIds !== undefined) v.maskIds = !!body.maskIds;
  if (body.rateLimit !== undefined) {
    const n = parseInt(body.rateLimit, 10);
    if (!Number.isFinite(n) || n < 10 || n > 1000) return { error: 'حد الطلبات بين 10 و1000 في الدقيقة' };
    v.rateLimit = n;
  }
  if (body.allowedIps !== undefined) {
    const list = (Array.isArray(body.allowedIps) ? body.allowedIps : String(body.allowedIps || '').split(/[\s,]+/)).map(s => String(s).trim()).filter(Boolean);
    const badIp = list.find(ip => !IP_RE.test(ip));
    if (badIp) return { error: `عنوان IP غير صحيح: ${badIp}` };
    v.allowedIps = [...new Set(list)].slice(0, 50);
  }
  if (body.expiresAt !== undefined) {
    if (!body.expiresAt) v.expiresAt = null;
    else {
      const d = new Date(String(body.expiresAt).length <= 10 ? `${body.expiresAt}T23:59:59+03:00` : body.expiresAt);
      if (Number.isNaN(d.getTime())) return { error: 'تاريخ الانتهاء غير صحيح' };
      if (d < new Date()) return { error: 'تاريخ الانتهاء في الماضي' };
      v.expiresAt = d;
    }
  }
  return { values: v };
};

exports.list = async (req, res) => {
  try {
    const clients = await ApiClient.findAll({ order: [['createdAt', 'DESC']] });
    const since = new Date(Date.now() - 86400000);
    const per = await ApiAccessLog.findAll({
      attributes: ['clientId', [fn('COUNT', col('logId')), 'n'], [fn('SUM', ApiAccessLog.sequelize.literal('CASE WHEN status >= 400 THEN 1 ELSE 0 END')), 'errors'], [fn('SUM', col('rows')), 'rows']],
      where: { createdAt: { [Op.gte]: since } }, group: ['clientId'], raw: true
    });
    const by = Object.fromEntries(per.map(r => [r.clientId || 'unknown', { requests: Number(r.n || 0), errors: Number(r.errors || 0), rows: Number(r.rows || 0) }]));
    const all = [...datasets().values()];
    res.json({
      baseUrl: baseUrl(),
      clients: clients.map(c => ({ ...safe(c), last24h: by[c.clientId] || { requests: 0, errors: 0, rows: 0 } })),
      unknownAttempts24h: by.unknown?.requests || 0,
      datasets: { total: all.length, public: all.filter(d => !d.private).length, private: all.filter(d => d.private).length }
    });
  } catch (e) {
    console.error('api-access list', e.message);
    res.status(500).json({ messageAr: 'تعذّر تحميل بيانات الربط' });
  }
};

exports.datasetList = async (req, res) => {
  const all = [...datasets().values()];
  const counts = await Promise.all(all.map(d => d.model.unscoped().count().catch(() => null)));
  res.json({
    datasets: all.map((d, i) => ({ name: d.name, label: d.label, private: d.private, count: counts[i], incremental: !!(d.updatedAt || d.createdAt), fields: d.fields.length }))
  });
};

exports.create = async (req, res) => {
  const { values, error } = settingsFrom(req.body || {}, false);
  if (error) return res.status(400).json({ messageAr: error });
  try {
    const k = newKey();
    const c = await ApiClient.create({ datasets: '*', ...values, keyHash: k.keyHash, keyPrefix: k.keyPrefix, createdBy: who(req) });
    return res.status(201).json({ client: safe(c), key: k.key, baseUrl: baseUrl(), messageAr: 'أُنشئ المفتاح — انسخه الآن، فلن يظهر مرة أخرى' });
  } catch (e) {
    console.error('api-access create', e.message);
    return res.status(500).json({ messageAr: 'تعذّر إنشاء المفتاح' });
  }
};

const findClient = async (req, res) => {
  const c = /^[0-9a-f-]{36}$/i.test(String(req.params.id)) ? await ApiClient.findByPk(req.params.id) : null;
  if (!c) { res.status(404).json({ messageAr: 'المفتاح غير موجود' }); return null; }
  return c;
};

exports.update = async (req, res) => {
  const c = await findClient(req, res); if (!c) return undefined;
  if (c.revokedAt) return res.status(409).json({ messageAr: 'هذا المفتاح أُلغي نهائيًا — أنشئ مفتاحًا جديدًا' });
  const { values, error } = settingsFrom(req.body || {}, true);
  if (error) return res.status(400).json({ messageAr: error });
  if (req.body?.isActive !== undefined) values.isActive = !!req.body.isActive;
  await c.update(values);
  return res.json({ client: safe(c), messageAr: values.isActive === false ? 'أُوقف المفتاح مؤقتًا' : values.isActive === true ? 'فُعّل المفتاح' : 'حُفظت الإعدادات' });
};

exports.rotate = async (req, res) => {
  const c = await findClient(req, res); if (!c) return undefined;
  if (c.revokedAt) return res.status(409).json({ messageAr: 'هذا المفتاح أُلغي نهائيًا' });
  const k = newKey();
  await c.update({ keyHash: k.keyHash, keyPrefix: k.keyPrefix, rotatedAt: new Date() });
  return res.json({ client: safe(c), key: k.key, baseUrl: baseUrl(), messageAr: 'أُصدر مفتاح جديد وتوقف القديم فورًا — انسخه الآن' });
};

exports.revoke = async (req, res) => {
  const c = await findClient(req, res); if (!c) return undefined;
  if (!c.revokedAt) await c.update({ isActive: false, revokedAt: new Date(), revokedBy: who(req) });
  return res.json({ client: safe(c), messageAr: 'أُلغي المفتاح نهائيًا' });
};

exports.logs = async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = 50;
  const where = {};
  if (req.params.id) where.clientId = req.params.id;
  else if (req.query.unknown === '1') where.clientId = null;
  if (req.query.errors === '1') where.status = { [Op.gte]: 400 };
  const { count, rows } = await ApiAccessLog.findAndCountAll({ where, order: [['createdAt', 'DESC']], limit, offset: (page - 1) * limit });
  res.json({ page, pages: Math.max(1, Math.ceil(count / limit)), total: count, logs: rows });
};

exports.docs = async (req, res) => {
  try {
    const all = [...datasets().values()];
    const counts = await Promise.all(all.map(d => d.model.unscoped().count().catch(() => null)));
    const list = all.map((d, i) => ({ ...d, count: counts[i], syncField: d.updatedAt || d.createdAt || null }));
    const html = renderApiDocs({ baseUrl: baseUrl(), list });
    if (req.query.format === 'pdf') {
      const pdf = await generatePdfFromHtml(html, { landscape: false, format: 'A4', timeout: 120000 });
      res.set('Content-Type', 'application/pdf');
      res.set('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent('دليل واجهة البيانات API.pdf')}`);
      return res.send(pdf);
    }
    res.set('Content-Type', 'text/html; charset=utf-8');
    return res.send(html);
  } catch (e) {
    console.error('api-access docs', e.message);
    return res.status(500).json({ messageAr: 'تعذّر تجهيز الدليل' });
  }
};
