const crypto = require('crypto');
const { sequelize } = require('../config/database');
const { Print3DCoupon, Print3DRequest } = require('../models');
const { rateLimited } = require('../utils/siteContent');
const { CODE_RE, normCode, todayRiyadh, CouponError, usageOf, usableCoupon, totalsFor } = require('../utils/print3dCoupons');

// 3D printing discount codes («أكواد الخصم»): the admins and the 3D
// printing staff make them; a customer enters one on the request form or
// the quote page, or the staff apply it to a request. The percent comes
// off the quote total — 100% makes the print free.

const bad = (res, status, message, messageAr, extra = {}) => res.status(status).json({ message, messageAr, ...extra });
const fail = (where) => (res, err) => {
  if (err instanceof CouponError) return bad(res, err.status, err.message, err.messageAr, { code: 'COUPON' });
  console.error(`print3d coupons ${where}:`, err);
  return bad(res, 500, 'Server error', 'خطأ في الخادم');
};
const who = (req) => req.admin?.fullName || req.admin?.username || req.employee?.name || null;
const lockCode = (code, transaction) => sequelize.query('SELECT pg_advisory_xact_lock(hashtext(:k))', { replacements: { k: `p3d-coupon:${code}` }, transaction });

const stateOf = (c, uses) => {
  if (!c.isActive) return 'inactive';
  if (c.expiresOn && todayRiyadh() > String(c.expiresOn).slice(0, 10)) return 'expired';
  if (c.maxUses != null && uses >= c.maxUses) return 'used_up';
  return 'active';
};
const couponJson = (c, uses = 0) => ({
  couponId: c.couponId, code: c.code, percent: c.percent, maxUses: c.maxUses, expiresOn: c.expiresOn,
  isActive: c.isActive, note: c.note, createdBy: c.createdBy, createdAt: c.createdAt,
  uses, state: stateOf(c, uses)
});

// Settings from the form → clean values (throws CouponError).
const fields = (b, { partial = false } = {}) => {
  const out = {};
  if (!partial || b.percent !== undefined) {
    const p = Number(b.percent);
    if (b.percent === '' || b.percent == null || !Number.isInteger(p) || p < 0 || p > 100) {
      throw new CouponError('نسبة الخصم رقم صحيح من 0 إلى 100', 'The discount is a whole number from 0 to 100');
    }
    out.percent = p;
  }
  if (!partial || b.maxUses !== undefined) {
    const n = b.maxUses === '' || b.maxUses == null ? null : Number(b.maxUses);
    if (n != null && (!Number.isInteger(n) || n < 1 || n > 100000)) throw new CouponError('عدد مرات الاستخدام رقم صحيح من 1 فأكثر', 'Uses must be a whole number of 1 or more');
    out.maxUses = n;
  }
  if (!partial || b.expiresOn !== undefined) {
    const d = b.expiresOn ? String(b.expiresOn).slice(0, 10) : null;
    if (d && !(/^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d)) {
      throw new CouponError('تاريخ الانتهاء غير صحيح', 'Invalid end date');
    }
    if (d && !partial && d < todayRiyadh()) throw new CouponError('تاريخ الانتهاء قبل اليوم', 'The end date is in the past');
    out.expiresOn = d;
  }
  if (!partial || b.note !== undefined) out.note = String(b.note || '').trim().slice(0, 300) || null;
  if (b.isActive !== undefined) out.isActive = !!b.isActive;
  return out;
};

// ---------- staff / admin ----------

// GET /api/print3d/coupons
exports.list = async (req, res) => {
  try {
    const rows = await Print3DCoupon.findAll({ order: [['createdAt', 'DESC']] });
    const uses = await usageOf(rows.map(c => c.code));
    res.json({ coupons: rows.map(c => couponJson(c, uses[c.code] || 0)) });
  } catch (e) { fail('list')(res, e); }
};

// POST /api/print3d/coupons { code?, percent, maxUses?, expiresOn?, note? }
exports.create = async (req, res) => {
  try {
    const data = fields(req.body || {});
    let code = normCode(req.body?.code);
    if (code) {
      if (!CODE_RE.test(code)) throw new CouponError('الكود: حروف إنجليزية وأرقام وشرطة، من 3 إلى 32 خانة', 'Code: letters, digits and dashes, 3–32 long');
      if (await Print3DCoupon.count({ where: { code } })) throw new CouponError('هذا الكود مستخدم من قبل', 'This code already exists', 409);
    } else {
      const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
      for (let i = 0; i < 8 && !code; i++) {
        const c = `3D-${[...crypto.randomBytes(6)].map(x => abc[x % abc.length]).join('')}`;
        if (!(await Print3DCoupon.count({ where: { code: c } }))) code = c;
      }
    }
    const c = await Print3DCoupon.create({ ...data, code, isActive: data.isActive !== false, createdBy: who(req) });
    console.log(`print3d coupon ${c.code} (${c.percent}%) made by ${who(req)}`);
    res.status(201).json({ coupon: couponJson(c, 0) });
  } catch (e) {
    if (e?.name === 'SequelizeUniqueConstraintError') return bad(res, 409, 'This code already exists', 'هذا الكود مستخدم من قبل', { code: 'COUPON' });
    fail('create')(res, e);
  }
};

// PATCH /api/print3d/coupons/:couponId — switch on / off or change the
// percent, limit, end day or note. Requests keep the percent they got.
exports.update = async (req, res) => {
  try {
    const c = await Print3DCoupon.findByPk(req.params.couponId);
    if (!c) return bad(res, 404, 'Not found', 'الكود غير موجود');
    await c.update(fields(req.body || {}, { partial: true }));
    const uses = await usageOf([c.code]);
    res.json({ coupon: couponJson(c, uses[c.code] || 0) });
  } catch (e) { fail('update')(res, e); }
};

// DELETE /api/print3d/coupons/:couponId — requests that used it keep
// their discount.
exports.remove = async (req, res) => {
  try {
    const c = await Print3DCoupon.findByPk(req.params.couponId);
    if (!c) return bad(res, 404, 'Not found', 'الكود غير موجود');
    await c.destroy();
    res.json({ ok: true });
  } catch (e) { fail('remove')(res, e); }
};

// Puts `code` on the request (or takes it off when empty) and redoes the
// total. Not once it is paid, done, cancelled or rejected.
const LOCKED = ['completed', 'cancelled', 'rejected'];
const applyTo = async (requestWhere, rawCode, { allowed = null } = {}) => sequelize.transaction(async (transaction) => {
  const r = await Print3DRequest.findOne({ where: requestWhere, transaction, lock: transaction.LOCK.UPDATE });
  if (!r) throw new CouponError('الطلب غير موجود', 'Request not found', 404);
  if (r.paidAt) throw new CouponError('لا يمكن تعديل الخصم بعد تسجيل الدفع', 'The discount can\'t change after payment', 409);
  if (LOCKED.includes(r.status) || (allowed && !allowed.includes(r.status))) {
    throw new CouponError('لا يمكن تعديل الخصم في هذه المرحلة من الطلب', 'The discount can\'t change at this stage', 409);
  }
  const code = normCode(rawCode);
  let patch;
  if (!code) {
    patch = { couponCode: null, discountPercent: null };
  } else {
    await lockCode(code, transaction);
    const c = await usableCoupon(code, { transaction, exceptRequestId: r.requestId });
    patch = { couponCode: c.code, discountPercent: c.percent };
  }
  const t = totalsFor({ subtotal: r.subtotal, taxAmount: r.taxAmount, estimatedCost: r.estimatedCost }, patch.discountPercent);
  await r.update({ ...patch, discountAmount: t.discountAmount, estimatedCost: t.estimatedCost }, { transaction });
  return r;
});

const stripFiles = (r) => {
  const o = r.toJSON();
  delete o.fileData;
  if (Array.isArray(o.files)) o.files = o.files.map(f => ({ fileName: f?.fileName, fileType: f?.fileType, fileSize: f?.fileSize }));
  return o;
};

// POST /api/print3d/:id/coupon { code } — the staff apply a code for the
// customer (empty code = remove it).
exports.applyTo = (requestWhere, code, opts) => applyTo(requestWhere, code, opts);
exports.CouponError = CouponError;

exports.applyToRequest = async (req, res) => {
  try {
    const r = await applyTo({ requestId: req.params.id }, req.body?.code);
    console.log(`print3d request ${r.requestNumber} coupon → ${r.couponCode || 'none'} by ${who(req)}`);
    const SL = require('../utils/serviceLog');
    SL.log('print3d', r.requestId, {
      action: 'coupon', actor: SL.actorOf(req),
      title: r.couponCode ? `طُبّق كود الخصم ${r.couponCode} (${r.discountPercent}%)` : 'أُزيل كود الخصم',
      data: { coupon: r.couponCode || null, percent: r.discountPercent || null, total: r.estimatedCost != null ? Number(r.estimatedCost) : null }
    });
    res.json(stripFiles(r));
  } catch (e) { fail('applyToRequest')(res, e); }
};

// ---------- public ----------

// POST /api/public/print3d/coupon/check { code } — the request form checks
// a code before sending.
exports.publicCheck = async (req, res) => {
  try {
    if (rateLimited(req, 'p3d-coupon', 30, 10 * 60 * 1000)) return bad(res, 429, 'Too many attempts — try again later', 'محاولات كثيرة، حاول لاحقًا');
    const c = await usableCoupon(req.body?.code);
    res.json({ code: c.code, percent: c.percent });
  } catch (e) { fail('publicCheck')(res, e); }
};

// POST /api/public/print3d/quote/:token/coupon { code } — the customer
// adds a code on the quote page, before accepting.
exports.publicApply = async (req, res) => {
  try {
    if (rateLimited(req, 'p3d-coupon', 30, 10 * 60 * 1000)) return bad(res, 429, 'Too many attempts — try again later', 'محاولات كثيرة، حاول لاحقًا');
    if (!normCode(req.body?.code)) throw new CouponError('أدخل كود الخصم', 'Enter a discount code');
    const r = await applyTo({ quoteToken: String(req.params.token || '') }, req.body.code, { allowed: ['submitted', 'quoted'] });
    const o = stripFiles(r);
    delete o.adminNotes;
    res.json(o);
  } catch (e) { fail('publicApply')(res, e); }
};

