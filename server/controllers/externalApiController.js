/**
 * The external read-only API (/api/v1/external) — for one other platform of
 * the organization that takes all of the platform's data.
 *
 *   GET /                         about the API and this key
 *   GET /datasets                 the datasets this key reads: fields, types, counts
 *   GET /datasets/:name           rows — page/limit, updatedSince/until, fields
 *   GET /datasets/:name/ids       every current primary key (to detect deletions)
 *   GET /datasets/:name/:id       one row
 *   GET /changes?since=ISO        which datasets changed since a moment
 *   GET /openapi.json             OpenAPI 3 description (generated from the models)
 *
 * Sync recipe: full export once (keep the response's `until`), then
 * `updatedSince=<previous until>` on every run; compare /ids to drop rows
 * that were deleted. Rows are ordered by updatedAt, then the primary key.
 */
const { Op } = require('sequelize');
const { datasets, allowedFor, clean, attributesOf, FILE_OMITTED } = require('../utils/externalData');

const BASE = '/api/v1/external';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bad = (res, status, error, message, messageAr) => { res.locals.apiError = error; return res.status(status).json({ error, message, messageAr }); };
const intIn = (v, def, min, max) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };
const parseDate = (v) => { if (v == null || v === '') return null; const d = new Date(String(v)); return Number.isNaN(d.getTime()) ? undefined : d; };

const datasetFor = (req, res) => {
  const d = datasets().get(String(req.params.name || ''));
  const ok = d && allowedFor(req.apiClient).some(x => x.name === d.name);
  if (!ok) { bad(res, 404, 'unknown_dataset', 'Unknown dataset, or not in this key\'s scope. See GET /datasets.', 'مجموعة بيانات غير معروفة أو خارج صلاحية هذا المفتاح — راجع GET /datasets.'); return null; }
  res.locals.dataset = d.name;
  return d;
};
const syncField = (d) => d.updatedAt || d.createdAt || null;
const orderOf = (d) => {
  const o = [];
  const f = syncField(d);
  if (f) o.push([f, 'ASC']);
  d.primaryKey.forEach(k => { if (k !== f) o.push([k, 'ASC']); });
  return o;
};
const opts = (req) => ({ maskIds: !!req.apiClient.maskIds });

// Counts, cached a minute.
const counts = new Map();
const countOf = async (d) => {
  const c = counts.get(d.name);
  if (c && Date.now() - c.at < 60000) return c.n;
  const n = await d.model.unscoped().count();
  counts.set(d.name, { n, at: Date.now() });
  return n;
};
const fieldMeta = (f) => {
  const o = { name: f.name, type: f.type };
  if (f.format) o.format = f.format;
  if (f.enum) o.enum = f.enum;
  if (f.primaryKey) o.primaryKey = true;
  if (!f.nullable) o.required = true;
  return o;
};

exports.index = async (req, res) => {
  const list = allowedFor(req.apiClient);
  res.json({
    name: 'FABLAB Al-Ahsa platform — read-only data API',
    version: 'v1',
    client: req.apiClient.name,
    readOnly: true,
    datasets: list.length,
    serverTime: new Date().toISOString(),
    rateLimitPerMinute: req.apiClient.rateLimit,
    endpoints: {
      datasets: `${BASE}/datasets`,
      rows: `${BASE}/datasets/{name}?page=1&limit=200&updatedSince=ISO&until=ISO&fields=a,b`,
      ids: `${BASE}/datasets/{name}/ids?page=1&limit=5000`,
      one: `${BASE}/datasets/{name}/{id}`,
      changes: `${BASE}/changes?since=ISO`,
      openapi: `${BASE}/openapi.json`
    },
    notes: [
      'Read-only: GET requests only.',
      'Passwords, tokens, secrets and file contents are never returned; files stored inline appear as "' + FILE_OMITTED + '".',
      'Timestamps are ISO 8601 in UTC (Riyadh = UTC+3).'
    ]
  });
};

exports.list = async (req, res) => {
  try {
    const list = allowedFor(req.apiClient);
    const out = [];
    for (const d of list) {
      out.push({
        name: d.name,
        label: d.label,
        model: d.modelName,
        primaryKey: d.primaryKey,
        incremental: !!syncField(d),
        syncField: syncField(d),
        count: await countOf(d).catch(() => null),
        fields: d.fields.map(fieldMeta)
      });
    }
    res.locals.rows = out.length;
    res.json({ serverTime: new Date().toISOString(), total: out.length, datasets: out });
  } catch (e) {
    console.error('external list', e.message);
    bad(res, 500, 'server_error', 'Server error.', 'خطأ في الخادم.');
  }
};

exports.rows = async (req, res) => {
  const d = datasetFor(req, res); if (!d) return undefined;
  const limit = intIn(req.query.limit, 200, 1, 1000);
  const page = intIn(req.query.page, 1, 1, 1e7);
  const since = parseDate(req.query.updatedSince);
  const until = parseDate(req.query.until) || new Date();
  if (since === undefined || parseDate(req.query.until) === undefined) return bad(res, 400, 'bad_date', 'updatedSince / until must be ISO 8601 dates.', 'updatedSince و until يجب أن تكون تواريخ بصيغة ISO 8601.');
  const sf = syncField(d);
  if (since && !sf) return bad(res, 400, 'not_incremental', `Dataset ${d.name} has no timestamps — read it in full.`, `مجموعة ${d.name} بلا طوابع زمنية — اقرأها كاملة.`);
  let only = null;
  if (req.query.fields) {
    only = String(req.query.fields).split(',').map(s => s.trim()).filter(Boolean);
    const unknown = only.filter(f => !d.fields.some(x => x.name === f));
    if (unknown.length) return bad(res, 400, 'unknown_fields', `Unknown fields: ${unknown.join(', ')}`, `حقول غير معروفة: ${unknown.join('، ')}`);
  }
  const where = {};
  if (sf) where[sf] = since ? { [Op.gt]: since, [Op.lte]: until } : { [Op.lte]: until };
  try {
    const { count, rows } = await d.model.unscoped().findAndCountAll({
      attributes: attributesOf(d, only), where, order: orderOf(d), limit, offset: (page - 1) * limit, raw: true
    });
    const pages = Math.max(1, Math.ceil(count / limit));
    const hasMore = page < pages;
    const q = new URLSearchParams({ page: String(page + 1), limit: String(limit), until: until.toISOString() });
    if (since) q.set('updatedSince', since.toISOString());
    if (only) q.set('fields', only.join(','));
    res.locals.rows = rows.length;
    return res.json({
      dataset: d.name,
      label: d.label,
      page, limit, total: count, pages, hasMore,
      syncField: sf,
      updatedSince: since ? since.toISOString() : null,
      until: until.toISOString(),
      next: hasMore ? `${BASE}/datasets/${d.name}?${q}` : null,
      data: rows.map(r => clean(r, opts(req)))
    });
  } catch (e) {
    console.error('external rows', d.name, e.message);
    return bad(res, 500, 'query_failed', 'Could not read this dataset.', 'تعذّرت قراءة هذه المجموعة.');
  }
};

exports.ids = async (req, res) => {
  const d = datasetFor(req, res); if (!d) return undefined;
  const limit = intIn(req.query.limit, 5000, 1, 10000);
  const page = intIn(req.query.page, 1, 1, 1e7);
  try {
    const { count, rows } = await d.model.unscoped().findAndCountAll({
      attributes: d.primaryKey, order: d.primaryKey.map(k => [k, 'ASC']), limit, offset: (page - 1) * limit, raw: true
    });
    const pages = Math.max(1, Math.ceil(count / limit));
    res.locals.rows = rows.length;
    return res.json({
      dataset: d.name, primaryKey: d.primaryKey, page, limit, total: count, pages, hasMore: page < pages,
      next: page < pages ? `${BASE}/datasets/${d.name}/ids?page=${page + 1}&limit=${limit}` : null,
      ids: d.primaryKey.length === 1 ? rows.map(r => r[d.primaryKey[0]]) : rows
    });
  } catch (e) {
    console.error('external ids', d.name, e.message);
    return bad(res, 500, 'query_failed', 'Could not read this dataset.', 'تعذّرت قراءة هذه المجموعة.');
  }
};

exports.one = async (req, res) => {
  const d = datasetFor(req, res); if (!d) return undefined;
  if (d.primaryKey.length !== 1) return bad(res, 400, 'composite_key', 'This dataset has a composite key — use the rows endpoint.', 'لهذه المجموعة مفتاح مركّب — استخدم قائمة الصفوف.');
  const pk = d.fields.find(f => f.name === d.primaryKey[0]);
  const raw = String(req.params.id || '');
  const notFound = () => bad(res, 404, 'not_found', 'No row with this id.', 'لا يوجد صف بهذا المعرّف.');
  if (pk && pk.type === 'integer' && !/^\d{1,15}$/.test(raw)) return notFound();
  if (pk && pk.format === 'uuid' && !UUID_RE.test(raw)) return notFound();
  if (raw.length > 200) return notFound();
  try {
    const row = await d.model.unscoped().findOne({ attributes: attributesOf(d), where: { [d.primaryKey[0]]: raw }, raw: true });
    if (!row) return notFound();
    res.locals.rows = 1;
    return res.json({ dataset: d.name, data: clean(row, opts(req)) });
  } catch (e) {
    console.error('external one', d.name, e.message);
    return bad(res, 500, 'query_failed', 'Could not read this dataset.', 'تعذّرت قراءة هذه المجموعة.');
  }
};

exports.changes = async (req, res) => {
  const since = parseDate(req.query.since);
  if (!since) return bad(res, 400, 'bad_date', 'Send since=<ISO 8601 date>.', 'أرسل since بتاريخ بصيغة ISO 8601.');
  const until = new Date();
  try {
    const list = allowedFor(req.apiClient).filter(d => syncField(d));
    const out = [];
    for (let i = 0; i < list.length; i += 8) {
      const part = await Promise.all(list.slice(i, i + 8).map(async d => {
        const n = await d.model.unscoped().count({ where: { [syncField(d)]: { [Op.gt]: since, [Op.lte]: until } } }).catch(() => 0);
        return n ? { name: d.name, label: d.label, changed: n, syncField: syncField(d), next: `${BASE}/datasets/${d.name}?updatedSince=${encodeURIComponent(since.toISOString())}&until=${encodeURIComponent(until.toISOString())}` } : null;
      }));
      out.push(...part.filter(Boolean));
    }
    const notIncremental = allowedFor(req.apiClient).filter(d => !syncField(d)).map(d => d.name);
    res.locals.rows = out.length;
    return res.json({ since: since.toISOString(), until: until.toISOString(), checked: list.length, changed: out, notIncremental });
  } catch (e) {
    console.error('external changes', e.message);
    return bad(res, 500, 'server_error', 'Server error.', 'خطأ في الخادم.');
  }
};

// OpenAPI 3 — generated from the datasets this key reads.
const schemaOf = (f) => {
  if (f.type === 'json') return { description: 'JSON (object or array)', nullable: f.nullable };
  if (f.type === 'array') return { type: 'array', items: {}, nullable: f.nullable };
  const o = { type: f.type, nullable: f.nullable };
  if (f.format) o.format = f.format;
  if (f.enum) o.enum = f.enum;
  return o;
};
exports.openapi = async (req, res) => {
  const list = allowedFor(req.apiClient);
  const schemas = {};
  list.forEach(d => {
    schemas[d.name] = {
      type: 'object',
      description: d.label,
      properties: Object.fromEntries(d.fields.map(f => [f.name, schemaOf(f)]))
    };
  });
  const err = { description: 'Error', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } };
  const pageParams = [
    { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1, default: 1 } },
    { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 1000, default: 200 } },
    { name: 'updatedSince', in: 'query', schema: { type: 'string', format: 'date-time' }, description: 'Only rows changed after this moment (exclusive).' },
    { name: 'until', in: 'query', schema: { type: 'string', format: 'date-time' }, description: 'Upper bound (inclusive); defaults to now. Keep the first page\'s value for the next pages and the next sync.' },
    { name: 'fields', in: 'query', schema: { type: 'string' }, description: 'Comma-separated field names (the primary key is always included).' }
  ];
  const nameParam = { name: 'name', in: 'path', required: true, schema: { type: 'string', enum: list.map(d => d.name) } };
  res.locals.rows = list.length;
  res.json({
    openapi: '3.0.3',
    info: { title: 'FABLAB Al-Ahsa — read-only data API', version: 'v1', description: 'Read-only access to the platform\'s data. Send the key in the X-API-Key header. Passwords, tokens, secrets and file contents are never returned.' },
    servers: [{ url: BASE }],
    security: [{ ApiKey: [] }],
    paths: {
      '/': { get: { summary: 'About the API and this key', responses: { 200: { description: 'OK' }, 401: err } } },
      '/datasets': { get: { summary: 'Datasets this key reads (fields, types, counts)', responses: { 200: { description: 'OK' }, 401: err } } },
      '/datasets/{name}': { get: { summary: 'Rows of a dataset (paged, ordered by updatedAt then primary key)', parameters: [nameParam, ...pageParams], responses: { 200: { description: 'Page of rows', content: { 'application/json': { schema: { $ref: '#/components/schemas/Page' } } } }, 400: err, 401: err, 404: err, 429: err } } },
      '/datasets/{name}/ids': { get: { summary: 'Every current primary key (detect deleted rows)', parameters: [nameParam, { name: 'page', in: 'query', schema: { type: 'integer' } }, { name: 'limit', in: 'query', schema: { type: 'integer', maximum: 10000, default: 5000 } }], responses: { 200: { description: 'OK' }, 401: err, 404: err } } },
      '/datasets/{name}/{id}': { get: { summary: 'One row by primary key', parameters: [nameParam, { name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' }, 401: err, 404: err } } },
      '/changes': { get: { summary: 'Datasets changed since a moment', parameters: [{ name: 'since', in: 'query', required: true, schema: { type: 'string', format: 'date-time' } }], responses: { 200: { description: 'OK' }, 400: err, 401: err } } },
      '/openapi.json': { get: { summary: 'This document', responses: { 200: { description: 'OK' } } } }
    },
    components: {
      securitySchemes: { ApiKey: { type: 'apiKey', in: 'header', name: 'X-API-Key' } },
      schemas: {
        Error: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, messageAr: { type: 'string' } } },
        Page: { type: 'object', properties: { dataset: { type: 'string' }, page: { type: 'integer' }, limit: { type: 'integer' }, total: { type: 'integer' }, pages: { type: 'integer' }, hasMore: { type: 'boolean' }, syncField: { type: 'string', nullable: true }, updatedSince: { type: 'string', nullable: true }, until: { type: 'string' }, next: { type: 'string', nullable: true }, data: { type: 'array', items: { type: 'object' } } } },
        ...schemas
      }
    }
  });
};

exports.notFound = (req, res) => bad(res, 404, 'not_found', 'Unknown endpoint. See GET /api/v1/external/.', 'مسار غير معروف — راجع GET /api/v1/external/.');
