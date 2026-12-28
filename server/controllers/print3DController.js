const crypto = require('crypto');
const { Op } = require('sequelize');
const { Print3DRequest, Settings, Employee } = require('../models');
const { sequelize } = require('../config/database');
const sgMail = require('@sendgrid/mail');
const { computePrint3dStatus } = require('./settingsController');
const {
  DEFAULT_PRINT3D_OPTIONS, rateKeyFor, normCode, normHex,
  validatePrint3dOptions, sanitizePrint3dOptions, publicPrint3dOptions, isColorOffered
} = require('../utils/print3dOptions');
const { PRINT3D_STAFF_KEY, print3dStaffEmails, isPrint3dStaff } = require('../utils/print3dStaff');
const { normCode: normCouponCode, CouponError, usableCoupon, totalsFor } = require('../utils/print3dCoupons');
if (process.env.SENDGRID_API_KEY) sgMail.setApiKey(process.env.SENDGRID_API_KEY);

const PRINT3D_NOTIFY_EMAIL = 'fablabspec@fablabsahsa.com';
const SAR = (n) => `${Number(n || 0).toFixed(2)} ر.س`;
const SL = require('../utils/serviceLog');
const DAY_AR = (d) => (d ? new Date(`${String(d).slice(0, 10)}T12:00:00+03:00`).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Riyadh' }) : '');
const COUNT_AR = (n, one, two, few, many) => (n === 1 ? one : n === 2 ? two : n <= 10 ? `${n} ${few}` : `${n} ${many}`);
const HOURS_AR = (h) => { const n = Number(h); if (!Number.isFinite(n) || n <= 0) return ''; const H = Math.floor(n); const M = Math.round((n - H) * 60); return [H ? COUNT_AR(H, 'ساعة', 'ساعتان', 'ساعات', 'ساعة') : '', M ? COUNT_AR(M, 'دقيقة', 'دقيقتان', 'دقائق', 'دقيقة') : ''].filter(Boolean).join(' و') || 'أقل من ساعة'; };
const fmtRequestNumber = (n) => n == null ? '—' : `P3D-${String(n).padStart(4, '0')}`;

const _publicOrigin = () =>
  process.env.PUBLIC_APP_URL ||
  (process.env.NODE_ENV === 'production' ? 'https://fablabsahsa.com' : 'http://localhost:3000');

// The same heads-up the ops inbox gets, to the 3D printing staff — with
// the button opening their employee board instead of the admin one.
const _notifyStaff = async (subject, html, text) => {
  try {
    const staff = await print3dStaffEmails();
    if (!staff.length) return;
    await _sendMail(staff, subject, html.split('/admin/dashboard?tab=print3d').join('/employee/dashboard'), text);
  } catch (e) { console.error('print3d staff email:', e.message); }
};

const DEFAULT_RATES = {
  PLA: 1.5, PETG: 2.0, TPU: 3.0,
  setupFee: 15, multiColorFee: 20, minCharge: 25,
  supported: ['stl', 'obj', '3mf', 'step', 'stp', 'ply', 'gcode']
};

// Load current pricing from Settings, falling back to defaults so a
// missing seed row never blocks a quote. Every print3d_rate_<code> row
// becomes rates[CODE], so materials a manager adds from the options
// editor are priced the same way as the seeded PLA / PETG / TPU.
const RATE_PREFIX = 'print3d_rate_';
const _loadRates = async () => {
  const keys = [
    'print3d_setup_fee', 'print3d_multi_color_fee', 'print3d_min_charge',
    'print3d_supported_files'
  ];
  const rows = await Settings.findAll({
    where: { [Op.or]: [{ key: { [Op.in]: keys } }, { key: { [Op.like]: `${RATE_PREFIX}%` } }] }
  });
  const m = new Map(rows.map(r => [r.key, r.value]));
  const num = (k, d) => {
    const v = m.get(k);
    const n = Number(v);
    return Number.isFinite(n) ? n : d;
  };
  const materialRates = { PLA: DEFAULT_RATES.PLA, PETG: DEFAULT_RATES.PETG, TPU: DEFAULT_RATES.TPU };
  for (const [k, v] of m) {
    if (!k.startsWith(RATE_PREFIX)) continue;
    const n = Number(v);
    if (Number.isFinite(n)) materialRates[k.slice(RATE_PREFIX.length).toUpperCase()] = n;
  }
  return {
    ...materialRates,
    setupFee: num('print3d_setup_fee', DEFAULT_RATES.setupFee),
    multiColorFee: num('print3d_multi_color_fee', DEFAULT_RATES.multiColorFee),
    minCharge: num('print3d_min_charge', DEFAULT_RATES.minCharge),
    supported: Array.isArray(m.get('print3d_supported_files')) && m.get('print3d_supported_files').length
      ? m.get('print3d_supported_files').map(s => String(s).toLowerCase())
      : DEFAULT_RATES.supported
  };
};

// Current materials/colors list. A missing row (fresh DB before the
// seed runs) falls back to the defaults the seed would write.
const _loadOptions = async () => {
  const row = await Settings.findByPk('print3d_options');
  return sanitizePrint3dOptions(row ? row.value : DEFAULT_PRINT3D_OPTIONS);
};

// Cost = max(minCharge, weight × rate + setupFee + (multi ? multiColorFee : 0)).
// VAT retired — quote total equals subtotal. Legacy quotes keep the
// taxRate/taxAmount they were saved with.
const _computeQuote = (weight, material, colorMode, rates) => {
  const w = Math.max(0, Number(weight) || 0);
  const rate = Number(rates[String(material || '').toUpperCase()]) || 0;
  const setup = Number(rates.setupFee) || 0;
  const multi = colorMode === 'multi' ? (Number(rates.multiColorFee) || 0) : 0;
  const raw = +(w * rate + setup + multi).toFixed(2);
  const subtotal = +Math.max(raw, Number(rates.minCharge) || 0).toFixed(2);
  const taxRate = 0;
  const taxAmount = 0;
  const total = subtotal;
  return {
    materialRate: rate,
    setupFee: setup,
    multiColorFee: multi,
    subtotal,
    taxRate,
    taxAmount,
    estimatedCost: total
  };
};

const _assignNextNumber = async () => {
  return await sequelize.transaction(async (t) => {
    const [row] = await sequelize.query(
      `SELECT COALESCE(MAX("requestNumber"), 0) + 1 AS next FROM print3d_requests`,
      { transaction: t }
    );
    return Number(row?.[0]?.next) || 1;
  });
};

const _sendMail = async (to, subject, html, text) => {
  if (!process.env.SENDGRID_API_KEY) return { ok: false, reason: 'no-api-key' };
  try {
    await sgMail.send({
      from: {
        email: process.env.SENDGRID_FROM_EMAIL,
        name: process.env.SENDGRID_FROM_NAME || 'FABLAB Al-Ahsa'
      },
      to, subject, html, text
    });
    return { ok: true };
  } catch (err) {
    console.error('print3d email failed:', err?.response?.body || err);
    return { ok: false, reason: err.message };
  }
};

const esc = (v) => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

// -------------------- PUBLIC: SUBMIT --------------------

const MAX_FILES = 5;

exports.publicCreate = async (req, res) => {
  try {
    const {
      customerName, customerPhone, customerEmail, customerNationalId,
      deliveryAddress, notes,
      files, // preferred: [{ fileName, fileType, fileSize, fileData }]
      fileName, fileType, fileSize, fileData, // legacy single-file body
      material, colorMode, singleColor, multiColorParts,
      termsAccepted, couponCode
    } = req.body || {};

    // Reject new submissions while admin has the service temporarily
    // closed. Runs BEFORE any other validation so the caller gets a
    // clean 503 with the admin-set reason instead of a misleading 400
    // about missing fields.
    try {
      const status = await computePrint3dStatus();
      if (status.effectiveClosed) {
        return res.status(503).json({
          message: 'The 3D printing service is temporarily closed',
          messageAr: status.reason
            || 'خدمة الطباعة ثلاثية الأبعاد مغلقة مؤقتاً — يرجى المحاولة لاحقاً',
          print3dClosed: true,
          from: status.from || null,
          to: status.to || null
        });
      }
    } catch (statusErr) {
      // Never let a settings-check failure block real submissions.
      console.error('print3d status check failed:', statusErr.message);
    }

    if (!customerName || !customerPhone || !customerEmail) {
      return res.status(400).json({
        message: 'Missing required customer fields',
        messageAr: 'يرجى تعبئة جميع البيانات الشخصية'
      });
    }

    // Normalize into a single files[] array so old clients (single
    // fileName/fileData) and new clients (files[]) both work.
    const incoming = Array.isArray(files) && files.length
      ? files
      : (fileName && fileData
          ? [{ fileName, fileType, fileSize, fileData }]
          : []);

    if (incoming.length === 0) {
      return res.status(400).json({
        message: 'At least one file is required',
        messageAr: 'يجب رفع ملف واحد على الأقل'
      });
    }
    if (incoming.length > MAX_FILES) {
      return res.status(400).json({
        message: `Too many files (max ${MAX_FILES})`,
        messageAr: `الحد الأقصى ${MAX_FILES} ملفات — يرجى ضغط الملفات الزائدة في ملف مضغوط (.zip)`
      });
    }
    if (!termsAccepted) {
      return res.status(400).json({
        message: 'You must accept the terms & conditions',
        messageAr: 'يجب الموافقة على الشروط والأحكام'
      });
    }

    const rates = await _loadRates();

    // Validate and normalize every incoming file.
    const normalizedFiles = [];
    for (const f of incoming) {
      if (!f || !f.fileName || !f.fileData) {
        return res.status(400).json({
          message: 'Every file must have a name and data',
          messageAr: 'كل ملف يجب أن يحتوي على اسم وبيانات'
        });
      }
      const ext = String(f.fileType || String(f.fileName).split('.').pop() || '')
        .toLowerCase().replace(/^\./, '');
      if (!rates.supported.includes(ext)) {
        return res.status(400).json({
          message: `Unsupported file type .${ext}`,
          messageAr: `صيغة الملف غير مدعومة (.${ext}) — الصيغ المدعومة: ${rates.supported.join(', ').toUpperCase()}`
        });
      }
      normalizedFiles.push({
        fileName: String(f.fileName).slice(0, 250),
        fileType: ext,
        fileSize: Math.max(0, Number(f.fileSize) || 0),
        fileData: String(f.fileData)
      });
    }

    // Material + colors must come from the list a manager has enabled
    // in the admin. The form only offers those; this guards stale tabs
    // and hand-crafted requests.
    const options = await _loadOptions();
    const mat = normCode(material || 'PLA');
    if (!options.materials.some(m => m.enabled && m.code === mat)) {
      return res.status(400).json({
        message: 'The selected material is not available — please choose another one',
        messageAr: 'الخامة المختارة غير متوفرة حالياً — يرجى اختيار خامة أخرى'
      });
    }
    const colorUnavailable = {
      message: 'The selected color is not available for this material — please choose another one',
      messageAr: 'اللون المختار غير متوفر حالياً لهذه الخامة — يرجى اختيار لون آخر'
    };
    const cMode = colorMode === 'multi' ? 'multi' : 'single';
    const parts = cMode === 'multi' && Array.isArray(multiColorParts)
      ? multiColorParts
          .map(p => ({ part: String(p?.part || '').trim(), color: normHex(p?.color) }))
          .filter(p => p.part || p.color)
      : [];
    if (cMode === 'multi') {
      if (parts.length === 0) {
        return res.status(400).json({
          message: 'Multi-color parts are required for multi-color mode',
          messageAr: 'يرجى إضافة تفاصيل الأجزاء والألوان'
        });
      }
      if (parts.some(p => !isColorOffered(options, p.color, mat))) {
        return res.status(400).json(colorUnavailable);
      }
    } else if (!isColorOffered(options, singleColor, mat)) {
      return res.status(400).json(colorUnavailable);
    }

    const requestNumber = await _assignNextNumber();
    const quoteToken = crypto.randomBytes(24).toString('hex');
    const primary = normalizedFiles[0];

    // A discount code from the form: checked (and its use counted) under a
    // lock on the code, so a limited code can't be used past its limit.
    const wantCode = normCouponCode(couponCode);
    const createRow = async (transaction) => {
      let coupon = null;
      if (wantCode) {
        await sequelize.query('SELECT pg_advisory_xact_lock(hashtext(:k))', { replacements: { k: `p3d-coupon:${wantCode}` }, transaction });
        coupon = await usableCoupon(wantCode, { transaction });
      }
      return Print3DRequest.create({
        couponCode: coupon ? coupon.code : null,
        discountPercent: coupon ? coupon.percent : null,
        requestNumber,
        customerName: String(customerName).trim(),
        customerPhone: String(customerPhone).trim(),
        customerEmail: String(customerEmail).trim(),
        customerNationalId: customerNationalId ? String(customerNationalId).trim() : null,
        deliveryAddress: deliveryAddress ? String(deliveryAddress).trim() : null,
        notes: notes ? String(notes).trim() : null,
        files: normalizedFiles,
        // Legacy mirror columns — keep the first file here so old
        // invoice / admin code that reads fileName directly still works.
        fileName: primary.fileName,
        fileType: primary.fileType,
        fileSize: primary.fileSize,
        fileData: primary.fileData,
        material: mat,
        colorMode: cMode,
        singleColor: cMode === 'single' ? normHex(singleColor) : null,
        multiColorParts: parts,
        termsAcceptedAt: new Date(),
        quoteToken,
        status: 'submitted'
      }, { transaction });
    };
    let r;
    try {
      r = wantCode ? await sequelize.transaction(createRow) : await createRow();
    } catch (couponErr) {
      if (couponErr instanceof CouponError) {
        return res.status(400).json({ message: couponErr.message, messageAr: couponErr.messageAr, code: 'COUPON' });
      }
      throw couponErr;
    }

    // The manager's feed: he assigns the request to an employee.
    try { require('./serviceAssignmentController').onSubmitted('print3d', r); } catch (e) { console.error('print3d assign notify:', e.message); }
    SL.log('print3d', r.requestId, {
      action: 'submitted', actor: { type: 'customer', name: r.customerName }, title: 'قدّم المستفيد طلب الطباعة',
      data: { material: r.material, colorMode: r.colorMode, files: normalizedFiles.length, coupon: r.couponCode || null }
    });

    // Emails — customer confirmation + admin notification. Fire and
    // forget so a slow SendGrid doesn't stall the submit response.
    process.nextTick(async () => {
      try {
        const reqNo = fmtRequestNumber(r.requestNumber);
        const adminHtml = `<div style="font-family:Segoe UI,Tahoma,Arial,sans-serif;color:#0f172a;background:#f4f6fb;padding:24px">
          <div style="max-width:640px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 20px rgba(15,23,42,0.08)">
            <div style="background:linear-gradient(135deg,#0ea5e9,#2563eb);color:#fff;padding:20px 24px">
              <div style="font-size:12px;letter-spacing:1px;opacity:0.85">FABLAB الأحساء · خدمة الطباعة ثلاثية الأبعاد</div>
              <div style="font-size:20px;font-weight:800;margin-top:4px">طلب طباعة جديد ${esc(reqNo)}</div>
            </div>
            <div style="padding:22px 24px;font-size:14px;line-height:1.7">
              <p>وصل طلب طباعة جديد من العميل <b>${esc(r.customerName)}</b>.</p>
              <table style="width:100%;font-size:13px;border-collapse:collapse;margin:12px 0">
                <tr><td style="padding:4px 0;color:#64748b;width:130px">الجوال:</td><td dir="ltr">${esc(r.customerPhone)}</td></tr>
                <tr><td style="padding:4px 0;color:#64748b">البريد:</td><td dir="ltr">${esc(r.customerEmail)}</td></tr>
                <tr><td style="padding:4px 0;color:#64748b">الملفات:</td><td>${normalizedFiles.length} ${normalizedFiles.length === 1 ? 'ملف' : 'ملفات'} — <span dir="ltr">${normalizedFiles.map(f => esc(f.fileName)).join(', ')}</span></td></tr>
                <tr><td style="padding:4px 0;color:#64748b">الخامة:</td><td>${esc(r.material)}</td></tr>
                <tr><td style="padding:4px 0;color:#64748b">نمط اللون:</td><td>${cMode === 'multi' ? 'متعدد الألوان' : 'لون واحد'}</td></tr>
                ${r.couponCode ? `<tr><td style="padding:4px 0;color:#64748b">كود الخصم:</td><td><b dir="ltr">${esc(r.couponCode)}</b> (${r.discountPercent}%)</td></tr>` : ''}
              </table>
              <div style="text-align:center;margin-top:16px">
                <a href="${_publicOrigin()}/admin/dashboard?tab=print3d" style="display:inline-block;background:#0ea5e9;color:#fff;padding:12px 28px;border-radius:8px;text-decoration:none;font-weight:800">مراجعة الطلب وإصدار عرض السعر</a>
              </div>
            </div>
          </div>
        </div>`;
        await _sendMail(PRINT3D_NOTIFY_EMAIL, `طلب طباعة ثلاثية الأبعاد ${reqNo} — ${r.customerName}`, adminHtml, `New 3D print request ${reqNo} from ${r.customerName}`);
        // The staff no longer get every new request: the manager assigns it
        // (serviceAssignmentController) and the assignee is emailed then.

        const customerHtml = `<div style="font-family:Segoe UI,Tahoma,Arial,sans-serif;color:#0f172a;background:#f4f6fb;padding:24px" dir="rtl">
          <div style="max-width:640px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 20px rgba(15,23,42,0.08)">
            <div style="background:linear-gradient(135deg,#0ea5e9,#2563eb);color:#fff;padding:20px 24px">
              <div style="font-size:12px;letter-spacing:1px;opacity:0.85">FABLAB الأحساء</div>
              <div style="font-size:20px;font-weight:800;margin-top:4px">تم استلام طلبك ${esc(reqNo)}</div>
            </div>
            <div style="padding:22px 24px;font-size:14px;line-height:1.7">
              <p>مرحباً <b>${esc(r.customerName)}</b>،</p>
              <p>شكراً لاختيارك خدمة الطباعة ثلاثية الأبعاد لدى فاب لاب الأحساء. تم استلام طلبك بنجاح وسنقوم بمراجعة الملف وإرسال عرض السعر إليك عبر البريد الإلكتروني خلال أسرع وقت ممكن.</p>
              <table style="width:100%;font-size:13px;border-collapse:collapse;margin:12px 0;background:#f8fafc;border-radius:8px;padding:8px">
                <tr><td style="padding:6px 12px;color:#64748b">رقم الطلب:</td><td style="padding:6px 12px;font-weight:700;font-family:monospace">${esc(reqNo)}</td></tr>
                <tr><td style="padding:6px 12px;color:#64748b">الملف:</td><td style="padding:6px 12px" dir="ltr">${esc(r.fileName)}</td></tr>
                <tr><td style="padding:6px 12px;color:#64748b">الخامة:</td><td style="padding:6px 12px">${esc(r.material)}</td></tr>
                ${r.couponCode ? `<tr><td style="padding:6px 12px;color:#64748b">كود الخصم:</td><td style="padding:6px 12px"><b dir="ltr">${esc(r.couponCode)}</b> — خصم ${r.discountPercent}% يُطبَّق على عرض السعر</td></tr>` : ''}
              </table>
              <p style="font-size:12px;color:#6b7280;margin-top:16px">عند وصول عرض السعر ستتمكن من الموافقة أو الرفض عبر البريد الإلكتروني قبل بدء الطباعة.</p>
            </div>
          </div>
        </div>`;
        const cs = await _sendMail(r.customerEmail, `تم استلام طلب الطباعة ${reqNo}`, customerHtml, `Print request ${reqNo} received`);
        SL.logEmail('print3d', r.requestId, { to: r.customerEmail, subject: `تم استلام طلب الطباعة ${reqNo}`, ok: cs.ok, reason: cs.reason });

        await r.update({ adminEmailSentAt: new Date(), customerEmailSentAt: new Date() });
      } catch (e) { console.error('print3d emails:', e); }
    });

    res.status(201).json({
      requestId: r.requestId,
      requestNumber: r.requestNumber,
      status: r.status
    });
  } catch (err) {
    console.error('print3d publicCreate:', err);
    res.status(500).json({ message: 'Server error', detail: err.message });
  }
};

// -------------------- PUBLIC: QUOTE PAGE (JSON) --------------------

exports.publicGetByToken = async (req, res) => {
  try {
    const r = await Print3DRequest.findOne({ where: { quoteToken: req.params.token } });
    if (!r) return res.status(404).json({ message: 'Not found', messageAr: 'الطلب غير موجود' });
    const o = r.toJSON();
    // Strip file payloads from the public JSON response — the
    // customer only needs the quote details, never the file bytes.
    delete o.fileData;
    // Internal admin note — the customer only gets it when the admin
    // includes it in a status email.
    delete o.adminNotes;
    if (Array.isArray(o.files)) {
      o.files = o.files.map(f => ({
        fileName: f?.fileName,
        fileType: f?.fileType,
        fileSize: f?.fileSize
      }));
    }
    res.json(o);
  } catch (err) {
    console.error('publicGetByToken:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// -------------------- PUBLIC: ACCEPT / REJECT QUOTE --------------------

exports.publicDecide = async (req, res) => {
  try {
    const { decision, message } = req.body || {};
    if (!['accept', 'reject'].includes(decision)) {
      return res.status(400).json({ message: 'Invalid decision' });
    }
    const r = await Print3DRequest.findOne({ where: { quoteToken: req.params.token } });
    if (!r) return res.status(404).json({ message: 'Not found' });
    if (r.status !== 'quoted') {
      return res.status(409).json({
        message: 'Quote is not pending decision',
        messageAr: 'لا يوجد عرض سعر بانتظار قرارك'
      });
    }
    const patch = {
      customerDecisionMessage: message ? String(message).trim() : null
    };
    if (decision === 'accept') {
      patch.status = 'accepted';
      patch.acceptedAt = new Date();
    } else {
      patch.status = 'rejected';
      patch.rejectedAt = new Date();
    }
    await r.update(patch);
    SL.log('print3d', r.requestId, {
      action: decision === 'accept' ? 'quote_accepted' : 'quote_rejected', actor: { type: 'customer', name: r.customerName },
      title: decision === 'accept' ? 'وافق المستفيد على عرض السعر' : 'رفض المستفيد عرض السعر', note: patch.customerDecisionMessage,
      data: { total: r.estimatedCost != null ? Number(r.estimatedCost) : null }
    });

    // Notify admin of the customer's decision.
    process.nextTick(async () => {
      try {
        const reqNo = fmtRequestNumber(r.requestNumber);
        const html = `<div style="font-family:Segoe UI,Tahoma,Arial,sans-serif;color:#0f172a;background:#f4f6fb;padding:24px" dir="rtl">
          <div style="max-width:640px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 20px rgba(15,23,42,0.08)">
            <div style="background:${decision === 'accept' ? '#16a34a' : '#dc2626'};color:#fff;padding:20px 24px">
              <div style="font-size:20px;font-weight:800">${decision === 'accept' ? '✓ تمت الموافقة' : '✕ تم الرفض'} — ${esc(reqNo)}</div>
            </div>
            <div style="padding:22px 24px;font-size:14px;line-height:1.7">
              <p>العميل <b>${esc(r.customerName)}</b> ${decision === 'accept' ? 'وافق على عرض السعر' : 'رفض عرض السعر'} للطلب ${esc(reqNo)}.</p>
              ${message ? `<p style="background:#f8fafc;padding:12px;border-radius:8px;border-inline-start:3px solid #64748b"><b>رسالة العميل:</b><br>${esc(message)}</p>` : ''}
              <div style="text-align:center;margin-top:16px">
                <a href="${_publicOrigin()}/admin/dashboard?tab=print3d" style="display:inline-block;background:#0ea5e9;color:#fff;padding:12px 28px;border-radius:8px;text-decoration:none;font-weight:800">فتح الطلب</a>
              </div>
            </div>
          </div>
        </div>`;
        await _sendMail(PRINT3D_NOTIFY_EMAIL, `قرار العميل — ${reqNo} (${decision === 'accept' ? 'قبول' : 'رفض'})`, html, `Customer ${decision} on ${reqNo}`);
        await _notifyStaff(`قرار العميل — ${reqNo} (${decision === 'accept' ? 'قبول' : 'رفض'})`, html, `Customer ${decision} on ${reqNo}`);
      } catch (e) { console.error('print3d decision email:', e); }
    });

    res.json({ ok: true, status: r.status });
  } catch (err) {
    console.error('publicDecide:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// -------------------- PUBLIC: INVOICE HTML --------------------

exports.publicInvoiceHtml = async (req, res) => {
  try {
    const r = await Print3DRequest.findByPk(req.params.id);
    if (!r) return res.status(404).send('Not found');
    const o = r.toJSON();
    // A 100% discount code makes it free: nothing to pay.
    const free = o.estimatedCost != null && Number(o.estimatedCost) === 0 && !!o.couponCode;
    const paid = !!o.paidAt || free;
    const stampColor = paid ? '#16a34a' : '#dc2626';
    const stampText = free && !o.paidAt ? 'مجاني' : paid ? 'تم الدفع' : 'لم يُدفع';
    const stampSub = free && !o.paidAt ? `خصم ${o.discountPercent}%` : paid && o.paidAt
      ? new Date(o.paidAt).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { calendar: 'gregory' })
      : 'بانتظار الدفع';
    const reqNo = fmtRequestNumber(o.requestNumber);
    const invoiceDate = new Date(o.createdAt).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', {
      calendar: 'gregory', year: 'numeric', month: 'long', day: 'numeric'
    });
    const colorRows = (o.colorMode === 'multi' && Array.isArray(o.multiColorParts) && o.multiColorParts.length)
      ? o.multiColorParts.map((p, i) => `<tr>
          <td class="cell-idx">${i + 1}</td>
          <td>${esc(p.part)}</td>
          <td><span style="display:inline-block;width:16px;height:16px;border-radius:4px;background:${esc(p.color)};border:1px solid #e5e7eb;vertical-align:middle;margin-inline-end:6px"></span><span style="font-family:monospace">${esc(p.color)}</span></td>
        </tr>`).join('')
      : `<tr><td class="cell-idx">1</td><td>الكامل</td><td>${o.singleColor ? `<span style="display:inline-block;width:16px;height:16px;border-radius:4px;background:${esc(o.singleColor)};border:1px solid #e5e7eb;vertical-align:middle;margin-inline-end:6px"></span><span style="font-family:monospace">${esc(o.singleColor)}</span>` : '—'}</td></tr>`;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>فاتورة طباعة ${reqNo}</title>
<style>
  :root { color-scheme: light; }
  * { margin:0; padding:0; box-sizing:border-box; }
  body { font-family:'Cairo','Segoe UI',Tahoma,Arial,sans-serif; background:#f4f6fb; color:#1f2937; padding:24px 12px; }
  .actions { max-width:820px; margin:0 auto 16px; display:flex; gap:10px; justify-content:end; flex-wrap:wrap; }
  .actions button { padding:12px 22px; border-radius:10px; border:none; background:linear-gradient(135deg,#0ea5e9,#2563eb); color:#fff; font-family:inherit; font-weight:700; font-size:14px; cursor:pointer; box-shadow:0 8px 20px -8px rgba(14,165,233,0.5); }
  .actions .ghost { background:#fff; color:#0f172a; border:1px solid #e5e7eb; box-shadow:none; }
  .invoice { max-width:820px; margin:0 auto; background:#fff; border-radius:16px; box-shadow:0 20px 40px -20px rgba(15,23,42,0.15); padding:28px; position:relative; overflow:hidden; }
  .stamp { position:absolute; top:44%; inset-inline-start:22%; transform:rotate(-22deg); border:6px double ${stampColor}; color:${stampColor}; padding:18px 44px; font-family:'Bricolage Grotesque','Cairo',sans-serif; font-weight:900; font-size:44px; letter-spacing:3px; text-align:center; background:rgba(255,255,255,0.55); opacity:0.75; pointer-events:none; z-index:999; border-radius:12px; }
  .stamp small { display:block; font-size:14px; font-weight:700; margin-top:4px; opacity:0.9; }
  main { position:relative; z-index:1; font-size:12px; line-height:1.55; }
  .invoice-head { display:grid; grid-template-columns:1fr 1fr; gap:16px; padding-bottom:16px; margin-bottom:20px; border-bottom:3px solid #0f172a; }
  .brand { display:flex; gap:12px; align-items:center; }
  .brand-logos img { height:52px; }
  .brand-info h1 { font-family:'Bricolage Grotesque','Cairo',sans-serif; font-size:19px; color:#0f172a; margin-bottom:3px; }
  .brand-info p { font-size:11px; color:#6b7280; }
  .invoice-meta { text-align:end; }
  .invoice-meta h2 { font-family:'Bricolage Grotesque','Cairo',sans-serif; font-size:26px; font-weight:800; color:#0f172a; margin-bottom:4px; }
  .invoice-meta .no { font-family:'JetBrains Mono',monospace; font-size:15px; color:#0ea5e9; font-weight:800; letter-spacing:2px; }
  .invoice-meta .dates { display:grid; grid-template-columns:auto auto; gap:4px 10px; margin-top:10px; font-size:11px; justify-content:end; }
  .invoice-meta .dates span { color:#6b7280; }
  .invoice-meta .dates b { color:#0f172a; direction:ltr; }
  .parties { display:grid; grid-template-columns:1fr 1fr; gap:12px; margin-bottom:18px; }
  .party { background:#f8fafc; border:1px solid #e5e7eb; border-radius:8px; padding:12px 14px; }
  .party-title { font-size:10px; color:#6b7280; letter-spacing:1.4px; text-transform:uppercase; font-weight:700; margin-bottom:6px; }
  .party-name { font-size:14px; font-weight:800; color:#0f172a; margin-bottom:4px; }
  .party-row { font-size:11px; color:#4b5563; margin-top:2px; }
  .party-row b { color:#0f172a; }
  table.items { width:100%; border-collapse:collapse; margin-bottom:12px; border:1px solid #d1d5db; border-radius:6px; overflow:hidden; }
  table.items thead { background:#0f172a; color:#fff; }
  table.items thead th { padding:10px 12px; text-align:start; font-size:10.5px; text-transform:uppercase; letter-spacing:1px; }
  table.items thead th.cell-num { text-align:end; }
  table.items tbody tr:nth-child(even) { background:#f9fafb; }
  table.items tbody td { padding:10px 12px; border-top:1px solid #e5e7eb; font-size:12px; }
  .cell-idx { font-family:'JetBrains Mono',monospace; color:#6b7280; width:28px; text-align:center; }
  .cell-num { font-family:'JetBrains Mono',monospace; text-align:end; }
  .items-title { font-size:11px; color:#6b7280; letter-spacing:1.4px; text-transform:uppercase; font-weight:700; margin:10px 0 6px; }
  .totals-wrap { display:grid; grid-template-columns:1fr 320px; gap:14px; margin-bottom:16px; }
  .payment-info { background:#f8fafc; border:1px solid #e5e7eb; border-radius:8px; padding:12px 14px; font-size:11px; }
  .payment-info .pi-title { font-size:10px; text-transform:uppercase; letter-spacing:1.4px; color:#6b7280; font-weight:700; margin-bottom:6px; }
  .payment-info .pi-row { margin:3px 0; color:#4b5563; }
  .payment-info .pi-row b { color:#0f172a; }
  .totals { width:100%; border-collapse:collapse; font-size:12px; }
  .totals td { padding:8px 12px; border-bottom:1px solid #e5e7eb; }
  .totals td.label { color:#6b7280; text-align:end; }
  .totals td.val { font-family:'JetBrains Mono',monospace; text-align:end; font-weight:700; color:#0f172a; }
  .totals .final td { background:#0ea5e9; color:#fff; font-family:'JetBrains Mono',monospace; font-size:15px; font-weight:800; padding:14px; border:none; }
  .totals .final td.label { text-align:end; font-family:'Cairo',sans-serif; }
  .invoice-foot { margin-top:18px; padding-top:12px; border-top:1px solid #e5e7eb; display:flex; justify-content:space-between; font-size:10px; color:#9ca3af; }
  @media print {
    body { background:#fff; padding:0; }
    .actions { display:none; }
    .invoice { box-shadow:none; border-radius:0; padding:14mm 12mm; max-width:none; }
    @page { size:A4; margin:0; }
  }
</style></head><body>
<div class="actions">
  <button onclick="window.print()">🖨️ طباعة / حفظ PDF</button>
  <button class="ghost" onclick="window.close()">إغلاق</button>
</div>
<div class="invoice">
  <div class="stamp">${stampText}<small>${esc(stampSub)}</small></div>
  <main>
    <div class="invoice-head">
      <div class="brand">
        <div class="brand-logos">
          <img src="/found.png" alt="مؤسسة" />
          <img src="/fablab.png" alt="فاب لاب" />
        </div>
        <div class="brand-info">
          <h1>فاب لاب الأحساء</h1>
          <p>مؤسسة عبدالمنعم الراشد الإنسانية · خدمة الطباعة ثلاثية الأبعاد</p>
        </div>
      </div>
      <div class="invoice-meta">
        <h2>فاتورة طباعة 3D</h2>
        <div class="no">${esc(reqNo)}</div>
        <div class="dates">
          <span>تاريخ الإصدار</span><b>${esc(invoiceDate)}</b>
          <span>طريقة الدفع</span><b>نقداً عند الاستلام</b>
        </div>
      </div>
    </div>

    <div class="parties">
      <div class="party">
        <div class="party-title">المُصدَر إلى — Bill To</div>
        <div class="party-name">${esc(o.customerName)}</div>
        <div class="party-row"><b>الجوال: </b>${esc(o.customerPhone)}</div>
        <div class="party-row"><b>البريد: </b>${esc(o.customerEmail)}</div>
        ${o.customerNationalId ? `<div class="party-row"><b>الهوية: </b>${esc(o.customerNationalId)}</div>` : ''}
        ${o.deliveryAddress ? `<div class="party-row"><b>العنوان: </b>${esc(o.deliveryAddress)}</div>` : ''}
      </div>
      <div class="party">
        <div class="party-title">تفاصيل الطباعة</div>
        <div class="party-name">${esc(o.fileName)}</div>
        <div class="party-row"><b>الخامة: </b>${esc(o.material)}</div>
        <div class="party-row"><b>نمط اللون: </b>${o.colorMode === 'multi' ? 'متعدد الألوان' : 'لون واحد'}</div>
        ${o.estimatedWeight ? `<div class="party-row"><b>الوزن التقديري: </b>${esc(o.estimatedWeight)} جم</div>` : ''}
      </div>
    </div>

    <div class="items-title">تفصيل الألوان</div>
    <table class="items">
      <thead><tr><th class="cell-idx">#</th><th>الجزء</th><th>اللون</th></tr></thead>
      <tbody>${colorRows}</tbody>
    </table>

    <div class="items-title">تفاصيل التكلفة</div>
    <table class="items">
      <thead><tr><th>البند</th><th class="cell-num">القيمة</th></tr></thead>
      <tbody>
        <tr><td>الخامة (${esc(o.material)}) — ${esc(o.estimatedWeight || 0)} جم × ${SAR(o.materialRate)}</td><td class="cell-num">${SAR(Number(o.estimatedWeight || 0) * Number(o.materialRate || 0))}</td></tr>
        <tr><td>رسوم الإعداد والمعايرة</td><td class="cell-num">${SAR(o.setupFee)}</td></tr>
        ${Number(o.multiColorFee) > 0 ? `<tr><td>رسوم الطباعة متعددة الألوان</td><td class="cell-num">${SAR(o.multiColorFee)}</td></tr>` : ''}
      </tbody>
    </table>

    <div class="totals-wrap">
      <div class="payment-info">
        <div class="pi-title">معلومات الطلب</div>
        <div class="pi-row"><b>حالة الطلب: </b>${esc(o.status)}</div>
        <div class="pi-row"><b>حالة الدفع: </b>${free && !o.paidAt ? '✓ مجاني (خصم كامل)' : paid ? '✓ مدفوع بالكامل' : 'بانتظار الدفع'}</div>
        ${o.couponCode ? `<div class="pi-row"><b>كود الخصم: </b><span dir="ltr">${esc(o.couponCode)}</span> (${o.discountPercent}%)</div>` : ''}
        ${o.paidAt ? `<div class="pi-row"><b>تاريخ الدفع: </b>${esc(new Date(o.paidAt).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { calendar: 'gregory' }))}</div>` : ''}
      </div>
      <table class="totals">
        <tr><td class="label">المجموع الفرعي</td><td class="val">${SAR(o.subtotal)}</td></tr>
        ${Number(o.taxAmount) > 0 ? `<tr><td class="label">ضريبة القيمة المضافة (${Math.round((o.taxRate || 0) * 100)}%)</td><td class="val">${SAR(o.taxAmount)}</td></tr>` : ''}
        ${o.couponCode && o.discountAmount != null ? `<tr><td class="label">خصم ${o.discountPercent}% (كود <span dir="ltr">${esc(o.couponCode)}</span>)</td><td class="val" style="color:#15803d">− ${SAR(o.discountAmount)}</td></tr>` : ''}
        <tr class="final"><td class="label">الإجمالي المستحق</td><td class="val">${SAR(o.estimatedCost)}</td></tr>
      </table>
    </div>

    <div class="invoice-foot">
      <div><b>فاب لاب الأحساء</b> · مؤسسة عبدالمنعم الراشد الإنسانية</div>
      <div>fablabsahsa.com</div>
    </div>
  </main>
</div>
</body></html>`);
  } catch (err) {
    console.error('print3d publicInvoiceHtml:', err);
    res.status(500).send('Server error');
  }
};

// -------------------- ADMIN --------------------

// Strip the base64 payloads from files[] so the admin list/get
// responses stay lean. Callers use the download endpoint to get
// the actual bytes.
const _stripFileData = (row) => {
  if (!row) return row;
  const j = row.toJSON ? row.toJSON() : row;
  if (Array.isArray(j.files)) {
    j.files = j.files.map(f => ({
      fileName: f?.fileName,
      fileType: f?.fileType,
      fileSize: f?.fileSize
    }));
  }
  return j;
};

exports.list = async (req, res) => {
  try {
    const { status } = req.query;
    const where = {};
    if (status && status !== 'all') where.status = status;
    // an employee: only the requests the manager assigned to them
    if (Array.isArray(req.print3dOnlyIds)) where.requestId = req.print3dOnlyIds;
    const rows = await Print3DRequest.findAll({
      where,
      order: [['createdAt', 'DESC']],
      attributes: { exclude: ['fileData'] } // keep the list payload lean
    });
    res.json(rows.map(_stripFileData));
  } catch (err) {
    console.error('print3d list:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.get = async (req, res) => {
  try {
    const r = await Print3DRequest.findByPk(req.params.id, {
      attributes: { exclude: ['fileData'] }
    });
    if (!r) return res.status(404).json({ message: 'Not found' });
    res.json(_stripFileData(r));
  } catch (err) {
    console.error('print3d get:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// Download one file from the request. `index` is 0-based; defaults to
// 0 so the legacy /:id/download URL still returns the first file.
// New callers use /:id/download/:index for per-file downloads.
exports.download = async (req, res) => {
  try {
    const r = await Print3DRequest.findByPk(req.params.id);
    if (!r) return res.status(404).send('Not found');
    const idx = Math.max(0, parseInt(req.params.index, 10) || 0);
    const files = Array.isArray(r.files) && r.files.length
      ? r.files
      : (r.fileName && r.fileData
          ? [{ fileName: r.fileName, fileType: r.fileType, fileSize: r.fileSize, fileData: r.fileData }]
          : []);
    if (idx >= files.length) return res.status(404).send('File index out of range');
    const target = files[idx];
    const raw = String(target.fileData || '');
    // Accept "data:application/octet-stream;base64,XXXX" or plain base64.
    const b64 = raw.includes(',') ? raw.split(',').pop() : raw;
    const buf = Buffer.from(b64, 'base64');
    const safeName = String(target.fileName || 'print').replace(/[^A-Za-z0-9._-]/g, '_');
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.setHeader('Content-Length', buf.length);
    res.send(buf);
  } catch (err) {
    console.error('print3d download:', err);
    res.status(500).send('Server error');
  }
};

exports.rates = async (req, res) => {
  try {
    const rates = await _loadRates();
    res.json(rates);
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

// -------------------- MATERIALS + COLORS --------------------

// Admin view — full list (disabled entries included) with each
// material's current per-gram rate merged in for the editor.
const _adminOptionsView = (options, rates) => ({
  ...options,
  materials: options.materials.map(m => ({
    ...m,
    rate: Number.isFinite(Number(rates[m.code])) ? Number(rates[m.code]) : null
  }))
});

// GET /api/print3d/options (admin)
exports.getOptions = async (req, res) => {
  try {
    const [options, rates] = await Promise.all([_loadOptions(), _loadRates()]);
    res.json(_adminOptionsView(options, rates));
  } catch (err) {
    console.error('print3d getOptions:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// PUT /api/print3d/options (manager/admin)
// Body: { materials: [{ code, nameAr, nameEn, noteAr, noteEn, enabled, rate }],
//         colors:    [{ hex, nameAr, nameEn, materials, enabled }] }
// `rate` is written to print3d_rate_<code> (the key quotes read) so
// prices live in one place. Removing a material leaves its rate row
// alone, so older requests in that material can still be quoted.
exports.updateOptions = async (req, res) => {
  try {
    const body = req.body || {};
    const invalid = validatePrint3dOptions(body);
    if (invalid) return res.status(400).json(invalid);

    const rates = await _loadRates();
    const rateWrites = [];
    for (const m of body.materials) {
      const code = normCode(m.code);
      const hasRate = m.rate !== '' && m.rate != null;
      const rate = Number(m.rate);
      if (hasRate && (!Number.isFinite(rate) || rate < 0)) {
        return res.status(400).json({
          message: `Invalid price per gram for ${code}`,
          messageAr: `سعر الغرام للخامة ${code} غير صحيح`
        });
      }
      if (!hasRate && !Number.isFinite(Number(rates[code]))) {
        return res.status(400).json({
          message: `Set a price per gram for ${code}`,
          messageAr: `يرجى تحديد سعر الغرام للخامة ${code}`
        });
      }
      if (hasRate && rate !== Number(rates[code])) {
        rateWrites.push({ key: rateKeyFor(code), value: rate });
      }
    }

    const options = sanitizePrint3dOptions(body);
    await sequelize.transaction(async (t) => {
      await Settings.upsert({ key: 'print3d_options', value: options }, { transaction: t });
      for (const w of rateWrites) await Settings.upsert(w, { transaction: t });
    });

    res.json(_adminOptionsView(options, await _loadRates()));
  } catch (err) {
    console.error('print3d updateOptions:', err);
    res.status(500).json({ message: 'Server error', messageAr: 'تعذّر حفظ الخيارات' });
  }
};

// GET /api/public/print3d/options — enabled entries only, for the
// customer form.
exports.publicOptions = async (req, res) => {
  try {
    res.json(publicPrint3dOptions(await _loadOptions()));
  } catch (err) {
    console.error('print3d publicOptions:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// Recalculate + save the quote on the request. Accepts optional
// admin overrides for material rate, setup fee, and multi-color fee
// so the operator can tune the price for a specific job without
// changing the global defaults.
class QuoteError extends Error {
  constructor(message, messageAr) { super(message); this.messageAr = messageAr; }
}
// The quote: the cost from the weight and rates, the estimated print time
// and the expected ready date — e-mailed to the customer (accept / reject
// link) unless sendEmail is false. Used by the staff page and by the
// assigned employee («طلبات المتجر والطباعة»). Logged in «سجل العملية».
const applyQuote = async (r, body, actor) => {
  const { estimatedWeight, materialRate, setupFee, multiColorFee, sendEmail, printHours, readyBy } = body || {};
  const w = Number(estimatedWeight);
  if (!Number.isFinite(w) || w <= 0) throw new QuoteError('estimatedWeight must be a positive number', 'أدخل الوزن التقديري بالغرام');
  let hours = null;
  if (printHours !== undefined && printHours !== null && printHours !== '') {
    hours = Number(printHours);
    if (!Number.isFinite(hours) || hours <= 0 || hours > 2000) throw new QuoteError('printHours must be a positive number of hours', 'مدة الطباعة غير صحيحة (بالساعات)');
    hours = Math.round(hours * 100) / 100;
  }
  let ready = null;
  if (readyBy) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(readyBy))) throw new QuoteError('readyBy must be YYYY-MM-DD', 'موعد الجاهزية غير صحيح');
    ready = String(readyBy);
  }
  {

    const rates = await _loadRates();
    // Layer any per-request overrides on top of the seeded defaults.
    const effectiveRates = {
      ...rates,
      [String(r.material || '').toUpperCase()]: Number.isFinite(Number(materialRate)) && Number(materialRate) >= 0
        ? Number(materialRate)
        : rates[String(r.material || '').toUpperCase()],
      setupFee: Number.isFinite(Number(setupFee)) && Number(setupFee) >= 0 ? Number(setupFee) : rates.setupFee,
      multiColorFee: Number.isFinite(Number(multiColorFee)) && Number(multiColorFee) >= 0 ? Number(multiColorFee) : rates.multiColorFee
    };
    const q = _computeQuote(w, r.material, r.colorMode, effectiveRates);
    // A discount code on the request takes its percent off the total.
    const disc = totalsFor({ subtotal: q.subtotal, taxAmount: q.taxAmount, estimatedCost: q.estimatedCost }, r.discountPercent);
    q.discountAmount = disc.discountAmount;
    q.estimatedCost = disc.estimatedCost;
    await r.update({
      quoteToken: r.quoteToken || crypto.randomBytes(24).toString('hex'),
      printHours: hours,
      readyBy: ready,
      discountAmount: q.discountAmount,
      estimatedWeight: w,
      materialRate: q.materialRate,
      setupFee: q.setupFee,
      multiColorFee: q.multiColorFee,
      subtotal: q.subtotal,
      taxRate: q.taxRate,
      taxAmount: q.taxAmount,
      estimatedCost: q.estimatedCost,
      status: 'quoted',
      quotedAt: new Date()
    });

    if (sendEmail !== false) {
      process.nextTick(async () => {
        try {
          const reqNo = fmtRequestNumber(r.requestNumber);
          const acceptUrl = `${_publicOrigin()}/print-quote/${r.quoteToken}`;
          const html = `<div style="font-family:Segoe UI,Tahoma,Arial,sans-serif;color:#0f172a;background:#f4f6fb;padding:24px" dir="rtl">
            <div style="max-width:640px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 20px rgba(15,23,42,0.08)">
              <div style="background:linear-gradient(135deg,#0ea5e9,#2563eb);color:#fff;padding:20px 24px">
                <div style="font-size:12px;letter-spacing:1px;opacity:0.85">FABLAB الأحساء · خدمة الطباعة</div>
                <div style="font-size:20px;font-weight:800;margin-top:4px">عرض السعر جاهز — ${esc(reqNo)}</div>
              </div>
              <div style="padding:22px 24px;font-size:14px;line-height:1.7">
                <p>مرحباً <b>${esc(r.customerName)}</b>،</p>
                <p>تمت مراجعة الملف المرسل، وفيما يلي عرض السعر التقديري لطلب الطباعة الخاص بك:</p>
                <table style="width:100%;font-size:13px;border-collapse:collapse;margin:12px 0;background:#f8fafc;border-radius:8px">
                  <tr><td style="padding:8px 12px;color:#64748b;width:170px">الوزن التقديري:</td><td style="padding:8px 12px;font-weight:700">${w} جم</td></tr>
                  <tr><td style="padding:8px 12px;color:#64748b">الخامة:</td><td style="padding:8px 12px">${esc(r.material)} — ${SAR(q.materialRate)}/جم</td></tr>
                  <tr><td style="padding:8px 12px;color:#64748b">رسوم الإعداد:</td><td style="padding:8px 12px">${SAR(q.setupFee)}</td></tr>
                  ${q.multiColorFee > 0 ? `<tr><td style="padding:8px 12px;color:#64748b">رسوم الألوان المتعددة:</td><td style="padding:8px 12px">${SAR(q.multiColorFee)}</td></tr>` : ''}
                  <tr><td style="padding:8px 12px;color:#64748b">المجموع الفرعي:</td><td style="padding:8px 12px">${SAR(q.subtotal)}</td></tr>
                  ${Number(q.taxAmount) > 0 ? `<tr><td style="padding:8px 12px;color:#64748b">ضريبة القيمة المضافة (${Math.round((q.taxRate || 0) * 100)}%):</td><td style="padding:8px 12px">${SAR(q.taxAmount)}</td></tr>` : ''}
                  ${r.couponCode ? `<tr><td style="padding:8px 12px;color:#15803d">خصم ${r.discountPercent}% (كود <span dir="ltr">${esc(r.couponCode)}</span>):</td><td style="padding:8px 12px;color:#15803d;font-weight:700">− ${SAR(q.discountAmount)}</td></tr>` : ''}
                  <tr style="background:#0ea5e9;color:#fff"><td style="padding:12px;font-weight:800">الإجمالي:</td><td style="padding:12px;font-weight:800;font-size:16px">${Number(q.estimatedCost) === 0 ? 'مجاني' : SAR(q.estimatedCost)}</td></tr>
                </table>
                ${hours || ready ? `<table style="width:100%;font-size:13px;border-collapse:collapse;margin:0 0 12px;background:#f0f9ff;border-radius:8px">
                  ${hours ? `<tr><td style="padding:8px 12px;color:#64748b;width:170px">مدة الطباعة التقديرية:</td><td style="padding:8px 12px;font-weight:700">${esc(HOURS_AR(hours))}</td></tr>` : ''}
                  ${ready ? `<tr><td style="padding:8px 12px;color:#64748b">موعد الجاهزية المتوقع:</td><td style="padding:8px 12px;font-weight:700">${esc(DAY_AR(ready))} — بعد موافقتك على العرض</td></tr>` : ''}
                </table>` : ''}
                <div style="text-align:center;margin:22px 0">
                  <a href="${acceptUrl}" style="display:inline-block;background:#16a34a;color:#fff;padding:14px 32px;border-radius:10px;text-decoration:none;font-weight:800;margin-inline-end:8px">✓ موافقة على السعر</a>
                  <a href="${acceptUrl}" style="display:inline-block;background:#ef4444;color:#fff;padding:14px 32px;border-radius:10px;text-decoration:none;font-weight:800">✕ رفض السعر</a>
                </div>
                <p style="font-size:11px;color:#6b7280;text-align:center">افتح الرابط أعلاه لتأكيد قرارك.</p>
              </div>
            </div>
          </div>`;
          const subject = `عرض سعر الطباعة ${reqNo} — ${Number(q.estimatedCost) === 0 ? 'مجاني' : SAR(q.estimatedCost)}`;
          const sent = await _sendMail(r.customerEmail, subject, html, `Quote for ${reqNo}: ${SAR(q.estimatedCost)}. Decide at ${acceptUrl}`);
          SL.logEmail('print3d', r.requestId, { to: r.customerEmail, subject, ok: sent.ok, reason: sent.reason, actor });
          if (sent.ok) await r.update({ customerEmailSentAt: new Date() });
        } catch (e) { console.error('print3d quote email:', e); }
      });
    }
    SL.log('print3d', r.requestId, {
      action: 'quoted', actor,
      title: `${sendEmail !== false ? 'أُرسل عرض السعر للمستفيد' : 'حُدّد عرض السعر (دون إرسال)'}: ${Number(q.estimatedCost) === 0 ? 'مجاني' : SAR(q.estimatedCost)}`,
      data: {
        weight: w, material: r.material, materialRate: q.materialRate, setupFee: q.setupFee, multiColorFee: q.multiColorFee,
        subtotal: q.subtotal, coupon: r.couponCode || null, discountPercent: r.discountPercent || null, discountAmount: q.discountAmount,
        total: q.estimatedCost, printHours: hours, readyBy: ready, emailed: sendEmail !== false
      }
    });
    return r;
  }
};
exports.applyQuote = applyQuote;
exports.loadRates = () => _loadRates();
exports.QuoteError = QuoteError;

exports.quote = async (req, res) => {
  try {
    const r = await Print3DRequest.findByPk(req.params.id);
    if (!r) return res.status(404).json({ message: 'Not found' });
    await applyQuote(r, req.body, SL.actorOf(req));
    res.json(r);
  } catch (err) {
    if (err instanceof QuoteError) return res.status(400).json({ message: err.message, messageAr: err.messageAr });
    console.error('print3d quote:', err);
    res.status(500).json({ message: 'Server error', detail: err.message });
  }
};

const STATUS_EMAIL = {
  submitted: ['مستلم — قيد المراجعة', 'طلبك مستلم وقيد المراجعة من فريق الطباعة.'],
  quoted:    ['عرض السعر جاهز', 'عرض السعر جاهز — افتح الرابط أدناه للموافقة عليه أو رفضه.'],
  accepted:  ['تمت الموافقة', 'تم اعتماد طلبك وسيبدأ العمل عليه قريباً.'],
  rejected:  ['مرفوض', 'نعتذر، لم يتم اعتماد الطلب.'],
  printing:  ['قيد الطباعة', 'طلبك قيد الطباعة الآن.'],
  ready:     ['جاهز للاستلام', 'طلبك جاهز للاستلام من فاب لاب الأحساء.'],
  completed: ['مكتمل', 'تم إكمال طلبك — شكراً لاستخدامك خدمة الطباعة.'],
  cancelled: ['ملغى', 'تم إلغاء طلب الطباعة.']
};

// Status update to the customer. The admin's note goes in only when
// the admin ticks "include the note" — otherwise it stays internal.
const _statusEmailHtml = (r, note) => {
  const reqNo = fmtRequestNumber(r.requestNumber);
  const [label, line] = STATUS_EMAIL[r.status] || [r.status, ''];
  const link = r.quoteToken ? `${_publicOrigin()}/print-quote/${r.quoteToken}` : null;
  return `<div style="font-family:Segoe UI,Tahoma,Arial,sans-serif;color:#0f172a;background:#f4f6fb;padding:24px" dir="rtl">
    <div style="max-width:640px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 20px rgba(15,23,42,0.08)">
      <div style="background:linear-gradient(135deg,#0ea5e9,#2563eb);color:#fff;padding:20px 24px">
        <div style="font-size:12px;letter-spacing:1px;opacity:0.85">FABLAB الأحساء · خدمة الطباعة</div>
        <div style="font-size:20px;font-weight:800;margin-top:4px">تحديث على طلب الطباعة — ${esc(reqNo)}</div>
      </div>
      <div style="padding:22px 24px;font-size:14px;line-height:1.8">
        <p>مرحباً <b>${esc(r.customerName)}</b>،</p>
        <p>حالة طلبك الآن: <span style="display:inline-block;background:#e0f2fe;color:#0369a1;border:1px solid #7dd3fc;border-radius:999px;padding:2px 12px;font-weight:800">${esc(label)}</span></p>
        ${line ? `<p>${esc(line)}</p>` : ''}
        ${note ? `<div style="background:#f8fafc;border-right:4px solid #2563eb;border-radius:8px;padding:12px 16px;margin:16px 0">
          <div style="font-weight:800;color:#1d4ed8;margin-bottom:4px">رسالة من فريق فاب لاب:</div>
          <div style="white-space:pre-wrap">${esc(note)}</div>
        </div>` : ''}
        ${link ? `<div style="text-align:center;margin:22px 0"><a href="${link}" style="display:inline-block;background:#2563eb;color:#fff;padding:12px 28px;border-radius:10px;text-decoration:none;font-weight:800">عرض الطلب</a></div>` : ''}
        <p style="font-size:11px;color:#6b7280;text-align:center">فاب لاب الأحساء · مؤسسة عبدالمنعم الراشد الإنسانية</p>
      </div>
    </div>
  </div>`;
};

// A status change (staff page or the assigned employee), optionally
// e-mailing the customer — logged in «سجل العملية» with the e-mail.
const setStatus = async (r, { status, adminNotes, notifyCustomer, includeNote }, actor) => {
  {
    const from = r.status;
    const prevNote = String(r.adminNotes || '').trim();
    const patch = { status };
    if (adminNotes !== undefined) patch.adminNotes = adminNotes;
    if (status === 'completed') patch.completedAt = new Date();
    if (status === 'cancelled') patch.cancelledAt = new Date();
    await r.update(patch);
    const noteNow = String(r.adminNotes || '').trim();
    const noteChanged = adminNotes !== undefined && noteNow !== prevNote;
    if (from !== status || noteChanged) {
      SL.log('print3d', r.requestId, {
        action: 'status', actor, title: from !== status ? `الحالة: ${SL.statusAr('print3d', status)}` : 'ملاحظة على الطلب',
        note: noteChanged || (notifyCustomer && includeNote) ? (noteNow || null) : null,
        data: { from, to: status, noteToCustomer: !!(notifyCustomer && includeNote) }
      });
    }

    // Optional email to the customer, with the note only when asked.
    let emailSent = false;
    let emailError = null;
    if (notifyCustomer) {
      const note = includeNote ? String(r.adminNotes || '').trim() : '';
      const [label] = STATUS_EMAIL[r.status] || [r.status];
      const reqNo = fmtRequestNumber(r.requestNumber);
      const subject = `تحديث طلب الطباعة ${reqNo} — ${label}`;
      const sent = await _sendMail(
        r.customerEmail,
        subject,
        _statusEmailHtml(r, note),
        `Print request ${reqNo}: ${r.status}${note ? `\n\n${note}` : ''}`
      );
      SL.logEmail('print3d', r.requestId, { to: r.customerEmail, subject, ok: sent.ok, reason: sent.reason, actor });
      emailSent = sent.ok;
      emailError = sent.ok ? null : sent.reason;
      if (sent.ok) await r.update({ customerEmailSentAt: new Date() });
    }
    return { emailSent, emailError };
  }
};
exports.setStatus = setStatus;
exports.P3D_STATUSES = ['submitted', 'quoted', 'accepted', 'rejected', 'printing', 'ready', 'completed', 'cancelled'];

exports.updateStatus = async (req, res) => {
  try {
    const { status } = req.body || {};
    if (!exports.P3D_STATUSES.includes(status)) return res.status(400).json({ message: 'Invalid status' });
    const r = await Print3DRequest.findByPk(req.params.id);
    if (!r) return res.status(404).json({ message: 'Not found' });
    const { emailSent, emailError } = await setStatus(r, req.body || {}, SL.actorOf(req));
    // Same shape as GET /:id (no file bytes) + the email outcome.
    const out = _stripFileData(r);
    delete out.fileData;
    res.json({ ...out, emailSent, emailError });
  } catch (err) {
    console.error('print3d updateStatus:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.markPaid = async (req, res) => {
  try {
    const r = await Print3DRequest.findByPk(req.params.id);
    if (!r) return res.status(404).json({ message: 'Not found' });
    await exports.markPaidFor(r, SL.actorOf(req));
    res.json(r);
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

exports.remove = async (req, res) => {
  try {
    const r = await Print3DRequest.findByPk(req.params.id);
    if (!r) return res.status(404).json({ message: 'Not found' });
    await r.destroy();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /api/print3d/access (employee board) — does this employee run the
// 3D printing service?
exports.staffAccess = async (req, res) => {
  try {
    res.json({ allowed: await isPrint3dStaff(req.employee) });
  } catch (err) {
    console.error('print3d staffAccess:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// GET /api/print3d/staff — the staff list + active employees to pick from.
exports.getStaff = async (req, res) => {
  try {
    const [emails, employees] = await Promise.all([
      print3dStaffEmails(),
      Employee.findAll({ where: { isActive: true }, attributes: ['employeeId', 'name', 'email', 'section'], order: [['name', 'ASC']] })
    ]);
    res.json({ emails, employees });
  } catch (err) {
    console.error('print3d getStaff:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// PUT /api/print3d/staff — body { emails: [...] }
exports.updateStaff = async (req, res) => {
  try {
    const list = Array.isArray(req.body?.emails) ? req.body.emails : null;
    if (!list) return res.status(400).json({ message: 'emails must be a list', messageAr: 'قائمة البريد غير صحيحة' });
    const emails = [...new Set(list.map(e => String(e).trim().toLowerCase()).filter(e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)))].slice(0, 20);
    await Settings.upsert({ key: PRINT3D_STAFF_KEY, value: emails });
    res.json({ emails });
  } catch (err) {
    console.error('print3d updateStaff:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

// The assigned employee finished the print (service assignment «الانتهاء»):
// accepted / printing → ready, optionally emailing the customer.
exports.markReady = async (r, notify, actor) => {
  if (!r || !['accepted', 'printing'].includes(r.status)) return false;
  const from = r.status;
  await r.update({ status: 'ready' });
  SL.log('print3d', r.requestId, { action: 'status', actor, title: `الحالة: ${SL.statusAr('print3d', 'ready')}`, data: { from, to: 'ready' } });
  if (notify && r.customerEmail) {
    try {
      const [label] = STATUS_EMAIL.ready || ['جاهز'];
      const reqNo = fmtRequestNumber(r.requestNumber);
      const subject = `تحديث طلب الطباعة ${reqNo} — ${label}`;
      const sent = await _sendMail(r.customerEmail, subject, _statusEmailHtml(r, ''), `Print request ${reqNo}: ready`);
      SL.logEmail('print3d', r.requestId, { to: r.customerEmail, subject, ok: !!sent?.ok, reason: sent?.reason, actor });
      if (sent?.ok) await r.update({ customerEmailSentAt: new Date() });
    } catch (e) { console.error('print3d markReady email:', e.message); }
  }
  return true;
};
// Payment received (staff page or the assigned employee).
exports.markPaidFor = async (r, actor) => {
  const first = !r.paidAt;
  await r.update({ paidAt: r.paidAt || new Date() });
  if (first) SL.log('print3d', r.requestId, { action: 'paid', actor, title: `سُجّل الدفع${r.estimatedCost != null ? `: ${Number(r.estimatedCost) === 0 ? 'مجاني' : SAR(r.estimatedCost)}` : ''}` });
  return first;
};
exports.fmtRequestNumber = fmtRequestNumber;
