// Printable document of a product request version (طلب إنشاء منتج): the
// product, its goal and basis, design (images, links), materials and cost,
// the execution plan and the electronic approvals. Used for the reviewers'
// view, printing and the "download everything" ZIP. computeProduct()
// mirrors the client (client/src/components/Products/productModel.js).
const fs = require('fs');
const path = require('path');

const esc = (v) => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const has = (v) => (Array.isArray(v) ? v.length > 0 : String(v == null ? '' : v).trim() !== '');
const num = (v) => (v === '' || v == null || !isFinite(+v) ? null : +v);
const NF2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const NF = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const money = (n) => NF2.format(Math.round(((n || 0) + Number.EPSILON) * 100) / 100);
const multiline = (v) => esc(v).replace(/\n/g, '<br>');
const dash = (v) => (has(v) ? multiline(v) : '<span class="nil">—</span>');
const fmtDay = (d) => {
  if (!d) return '';
  const x = new Date(String(d).length <= 10 ? `${d}T12:00:00` : d);
  if (Number.isNaN(x.getTime())) return String(d);
  return new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' }).format(x);
};
const spanDays = (a, b) => {
  const x = new Date(`${a}T12:00:00`); const y = new Date(`${b || a}T12:00:00`);
  if (!a || Number.isNaN(x.getTime()) || Number.isNaN(y.getTime()) || y < x) return null;
  return Math.round((y - x) / 86400000) + 1;
};
const safeUrl = (u) => (/^https?:\/\//i.test(String(u || '').trim()) ? String(u).trim() : null);

const fmtProductNo = (n) => (n == null ? 'PD-—' : `PD-${String(n).padStart(3, '0')}`);

// Costs of a product request.
const computeProduct = (d) => {
  const s = d || {};
  const lines = (Array.isArray(s.materials) ? s.materials : []).map(m => {
    const qty = num(m?.qty) || 0; const unit = num(m?.unitCost) || 0;
    return { ...m, total: qty * unit };
  });
  const materials = lines.reduce((a, m) => a + m.total, 0);
  const stock = lines.filter(m => m.fromStock).reduce((a, m) => a + m.total, 0);
  const other = (Array.isArray(s.otherCosts) ? s.otherCosts : []).reduce((a, c) => a + (num(c?.amount) || 0), 0);
  const qty = num(s.header?.quantity) || 0;
  const total = materials + other;
  return {
    lines, materials, stock, purchase: materials - stock, other, total,
    toBuy: materials - stock + other,
    perUnit: qty > 0 ? total / qty : null,
    days: spanDays(s.plan?.start, s.plan?.end)
  };
};

const STATUS_AR = {
  draft: 'مسودة', pm_review: 'لدى مسؤول إدارة المشاريع', manager_review: 'لدى المدير للاعتماد', returned: 'معاد للتعديل', approved: 'معتمد'
};

const _logoCache = {};
const logo = (name) => {
  if (_logoCache[name] === undefined) {
    try { _logoCache[name] = `data:image/png;base64,${fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'public', name)).toString('base64')}`; }
    catch { _logoCache[name] = null; }
  }
  return _logoCache[name];
};

/**
 * @param {object} o
 *   doc      — ProductRequest row
 *   version  — ProductRequestVersion shown (null for the draft)
 *   data     — the data to render
 *   author   — { name, section }
 *   images   — { [fileId]: dataUrl }
 *   files    — { [fileId]: { name, size } }
 */
const renderProductDocument = ({ doc, version, data, author, images = {}, files = {} }) => {
  const d = data || {};
  const h = d.header || {}; const idea = d.idea || {}; const design = d.design || {}; const plan = d.plan || {};
  const v = version || {};
  const C = computeProduct(d);
  const row = (label, value) => `<tr><th>${label}</th><td>${value}</td></tr>`;
  const table = (heads, rows, foot = '') => `<table class="grid"><thead><tr>${heads.map(x => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.join('') || `<tr><td colspan="${heads.length}" class="nil">—</td></tr>`}</tbody>${foot}</table>`;
  const section = (n, title, body) => `<section class="sec"><h2><span class="n">${n}</span>${title}</h2>${body}</section>`;

  const sec1 = `
    <table class="kv">
      ${row('اسم المنتج', `<b>${dash(h.name)}</b>`)}
      ${row('نوع المنتج', dash(h.kind))}
      ${row('القسم', dash(h.section))}
      ${row('مقدم الطلب', dash(h.requester || author?.name))}
      ${row('الكمية المطلوب تصنيعها', has(h.quantity) ? `${esc(NF.format(num(h.quantity) || 0))} قطعة` : dash(''))}
      ${row('الفئة المستفيدة', dash(h.audience))}
    </table>
    <h3>وصف المنتج وشرح توضيحي</h3><div class="box">${dash(idea.description)}</div>`;

  const sec2 = `
    <h3>الهدف من المنتج</h3><div class="box">${dash(idea.goal)}</div>
    <h3>الغرض والاستخدام</h3><div class="box">${dash(idea.purpose)}</div>
    <h3>أساس التصنيع (لماذا هذا المنتج؟)</h3><div class="box">${dash(idea.basis)}</div>
    <h3>المخرجات ومؤشرات النجاح</h3><div class="box">${dash(idea.outcomes)}</div>`;

  const imgs = (Array.isArray(d.images) ? d.images : []).filter(im => im && images[im.fileId]);
  const links = (Array.isArray(d.links) ? d.links : []).filter(l => has(l?.url));
  const sec3 = `
    <table class="kv">
      ${row('التقنيات والأجهزة', has(design.techniques) ? esc(design.techniques.join('، ')) : dash(''))}
      ${row('المواصفات والأبعاد', dash(design.specs))}
    </table>
    ${imgs.length ? `<div class="gallery">${imgs.map(im => `<figure><img src="${images[im.fileId]}" alt=""><figcaption>${esc(im.caption || im.name || '')}</figcaption></figure>`).join('')}</div>` : ''}
    ${links.length ? `<h3>روابط مرجعية</h3><ul class="links">${links.map(l => { const u = safeUrl(l.url); return `<li>${esc(l.label || '')}${l.label ? ' — ' : ''}${u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(u)}</a>` : esc(l.url)}</li>`; }).join('')}</ul>` : ''}`;

  const mats = C.lines.filter(m => has(m.item) || has(m.qty) || has(m.unitCost));
  const others = (Array.isArray(d.otherCosts) ? d.otherCosts : []).filter(c => has(c?.item) || has(c?.amount));
  const sec4 = `
    ${table(['#', 'المادة', 'المواصفات', 'الكمية', 'تكلفة الوحدة', 'الإجمالي', 'المصدر'], mats.map((m, i) => `<tr><td>${i + 1}</td><td>${dash(m.item)}</td><td>${dash(m.specs)}</td><td>${esc(NF.format(num(m.qty) || 0))} ${esc(m.unit || '')}</td><td>${money(num(m.unitCost))}</td><td><b>${money(m.total)}</b></td><td>${m.fromStock ? '<span class="tag ok">متوفر في المعمل</span>' : `<span class="tag wait">شراء</span>${has(m.source) ? ` <small>${esc(m.source)}</small>` : ''}`}</td></tr>`),
      `<tfoot><tr><td colspan="5">إجمالي المواد</td><td colspan="2"><b>${money(C.materials)} ر.س</b></td></tr></tfoot>`)}
    ${others.length ? `<h3>تكاليف أخرى</h3>${table(['البند', 'المبلغ', 'ملاحظات'], others.map(c => `<tr><td>${dash(c.item)}</td><td>${money(num(c.amount))}</td><td>${dash(c.notes)}</td></tr>`))}` : ''}
    <table class="kv sum">
      ${row('إجمالي تكلفة المنتج', `<b>${money(C.total)} ر.س</b>`)}
      ${row('منها متوفر في المعمل', `${money(C.stock)} ر.س`)}
      ${row('المطلوب شراؤه وصرفه', `<b>${money(C.toBuy)} ر.س</b>`)}
      ${C.perUnit != null ? row('تكلفة القطعة الواحدة', `${money(C.perUnit)} ر.س`) : ''}
    </table>`;

  const phases = (Array.isArray(plan.phases) ? plan.phases : []).filter(p => has(p?.task));
  const sec5 = `
    <table class="kv">
      ${row('بداية التنفيذ', has(plan.start) ? esc(fmtDay(plan.start)) : dash(''))}
      ${row('موعد الانتهاء من المنتج', has(plan.end) ? `<b>${esc(fmtDay(plan.end))}</b>` : dash(''))}
      ${row('مدة التنفيذ', C.days ? `${C.days} يومًا` : dash(''))}
    </table>
    ${table(['#', 'المرحلة', 'من', 'إلى', 'المخرج'], phases.map((p, i) => `<tr><td>${i + 1}</td><td>${dash(p.task)}</td><td>${esc(fmtDay(p.start))}</td><td>${esc(fmtDay(p.end))}</td><td>${dash(p.output)}</td></tr>`))}`;

  const att = (Array.isArray(d.attachments) ? d.attachments : []).filter(a => a && a.fileId);
  const sig = (name, at, decision) => (decision === 'approved'
    ? `<td>${esc(name || '—')}</td><td>${esc(fmtDay(at))}</td><td class="ok">✓ معتمد إلكترونيًا</td>`
    : `<td class="nil">—</td><td class="nil">—</td><td class="nil">${decision === 'returned' ? 'أُعيد للتعديل' : 'بانتظار المراجعة'}</td>`);
  const sec6 = `
    ${att.length ? `<h3>المرفقات</h3><ul class="links">${att.map(a => `<li>📎 ${esc(files[a.fileId]?.name || a.name || 'ملف')}</li>`).join('')}</ul>` : ''}
    ${table(['الإجراء', 'الاسم', 'التاريخ', 'الاعتماد'], [
      `<tr><td><b>تقديم الطلب</b> <small>(الموظف)</small></td><td>${esc(author?.name || '—')}</td><td>${version?.submittedAt ? esc(fmtDay(version.submittedAt)) : '<span class="nil">لم يُرسل بعد</span>'}</td><td>${version ? `الإصدار ${version.versionNumber}` : '<span class="nil">مسودة</span>'}</td></tr>`,
      `<tr><td><b>مراجعة الطلب</b> <small>(مسؤول إدارة المشاريع)</small></td>${sig(v.pmName, v.pmAt, v.pmDecision)}</tr>`,
      `<tr><td><b>اعتماد الطلب</b> <small>(المدير)</small></td>${sig(v.managerName, v.managerAt, v.managerDecision)}</tr>`
    ])}
    ${has(d.notes) ? `<div class="notes"><b>ملاحظات مقدم الطلب:</b> ${multiline(d.notes)}</div>` : ''}`;

  const fablab = logo('fablab.png'); const found = logo('found.png');
  const statusText = version
    ? (v.managerDecision === 'approved' ? 'معتمد' : v.managerDecision === 'returned' || v.pmDecision === 'returned' ? 'أُعيد للتعديل' : v.pmDecision === 'approved' ? 'لدى المدير للاعتماد' : 'لدى مسؤول إدارة المشاريع')
    : (STATUS_AR[doc?.status] || 'مسودة');

  return `<!DOCTYPE html>
<html dir="rtl" lang="ar"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>طلب إنشاء منتج — ${esc(h.name || 'بلا اسم')} — ${fmtProductNo(doc?.requestNumber)}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=JetBrains+Mono:wght@500&display=swap">
<style>
  *{box-sizing:border-box}
  body{margin:0;background:#eef1f5;color:#0f172a;font-family:'IBM Plex Sans Arabic','Segoe UI',Tahoma,sans-serif;font-size:13.5px;line-height:1.7}
  .page{max-width:980px;margin:0 auto;background:#fff;box-shadow:0 10px 40px rgba(15,23,42,.08)}
  .band{background:linear-gradient(135deg,#0b1a14,#0f3d2c 60%,#0d9488);color:#fff;padding:22px 28px 24px;position:relative;overflow:hidden}
  .band::before{content:'';position:absolute;inset:0;background-image:linear-gradient(rgba(255,255,255,.06) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.06) 1px,transparent 1px);background-size:24px 24px;pointer-events:none}
  .band .top{display:flex;align-items:center;justify-content:space-between;gap:12px;position:relative}
  .band .logos{display:flex;gap:14px;align-items:center}.band .logos img{height:40px;filter:brightness(0) invert(1)}
  .band .meta{font-family:'JetBrains Mono',monospace;font-size:12px;text-align:left;opacity:.9;line-height:1.6}
  .band .kind{position:relative;margin-top:16px;font-size:13px;opacity:.85}
  .band h1{position:relative;margin:4px 0 6px;font-size:26px;line-height:1.3}
  .stamp{position:relative;display:inline-block;margin-top:10px;padding:3px 12px;border-radius:999px;background:#fff;color:#0f766e;font-weight:700;font-size:12px}
  .body{padding:8px 28px 28px}
  .sec{margin-top:22px}
  h2{display:flex;align-items:center;gap:10px;font-size:18px;margin:0 0 10px;padding-bottom:6px;border-bottom:2px solid #0d9488}
  h2 .n{display:inline-grid;place-items:center;min-width:30px;height:30px;border-radius:8px;background:#0d9488;color:#fff;font-family:'JetBrains Mono',monospace;font-size:14px}
  h3{font-size:14.5px;margin:16px 0 8px;color:#115e59}
  table{width:100%;border-collapse:collapse;margin:0 0 6px}
  table.kv th{width:200px;text-align:start;vertical-align:top;background:#f0fdfa;color:#115e59;font-weight:600;padding:7px 10px;border:1px solid #ccfbf1}
  table.kv td{padding:7px 10px;border:1px solid #eceff3;vertical-align:top}
  table.kv.sum{margin-top:10px}
  table.grid th{background:#1e293b;color:#fff;font-weight:600;font-size:12.5px;padding:7px 8px;text-align:start;border:1px solid #1e293b}
  table.grid td{padding:7px 8px;border:1px solid #e5e9f0;vertical-align:top}
  table.grid tfoot td{background:#f8fafc;font-weight:600}
  td.ok{color:#15803d;font-weight:700}
  small{color:#64748b}
  .nil{color:#94a3b8}
  .box{padding:9px 12px;border:1px solid #eceff3;border-radius:8px}
  .gallery{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px;margin:12px 0}
  .gallery figure{margin:0;border:1px solid #e5e9f0;border-radius:10px;overflow:hidden;break-inside:avoid}
  .gallery img{display:block;width:100%;aspect-ratio:4/3;object-fit:cover;background:#f8fafc}
  .gallery figcaption{padding:5px 10px;font-size:12px;color:#64748b}
  ul.links{margin:0;padding-inline-start:18px}
  ul.links a{color:#0f766e;word-break:break-all}
  .tag{display:inline-block;padding:1px 9px;border-radius:999px;font-size:11.5px;font-weight:700;white-space:nowrap}
  .tag.ok{background:#dcfce7;color:#14532d}.tag.wait{background:#fef3c7;color:#78350f}
  .notes{margin-top:10px;padding:8px 12px;border-radius:8px;background:#f8fafc}
  .foot{margin-top:26px;padding-top:10px;border-top:1px solid #e5e9f0;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;font-size:11.5px;color:#64748b}
  @media print{body{background:#fff}.page{box-shadow:none;max-width:none}.band,table.grid th,h2 .n,table.kv th,.tag{-webkit-print-color-adjust:exact;print-color-adjust:exact}tr,figure{break-inside:avoid}}
  @page{size:A4;margin:12mm}
</style></head>
<body><div class="page">
  <header class="band">
    <div class="top">
      <div class="logos">${fablab ? `<img src="${fablab}" alt="FabLab">` : ''}${found ? `<img src="${found}" alt="">` : ''}</div>
      <div class="meta">${fmtProductNo(doc?.requestNumber)}<br>${version ? `الإصدار ${version.versionNumber}` : 'مسودة'}${version?.submittedAt ? ` · ${esc(fmtDay(version.submittedAt))}` : ''}</div>
    </div>
    <div class="kind">طلب إنشاء منتج${has(h.kind) ? ` · ${esc(h.kind)}` : ''}${has(h.section) ? ` · ${esc(h.section)}` : ''}</div>
    <h1>${esc(h.name || 'منتج بلا اسم')}</h1>
    <span class="stamp">${esc(statusText)}${author?.name ? ` · مقدم الطلب: ${esc(author.name)}` : ''} · التكلفة ${money(C.total)} ر.س${has(plan.end) ? ` · الانتهاء ${esc(fmtDay(plan.end))}` : ''}</span>
  </header>
  <div class="body">
    ${section('1', 'بيانات المنتج', sec1)}
    ${section('2', 'الهدف والغرض وأساس التصنيع', sec2)}
    ${section('3', 'التصميم والصور والروابط', sec3)}
    ${section('4', 'المواد والتكلفة', sec4)}
    ${section('5', 'خطة التنفيذ', sec5)}
    ${section('6', 'المرفقات والاعتماد', sec6)}
    <div class="foot"><span>فاب لاب الأحساء — مؤسسة عبدالمنعم الراشد الإنسانية</span><span>${fmtProductNo(doc?.requestNumber)}</span></div>
  </div>
</div></body></html>`;
};

module.exports = { renderProductDocument, computeProduct, fmtProductNo };
