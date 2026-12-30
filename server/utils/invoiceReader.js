// Reads a purchase invoice (PDF or photo) with Gemini and turns it into the
// fields of «إضافة فاتورة» in المالية والفواتير (products under execution and
// supported projects): vendor, VAT number, invoice number, date (Hijri →
// Gregorian), total with VAT, VAT, line items, a category and a short
// description — plus warnings when the numbers don't add up. Nothing is
// saved here: the officer confirms every field in the form first.
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { generateWithFallback } = require('./geminiModels');
const { hijriToGregorianIso, riyadhTodayIso } = require('./idDocumentReader');

// Gemini takes these inline (the request is capped at ~20 MB, base64 adds a third).
const MIME = {
  'application/pdf': 'application/pdf', 'image/jpeg': 'image/jpeg', 'image/jpg': 'image/jpeg', 'image/png': 'image/png',
  'image/webp': 'image/webp', 'image/heic': 'image/heic', 'image/heif': 'image/heif'
};
const BY_EXT = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif' };
const MAX_BYTES = 14 * 1048576;
// The reading runs as a background job (the browser polls), so it may take
// longer than nginx's 60 s proxy timeout.
const DEADLINE_MS = 150000;
// Reading an invoice is extraction, not reasoning: the light models answer
// in seconds and stay available when the main flash model is overloaded
// (503 / timeouts); the larger ones are the fallback.
const MODELS = ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-flash-latest', 'gemini-3.8-flash', 'gemini-pro-latest'];
const VAT_RATE = 0.15;

const CATS = ['electronics', 'filament', 'materials', 'tools', 'services', 'shipping', 'other'];

const PROMPT = `You read purchase invoices for FabLab Al-Ahsa, a digital fabrication lab in Saudi Arabia. The file above should be an invoice or receipt (فاتورة ضريبية / فاتورة ضريبية مبسطة / إيصال) for something the lab bought: electronic parts, 3D-printing filament, materials (wood, acrylic, metal…), tools, an outside service, shipping. It may be a PDF (one or more pages), a scan, a photo taken at any angle or light, a thermal receipt, or a screenshot of an online order.

Return ONLY a JSON object with exactly these keys:
{
  "isInvoice": boolean,
  "documentType": "tax_invoice" | "simplified_tax_invoice" | "receipt" | "quotation" | "order_confirmation" | "other",
  "vendor": string | null,
  "vendorTaxNumber": string | null,
  "invoiceNumber": string | null,
  "invoiceDate": { "calendar": "gregorian" | "hijri", "year": number, "month": number, "day": number } | null,
  "currency": string | null,
  "subtotal": number | null,
  "vatAmount": number | null,
  "total": number | null,
  "items": [ { "name": string, "qty": number | null, "unitPrice": number | null, "total": number | null } ],
  "category": "electronics" | "filament" | "materials" | "tools" | "services" | "shipping" | "other",
  "description": string,
  "unclear": string[]
}

Rules:
- vendor: the SELLER's name (the shop / company that issued the invoice), as printed. If both Arabic and English names are printed, give the Arabic one. Never the buyer (the lab / the foundation).
- vendorTaxNumber: the seller's VAT registration number (الرقم الضريبي — 15 digits, usually starting and ending with 3). Digits only. null if not printed.
- invoiceNumber: exactly as printed (رقم الفاتورة / Invoice No.), keep letters and dashes. Not the order number unless no invoice number exists.
- invoiceDate: the issue date. If only a Hijri date is printed, give it with calendar "hijri". If both, give the Gregorian one.
- total: the final amount PAID including VAT (الإجمالي شامل الضريبة / المبلغ المستحق / Total). subtotal: before VAT. vatAmount: the VAT (ضريبة القيمة المضافة). Numbers only, no currency, use a dot for decimals.
- currency: ISO code (SAR for ريال / ر.س / SR).
- items: every line bought, in order; name as printed (shorten very long names), qty, unit price and line total as printed (before or after VAT, as the invoice shows them). [] if no lines are readable.
- category: the best fit for MOST of the amount — electronics (electronic parts, sensors, boards, cables), filament (3D-printing filament / resin), materials (wood, acrylic, metal, vinyl, paint, glue…), tools (tools and equipment), services (cutting, manufacturing, printing, installation done by others), shipping (delivery only), other.
- description: one short Arabic line (max 120 characters) saying what was bought, e.g. «حساسات ولوحات أردوينو وأسلاك توصيل».
- unclear: names of the keys you read with low confidence (e.g. ["invoiceNumber", "total"]).
- Convert Arabic-Indic digits (٠١٢٣٤٥٦٧٨٩) to Western digits. Read only what you can actually see — never guess a value; use null.
- If the file is not an invoice or receipt at all, set isInvoice false and the other values null / [].`;

const str = (v, n) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim().slice(0, n));
const money = (v) => {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/٫/g, '.').replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
};
const pad = (n) => String(n).padStart(2, '0');
const validIso = (y, m, d) => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
};
const fmtSar = (n) => `${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })} ر.س`;

const mimeOf = (mime, name) => {
  const m = MIME[String(mime || '').toLowerCase()];
  if (m) return m;
  const ext = String(name || '').toLowerCase().split('.').pop();
  return BY_EXT[ext] || null;
};

const parseJson = (text) => {
  const clean = String(text || '').replace(/```json|```/gi, '').trim();
  const a = clean.indexOf('{'); const b = clean.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(clean.slice(a, b + 1)); } catch { return null; }
};

// The model's answer → the form's fields + warnings.
const normalize = (out, today = riyadhTodayIso()) => {
  const warnings = [];
  const fields = {};
  const unclear = new Set((Array.isArray(out.unclear) ? out.unclear : []).map(String));

  fields.vendor = str(out.vendor, 200) || null;
  const tax = String(out.vendorTaxNumber || '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\D/g, '');
  fields.vendorTaxNumber = tax.length === 15 ? tax : null;
  if (tax && tax.length !== 15) { warnings.push('الرقم الضريبي المقروء ليس 15 رقمًا — راجعه'); unclear.add('vendorTaxNumber'); }
  fields.invoiceNumber = str(out.invoiceNumber, 100) || null;

  // Date: Hijri → Gregorian; never in the future.
  let date = null; let hijri = null;
  const d = out.invoiceDate;
  if (d && Number.isInteger(Number(d.year)) && Number.isInteger(Number(d.month)) && Number.isInteger(Number(d.day))) {
    const y = Number(d.year), m = Number(d.month), dd = Number(d.day);
    if (d.calendar === 'hijri' || y < 1600) { date = hijriToGregorianIso(y, m, dd); hijri = `${y}/${pad(m)}/${pad(dd)} هـ`; } else date = validIso(y, m, dd);
  }
  if (date && date > today) { warnings.push(`تاريخ الفاتورة المقروء (${date}) في المستقبل — أدخل التاريخ الصحيح`); date = null; unclear.add('invoiceDate'); }
  if (date && date < '2015-01-01') { warnings.push(`تاريخ الفاتورة المقروء (${date}) قديم جدًا — تأكد منه`); unclear.add('invoiceDate'); }
  if (hijri && date) warnings.push(`التاريخ في الفاتورة هجري (${hijri}) وحُوّل إلى الميلادي`);
  fields.invoiceDate = date;

  // Money: total with VAT, VAT, subtotal — fill one from the other two.
  let total = money(out.total), vat = money(out.vatAmount);
  const subtotal = money(out.subtotal);
  if (total == null && subtotal != null && vat != null) { total = Math.round((subtotal + vat) * 100) / 100; warnings.push('لم يظهر الإجمالي صريحًا — حُسب من المبلغ قبل الضريبة + الضريبة'); unclear.add('amount'); }
  if (vat == null && subtotal != null && total != null && total >= subtotal) vat = Math.round((total - subtotal) * 100) / 100;
  if (total != null && subtotal != null && vat != null && Math.abs(subtotal + vat - total) > 0.05) {
    warnings.push(`المبالغ لا تتطابق: قبل الضريبة ${fmtSar(subtotal)} + الضريبة ${fmtSar(vat)} ≠ الإجمالي ${fmtSar(total)}`);
    unclear.add('amount'); unclear.add('vatAmount');
  }
  const base = subtotal != null ? subtotal : (total != null && vat != null ? total - vat : null);
  if (vat > 0 && base > 0 && Math.abs(vat / base - VAT_RATE) > 0.01) {
    warnings.push(`الضريبة المقروءة ${fmtSar(vat)} ليست 15% من المبلغ قبل الضريبة (${fmtSar(base)}) — تأكد منها`);
    unclear.add('vatAmount');
  }
  if (vat != null && total != null && vat > total) { vat = null; unclear.add('vatAmount'); }
  fields.amount = total;
  fields.vatAmount = vat;

  const currency = str(out.currency, 10).toUpperCase();
  if (currency && !['SAR', 'SR', 'ريال'].includes(currency)) warnings.push(`عملة الفاتورة ${currency} وليست الريال السعودي — أدخل المبلغ بالريال`);

  fields.category = CATS.includes(out.category) ? out.category : 'other';
  fields.description = str(out.description, 300) || null;

  const items = (Array.isArray(out.items) ? out.items : []).slice(0, 60).map(it => ({
    name: str(it?.name, 200), qty: money(it?.qty), unitPrice: money(it?.unitPrice), total: money(it?.total)
  })).filter(it => it.name);
  const linesSum = items.reduce((a, it) => a + (it.total != null ? it.total : (it.qty || 0) * (it.unitPrice || 0)), 0);
  if (items.length && total != null && linesSum > 0) {
    const close = (x) => x != null && Math.abs(linesSum - x) <= Math.max(1, x * 0.01);
    if (!close(total) && !close(subtotal) && !close(base)) warnings.push(`مجموع البنود المقروءة (${fmtSar(linesSum)}) لا يساوي إجمالي الفاتورة — قد يكون بند لم يُقرأ`);
  }

  const type = str(out.documentType, 30);
  if (type === 'quotation') warnings.push('يبدو الملف «عرض سعر» وليس فاتورة — أرفق الفاتورة بعد الشراء');
  if (type === 'order_confirmation') warnings.push('يبدو الملف «تأكيد طلب» — تأكد أنه يثبت الدفع');
  if (!tax && ['tax_invoice', 'simplified_tax_invoice'].includes(type)) warnings.push('لم يُقرأ الرقم الضريبي للمورد');
  if (!fields.vendor) warnings.push('لم يُقرأ اسم المورد — اكتبه');
  if (fields.amount == null) warnings.push('لم يُقرأ مبلغ الفاتورة — اكتبه');
  if (!fields.invoiceDate && !warnings.some(w => w.includes('تاريخ'))) warnings.push('لم يُقرأ تاريخ الفاتورة — أدخله');

  const keys = ['vendor', 'vendorTaxNumber', 'invoiceNumber', 'invoiceDate', 'amount', 'vatAmount', 'category', 'description'];
  return {
    fields,
    filled: keys.filter(k => fields[k] != null && fields[k] !== ''),
    unclear: [...unclear].filter(k => keys.includes(k) && fields[k] != null),
    items, subtotal, currency: currency || null, documentType: type || null, hijriDate: hijri, warnings
  };
};

/**
 * @returns {{ ok: true, model, ...normalize() } | { ok: false, reason, messageAr }}
 */
const readInvoice = async ({ buffer, mime, name, deadlineMs = DEADLINE_MS }) => {
  if (!String(process.env.GEMINI_API_KEY || '').trim()) return { ok: false, reason: 'disabled', messageAr: 'القراءة الآلية للفواتير غير مفعّلة على الخادم — أدخل البيانات يدويًا' };
  const type = mimeOf(mime, name);
  if (!type) return { ok: false, reason: 'type', messageAr: 'يُقرأ آليًا ملف PDF أو صورة (JPG / PNG / WEBP / HEIC) فقط — أدخل البيانات يدويًا' };
  if (!buffer?.length) return { ok: false, reason: 'empty', messageAr: 'الملف فارغ' };
  if (buffer.length > MAX_BYTES) return { ok: false, reason: 'size', messageAr: 'الملف أكبر من 14 MB للقراءة الآلية — صوّر الفاتورة بحجم أصغر أو أدخل البيانات يدويًا' };
  const client = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  let result, model;
  try {
    ({ result, model } = await generateWithFallback(client, {
      parts: [{ inlineData: { mimeType: type, data: buffer.toString('base64') } }, { text: PROMPT }],
      generationConfig: { temperature: 0, maxOutputTokens: 8192, responseMimeType: 'application/json' },
      deadlineMs,
      callTimeoutMs: Math.min(40000, deadlineMs),
      label: 'readInvoice',
      models: MODELS
    }));
  } catch (err) {
    const m = String(err?.message || err);
    console.error('readInvoice:', m.slice(0, 300));
    if (/api key|permission|401|403/i.test(m)) return { ok: false, reason: 'key', messageAr: 'مفتاح الذكاء الاصطناعي غير صالح على الخادم — أدخل البيانات يدويًا' };
    return { ok: false, reason: 'busy', messageAr: 'تعذّرت قراءة الفاتورة الآن (الخدمة مشغولة أو انتهت المهلة) — أعد المحاولة أو أدخل البيانات يدويًا' };
  }
  let out = null;
  try { out = parseJson(result?.response?.text?.()); } catch { out = null; }
  if (!out) return { ok: false, reason: 'unreadable', messageAr: 'لم تُقرأ الفاتورة — صوّرها بوضوح أو أدخل البيانات يدويًا' };
  if (out.isInvoice === false) return { ok: false, reason: 'not_invoice', messageAr: 'الملف لا يبدو فاتورة أو إيصال شراء — تأكد من الملف المرفوع' };
  return { ok: true, model, ...normalize(out) };
};

module.exports = { readInvoice, normalize, mimeOf, MAX_BYTES };
