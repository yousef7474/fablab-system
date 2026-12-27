// «التقرير السنوي» — a platform year (PlatformYear) as a printable A4
// document: the headline numbers, the goals vs what was achieved, the
// monthly activity, every service, sections and applicant types, supported
// projects and their money, 3D printing / store, and what was still open.
const { doc } = require('./projectFileDoc');
const { shell, band, foot, esc, fmtDay, money } = doc;

const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const TARGETS = [
  ['registrations', 'التسجيلات في كل الخدمات', (s) => s.total],
  ['beneficiaries', 'المستفيدون', (s) => s.beneficiaries],
  ['workshops', 'الورش المنفذة', (s) => s.workshops?.held],
  ['students', 'متدربو الورش', (s) => s.workshops?.students],
  ['visits', 'زيارات فاب لاب', (s) => s.visits],
  ['projects', 'مشاريع الدعم المقبولة', (s) => s.projects?.approved],
  ['successStories', 'قصص النجاح', (s) => s.projects?.success],
  ['print3d', 'طلبات الطباعة ثلاثية الأبعاد', (s) => s.services?.print3d?.requests]
];
const int = (v) => Number(v || 0).toLocaleString('en-US');
const sarTxt = (v) => `${Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })} ريال`;

const EXTRA = `<style>
  .yr-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:14px 0 4px}
  .yr-kpis div{border:1px solid #e5e9f0;border-radius:10px;padding:9px 11px;background:#f8fafc}
  .yr-kpis b{display:block;font-size:20px;color:#0f172a;font-variant-numeric:tabular-nums}
  .yr-kpis span{font-size:11.5px;color:#475569}
  .yr-chart{display:grid;grid-template-columns:repeat(12,1fr);gap:6px;align-items:end;height:170px;padding:8px 4px 0;border-bottom:1px solid #cbd5e1}
  .yr-chart div{display:flex;flex-direction:column;justify-content:flex-end;align-items:center;height:100%}
  .yr-chart i{display:block;width:70%;max-width:34px;background:#0f766e;border-radius:4px 4px 0 0;min-height:2px}
  .yr-chart em{font-style:normal;font-size:10.5px;color:#334155;margin-bottom:2px;font-variant-numeric:tabular-nums}
  .yr-months{display:grid;grid-template-columns:repeat(12,1fr);gap:6px;font-size:10.5px;color:#64748b;text-align:center;margin-top:3px}
  .yr-goal{display:flex;align-items:center;gap:8px}
  .yr-goal .bar{flex:1;margin:0}
  .yr-two{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}
  .yr-pill{display:inline-block;padding:1px 9px;border-radius:999px;font-size:11.5px;font-weight:700;background:#e0f2fe;color:#075985}
  @media print{.yr-kpis div,.yr-chart i{-webkit-print-color-adjust:exact;print-color-adjust:exact}.yr-kpis b{font-size:16px}}
</style>`;

const renderYearReport = (row, s, carried = []) => {
  const y = row.year;
  const title = `التقرير السنوي — عام ${y}`;
  const targets = row.targets || {};
  const final = row.status === 'archived' && (row.finalizedAt || s.complete);
  const stamp = row.status === 'open' ? `العام الحالي — حتى ${fmtDay(s.takenAt)}` : final ? 'مؤرشف — أرقام نهائية' : `مؤرشف — حتى ${fmtDay(s.takenAt)}`;
  const max = Math.max(1, ...s.months);
  const goalRows = TARGETS.filter(([k]) => targets[k]).map(([k, label, get]) => {
    const got = Number(get(s) || 0); const goal = Number(targets[k]);
    const pct = Math.round((got / goal) * 100);
    return `<tr><td>${esc(label)}</td><td class="n">${int(goal)}</td><td class="n">${int(got)}</td>
      <td><div class="yr-goal"><div class="bar"><i style="width:${Math.min(100, pct)}%"></i></div><b>${pct}%</b></div></td></tr>`;
  }).join('');
  const kpi = (v, label) => `<div><b>${v}</b><span>${esc(label)}</span></div>`;
  const p = s.projects || {}; const sv = s.services || {}; const w = s.workshops || {};

  const p1 = `<div class="page">
  ${band({ title, sub: 'فاب لاب الأحساء — حصاد العام في المنصة', meta: `${y}<br>${esc(fmtDay(s.takenAt))}`, stamp, stampTone: row.status === 'open' || !final ? 'wait' : '' })}
  <div class="body">${EXTRA}
    <div class="yr-kpis">
      ${kpi(int(s.total), 'تسجيل وطلب في كل الخدمات')}
      ${kpi(int(s.beneficiaries), 'مستفيد سجّل في الأقسام')}
      ${kpi(int(w.held), `ورشة منفذة (${int(w.completed)} مكتملة)`)}
      ${kpi(int(w.students), 'متدرب في الورش')}
      ${kpi(int(s.visits), 'زيارة لفاب لاب')}
      ${kpi(int(p.approved), 'مشروعًا مدعومًا قُبل')}
      ${kpi(int(p.success), 'قصة نجاح')}
      ${kpi(int(sv.print3d?.requests), 'طلب طباعة ثلاثية الأبعاد')}
    </div>
    ${goalRows ? `<h2>أهداف العام والمحقق</h2>
    <table class="grid"><thead><tr><th>الهدف</th><th>المستهدف</th><th>المحقق</th><th>نسبة التحقق</th></tr></thead><tbody>${goalRows}</tbody></table>` : ''}

    <h2>النشاط الشهري <small>كل التسجيلات والطلبات في الخدمات — ${int(s.total)} خلال العام</small></h2>
    <div class="yr-chart" role="img" aria-label="النشاط الشهري">${s.months.map((v, i) => `<div title="${MONTHS[i]}: ${v}"><em>${v ? int(v) : ''}</em><i style="height:${Math.round((v / max) * 100)}%"></i></div>`).join('')}</div>
    <div class="yr-months">${MONTHS.map(m => `<span>${m}</span>`).join('')}</div>

    <h2>الخدمات خلال العام <small>والإجمالي التراكمي حتى نهايته</small></h2>
    <table class="grid">
      <thead><tr><th>الخدمة</th><th>خلال ${y}</th><th>الإجمالي حتى نهاية ${y}</th></tr></thead>
      <tbody>${(s.modules || []).slice().sort((a, b) => b.year - a.year).map(m => `<tr><td>${esc(m.ar)}</td><td class="n">${int(m.year)}</td><td class="n">${int(m.upto)}</td></tr>`).join('')}</tbody>
      <tfoot><tr class="grand"><td>الإجمالي</td><td class="n">${int(s.total)}</td><td class="n">${int((s.modules || []).reduce((a, m) => a + m.upto, 0))}</td></tr></tfoot>
    </table>
    ${foot(title)}
  </div>
</div>`;

  const sec = (s.sections || []).map(x => `<tr><td>${esc(x.ar)}</td><td class="n">${int(x.count)}</td></tr>`).join('');
  const app = (s.applicantTypes || []).map(x => `<tr><td>${esc(x.ar)}</td><td class="n">${int(x.count)}</td></tr>`).join('');
  const p2 = `<div class="page">
  ${band({ title: `تفاصيل عام ${y}`, sub: 'الأقسام، الفئات، المشاريع المدعومة، الخدمات', meta: String(y) })}
  <div class="body">
    <div class="yr-two">
      <div><h2>التسجيل حسب القسم</h2>
        <table class="grid"><thead><tr><th>القسم</th><th>التسجيلات</th></tr></thead><tbody>${sec || '<tr><td colspan="2" class="c nil">—</td></tr>'}</tbody></table></div>
      <div><h2>حسب فئة المتقدم</h2>
        <table class="grid"><thead><tr><th>الفئة</th><th>التسجيلات</th></tr></thead><tbody>${app || '<tr><td colspan="2" class="c nil">—</td></tr>'}</tbody></table></div>
    </div>

    <h2>دعم تنفيذ المشاريع</h2>
    <table class="kv">
      <tr><th>طلبات الدعم المقدّمة</th><td>${int(p.requests)}</td></tr>
      <tr><th>المشاريع المقبولة</th><td>${int(p.approved)}</td></tr>
      <tr><th>مشاريع أُقفلت وسُلّمت</th><td>${int(p.completed)}</td></tr>
      <tr><th>قصص النجاح</th><td>${int(p.success)}</td></tr>
      <tr><th>المعتمد بالطلبات المالية</th><td>${sarTxt(p.financeApproved)}</td></tr>
      <tr><th>المصروف بالفواتير</th><td>${sarTxt(p.spent)} <small>(${int(p.invoices)} فاتورة)</small></td></tr>
    </table>

    <h2>الطباعة ثلاثية الأبعاد والمتجر</h2>
    <table class="grid">
      <thead><tr><th>الخدمة</th><th>الطلبات</th><th>المكتملة</th><th>المدفوع خلال العام</th></tr></thead>
      <tbody>
        <tr><td>الطباعة ثلاثية الأبعاد</td><td class="n">${int(sv.print3d?.requests)}</td><td class="n">${int(sv.print3d?.completed)}</td><td class="n">${money(sv.print3d?.revenue)}</td></tr>
        <tr><td>المتجر</td><td class="n">${int(sv.store?.orders)}</td><td class="n">${int(sv.store?.completed)}</td><td class="n">${money(sv.store?.revenue)}</td></tr>
      </tbody>
    </table>

    <h2>أرقام أخرى</h2>
    <table class="kv">
      <tr><th>حسابات مستخدمين جديدة</th><td>${int(s.newUsers)}</td></tr>
      <tr><th>سجلات العهد</th><td>${int(s.custody)}</td></tr>
      <tr><th>فريق العمل (الموظفون النشطون)</th><td>${int(s.employees)}</td></tr>
    </table>

    ${carried.length ? `<h2>${row.status === 'open' ? 'المفتوح الآن' : `ما انتقل إلى عام ${y + 1}`} <small>${row.status === 'open' ? 'ينتقل كما هو عند بدء العام التالي' : 'كان مفتوحًا عند الأرشفة وبقي في المنصة كما هو'}</small></h2>
    <table class="grid"><thead><tr><th>البند</th><th>العدد</th></tr></thead><tbody>${carried.map(c => `<tr><td>${esc(c.ar)}</td><td class="n">${int(c.count)}</td></tr>`).join('')}</tbody></table>` : ''}
    ${row.notes ? `<div class="box"><b>ملاحظات: </b>${esc(row.notes)}</div>` : ''}
    <p class="note">${row.status === 'archived' ? `أُرشف العام ${row.archivedBy ? `بواسطة ${esc(row.archivedBy)} ` : ''}في ${esc(fmtDay(row.archivedAt))}. ` : ''}جميع بيانات المستفيدين والطلبات والملفات محفوظة في المنصة كما هي — الأرشفة تحفظ أرقام العام ولا تحذف شيئًا.</p>
    <div class="signs">
      <div><b>أعدّه</b><p>الاسم:</p><p>التوقيع:</p></div>
      <div><b>المدير</b><p>الاسم:</p><p>التوقيع:</p></div>
      <div><b>الختم</b></div>
    </div>
    ${foot(title)}
  </div>
</div>`;
  return shell(title, [p1, p2]);
};

module.exports = { renderYearReport, MONTHS, TARGETS: TARGETS.map(([k, label]) => ({ key: k, label })) };
