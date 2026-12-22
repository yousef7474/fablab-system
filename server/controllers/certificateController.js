const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const {
  CertificateTemplate, CertificateBatch, Workshop, WorkshopStudent, FabForm, FabFormResponse, FabFormCheckin
} = require('../models');
const C = require('../utils/fabFormCertificate');

// Admin «الشهادات»: certificates for any workshop, meeting or event
// (CertificateBatch), and the certificate designs (CertificateTemplate)
// that they — and a FabLab form's «الشهادات» — are printed on. Any admin
// adds designs and prints; rendering is utils/fabFormCertificate.js.

const who = (req) => req.admin?.fullName || req.admin?.username || null;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const str = (v, max) => String(v == null ? '' : v).replace(/\r/g, '').trim().slice(0, max);
const bad = (res, status, message, messageAr, extra = {}) => res.status(status).json({ message, messageAr, ...extra });
const fail = (res, where) => (err) => {
  console.error(`certificates.${where}:`, err);
  if (!res.headersSent) bad(res, 500, 'Server error', 'حدث خطأ في الخادم، حاول مرة أخرى');
};
const MAX_PEOPLE = 1500;
const MAX_ART = 15 * 1024 * 1024;
const MAX_FONT = 4 * 1024 * 1024;
const EVENT_TYPES = { workshop: 'ورشة', meeting: 'لقاء', course: 'دورة', visit: 'زيارة', event: 'فعالية', other: 'أخرى' };

// ── images and fonts: what the bytes are, not what the upload says ──
function imageInfo(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 32) return null;
  if (buf.readUInt32BE(0) === 0x89504e47) return { mime: 'image/png', w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i < buf.length - 9) {
      if (buf[i] !== 0xff) { i++; continue; }
      const m = buf[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(m)) {
        return { mime: 'image/jpeg', h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
      }
      i += 2 + buf.readUInt16BE(i + 2);
    }
    return null;
  }
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8X') return { mime: 'image/webp', w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
    if (chunk === 'VP8 ') return { mime: 'image/webp', w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
    if (chunk === 'VP8L') { const b = buf.readUInt32LE(21); return { mime: 'image/webp', w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1 }; }
  }
  return null;
}
function fontExt(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  const sig = buf.toString('latin1', 0, 4);
  if (sig === 'wOF2') return 'woff2';
  if (sig === 'wOFF') return 'woff';
  if (sig === 'OTTO') return 'otf';
  if (buf.readUInt32BE(0) === 0x00010000 || sig === 'true') return 'ttf';
  return null;
}
const fileName = (req, fallback) => {
  try { return str(decodeURIComponent(req.get('X-File-Name') || ''), 120) || fallback; } catch { return fallback; }
};

// ── designs ──
const BUILTIN_ID = C.BUILTIN.templateId;
const orientationOf = (w, h) => (h > w ? 'portrait' : 'landscape');
// A layout, cleaned and kept on the image.
function cleanLayout(input, w, h, orientation, base) {
  const fallback = base || C.defaultLayout(w, h, orientation);
  const out = {};
  for (const key of Object.keys(C.FIELDS)) {
    const b = C.cleanBox((input || {})[key], fallback[key]);
    b.w = Math.min(b.w, w); b.h = Math.min(b.h, h);
    b.x = Math.min(Math.max(0, b.x), w - b.w); b.y = Math.min(Math.max(0, b.y), h - b.h);
    for (const k of ['x', 'y', 'w', 'h', 'size']) b[k] = Math.round(b[k] * 10) / 10;
    out[key] = b;
  }
  return out;
}
const fontChoice = (f, fonts) => (f === 'custom' && fonts && (fonts.regular || fonts.bold) ? 'custom' : (f === 'FabCert' || C.FONTS[f]) ? f : 'Readex Pro');

const builtinInfo = () => ({
  templateId: BUILTIN_ID, name: C.BUILTIN.name, builtIn: true, orientation: C.BUILTIN.orientation,
  width: C.BUILTIN.width, height: C.BUILTIN.height, font: 'FabCert', fonts: {}, layout: C.BUILTIN.layout,
  artUrl: `/certificates/templates/${BUILTIN_ID}/art`, createdBy: null, updatedAt: null
});
const info = (t) => ({
  templateId: t.templateId, name: t.name, builtIn: false, orientation: t.orientation, width: t.width, height: t.height,
  font: t.font,
  fonts: Object.fromEntries(['regular', 'bold'].map(k => [k, t.fonts?.[k] ? { name: t.fonts[k].name, ext: t.fonts[k].ext, size: t.fonts[k].size } : null])),
  layout: cleanLayout(t.layout, t.width, t.height, t.orientation),
  artUrl: `/certificates/templates/${t.templateId}/art?v=${new Date(t.updatedAt).getTime()}`,
  artSize: t.artSize, createdBy: t.createdBy, updatedBy: t.updatedBy, updatedAt: t.updatedAt
});
const listTemplates = async () => {
  const rows = await CertificateTemplate.findAll({ attributes: { exclude: ['art'] }, order: [['createdAt', 'ASC']] });
  return [builtinInfo(), ...rows.map(info)];
};
// For pickers: { templateId, name, orientation, artUrl (thumbnail), createdAt }.
exports.templateChoices = async () => {
  const rows = await CertificateTemplate.findAll({ attributes: ['templateId', 'name', 'orientation', 'createdAt', 'updatedAt'], order: [['createdAt', 'ASC']], raw: true });
  return [
    { templateId: BUILTIN_ID, name: C.BUILTIN.name, orientation: C.BUILTIN.orientation, builtIn: true, artUrl: `/certificates/templates/${BUILTIN_ID}/art`, createdAt: null },
    ...rows.map(t => ({ templateId: t.templateId, name: t.name, orientation: t.orientation, artUrl: `/certificates/templates/${t.templateId}/art?v=${new Date(t.updatedAt).getTime()}`, createdAt: t.createdAt }))
  ];
};
// The design to render with (the built-in one when gone).
const templateFor = async (id) => {
  if (!id || id === BUILTIN_ID || !UUID_RE.test(id)) return C.BUILTIN;
  const t = await CertificateTemplate.findByPk(id);
  if (!t) return C.BUILTIN;
  return {
    templateId: t.templateId, name: t.name, orientation: t.orientation, width: t.width, height: t.height,
    art: `data:${t.artMime};base64,${Buffer.from(t.art).toString('base64')}`,
    font: fontChoice(t.font, t.fonts), fonts: t.fonts || {}, layout: t.layout || {}
  };
};
exports.templateFor = templateFor;

// ── a workshop student's certificate in the design chosen for the
//    workshop (Workshop.certificateTemplateId; null = the classic workshop
//    certificate built in workshopController / emailService) ──
const hoursText = (h) => {
  const n = Number(h);
  if (!(n > 0)) return '';
  const v = Number.isInteger(n) ? n : Math.round(n * 10) / 10;
  if (v === 1) return 'ساعة تدريبية واحدة';
  if (v === 2) return 'ساعتين تدريبيتين';
  if (Number.isInteger(v) && v >= 3 && v <= 10) return `${v} ساعات تدريبية`;
  return `${v} ساعة تدريبية`;
};
const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/;
// Is this a design a workshop can use? (the built-in one or an added one)
exports.isTemplateId = async (id) => {
  if (id === BUILTIN_ID) return true;
  return UUID_RE.test(String(id || '')) && !!(await CertificateTemplate.findByPk(id, { attributes: ['templateId'] }));
};
// → { html, landscape } or null when the workshop uses the classic certificate.
exports.workshopCertificate = async (students, workshop, { autoPrint = false } = {}) => {
  const id = workshop && workshop.certificateTemplateId;
  if (!id) return null;
  const tpl = await templateFor(id);
  const title = String(workshop.title || '').trim();
  const start = DAY_ONLY.test(String(workshop.startDate || '')) ? String(workshop.startDate) : '';
  const end = DAY_ONLY.test(String(workshop.endDate || '')) ? String(workshop.endDate) : '';
  const what = /^ورشة/.test(title) ? '{اسم الفعالية}' : 'ورشة «{اسم الفعالية}»';
  const when = end && start && end !== start
    ? `خلال الفترة من ${C.fmtDay(start)} إلى ${C.fmtDay(end)}`
    : 'يوم {يوم الفعالية} الموافق {تاريخ الفعالية}';
  const hours = hoursText(workshop.totalHours);
  const body = `[أتمّ/أتمّت] بنجاح ${what} التي أقامها فاب لاب الأحساء ${when}${hours ? `، بواقع ${hours}` : ''}.\n\nوتقديرًا [لجهده/لجهدها] [وحرصه/وحرصها]، يسر فاب لاب الأحساء [منحه/منحها] هذه الشهادة، مع خالص التمنيات بدوام التوفيق.`;
  const cert = C.normalizeCertificate({ kind: 'completion', templateId: tpl.templateId, body }, null, { event: { title } });
  const people = (Array.isArray(students) ? students : [students]).map(s => C.eventPersonLines(cert, { title, day: start }, {
    name: `${s.firstName || ''} ${s.lastName || ''}`.replace(/\s+/g, ' ').trim(),
    gender: C.genderOf(s.gender) || ''
  }));
  const html = C.renderCertificates({ cert, people, tpl, autoPrint, docTitle: `${cert.title} — ${title}` });
  return { html, landscape: tpl.orientation !== 'portrait', name: tpl.name };
};
const findTemplate = async (req, res) => {
  if (!UUID_RE.test(req.params.id)) { bad(res, 404, 'Design not found', 'التصميم غير موجود'); return null; }
  const t = await CertificateTemplate.findByPk(req.params.id);
  if (!t) { bad(res, 404, 'Design not found', 'التصميم غير موجود'); return null; }
  return t;
};

exports.listTemplates = async (req, res) => {
  try {
    res.json({
      templates: await listTemplates(),
      fonts: Object.keys(C.FONTS),
      fields: Object.entries(C.FIELDS).map(([key, f]) => ({ key, label: f.label, fit: f.fit })),
      licensedFont: C.hasLicensedFont()
    });
  } catch (err) { fail(res, 'listTemplates')(err); }
};

// GET /templates/:id/art — the artwork (the editor's background).
exports.templateArt = async (req, res) => {
  try {
    res.set('Cache-Control', 'private, max-age=86400');
    if (req.params.id === BUILTIN_ID) {
      const file = path.join(__dirname, '..', '..', 'client', 'public', 'certificates', 'fablab-certificate-bg.jpg');
      if (!fs.existsSync(file)) return bad(res, 404, 'Not found', 'غير موجود');
      return res.type('image/jpeg').send(fs.readFileSync(file));
    }
    const t = await findTemplate(req, res);
    if (!t) return;
    res.type(t.artMime).send(Buffer.from(t.art));
  } catch (err) { fail(res, 'templateArt')(err); }
};

// GET /templates/:id/fonts/:weight — an uploaded font (the editor shows the text in it).
exports.templateFont = async (req, res) => {
  try {
    const t = await findTemplate(req, res);
    if (!t) return;
    const f = (t.fonts || {})[req.params.weight];
    if (!f || !f.data) return bad(res, 404, 'Not found', 'لا يوجد ملف خط');
    res.set('Cache-Control', 'private, max-age=86400').type({ woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', otf: 'font/otf' }[f.ext] || 'application/octet-stream')
      .send(Buffer.from(f.data, 'base64'));
  } catch (err) { fail(res, 'templateFont')(err); }
};

const readArt = (req, res) => {
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || !buf.length) { bad(res, 400, 'No image', 'اختر صورة التصميم'); return null; }
  if (buf.length > MAX_ART) { bad(res, 413, 'Image too large', 'حجم الصورة أكبر من 15 ميجابايت — صدّرها بجودة أقل'); return null; }
  const im = imageInfo(buf);
  if (!im || im.w < 400 || im.h < 280) {
    bad(res, 400, 'Unsupported image', im ? 'الصورة صغيرة جدًا — صدّرها بمقاس A4 وبجودة عالية' : 'الصيغة غير مدعومة — ارفع صورة PNG أو JPG أو WebP (ملف PDF غير مدعوم)');
    return null;
  }
  return im;
};

// POST /templates?name=… (body: the image bytes) — a new design.
exports.createTemplate = async (req, res) => {
  try {
    const im = readArt(req, res);
    if (!im) return;
    const orientation = orientationOf(im.w, im.h);
    const name = str(req.query.name, 120) || fileName(req, 'تصميم جديد').replace(/\.[a-z0-9]+$/i, '') || 'تصميم جديد';
    const t = await CertificateTemplate.create({
      name, orientation, width: im.w, height: im.h, art: req.body, artMime: im.mime, artSize: req.body.length,
      font: 'Readex Pro', fonts: {}, layout: cleanLayout(null, im.w, im.h, orientation), createdBy: who(req), updatedBy: who(req)
    });
    const ratio = Math.max(im.w, im.h) / Math.min(im.w, im.h);
    res.status(201).json({ template: info(t), warning: Math.abs(ratio - Math.SQRT2) > 0.05 ? 'أبعاد الصورة ليست بنسبة A4 — ستُمدّ لتملأ الصفحة. الأفضل تصديرها بمقاس A4.' : null });
  } catch (err) { fail(res, 'createTemplate')(err); }
};

// PUT /templates/:id — { name, font, layout }.
exports.updateTemplate = async (req, res) => {
  try {
    const t = await findTemplate(req, res);
    if (!t) return;
    const b = req.body || {};
    const patch = { updatedBy: who(req) };
    if (b.name != null) {
      patch.name = str(b.name, 120);
      if (!patch.name) return bad(res, 400, 'Name required', 'اكتب اسم التصميم');
    }
    if (b.font != null) patch.font = fontChoice(String(b.font), t.fonts);
    if (b.layout && typeof b.layout === 'object') patch.layout = cleanLayout(b.layout, t.width, t.height, t.orientation, cleanLayout(t.layout, t.width, t.height, t.orientation));
    await t.update(patch);
    res.json({ template: info(t) });
  } catch (err) { fail(res, 'updateTemplate')(err); }
};

// PUT /templates/:id/art (body: the image bytes) — a new artwork; the
// texts keep their places (scaled to the new size).
exports.replaceArt = async (req, res) => {
  try {
    const t = await findTemplate(req, res);
    if (!t) return;
    const im = readArt(req, res);
    if (!im) return;
    const sx = im.w / t.width; const sy = im.h / t.height;
    const old = cleanLayout(t.layout, t.width, t.height, t.orientation);
    const scaled = {};
    for (const [k, b] of Object.entries(old)) scaled[k] = { ...b, x: b.x * sx, y: b.y * sy, w: b.w * sx, h: b.h * sy, size: b.size * Math.min(sx, sy) };
    const orientation = orientationOf(im.w, im.h);
    await t.update({
      art: req.body, artMime: im.mime, artSize: req.body.length, width: im.w, height: im.h, orientation,
      layout: cleanLayout(scaled, im.w, im.h, orientation), updatedBy: who(req)
    });
    res.json({ template: info(t) });
  } catch (err) { fail(res, 'replaceArt')(err); }
};

// PUT /templates/:id/fonts/:weight (regular | bold; body: the font file).
exports.uploadFont = async (req, res) => {
  try {
    const t = await findTemplate(req, res);
    if (!t) return;
    const weight = req.params.weight;
    if (!['regular', 'bold'].includes(weight)) return bad(res, 400, 'Bad weight', 'نوع الخط غير صالح');
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || !buf.length) return bad(res, 400, 'No file', 'اختر ملف الخط');
    if (buf.length > MAX_FONT) return bad(res, 413, 'Font too large', 'ملف الخط أكبر من 4 ميجابايت');
    const ext = fontExt(buf);
    if (!ext) return bad(res, 400, 'Unsupported font', 'صيغة الخط غير مدعومة — ارفع ملف TTF أو OTF أو WOFF أو WOFF2');
    const fonts = { ...(t.fonts || {}), [weight]: { name: fileName(req, `font.${ext}`), ext, size: buf.length, data: buf.toString('base64') } };
    await t.update({ fonts, font: 'custom', updatedBy: who(req) });
    res.json({ template: info(t) });
  } catch (err) { fail(res, 'uploadFont')(err); }
};

exports.deleteFont = async (req, res) => {
  try {
    const t = await findTemplate(req, res);
    if (!t) return;
    const fonts = { ...(t.fonts || {}) };
    delete fonts[req.params.weight];
    await t.update({ fonts, font: fontChoice(t.font, fonts), updatedBy: who(req) });
    res.json({ template: info(t) });
  } catch (err) { fail(res, 'deleteFont')(err); }
};

// POST /templates/:id/copy — a new design from an existing one (also the
// built-in FabLab design), to change its places, sizes, colours or font.
exports.copyTemplate = async (req, res) => {
  try {
    let src;
    if (req.params.id === BUILTIN_ID) {
      const file = path.join(__dirname, '..', '..', 'client', 'public', 'certificates', 'fablab-certificate-bg.jpg');
      const art = fs.readFileSync(file);
      const im = imageInfo(art);
      const sx = im.w / C.BUILTIN.width; const sy = im.h / C.BUILTIN.height;
      const layout = {};
      for (const [k, b] of Object.entries(C.BUILTIN.layout)) layout[k] = { ...b, x: b.x * sx, y: b.y * sy, w: b.w * sx, h: b.h * sy, size: b.size * Math.min(sx, sy) };
      src = { name: C.BUILTIN.name.replace(/\s*\(.*\)\s*$/, ''), width: im.w, height: im.h, art, artMime: im.mime, font: 'FabCert', fonts: {}, layout };
    } else {
      const t = await findTemplate(req, res);
      if (!t) return;
      src = { name: t.name, width: t.width, height: t.height, art: Buffer.from(t.art), artMime: t.artMime, font: t.font, fonts: t.fonts || {}, layout: t.layout };
    }
    const orientation = orientationOf(src.width, src.height);
    const t = await CertificateTemplate.create({
      name: str(`${src.name} (نسخة)`, 120), orientation, width: src.width, height: src.height, art: src.art, artMime: src.artMime,
      artSize: src.art.length, font: src.font, fonts: src.fonts, layout: cleanLayout(src.layout, src.width, src.height, orientation),
      createdBy: who(req), updatedBy: who(req)
    });
    res.status(201).json({ template: info(t) });
  } catch (err) { fail(res, 'copyTemplate')(err); }
};

// DELETE /templates/:id — what used it goes back to the built-in design.
exports.deleteTemplate = async (req, res) => {
  try {
    const t = await findTemplate(req, res);
    if (!t) return;
    await t.destroy();
    res.json({ ok: true });
  } catch (err) { fail(res, 'deleteTemplate')(err); }
};

// ── batches ──
const cleanPeople = (list) => (Array.isArray(list) ? list : []).slice(0, MAX_PEOPLE).map((p, i) => ({
  id: str(p?.id, 40) || `p${Date.now().toString(36)}${i}`,
  name: str(p?.name, 120),
  gender: ['m', 'f'].includes(p?.gender) ? p.gender : ''
})).filter(p => p.name);
const cleanBatch = (b) => {
  const title = str(b.title, 200);
  const certificate = C.normalizeCertificate(b.certificate, null, { event: { title } });
  delete certificate.saved;
  const src = b.source && typeof b.source === 'object' ? b.source : {};
  return {
    title,
    eventType: EVENT_TYPES[b.eventType] ? b.eventType : 'workshop',
    eventDay: DAY_RE.test(String(b.eventDay || '')) ? b.eventDay : null,
    certificate,
    people: cleanPeople(b.people),
    source: { type: ['manual', 'excel', 'workshop', 'form'].includes(src.type) ? src.type : 'manual', id: str(src.id, 64), label: str(src.label, 200) }
  };
};
const batchOut = (b, names) => ({
  batchId: b.batchId, title: b.title, eventType: b.eventType, eventDay: b.eventDay, certificate: b.certificate,
  people: b.people, source: b.source, printCount: b.printCount, printedAt: b.printedAt,
  createdBy: b.createdBy, updatedBy: b.updatedBy, createdAt: b.createdAt, updatedAt: b.updatedAt,
  templateName: names ? (names.get(b.certificate?.templateId) || C.BUILTIN.name) : undefined
});
const findBatch = async (req, res) => {
  if (!UUID_RE.test(req.params.id)) { bad(res, 404, 'Not found', 'الشهادات غير موجودة'); return null; }
  const b = await CertificateBatch.findByPk(req.params.id);
  if (!b) { bad(res, 404, 'Not found', 'الشهادات غير موجودة'); return null; }
  return b;
};

exports.meta = async (req, res) => {
  try {
    res.json({
      kinds: Object.entries(C.KINDS).map(([key, k]) => ({ key, label: k.label, title: k.title, body: C.asEvent(k.body) })),
      tokens: C.EVENT_TOKENS,
      eventTypes: Object.entries(EVENT_TYPES).map(([key, label]) => ({ key, label })),
      defaults: C.normalizeCertificate(null, null, { event: { title: '' } }),
      templates: await exports.templateChoices(),
      licensedFont: C.hasLicensedFont()
    });
  } catch (err) { fail(res, 'meta')(err); }
};

exports.listBatches = async (req, res) => {
  try {
    const [rows, choices] = await Promise.all([
      CertificateBatch.findAll({ order: [['updatedAt', 'DESC']], limit: 500 }),
      exports.templateChoices()
    ]);
    const names = new Map(choices.map(c => [c.templateId, c.name]));
    res.json(rows.map(b => { const o = batchOut(b, names); o.count = (b.people || []).length; delete o.people; return o; }));
  } catch (err) { fail(res, 'listBatches')(err); }
};

exports.getBatch = async (req, res) => {
  try {
    const b = await findBatch(req, res);
    if (!b) return;
    res.json(batchOut(b));
  } catch (err) { fail(res, 'getBatch')(err); }
};

exports.createBatch = async (req, res) => {
  try {
    const data = cleanBatch(req.body || {});
    if (!data.title) return bad(res, 400, 'Title required', 'اكتب اسم الورشة أو اللقاء');
    const b = await CertificateBatch.create({ ...data, createdBy: who(req), updatedBy: who(req) });
    res.status(201).json(batchOut(b));
  } catch (err) { fail(res, 'createBatch')(err); }
};

exports.updateBatch = async (req, res) => {
  try {
    const b = await findBatch(req, res);
    if (!b) return;
    const data = cleanBatch({ ...batchOut(b), ...(req.body || {}) });
    if (!data.title) return bad(res, 400, 'Title required', 'اكتب اسم الورشة أو اللقاء');
    await b.update({ ...data, updatedBy: who(req) });
    res.json(batchOut(b));
  } catch (err) { fail(res, 'updateBatch')(err); }
};

exports.deleteBatch = async (req, res) => {
  try {
    const b = await findBatch(req, res);
    if (!b) return;
    await b.destroy();
    res.json({ ok: true });
  } catch (err) { fail(res, 'deleteBatch')(err); }
};

// ── render: the live preview, a design's preview and printing ──
// body: { title, eventDay, certificate, people: [{ name, gender }], ids?: [...] (who to print),
//         sample?: true (one page, fits the preview frame), autoPrint?,
//         design?: { templateId, layout, font } (the design editor's unsaved changes),
//         batchId? (counts the print) }
exports.render = async (req, res) => {
  try {
    const b = req.body || {};
    const title = str(b.title, 200);
    const cert = C.normalizeCertificate(b.certificate, null, { event: { title } });
    const d = b.design && typeof b.design === 'object' ? b.design : null;
    let tpl = await templateFor(d ? str(d.templateId, 64) : cert.templateId);
    if (d) {
      const builtIn = !!tpl.builtIn;
      const layout = d.layout && typeof d.layout === 'object'
        ? cleanLayout(d.layout, tpl.width, tpl.height, tpl.orientation, builtIn ? C.BUILTIN.layout : null)
        : tpl.layout;
      tpl = { ...tpl, layout, font: builtIn ? tpl.font : (d.font ? fontChoice(String(d.font), tpl.fonts) : tpl.font) };
    }
    let people = cleanPeople(b.people);
    if (Array.isArray(b.ids) && b.ids.length) {
      const pos = new Map(b.ids.map((x, i) => [String(x), i]));
      people = people.filter(p => pos.has(p.id)).sort((x, y) => pos.get(x.id) - pos.get(y.id));
    }
    if (b.sample) people = [people[0] || { name: 'اسم المستفيد', gender: '' }];
    if (!people.length) return bad(res, 400, 'Nobody to print', 'أضف أسماء المستفيدين أولًا');
    const lines = people.map(p => C.eventPersonLines(cert, { title, day: DAY_RE.test(String(b.eventDay || '')) ? b.eventDay : '' }, p));
    const html = C.renderCertificates({ cert, people: lines, tpl, autoPrint: !!b.autoPrint, embed: !!b.sample, docTitle: `${cert.title}${title ? ` — ${title}` : ''}` });
    if (!b.sample && b.batchId && UUID_RE.test(String(b.batchId))) {
      await CertificateBatch.increment('printCount', { by: 1, where: { batchId: b.batchId } });
      await CertificateBatch.update({ printedAt: new Date() }, { where: { batchId: b.batchId }, silent: true });
    }
    res.set('Content-Type', 'text/html; charset=utf-8').set('Cache-Control', 'no-store').send(html);
  } catch (err) { fail(res, 'render')(err); }
};

// ── import the people from a workshop or a FabLab form ──
exports.sources = async (req, res) => {
  try {
    const [workshops, forms] = await Promise.all([
      Workshop.findAll({ attributes: ['workshopId', 'title', 'startDate', 'endDate'], order: [['startDate', 'DESC']], limit: 120, raw: true }),
      FabForm.findAll({ attributes: ['formId', 'title', 'eventStartsAt', 'attendanceDays', 'createdAt'], order: [['createdAt', 'DESC']], limit: 120 })
    ]);
    const wCount = await WorkshopStudent.findAll({
      attributes: ['workshopId', [WorkshopStudent.sequelize.fn('COUNT', '*'), 'n']],
      where: { workshopId: workshops.map(w => w.workshopId), paymentStatus: { [Op.ne]: 'rejected' } }, group: ['workshopId'], raw: true
    });
    const fCount = await FabFormResponse.findAll({
      attributes: ['formId', [FabFormResponse.sequelize.fn('COUNT', '*'), 'n']],
      where: { formId: forms.map(f => f.formId) }, group: ['formId'], raw: true
    });
    const wn = new Map(wCount.map(r => [r.workshopId, Number(r.n)]));
    const fn = new Map(fCount.map(r => [r.formId, Number(r.n)]));
    res.json({
      workshops: workshops.map(w => ({ id: w.workshopId, title: w.title, day: w.startDate ? String(w.startDate).slice(0, 10) : '', endDay: w.endDate ? String(w.endDate).slice(0, 10) : '', count: wn.get(w.workshopId) || 0 })),
      forms: forms.map(f => {
        const days = (Array.isArray(f.attendanceDays) ? f.attendanceDays : []).filter(x => DAY_RE.test(x)).sort();
        return { id: f.formId, title: f.title, day: days[0] || (f.eventStartsAt ? new Date(f.eventStartsAt.getTime() + 3 * 3600e3).toISOString().slice(0, 10) : ''), count: fn.get(f.formId) || 0 };
      })
    });
  } catch (err) { fail(res, 'sources')(err); }
};

// GET /sources/:type/:id → { title, day, people: [{ name, gender, attended }] }
exports.sourcePeople = async (req, res) => {
  try {
    const { type, id } = req.params;
    if (!UUID_RE.test(id)) return bad(res, 404, 'Not found', 'غير موجود');
    if (type === 'workshop') {
      const w = await Workshop.findByPk(id, { attributes: ['workshopId', 'title', 'startDate'] });
      if (!w) return bad(res, 404, 'Not found', 'الورشة غير موجودة');
      const rows = await WorkshopStudent.findAll({ where: { workshopId: id, paymentStatus: { [Op.ne]: 'rejected' } }, order: [['createdAt', 'ASC']] });
      return res.json({
        title: w.title, day: w.startDate ? String(w.startDate).slice(0, 10) : '',
        people: rows.map(r => ({
          name: `${r.firstName || ''} ${r.lastName || ''}`.replace(/\s+/g, ' ').trim(),
          gender: C.genderOf(r.gender) || '',
          attended: !!r.attended || (Array.isArray(r.attendanceDates) && r.attendanceDates.length > 0)
        })).filter(p => p.name)
      });
    }
    if (type === 'form') {
      const form = await FabForm.findByPk(id);
      if (!form) return bad(res, 404, 'Not found', 'النموذج غير موجود');
      const cert = { ...C.normalizeCertificate(form.certificate, form), honorific: 'none' };
      const rows = await FabFormResponse.findAll({ where: { formId: id }, order: [['createdAt', 'ASC']] });
      const checks = await FabFormCheckin.findAll({ where: { formId: id }, attributes: ['responseId'], raw: true });
      const came = new Set(checks.map(c => c.responseId));
      const days = (Array.isArray(form.attendanceDays) ? form.attendanceDays : []).filter(x => DAY_RE.test(x)).sort();
      return res.json({
        title: form.title,
        day: days[0] || (form.eventStartsAt ? new Date(form.eventStartsAt.getTime() + 3 * 3600e3).toISOString().slice(0, 10) : ''),
        people: rows.map(r => {
          const lines = C.personLines(cert, form, { ...r.toJSON(), attended: [] }, {}, '');
          const g = cert.genderFieldId ? lines.gender : '';
          return { name: lines.name, gender: g, attended: came.has(r.responseId) };
        }).filter(p => p.name)
      });
    }
    bad(res, 400, 'Unknown source', 'مصدر غير معروف');
  } catch (err) { fail(res, 'sourcePeople')(err); }
};

exports._test = { imageInfo, fontExt, cleanLayout };
