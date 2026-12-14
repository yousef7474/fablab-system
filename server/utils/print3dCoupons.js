const { Op } = require('sequelize');
const { Print3DCoupon, Print3DRequest } = require('../models');

// 3D printing discount codes: normalising, checking and applying them.

// Requests in these states don't use up a code.
const FREED = ['rejected', 'cancelled'];
const CODE_RE = /^[A-Z0-9][A-Z0-9_-]{1,30}[A-Z0-9]$/;

const normCode = (v) => String(v == null ? '' : v)
  .replace(/[٠-٩]/g, ch => String('٠١٢٣٤٥٦٧٨٩'.indexOf(ch)))
  .trim().toUpperCase().replace(/\s+/g, '');
const todayRiyadh = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

class CouponError extends Error {
  constructor(messageAr, message, status = 400) { super(message); this.messageAr = messageAr; this.status = status; this.code = 'COUPON'; }
}

// code → requests (not rejected / cancelled) that carry it.
const usageOf = async (codes, { transaction, exceptRequestId } = {}) => {
  if (!codes.length) return {};
  const where = { couponCode: { [Op.in]: codes }, status: { [Op.notIn]: FREED } };
  if (exceptRequestId) where.requestId = { [Op.ne]: exceptRequestId };
  const rows = await Print3DRequest.findAll({ where, attributes: ['couponCode'], raw: true, transaction });
  return rows.reduce((m, r) => { m[r.couponCode] = (m[r.couponCode] || 0) + 1; return m; }, {});
};

// The coupon for `code` if it can be used now, else a CouponError.
const usableCoupon = async (rawCode, { transaction, exceptRequestId } = {}) => {
  const code = normCode(rawCode);
  if (!code) throw new CouponError('أدخل كود الخصم', 'Enter a discount code');
  const c = await Print3DCoupon.findOne({ where: { code }, transaction });
  if (!c || !c.isActive) throw new CouponError('كود الخصم غير صحيح', 'Invalid discount code', 404);
  if (c.expiresOn && todayRiyadh() > String(c.expiresOn).slice(0, 10)) {
    throw new CouponError('انتهت صلاحية كود الخصم', 'This discount code has expired');
  }
  if (c.maxUses != null) {
    const used = (await usageOf([code], { transaction, exceptRequestId }))[code] || 0;
    if (used >= c.maxUses) throw new CouponError('تم استخدام كود الخصم بالكامل', 'This discount code has been used up');
  }
  return c;
};

// The discount on a request's quote and the total after it. The percent
// is the one saved on the request when the code was applied.
const totalsFor = (r, percent = r.discountPercent) => {
  if (r.subtotal == null) return { discountAmount: null, estimatedCost: r.estimatedCost };
  const before = round2(Number(r.subtotal) + Number(r.taxAmount || 0));
  const pct = Math.max(0, Math.min(100, Number(percent) || 0));
  const discountAmount = percent == null ? null : round2(before * pct / 100);
  return { discountAmount, estimatedCost: round2(before - (discountAmount || 0)) };
};

module.exports = { FREED, CODE_RE, normCode, todayRiyadh, round2, CouponError, usageOf, usableCoupon, totalsFor };
