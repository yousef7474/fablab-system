// Printable documents of a supported project's execution (Arabic, RTL, A4):
//
//   renderFinanceRequest — «نموذج طلب مالي» (PFR-####): the lines and totals,
//     the project's budget so far, and the manager's decision + signature
//     lines (printed, signed, and the signed copy uploaded back).
//   renderProjectReport — «ملف المشروع»: the project, its dates and duration,
//     the plan vs the documented steps (with photos), the budget (planned /
//     approved / spent, by category), the financial requests, the invoices
//     (with their images), the outcome — and the closing signatures.
const fs = require('fs');
const path = require('path');

const CATS = {
  electronics: 'قطع إلكترونية',
  filament: 'فيلمنت وخامات الطباعة',
  materials: 'مواد وخامات خارجية',
  tools: 'أدوات ومعدات',
  services: 'خدمات خارجية (قص، تصنيع، تركيب…)',
  shipping: 'شحن وتوصيل',
  other: 'أخرى'
};
const PURCHASE = {
  direct: 'شراء مباشر من محل',
  online: 'شراء إلكتروني (متجر / موقع)',
  supplier: 'عرض سعر من مورد',
  petty_cash: 'عهدة / سلفة نقدية',
  other: 'أخرى'
};
const FIN_STATUS = {
  draft: { text: 'مسودة', tag: 'wait' },
  submitted: { text: 'بانتظار اعتماد المدير', tag: 'wait' },
  approved: { text: 'معتمد', tag: 'ok' },
  returned: { text: 'مُعاد للتعديل', tag: 'wait' },
  rejected: { text: 'غير معتمد', tag: 'no' }
};
const SUPPORT_AR = { funding: 'دعم مالي', tech: 'دعم فني / تقني', materials: 'مواد وأدوات', mentorship: 'إرشاد وتوجيه', other: 'أخرى' };
const FOLLOW_AR = {
  planning: 'إعداد خطة التنفيذ', plan_review: 'الخطة بانتظار الاعتماد', active: 'قيد التنفيذ',
  completed: 'مُسلَّم — بانتظار اعتماد المدير', success: 'مكتمل — قصة نجاح', closed: 'مغلق'
};
// An approved product's execution (طلب إنشاء منتج).
const PRODUCT_AR = { active: 'قيد التنفيذ', completed: 'اكتمل التنفيذ — بانتظار اعتماد المدير', success: 'مكتمل — اعتمد المدير الإنجاز', closed: 'مغلق' };

const esc = (v) => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const has = (v) => String(v == null ? '' : v).trim() !== '';
const dash = (v) => (has(v) ? esc(v).replace(/\n/g, '<br>') : '<span class="nil">—</span>');
const fmtDay = (d) => {
  if (!d) return '';
  const x = new Date(String(d).length <= 10 ? `${d}T12:00:00` : d);
  if (Number.isNaN(x.getTime())) return String(d);
  return new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Riyadh' }).format(x);
};
const money = (n) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sar = (n) => `${Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })} ريال`;
const pfrNo = (n) => `PFR-${String(n || 0).padStart(4, '0')}`;
const daysAr = (n) => (n <= 0 ? 'أقل من يوم' : n === 1 ? 'يوم واحد' : n === 2 ? 'يومان' : n <= 10 ? `${n} أيام` : `${n} يومًا`);
const dayDiff = (a, b) => Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 864e5));
// A difference: «تجاوز 31.50» (red) when below zero.
const diff = (n) => (n < -0.004 ? `<span class="neg">تجاوز ${money(-n)}</span>` : money(n));
const ymdRiyadh = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh' }).format(new Date(d));

const _logo = {};
const logo = (name) => {
  if (_logo[name] === undefined) {
    try { _logo[name] = `data:image/png;base64,${fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'public', name)).toString('base64')}`; }
    catch { _logo[name] = null; }
  }
  return _logo[name];
};

const STYLES = `
  *{box-sizing:border-box}
  body{margin:0;background:#eef1f5;color:#0f172a;font-family:'IBM Plex Sans Arabic','Segoe UI',Tahoma,sans-serif;font-size:13px;line-height:1.65}
  .page{max-width:980px;margin:0 auto 18px;background:#fff;box-shadow:0 10px 40px rgba(15,23,42,.08)}
  .page + .page{break-before:page}
  .band{background:linear-gradient(135deg,#0f172a,#1e3a5f 60%,#0f766e);color:#fff;padding:18px 26px 20px}
  .band .top{display:flex;align-items:center;justify-content:space-between;gap:12px}
  .band .logos{display:flex;gap:14px;align-items:center}.band .logos img{height:36px;filter:brightness(0) invert(1)}
  .band .meta{font-family:'JetBrains Mono',monospace;font-size:12px;text-align:left;opacity:.92;line-height:1.6}
  .band h1{margin:12px 0 2px;font-size:22px}
  .band .sub{font-size:13px;opacity:.9}
  .stamp{display:inline-block;margin-top:8px;padding:3px 12px;border-radius:999px;background:#fff;color:#0f766e;font-weight:700;font-size:12px}
  .stamp.wait{color:#92400e}.stamp.no{color:#991b1b}
  .body{padding:4px 26px 24px}
  h2{font-size:15.5px;margin:18px 0 8px;padding-bottom:4px;border-bottom:2px solid #0f766e;color:#0f172a;display:flex;justify-content:space-between;align-items:baseline;gap:8px}
  h2 small{font-size:11.5px;font-weight:500;color:#64748b}
  table{width:100%;border-collapse:collapse}
  table.kv th{width:170px;text-align:start;vertical-align:top;background:#f0fdfa;color:#115e59;font-weight:600;padding:6px 10px;border:1px solid #ccfbf1}
  table.kv td{padding:6px 10px;border:1px solid #eceff3;vertical-align:top}
  .two{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}
  table.grid th{background:#0f172a;color:#fff;font-weight:600;font-size:12px;padding:6px 8px;text-align:start;border:1px solid #0f172a}
  table.grid td{padding:6px 8px;border:1px solid #e5e9f0;vertical-align:top}
  table.grid tfoot td{background:#f8fafc;font-weight:700}
  table.grid tfoot tr.grand td{background:#0f766e;color:#fff;font-size:14px}
  td.c{text-align:center} td.n{text-align:left;font-family:'JetBrains Mono',monospace;font-size:12px;white-space:nowrap}
  .mono{font-family:'JetBrains Mono',monospace;font-size:12px}
  small{color:#64748b}
  .nil{color:#94a3b8}
  .tag{display:inline-block;padding:1px 9px;border-radius:999px;font-size:11.5px;font-weight:700;white-space:nowrap}
  .tag.ok{background:#dcfce7;color:#14532d}.tag.wait{background:#fef3c7;color:#78350f}.tag.no{background:#fee2e2;color:#7f1d1d}.tag.info{background:#e0f2fe;color:#075985}
  .kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:14px 0 4px}
  .kpis div{border:1px solid #e5e9f0;border-radius:10px;padding:8px 10px;background:#f8fafc}
  .kpis b{display:block;font-size:17px;color:#0f172a;font-variant-numeric:tabular-nums}
  .kpis span{font-size:11.5px;color:#475569}
  .kpis .warn{background:#fff7ed;border-color:#fed7aa}.kpis .warn b{color:#9a3412}
  .kpis .good{background:#f0fdf4;border-color:#bbf7d0}.kpis .good b{color:#166534}
  .bar{height:8px;border-radius:999px;background:#e2e8f0;overflow:hidden;margin-top:4px}
  .bar i{display:block;height:100%;background:#0f766e;border-radius:999px}
  .bar i.over{background:#c2410c}
  .note{margin-top:4px;font-size:12px;color:#475569}
  .neg{color:#b91c1c;font-weight:700;font-family:'IBM Plex Sans Arabic','Segoe UI',Tahoma,sans-serif;font-size:12px}
  tr.grand .neg{color:#fff}
  .box{margin-top:10px;padding:10px 14px;border-radius:8px;background:#f8fafc;border:1px solid #e5e9f0}
  .box.ok{background:#f0fdf4;border-color:#bbf7d0}.box.warn{background:#fff7ed;border-color:#fed7aa}.box.no{background:#fef2f2;border-color:#fecaca}
  .decide{margin-top:12px;border:1.5px solid #0f172a;border-radius:10px;padding:10px 14px}
  .decide h3{margin:0 0 6px;font-size:14px}
  .checks{display:flex;gap:22px;flex-wrap:wrap;font-size:13px}
  .checks span::before{content:'';display:inline-block;width:13px;height:13px;border:1.5px solid #0f172a;border-radius:3px;margin-inline-end:6px;vertical-align:-2px}
  .checks span.on::before{background:#0f766e;border-color:#0f766e;box-shadow:inset 0 0 0 2px #fff}
  .lines div{border-bottom:1px dotted #94a3b8;height:24px}
  .signs{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-top:18px}
  .signs > div{border:1px solid #e5e9f0;border-radius:8px;padding:8px 10px;font-size:12px;color:#334155;min-height:118px}
  .signs b{display:block;margin-bottom:6px;color:#0f172a;font-size:12.5px}
  .signs p{margin:0 0 10px;border-bottom:1px dotted #94a3b8;padding-bottom:2px;min-height:22px}
  .signs p em{font-style:normal;color:#0f172a;font-weight:600}
  .thumbs{display:flex;flex-wrap:wrap;gap:5px;margin-top:5px}
  .thumbs img{width:110px;height:82px;object-fit:cover;border-radius:6px;border:1px solid #e5e9f0}
  .docs{font-size:11.5px;color:#475569;margin-top:3px}
  .steps{list-style:none;margin:0;padding:0}
  .steps li{position:relative;padding:0 26px 12px 0;border-inline-start:2px solid #ccfbf1;margin-inline-start:9px;break-inside:avoid}
  .steps li::before{content:attr(data-n);position:absolute;inset-inline-start:-11px;top:0;width:20px;height:20px;border-radius:50%;background:#0f766e;color:#fff;font-size:11px;font-weight:700;display:grid;place-items:center}
  .steps li.result::before{background:#a16207;content:'★'}
  .steps h4{margin:0;font-size:13.5px}
  .steps .when{font-size:11.5px;color:#64748b}
  .steps p{margin:3px 0 0;white-space:pre-wrap}
  .appendix figure{display:inline-block;width:calc(50% - 8px);margin:0 4px 12px;vertical-align:top;break-inside:avoid}
  .appendix img{width:100%;max-height:420px;object-fit:contain;border:1px solid #e5e9f0;border-radius:8px;background:#f8fafc}
  .appendix figcaption{font-size:11.5px;color:#475569;margin-top:3px}
  .foot{margin-top:20px;padding-top:8px;border-top:1px solid #e5e9f0;display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;font-size:11px;color:#64748b}
  @media print{
    body{background:#fff;font-size:11.5px;line-height:1.5}
    .page{box-shadow:none;max-width:none;margin:0}
    .band,table.grid th,table.kv th,.tag,.kpis div,.bar,.bar i,table.grid tfoot td,.box,.checks span::before,.steps li::before{-webkit-print-color-adjust:exact;print-color-adjust:exact}
    tr,.kpis,.signs,.decide{break-inside:avoid}
    .band{padding:10px 16px}.band .logos img{height:28px}.band h1{font-size:17px;margin:6px 0 0}
    .body{padding:0 4px}
    h2{font-size:13px;margin:10px 0 5px}
    table.kv th{width:130px;padding:3px 7px} table.kv td,table.grid td{padding:3px 7px} table.grid th{padding:4px 7px;font-size:11px} table.grid td{font-size:11px}
  }
  @page{size:A4;margin:10mm}
`;

const shell = (title, pages) => `<!DOCTYPE html>
<html dir="rtl" lang="ar"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=JetBrains+Mono:wght@500&display=swap">
<style>${STYLES}</style></head>
<body>${pages.join('')}</body></html>`;

const band = ({ title, sub, meta, stamp, stampTone = '' }) => {
  const fablab = logo('fablab.png'); const found = logo('found.png');
  return `<header class="band">
    <div class="top">
      <div class="logos">${fablab ? `<img src="${fablab}" alt="FabLab">` : ''}${found ? `<img src="${found}" alt="">` : ''}</div>
      <div class="meta">${meta}</div>
    </div>
    <h1>${esc(title)}</h1>
    ${sub ? `<div class="sub">${esc(sub)}</div>` : ''}
    ${stamp ? `<span class="stamp ${stampTone}">${esc(stamp)}</span>` : ''}
  </header>`;
};
const foot = (title) => `<div class="foot"><span>فاب لاب الأحساء — مؤسسة عبدالمنعم الراشد الإنسانية</span><span>${esc(title)}</span></div>`;
const who = (r) => `${r.firstName || ''}${r.lastName ? ' ' + r.lastName : ''}`.trim();

// ═════════════════════ «نموذج طلب مالي» ═════════════════════
const renderFinanceRequest = (project, fr, { approvedBefore = 0, spent = 0 } = {}) => {
  const st = FIN_STATUS[fr.status] || FIN_STATUS.draft;
  const planned = Number(project.followPlan?.total || 0);
  const items = fr.items || [];
  const rows = items.map((it, i) => `<tr>
    <td class="c">${i + 1}</td>
    <td>${esc(CATS[it.category] || CATS.other)}</td>
    <td><b>${esc(it.name)}</b>${it.spec ? `<br><small>${esc(it.spec)}</small>` : ''}</td>
    <td>${dash(it.supplier)}${it.link ? `<br><small class="mono" dir="ltr">${esc(it.link.replace(/^https?:\/\//, '').slice(0, 48))}</small>` : ''}</td>
    <td class="c">${esc(it.qty)}${it.unit ? ` <small>${esc(it.unit)}</small>` : ''}</td>
    <td class="n">${money(it.unitPrice)}</td>
    <td class="n">${money(it.qty * it.unitPrice)}</td>
  </tr>`).join('');
  const vatLabel = fr.vatMode === 'excluded' ? 'ضريبة القيمة المضافة 15%' : fr.vatMode === 'included' ? 'منها ضريبة القيمة المضافة (الأسعار شاملة)' : 'ضريبة القيمة المضافة';
  const decided = ['approved', 'rejected', 'returned'].includes(fr.status);
  const title = `نموذج طلب مالي — ${pfrNo(fr.financeNumber)}`;
  const page = `<div class="page">
  ${band({
    title: 'نموذج طلب مالي لمشروع مدعوم',
    sub: project.projectTitle || who(project),
    meta: `${pfrNo(fr.financeNumber)}<br>${esc(fmtDay(fr.submittedAt || fr.createdAt))}`,
    stamp: st.text, stampTone: st.tag === 'ok' ? '' : st.tag
  })}
  <div class="body">
    <h2>بيانات المشروع</h2>
    <div class="two">
      <table class="kv">
        <tr><th>المشروع</th><td><b>${dash(project.projectTitle)}</b></td></tr>
        <tr><th>رقم طلب الدعم</th><td class="mono">${esc(project.number || '')}</td></tr>
        <tr><th>صاحب المشروع</th><td>${dash(who(project))}</td></tr>
        <tr><th>مسؤول التنفيذ</th><td>${dash(fr.employeeName || project.followEmployeeName)}</td></tr>
      </table>
      <table class="kv">
        <tr><th>الميزانية في الخطة المعتمدة</th><td>${planned ? sar(planned) : '<span class="nil">—</span>'}</td></tr>
        <tr><th>طلبات معتمدة سابقًا</th><td>${sar(approvedBefore)}</td></tr>
        <tr><th>المصروف بالفواتير حتى الآن</th><td>${sar(spent)}</td></tr>
        <tr><th>بعد هذا الطلب</th><td><b>${sar(approvedBefore + Number(fr.total))}</b>${planned ? ` <small>من ${sar(planned)}</small>` : ''}</td></tr>
      </table>
    </div>

    <h2>بيانات الطلب</h2>
    <table class="kv">
      ${fr.title ? `<tr><th>عنوان الطلب</th><td><b>${esc(fr.title)}</b></td></tr>` : ''}
      <tr><th>الغرض وحاجة المشروع</th><td>${dash(fr.purpose)}</td></tr>
      <tr><th>تاريخ الحاجة</th><td>${fr.neededBy ? esc(fmtDay(fr.neededBy)) : '<span class="nil">—</span>'}</td></tr>
      <tr><th>طريقة الشراء</th><td>${dash(PURCHASE[fr.purchaseMethod])}</td></tr>
    </table>

    <h2>البنود المطلوبة <small>${items.length} ${items.length === 1 ? 'بند' : items.length === 2 ? 'بندان' : 'بنود'} — المبالغ بالريال السعودي</small></h2>
    <table class="grid">
      <thead><tr><th>#</th><th>الفئة</th><th>البند والمواصفات</th><th>المورد / الرابط</th><th>الكمية</th><th>سعر الوحدة</th><th>الإجمالي</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="7" class="c nil">لا توجد بنود</td></tr>'}</tbody>
      <tfoot>
        <tr><td colspan="6">المجموع</td><td class="n">${money(fr.subtotal)}</td></tr>
        ${fr.vatMode !== 'none' ? `<tr><td colspan="6">${vatLabel}</td><td class="n">${money(fr.vat)}</td></tr>` : ''}
        <tr class="grand"><td colspan="6">الإجمالي المطلوب اعتماده</td><td class="n">${money(fr.total)}</td></tr>
      </tfoot>
    </table>

    <div class="decide">
      <h3>قرار المدير</h3>
      <div class="checks">
        <span class="${fr.status === 'approved' ? 'on' : ''}">معتمد</span>
        <span class="${fr.status === 'returned' ? 'on' : ''}">يُعاد للتعديل</span>
        <span class="${fr.status === 'rejected' ? 'on' : ''}">غير معتمد</span>
      </div>
      ${decided
    ? `<div class="box ${fr.status === 'approved' ? 'ok' : fr.status === 'rejected' ? 'no' : 'warn'}">سُجّل القرار إلكترونيًا في المنصة: <b>${esc(st.text)}</b> — ${esc(fr.decidedBy || '')}، ${esc(fmtDay(fr.decidedAt))}${fr.decisionNote ? `<br>الملاحظات: ${esc(fr.decisionNote)}` : ''}</div>`
    : '<div class="lines" style="margin-top:8px"><small>الملاحظات:</small><div></div><div></div></div>'}
    </div>

    <div class="signs">
      <div><b>مقدّم الطلب</b><p>الاسم: <em>${esc(fr.employeeName || '')}</em></p><p>التوقيع:</p><p>التاريخ: <em>${esc(fmtDay(fr.submittedAt || fr.createdAt))}</em></p></div>
      <div><b>اعتماد المدير</b><p>الاسم: <em>${fr.status === 'approved' ? esc(fr.decidedBy || '') : ''}</em></p><p>التوقيع:</p><p>التاريخ: <em>${fr.status === 'approved' ? esc(fmtDay(fr.decidedAt)) : ''}</em></p></div>
      <div><b>الختم</b></div>
    </div>
    <p class="note">لا تُطلب القطع أو الخدمات قبل اعتماد المدير. تُرفع فواتير الشراء على المنصة في «المالية والفواتير» بالمشروع مربوطةً بهذا الطلب.</p>
    ${foot(title)}
  </div>
</div>`;
  return shell(title, [page]);
};

// ═════════════════════ «ملف المشروع» ═════════════════════
// extraPages: appended pages (a product's file ends with its signed handover form).
const renderProjectReport = (project, { entries = [], requests = [], invoices = [], summary = {}, number = '', extraPages = [] }) => {
  const plan = project.followPlan || {};
  const st = project.followStatus;
  const product = project.kind === 'product';
  const ST_AR = product ? PRODUCT_AR : FOLLOW_AR;
  const pr = project.product || {};
  const final = ['completed', 'success', 'closed'].includes(st);
  const start = project.followPlanApprovedAt || project.followAssignedAt || project.approvedAt;
  const end = project.followCompletedAt || project.successAt || null;
  const days = start ? dayDiff(start, end || new Date()) : 0;
  const plannedDays = plan.durationDays || 0;
  const steps = entries.filter(e => e.kind !== 'result');
  const s = summary;
  const pct = (a, b) => (b > 0 ? Math.min(100, Math.round((a / b) * 100)) : 0);
  const budgetBase = s.budget || s.approved || s.planned || 0;

  const fileName = product ? 'ملف تنفيذ المنتج' : 'ملف المشروع';
  const title = `${fileName} — ${project.projectTitle || who(project)}`;
  const dates = product ? [
    ['تقديم طلب إنشاء المنتج', project.createdAt],
    ['الاعتماد النهائي من المدير — بدء التنفيذ', project.approvedAt],
    ['أول خطوة موثّقة', steps[0]?.stepDate || steps[0]?.createdAt],
    ['آخر خطوة موثّقة', steps.length ? (steps[steps.length - 1].stepDate || steps[steps.length - 1].createdAt) : null],
    ['إتمام التنفيذ (الصورة النهائية)', project.followCompletedAt],
    ['استلام المستفيد للمنتج (توقيع نموذج الاستلام)', project.handoverSignedAt],
    ['توقيع المدير على نموذج الاستلام', project.handoverManagerAt],
    ['اعتماد المدير لإنجاز المنتج', project.successAt]
  ].filter(([, d]) => d) : [
    project.source === 'consultation'
      ? [`تحويل الفكرة إلى التنفيذ بعد استشارة براءات الاختراع ${project.sourceRef || ''}${project.engineerName ? ` (${project.engineerName})` : ''}`.replace(/\s+\)/, ')'), project.createdAt]
      : ['تقديم طلب الدعم', project.createdAt],
    ['قبول طلب الدعم', project.approvedAt],
    ['الإسناد لمسؤول التنفيذ', project.followAssignedAt],
    ['اعتماد خطة التنفيذ', project.followPlanApprovedAt],
    ['أول خطوة موثّقة', steps[0]?.stepDate || steps[0]?.createdAt],
    ['آخر خطوة موثّقة', steps.length ? (steps[steps.length - 1].stepDate || steps[steps.length - 1].createdAt) : null],
    ['استلام المستفيد للمشروع (توقيع نموذج الاستلام)', project.handoverSignedAt],
    ['إقفال المشروع وتسليمه', project.followCompletedAt],
    ['اعتماده قصة نجاح', project.successAt]
  ].filter(([, d]) => d);

  const catRows = Object.entries(s.byCategory || {})
    .filter(([, v]) => v.approved || v.spent)
    .map(([k, v]) => `<tr><td>${esc(CATS[k] || CATS.other)}</td><td class="n">${money(v.approved)}</td><td class="n">${money(v.spent)}</td><td class="n">${diff(v.approved - v.spent)}</td>
      <td style="width:22%"><div class="bar"><i class="${v.spent > v.approved + 0.009 ? 'over' : ''}" style="width:${v.approved ? pct(v.spent, v.approved) : (v.spent ? 100 : 0)}%"></i></div></td></tr>`).join('');

  // Page 1: summary.
  const p1 = `<div class="page">
  ${band({
    title: final ? `${fileName} — التقرير الختامي` : `${fileName} — تقرير المتابعة`,
    sub: project.projectTitle || who(project),
    meta: `${esc(number)}<br>${esc(fmtDay(new Date()))}`,
    stamp: ST_AR[st] || '', stampTone: ['success', 'completed'].includes(st) ? '' : 'wait'
  })}
  <div class="body">
    <div class="kpis">
      <div><b>${daysAr(days)}</b><span>مدة التنفيذ${end ? '' : ' حتى اليوم'}${plannedDays ? ` · المخطط ${daysAr(plannedDays)}` : ''}</span></div>
      <div><b>${steps.length}${plan.steps?.length ? ` / ${plan.steps.length}` : ''}</b><span>خطوات موثّقة${plan.steps?.length ? ' من خطوات الخطة' : ''}</span></div>
      ${s.product
        ? `<div><b>${sar(s.planned)}</b><span>التكلفة المعتمدة في طلب المنتج${s.planStock ? ` · منها من مخزون المعمل ${sar(s.planStock)}` : ''}${s.approved ? ` · + طلبات تكلفة إضافية ${sar(s.approved)}` : ''}</span></div>`
        : `<div><b>${sar(s.approved)}</b><span>معتمد بطلبات مالية (${s.counts?.approved || 0})${s.planned ? ` · المخطط ${sar(s.planned)}` : ''}</span></div>`}
      <div class="${s.overApproved ? 'warn' : 'good'}"><b>${sar(s.spent)}</b><span>المصروف الفعلي (${s.counts?.invoices || 0} ${s.counts?.invoices === 1 ? 'فاتورة' : 'فواتير'})${s.overApproved ? ' — تجاوز المعتمد' : ''}</span></div>
    </div>
    ${budgetBase ? `<div class="bar" title="المصروف من المعتمد"><i class="${s.spent > budgetBase + 0.009 ? 'over' : ''}" style="width:${pct(s.spent, budgetBase)}%"></i></div>
    <p class="note">صُرف ${pct(s.spent, budgetBase)}% من ${s.product ? `المعتمد للشراء (${sar(budgetBase)})` : s.approved ? 'المبلغ المعتمد' : 'الميزانية المخططة'} — ${s.spent > budgetBase ? `تجاوز بمقدار ${sar(s.spent - budgetBase)}` : `المتبقي ${sar(budgetBase - s.spent)}`}${s.pending ? ` · بانتظار الاعتماد ${sar(s.pending)}` : ''}${s.unlinked && !s.product ? ` · فواتير غير مربوطة بطلب: ${sar(s.unlinked)}` : ''}</p>` : ''}

    ${product ? `<h2>بيانات المنتج</h2>
    <div class="two">
      <table class="kv">
        <tr><th>المنتج</th><td><b>${dash(project.projectTitle)}</b></td></tr>
        <tr><th>رقم الطلب</th><td class="mono">${esc(number)}${pr.approvedVersion ? ` <small>— الإصدار المعتمد ${esc(pr.approvedVersion)}</small>` : ''}</td></tr>
        <tr><th>نوع المنتج</th><td>${dash(pr.kind)}${pr.quantity ? ` <small>— الكمية ${esc(pr.quantity)}</small>` : ''}</td></tr>
        <tr><th>الفئة المستفيدة</th><td>${dash(pr.audience)}</td></tr>
      </table>
      <table class="kv">
        <tr><th>مسؤول التنفيذ</th><td>${dash(project.followEmployeeName)}${pr.section ? ` <small>— ${esc(pr.section)}</small>` : ''}</td></tr>
        <tr><th>اعتمده</th><td>${dash(project.followPlanApprovedBy)}</td></tr>
        <tr><th>المستفيد المستلم</th><td>${dash(who(project))}${project.entity ? ` <small>— ${esc(project.entity)}</small>` : ''}</td></tr>
        <tr><th>الحالة</th><td>${esc(ST_AR[st] || '—')}</td></tr>
      </table>
    </div>` : `<h2>بيانات المشروع</h2>
    <div class="two">
      <table class="kv">
        <tr><th>المشروع</th><td><b>${dash(project.projectTitle)}</b></td></tr>
        <tr><th>رقم الطلب</th><td class="mono">${esc(number)}</td></tr>
        <tr><th>صاحب المشروع</th><td>${dash(who(project))}${project.city ? ` <small>— ${esc(project.city)}</small>` : ''}</td></tr>
        <tr><th>نوع الدعم</th><td>${dash((project.supportTypes || []).map(k => SUPPORT_AR[k] || k).join('، '))}</td></tr>
      </table>
      <table class="kv">
        <tr><th>مسؤول التنفيذ</th><td>${dash(project.followEmployeeName)}</td></tr>
        <tr><th>أسنده</th><td>${dash(project.followAssignedBy)}</td></tr>
        <tr><th>اعتمد الخطة</th><td>${dash(project.followPlanApprovedBy)}</td></tr>
        <tr><th>الحالة</th><td>${esc(FOLLOW_AR[st] || '—')}</td></tr>
      </table>
    </div>`}
    ${project.description ? `<div class="box"><b>${product ? 'وصف المنتج' : 'وصف المشروع'}: </b>${esc(String(project.description).slice(0, 1500))}</div>` : ''}

    <h2>التواريخ والمدة</h2>
    <table class="grid">
      <thead><tr><th>المرحلة</th><th>التاريخ</th></tr></thead>
      <tbody>${dates.map(([k, d]) => `<tr><td>${esc(k)}</td><td>${esc(fmtDay(d))}</td></tr>`).join('')}
      ${plan.startDate ? `<tr><td>الفترة المخططة في الخطة</td><td>${esc(fmtDay(plan.startDate))} ← ${esc(fmtDay(plan.endDate))} (${daysAr(plannedDays)})</td></tr>` : ''}</tbody>
    </table>

    ${s.product ? `<h2>الميزانية <small>المعتمد في طلب المنتج + طلبات التكلفة الإضافية مقابل المصروف بالفواتير (ريال)</small></h2>
    <table class="grid">
      <thead><tr><th>البند</th><th>المبلغ</th></tr></thead>
      <tbody>
        <tr><td>التكلفة المعتمدة في طلب المنتج</td><td class="n">${money(s.planned)}</td></tr>
        ${s.planStock ? `<tr><td>منها مواد من مخزون المعمل (لا تُشترى)</td><td class="n">${money(-s.planStock)}</td></tr>` : ''}
        <tr><td>طلبات تكلفة إضافية معتمدة (${s.counts?.approved || 0})</td><td class="n">${money(s.approved)}</td></tr>
        <tr><td><b>المعتمد للشراء</b></td><td class="n"><b>${money(s.budget)}</b></td></tr>
        <tr><td>المصروف الفعلي بالفواتير (${s.counts?.invoices || 0})</td><td class="n">${money(s.spent)}</td></tr>
      </tbody>
      <tfoot><tr class="grand"><td>${s.remaining < 0 ? 'تجاوز المعتمد' : 'المتبقي من المعتمد'}</td><td class="n">${money(Math.abs(s.remaining))}</td></tr></tfoot>
    </table>
    <h2>المصروف حسب الفئة <small>(ريال)</small></h2>
    <table class="grid">
      <thead><tr><th>الفئة</th><th>المعتمد الإضافي</th><th>المصروف</th></tr></thead>
      <tbody>${Object.entries(s.byCategory || {}).filter(([, v]) => v.approved || v.spent).map(([k, v]) => `<tr><td>${esc(CATS[k] || CATS.other)}</td><td class="n">${v.approved ? money(v.approved) : '<span class="nil">—</span>'}</td><td class="n">${money(v.spent)}</td></tr>`).join('') || '<tr><td colspan="3" class="c nil">لا توجد فواتير بعد</td></tr>'}</tbody>
    </table>` : `<h2>التكلفة حسب الفئة <small>المعتمد بالطلبات المالية مقابل المصروف بالفواتير (ريال)</small></h2>
    <table class="grid">
      <thead><tr><th>الفئة</th><th>المعتمد</th><th>المصروف</th><th>الفرق</th><th>نسبة الصرف</th></tr></thead>
      <tbody>${catRows || '<tr><td colspan="5" class="c nil">لا توجد طلبات معتمدة أو فواتير بعد</td></tr>'}</tbody>
      <tfoot>
        <tr class="grand"><td>الإجمالي</td><td class="n">${money(s.approved)}</td><td class="n">${money(s.spent)}</td><td class="n">${diff((s.approved || 0) - (s.spent || 0))}</td><td></td></tr>
      </tfoot>
    </table>`}
    ${foot(title)}
  </div>
</div>`;

  // Page 2: the stages — the approved plan and what was documented.
  const planRows = (plan.steps || []).map((p, i) => `<tr><td class="c">${i + 1}</td><td><b>${esc(p.title)}</b>${p.desc ? `<br><small>${esc(p.desc)}</small>` : ''}</td><td class="c">${p.days ? daysAr(p.days) : '—'}</td></tr>`).join('');
  const stepItems = entries.map((e, i) => `<li data-n="${i + 1}" class="${e.kind === 'result' ? 'result' : ''}">
      <h4>${esc(e.title || (e.kind === 'result' ? (product ? 'إتمام التنفيذ' : 'إقفال المشروع') : 'خطوة'))}</h4>
      <div class="when">${esc(fmtDay(e.stepDate || e.createdAt))}${e.authorName ? ` — ${esc(e.authorName)}` : ''}</div>
      ${e.body ? `<p>${esc(e.body)}</p>` : ''}
      ${e.photos?.length ? `<div class="thumbs">${e.photos.map(ph => `<img src="${ph.src}" alt="${esc(ph.name)}">`).join('')}</div>` : ''}
      ${e.docs?.length ? `<div class="docs">📎 ${e.docs.map(d => esc(d.name)).join('، ')}</div>` : ''}
    </li>`).join('');
  // A product's final look: the photos of its «إتمام التنفيذ» entry.
  const finalPics = product ? entries.filter(e => e.kind === 'result').flatMap(e => e.photos || []).slice(0, 6) : [];
  const p2 = `<div class="page">
  ${band({ title: 'مراحل التنفيذ', sub: project.projectTitle || who(project), meta: esc(number) })}
  <div class="body">
    <h2>${product ? 'مراحل التنفيذ في الطلب المعتمد' : 'خطة التنفيذ المعتمدة'} <small>${plan.steps?.length || 0} ${product ? 'مراحل' : 'خطوات'}${plannedDays ? ` · ${daysAr(plannedDays)}` : ''}${plan.total ? ` · ${product ? 'التكلفة المعتمدة ' : ''}${sar(plan.total)}` : ''}</small></h2>
    <table class="grid"><thead><tr><th>#</th><th>${product ? 'المرحلة' : 'الخطوة'}</th><th>المدة</th></tr></thead>
      <tbody>${planRows || '<tr><td colspan="3" class="c nil">لا توجد خطة معتمدة</td></tr>'}</tbody></table>
    ${plan.needs ? `<div class="box"><b>الاحتياجات: </b>${esc(plan.needs)}</div>` : ''}

    <h2>الخطوات الموثّقة والصور <small>${entries.length} ${entries.length === 1 ? 'سجل' : 'سجلات'}</small></h2>
    ${stepItems ? `<ol class="steps">${stepItems}</ol>` : '<p class="nil">لم تُوثَّق خطوات بعد.</p>'}

    ${product && finalPics.length ? `<h2>الشكل النهائي للمنتج <small>صور التوثيق النهائي</small></h2>
    <div class="appendix">${finalPics.map(ph => `<figure><img src="${ph.src}" alt=""><figcaption>${esc(ph.name || '')}</figcaption></figure>`).join('')}</div>` : ''}
    ${project.followOutcome || project.followAwards || project.successStory ? `<h2>النتائج</h2>
    ${project.followOutcome ? `<div class="box"><b>ملخص ما نُفّذ: </b>${esc(project.followOutcome)}</div>` : ''}
    ${project.followAwards ? `<div class="box ok"><b>الجوائز والنتائج المتميزة: </b>${esc(project.followAwards)}</div>` : ''}
    ${project.successStory ? `<div class="box ok"><b>🏆 ${esc(project.successTitle || 'قصة النجاح')}: </b>${esc(project.successStory)}</div>` : ''}` : ''}
    ${foot(title)}
  </div>
</div>`;

  // Page 3: the money — requests and invoices.
  const reqRows = requests.filter(f => f.status !== 'draft').map(f => {
    const fs_ = FIN_STATUS[f.status] || FIN_STATUS.draft;
    const per = (s.perRequest || []).find(p => p.financeId === f.financeId);
    return `<tr>
      <td class="mono">${esc(pfrNo(f.financeNumber))}</td>
      <td>${esc(fmtDay(f.submittedAt || f.createdAt))}</td>
      <td>${f.title ? `<b>${esc(f.title)}</b><br>` : ''}<small>${(f.items || []).map(it => `${esc(it.name)}${it.qty > 1 ? ` ×${esc(it.qty)}` : ''}`).join('، ')}</small></td>
      <td><span class="tag ${fs_.tag}">${esc(fs_.text)}</span>${f.decidedBy ? `<br><small>${esc(f.decidedBy)} — ${esc(fmtDay(f.decidedAt))}</small>` : ''}${f.orderedAt ? '<br><small>طُلبت القطع</small>' : ''}${f.signedFileId ? '<br><small>✓ النسخة الموقّعة مرفوعة</small>' : ''}</td>
      <td class="n">${money(f.total)}</td>
      <td class="n">${per ? money(per.spent) : '—'}</td>
    </tr>`;
  }).join('');
  const reqOf = (id) => requests.find(f => f.financeId === id);
  const invRows = invoices.map((iv, i) => `<tr>
      <td class="c">${i + 1}</td>
      <td>${esc(fmtDay(iv.invoiceDate))}</td>
      <td><b>${esc(iv.vendor)}</b>${iv.vendorTaxNumber ? `<br><small class="mono">الرقم الضريبي ${esc(iv.vendorTaxNumber)}</small>` : ''}${iv.description ? `<br><small>${esc(iv.description)}</small>` : ''}</td>
      <td class="mono">${dash(iv.invoiceNumber)}</td>
      <td>${esc(CATS[iv.category] || CATS.other)}</td>
      <td class="mono">${iv.financeId && reqOf(iv.financeId) ? esc(pfrNo(reqOf(iv.financeId).financeNumber)) : product ? '<small>التكلفة المعتمدة</small>' : '<span class="nil">—</span>'}</td>
      <td class="n">${money(iv.amount)}</td>
    </tr>`).join('');
  const p3 = `<div class="page">
  ${band({ title: product ? 'الميزانية: طلبات التكلفة الإضافية والفواتير' : 'الميزانية: الطلبات المالية والفواتير', sub: project.projectTitle || who(project), meta: esc(number) })}
  <div class="body">
    <h2>${product ? 'طلبات التكلفة الإضافية <small>فوق التكلفة المعتمدة في طلب المنتج — ' : 'الطلبات المالية <small>'}${s.counts?.approved || 0} معتمد من ${requests.filter(f => f.status !== 'draft').length}</small></h2>
    <table class="grid">
      <thead><tr><th>الرقم</th><th>التاريخ</th><th>البنود</th><th>القرار</th><th>المبلغ</th><th>المصروف منه</th></tr></thead>
      <tbody>${reqRows || `<tr><td colspan="6" class="c nil">${product ? 'لا توجد طلبات تكلفة إضافية — صُرف من التكلفة المعتمدة في طلب المنتج' : 'لا توجد طلبات مالية'}</td></tr>`}</tbody>
      <tfoot><tr class="grand"><td colspan="4">${product ? 'إجمالي الإضافي المعتمد' : 'إجمالي المعتمد'}</td><td class="n">${money(s.approved)}</td><td class="n">${money((s.perRequest || []).reduce((a, p) => a + p.spent, 0))}</td></tr></tfoot>
    </table>

    <h2>الفواتير <small>${invoices.length} ${invoices.length === 1 ? 'فاتورة' : 'فواتير'}</small></h2>
    <table class="grid">
      <thead><tr><th>#</th><th>التاريخ</th><th>المورد</th><th>رقم الفاتورة</th><th>الفئة</th><th>الطلب</th><th>المبلغ</th></tr></thead>
      <tbody>${invRows || '<tr><td colspan="7" class="c nil">لا توجد فواتير</td></tr>'}</tbody>
      <tfoot><tr class="grand"><td colspan="6">إجمالي المصروف الفعلي</td><td class="n">${money(s.spent)}</td></tr></tfoot>
    </table>
    ${s.overApproved ? `<div class="box warn">تجاوز المصروف الفعلي ${s.product ? 'المعتمد للشراء' : 'المبلغ المعتمد'} بمقدار <b>${sar(s.spent - (s.budget ?? s.approved))}</b>.</div>` : ''}
    ${(s.perRequest || []).filter(p => p.over).map(p => `<div class="box warn">فواتير ${esc(p.number)} (${sar(p.spent)}) أكثر من المعتمد (${sar(p.approved)}).</div>`).join('')}

    <div class="signs">
      <div><b>مسؤول التنفيذ</b><p>الاسم: <em>${esc(project.followEmployeeName || '')}</em></p><p>التوقيع:</p><p>التاريخ:</p></div>
      <div><b>المدير</b><p>الاسم:${project.acceptedBy ? ` <em>${esc(project.acceptedBy)}</em>` : ''}</p><p>التوقيع:</p><p>التاريخ:${project.successAt && product ? ` <em>${esc(fmtDay(project.successAt))}</em>` : ''}</p></div>
      <div><b>الختم</b></div>
    </div>
    ${foot(title)}
  </div>
</div>`;

  // Appendix: the invoice images.
  const figs = invoices.flatMap(iv => (iv.photos || []).map(ph => `<figure><img src="${ph.src}" alt=""><figcaption>${esc(iv.vendor)} — ${esc(fmtDay(iv.invoiceDate))} — ${money(iv.amount)} ريال${iv.invoiceNumber ? ` — رقم ${esc(iv.invoiceNumber)}` : ''}</figcaption></figure>`));
  const pdfOnly = invoices.filter(iv => iv.docs?.length);
  const p4 = figs.length || pdfOnly.length ? `<div class="page">
  ${band({ title: 'ملحق: صور الفواتير', sub: project.projectTitle || who(project), meta: esc(number) })}
  <div class="body appendix">
    <div style="margin-top:12px">${figs.join('')}</div>
    ${pdfOnly.length ? `<p class="note">فواتير مرفوعة بصيغة PDF (متاحة للتنزيل من المنصة): ${pdfOnly.map(iv => `${esc(iv.vendor)} (${iv.docs.map(d => esc(d.name)).join('، ')})`).join(' · ')}</p>` : ''}
    ${foot(title)}
  </div>
</div>` : '';

  return shell(title, [p1, p2, p3, p4, ...extraPages].filter(Boolean));
};

module.exports = { renderFinanceRequest, renderProjectReport, CATS, PURCHASE, FIN_STATUS, sar, pfrNo, ymdRiyadh,
  // shared with the annual report (yearReportDoc)
  doc: { shell, band, foot, esc, dash, fmtDay, money } };
