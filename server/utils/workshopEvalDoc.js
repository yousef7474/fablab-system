// «تقرير تقييم ورشة تدريبية» — printable (Arabic, RTL, A4), and its blank
// form («نموذج تقييم ورشة تدريبية», to fill by hand).
//
// Page 1: the workshop, the evaluation method (scale, weights, grading)
// and the summary of results by evaluator.
// Page 2: every detailed objective under its general objective with both
// evaluations, every teaching aid with both checks and the learning
// approaches they cover, the comments and recommendations, and the
// signatures (the result is issued by the manager's approval).
const { doc } = require('./projectFileDoc');
const { AID_CATS } = require('./teachingAids');
const { WEIGHTS, BANDS, STATUS_AR } = require('./workshopObjectives');

const { shell, band, foot, esc, dash, fmtDay } = doc;

const ROLE_SHORT = { pm: 'مسؤول إدارة المشاريع', manager: 'المدير' };
const MAIN_CATS = AID_CATS.filter(c => c.v !== 'other');
// Arabic number agreement: [one, two, 3–10, 11+]
const count = (n, f) => (n === 1 ? f[0] : n === 2 ? f[1] : `${n} ${n % 100 >= 3 && n % 100 <= 10 ? f[2] : f[3]}`);
const OBJS = ['هدف واحد', 'هدفان', 'أهداف', 'هدفًا'];
const AIDS = ['وسيلة واحدة', 'وسيلتان', 'وسائل', 'وسيلة'];
const pctTxt = (n) => (n == null ? '<span class="nil">—</span>' : `${n}%`);

const STYLES = `<style>
  .we-lead{margin:10px 0 0;color:#334155}
  .we-method{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:4px}
  .we-method > div{border:1px solid #e5e9f0;border-radius:10px;padding:8px 12px;background:#f8fafc}
  .we-method h3{margin:0 0 4px;font-size:13px;color:#0f766e}
  .we-method ul{margin:0;padding-inline-start:18px}
  .we-method li{margin:1px 0}
  .we-bands{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}
  .we-bands span{padding:1px 8px;border-radius:999px;background:#e2e8f0;font-size:11.5px}
  .we-bands span.on{background:#0f766e;color:#fff;font-weight:700}
  .kpis.we-k{grid-template-columns:repeat(4,1fr)}
  .kpis.we-k b.big{font-size:22px}
  .we-blank{display:inline-block;min-width:64px;border-bottom:1px dotted #94a3b8;height:20px}
  table.grid td.goal{background:#f0fdfa;color:#115e59;font-weight:700}
  table.grid td.goal small{font-weight:500}
  table.grid td.mk{white-space:nowrap;text-align:center;width:118px}
  .mk3{display:inline-flex;gap:3px}
  .mk3 i{font-style:normal;display:inline-grid;place-items:center;min-width:30px;height:20px;padding:0 4px;border:1.3px solid #94a3b8;border-radius:5px;font-size:10.5px;color:#64748b}
  .mk3 i.on.full{background:#15803d;border-color:#15803d;color:#fff}
  .mk3 i.on.partial{background:#b45309;border-color:#b45309;color:#fff}
  .mk3 i.on.none{background:#b91c1c;border-color:#b91c1c;color:#fff}
  .mk3 i.on.yes{background:#15803d;border-color:#15803d;color:#fff}
  .mk3 i.on.no{background:#b91c1c;border-color:#b91c1c;color:#fff}
  .we-why{display:block;margin-top:3px;font-size:11px;color:#475569}
  .we-why b{color:#0f172a;font-weight:600}
  .we-note{display:block;margin-top:2px;font-size:11px;color:#7c2d12}
  .we-cats{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
  .we-cats span{padding:3px 10px;border-radius:8px;border:1px solid #cbd5e1;font-size:12px;color:#64748b}
  .we-cats span.on{border-color:#0f766e;background:#f0fdfa;color:#115e59;font-weight:600}
  .we-cats span.on::before{content:'✓ '}
  .we-com{border:1px solid #e5e9f0;border-radius:10px;padding:8px 12px;margin-top:8px;break-inside:avoid}
  .we-com h3{margin:0 0 4px;font-size:13px}
  .we-com p{margin:0;white-space:pre-wrap}
  .we-com .lines div{border-bottom:1px dotted #94a3b8;height:24px}
  .we-signs{display:grid;grid-template-columns:1fr 1fr .7fr;gap:12px;margin-top:14px;break-inside:avoid}
  .we-signs > div{border:1.5px solid #0f172a;border-radius:10px;padding:8px 12px;font-size:12px;color:#334155;min-height:120px}
  .we-signs h3{margin:0 0 6px;font-size:13px;color:#0f172a}
  .we-signs p{margin:0 0 9px;border-bottom:1px dotted #94a3b8;padding-bottom:2px;min-height:21px}
  .we-signs p em{font-style:normal;color:#0f172a;font-weight:600}
  .we-stamp{height:88px;width:88px;border:1.5px dashed #cbd5e1;border-radius:50%;margin:6px auto 0}
  .we-digital{margin-top:8px;font-size:11.5px;color:#0f766e}
  @media print{
    .we-method,.kpis,.we-signs,.we-com,tr{break-inside:avoid}
    .mk3 i,.we-bands span,.we-cats span,table.grid td.goal{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  }
</style>`;

// Three boxes, the chosen one filled: ✓ بالكامل · ◐ جزئيًا · ✗ لم يتحقق
const mark3 = (status) => `<span class="mk3">${[['full', '✓ كامل'], ['partial', '◐ جزئي'], ['none', '✗ لم']].map(([v, l]) => `<i class="${v}${status === v ? ' on' : ''}">${l}</i>`).join('')}</span>`;
const mark2 = (used) => `<span class="mk3"><i class="yes${used === true ? ' on' : ''}">✓ استُخدمت</i><i class="no${used === false ? ' on' : ''}">✗ لا</i></span>`;

const renderWorkshopEval = ({ w, plan, ev, E, kit, numbers = {}, blank = false }) => {
  const items = plan.items || [];
  const aids = plan.aids || [];
  const hasAids = aids.length > 0;
  const F = E.final;
  const show = !blank;
  const approved = show && F.approved;
  const W = hasAids ? WEIGHTS : { objectives: 1, aids: 0 };
  const title = blank ? 'نموذج تقييم ورشة تدريبية' : 'تقرير تقييم ورشة تدريبية';
  const stamp = blank ? 'نموذج للتعبئة' : approved ? `✓ معتمد — النتيجة النهائية ${F.pct}% (${F.band})` : F.stage === 'approval' ? 'اكتمل التقييمان — بانتظار اعتماد المدير' : `قيد التقييم — بانتظار ${F.waitingAr.join(' و')}`;
  const attendPct = numbers.registered ? Math.round((numbers.attended / numbers.registered) * 100) : null;

  // ── page 1: the workshop, the method, the summary ──
  const evalRow = (r) => {
    const S = E[r];
    return `<tr>
      <td><b>${ROLE_SHORT[r]}</b>${show && S.by ? `<br><small>${esc(S.by)}${S.at ? ` · ${esc(fmtDay(S.at))}` : ''}</small>` : ''}</td>
      <td class="c">${show ? `${S.full} / ${S.partial} / ${S.none}${S.pending ? `<br><small>بقي ${S.pending}</small>` : ''}` : '<span class="we-blank"></span>'}</td>
      <td class="c">${show ? pctTxt(S.objectivesComplete ? S.pct : null) : '<span class="we-blank"></span>'}</td>
      ${hasAids ? `<td class="c">${show ? `${S.aids.used} من ${S.aids.total}` : '<span class="we-blank"></span>'}</td><td class="c">${show ? pctTxt(S.aids.complete ? S.aids.pct : null) : '<span class="we-blank"></span>'}</td>` : ''}
      <td class="c"><b>${show ? pctTxt(S.score) : '<span class="we-blank"></span>'}</b></td>
    </tr>`;
  };
  const summary = `
    <div class="kpis we-k">
      <div class="${approved ? 'good' : ''}"><b class="big">${approved ? `${F.pct}%` : blank ? '<span class="we-blank"></span>' : '—'}</b><span>النتيجة النهائية${approved ? '' : blank ? '' : ' — تصدر باعتماد المدير'}</span></div>
      <div><b>${approved ? esc(F.band) : blank ? '<span class="we-blank"></span>' : '—'}</b><span>التقدير</span></div>
      <div><b>${approved ? `${F.objectivesPct}%` : blank ? '<span class="we-blank"></span>' : '—'}</b><span>تحقق الأهداف (متوسط المقيّمَين)</span></div>
      <div><b>${!hasAids ? '<span class="nil">لا توجد وسائل</span>' : approved ? `${F.aidsPct}%` : blank ? '<span class="we-blank"></span>' : '—'}</b><span>استخدام الوسائل التعليمية</span></div>
    </div>
    <table class="grid">
      <thead><tr><th>المقيّم</th><th>الأهداف ✓ / ◐ / ✗</th><th>تحقق الأهداف</th>${hasAids ? '<th>الوسائل المستخدمة</th><th>نسبة الوسائل</th>' : ''}<th>النتيجة</th></tr></thead>
      <tbody>${evalRow('pm')}${evalRow('manager')}</tbody>
      <tfoot><tr class="grand"><td colspan="${hasAids ? 5 : 3}">النتيجة النهائية = متوسط نتيجتي المقيّمَين${approved ? ` — اعتمدها ${esc(F.approval.by || 'المدير')} في ${esc(fmtDay(F.approval.at))}` : ''}</td><td class="c">${approved ? `${F.pct}%` : ''}</td></tr></tfoot>
    </table>`;

  const page1 = `<div class="page">
  ${band({ title, sub: w.title || '', meta: `${kit ? `${esc(kit.number)}<br>` : ''}${esc(fmtDay(w.endDate || w.startDate))}`, stamp, stampTone: blank || approved ? '' : 'wait' })}
  <div class="body">
    <p class="we-lead">يقيس هذا ${blank ? 'النموذج' : 'التقرير'} مدى تحقق الأهداف التعليمية للورشة ${hasAids ? 'ومدى استخدام الوسائل التعليمية وأساليب التعلم المخططة في تقديم محتواها' : ''}، بتقييمين مستقلين من مسؤول إدارة المشاريع والمدير، وتصدر النتيجة النهائية باعتماد المدير.</p>
    <h2>أولًا: بيانات الورشة</h2>
    <div class="two">
      <table class="kv">
        <tr><th>الورشة</th><td><b>${dash(w.title)}</b></td></tr>
        <tr><th>الحقيبة التدريبية</th><td>${kit ? `<span class="mono">${esc(kit.number)}</span> — ${esc(kit.title || '')}${kit.version ? ` <small>(الإصدار المعتمد ${esc(kit.version)})</small>` : ''}` : '<span class="nil">ورشة بدون حقيبة</span>'}</td></tr>
        <tr><th>المقدّم / المدرب</th><td>${dash(w.presenter)}</td></tr>
        <tr><th>الموظف المسؤول</th><td>${dash(w.assignedEmployee?.name)}</td></tr>
        <tr><th>القاعة</th><td>${dash(w.room)}</td></tr>
      </table>
      <table class="kv">
        <tr><th>التاريخ</th><td>${w.startDate ? `${esc(fmtDay(w.startDate))}${w.endDate && w.endDate !== w.startDate ? ` ← ${esc(fmtDay(w.endDate))}` : ''}` : dash('')}</td></tr>
        <tr><th>الوقت والمدة</th><td>${[numbers.time ? `<span dir="ltr">${esc(numbers.time)}</span>` : '', numbers.days ? count(numbers.days, ['يوم واحد', 'يومان', 'أيام', 'يومًا']) : '', w.totalHours ? `${esc(w.totalHours)} ساعة` : ''].filter(Boolean).join(' · ') || dash('')}</td></tr>
        <tr><th>المسجلون</th><td>${numbers.registered ?? '—'}</td></tr>
        <tr><th>الحاضرون</th><td>${numbers.attended ?? '—'}${attendPct != null ? ` <small>(${attendPct}% من المسجلين)</small>` : ''}</td></tr>
        <tr><th>بنود التقييم</th><td>الأهداف التفصيلية: ${count(items.length, OBJS)}${hasAids ? ` · الوسائل التعليمية: ${count(aids.length, AIDS)}` : ''}</td></tr>
      </table>
    </div>

    <h2>ثانيًا: منهجية التقييم</h2>
    <div class="we-method">
      <div>
        <h3>مقياس تحقق الهدف التفصيلي</h3>
        <ul>
          <li><b>تحقق بالكامل (1):</b> أظهر المتدربون السلوك المطلوب وفق النتيجة المطلوبة ودليل التحقق المحدد في الحقيبة.</li>
          <li><b>تحقق جزئيًا (½):</b> ظهر لدى بعض المتدربين، أو دون معيار الأداء المطلوب.</li>
          <li><b>لم يتحقق (0):</b> لا يوجد دليل على تحققه في الورشة أو مخرجاتها.</li>
        </ul>
      </div>
      <div>
        <h3>${hasAids ? 'الوسائل التعليمية وحساب النتيجة' : 'حساب النتيجة'}</h3>
        <ul>
          ${hasAids ? '<li><b>✓ استُخدمت:</b> وُظّفت الوسيلة فعليًا في تقديم المحتوى كما خُطط لها في الحقيبة. <b>✗ لم تُستخدم:</b> غابت أو استُبدلت.</li>' : ''}
          <li>نتيجة كل مقيّم = ${hasAids ? `تحقق الأهداف × ${Math.round(W.objectives * 100)}% + استخدام الوسائل × ${Math.round(W.aids * 100)}%` : 'نسبة تحقق الأهداف'}.</li>
          <li>النتيجة النهائية = متوسط نتيجتي المقيّمَين، وتصدر باعتماد المدير بعد اكتمال التقييمين لكل البنود.</li>
        </ul>
        <div class="we-bands">${BANDS.map(([min, l], i) => `<span class="${approved && F.band === l ? 'on' : ''}">${esc(l)} ${i === 0 ? `${min}+` : i === BANDS.length - 1 ? `أقل من ${BANDS[i - 1][0]}` : `${min}–${BANDS[i - 1][0] - 1}`}</span>`).join('')}</div>
      </div>
    </div>

    <h2>ثالثًا: ملخص النتائج</h2>
    ${summary}
    ${foot(title)}
  </div>
</div>`;

  // ── page 2: the objectives, the aids, the comments, the signatures ──
  const groups = [];
  items.forEach(x => {
    const key = `${x.goalN || 0}|${x.goal || ''}`;
    let g = groups.find(y => y.key === key);
    if (!g) { g = { key, n: x.goalN, goal: x.goal, items: [] }; groups.push(g); }
    g.items.push(x);
  });
  const markOf = (r, id) => (show ? (ev[r].marks?.[String(id)] || {}) : {});
  const objRows = groups.map(g => {
    const avgs = g.items.map(x => {
      const a = markOf('pm', x.id).status; const b = markOf('manager', x.id).status;
      return a && b ? ({ full: 1, partial: 0.5, none: 0 }[a] + { full: 1, partial: 0.5, none: 0 }[b]) / 2 : null;
    });
    const all = avgs.every(v => v != null);
    const gPct = show && all && avgs.length ? Math.round((avgs.reduce((s, v) => s + v, 0) / avgs.length) * 100) : null;
    const head = (g.goal || groups.length > 1) ? `<tr><td class="goal" colspan="4">الهدف العام${groups.length > 1 && g.n ? ` ${g.n}` : ''}: ${esc(g.goal || '—')}</td><td class="goal c">${gPct != null ? `${gPct}%` : ''}</td></tr>` : '';
    return head + g.items.map((x, i) => {
      const pm = markOf('pm', x.id); const mg = markOf('manager', x.id);
      const avg = avgs[i] == null ? null : Math.round(avgs[i] * 100);
      const why = [x.outputs?.length ? `<b>يُثبته:</b> ${esc(x.outputs.join('، '))}` : '', x.result ? `<b>النتيجة المطلوبة:</b> ${esc(x.result)}` : '', x.proof ? `<b>دليل التحقق:</b> ${esc(x.proof)}` : ''].filter(Boolean).join(' · ');
      const notes = [pm.note ? `إدارة المشاريع: «${esc(pm.note)}»` : '', mg.note ? `المدير: «${esc(mg.note)}»` : ''].filter(Boolean).join(' · ');
      return `<tr>
        <td class="c mono">${esc(x.code)}</td>
        <td>${esc(x.text)}${why ? `<span class="we-why">${why}</span>` : ''}${notes ? `<span class="we-note">${notes}</span>` : ''}</td>
        <td class="mk">${mark3(pm.status)}</td>
        <td class="mk">${mark3(mg.status)}</td>
        <td class="c">${avg != null ? `${avg}%` : ''}</td>
      </tr>`;
    }).join('');
  }).join('');

  const aidOf = (r, id) => (show ? (ev[r].aids?.[String(id)] || {}) : {});
  const aidRows = aids.map(a => {
    const pm = aidOf('pm', a.id); const mg = aidOf('manager', a.id);
    const notes = [pm.note ? `إدارة المشاريع: «${esc(pm.note)}»` : '', mg.note ? `المدير: «${esc(mg.note)}»` : ''].filter(Boolean).join(' · ');
    return `<tr>
      <td class="c mono">${esc(a.code)}</td>
      <td><b>${esc(a.title)}</b>${a.name && a.name !== a.kind ? `<br><small>${esc(a.kind)}</small>` : ''}<br><small>${esc(a.catAr || '')}</small></td>
      <td>${dash(a.use)}${notes ? `<span class="we-note">${notes}</span>` : ''}</td>
      <td class="c">${(a.objectives || []).length ? esc(a.objectives.join('، ')) : '<span class="nil">—</span>'}</td>
      <td class="mk">${mark2(pm.used)}</td>
      <td class="mk">${mark2(mg.used)}</td>
    </tr>`;
  }).join('');
  // Learning approaches planned, and those both evaluators saw used.
  const planned = new Set(aids.map(a => a.cat));
  const seen = new Set(aids.filter(a => aidOf('pm', a.id).used === true && aidOf('manager', a.id).used === true).map(a => a.cat));
  const cats = MAIN_CATS.map(c => `<span class="${show ? (seen.has(c.v) ? 'on' : '') : ''}">${esc(c.l)}${planned.has(c.v) ? '' : ' <small>(غير مخطط)</small>'}</span>`).join('');
  const covered = MAIN_CATS.filter(c => seen.has(c.v)).length;

  const comment = (h, text) => `<div class="we-com"><h3>${h}</h3>${show && text ? `<p>${esc(text)}</p>` : `<div class="lines">${'<div></div>'.repeat(blank ? 3 : 1)}</div>`}</div>`;
  const signBox = (r) => {
    const S = E[r];
    const name = show ? (r === 'manager' && approved ? F.approval.by : S.by) : '';
    const date = show ? (r === 'manager' ? (approved ? F.approval.at : null) : (S.complete ? S.at : null)) : null;
    return `<div><h3>${r === 'pm' ? 'مسؤول إدارة المشاريع (المقيّم الأول)' : 'المدير (المقيّم الثاني والاعتماد)'}</h3>
      <p>الاسم: <em>${esc(name || '')}</em></p>
      <p>التوقيع:</p>
      <p>التاريخ: <em>${date ? esc(fmtDay(date)) : ''}</em></p></div>`;
  };

  const page2 = `<div class="page">
  ${band({ title: 'تفاصيل التقييم', sub: w.title || '', meta: kit ? esc(kit.number) : '' })}
  <div class="body">
    <h2>رابعًا: تقييم تحقق الأهداف التعليمية <small>${count(items.length, OBJS)} — ✓ تحقق بالكامل · ◐ جزئيًا · ✗ لم يتحقق</small></h2>
    ${items.length ? `<table class="grid">
      <thead><tr><th style="width:44px">الرمز</th><th>الهدف التفصيلي ومعيار تحققه</th><th>مسؤول إدارة المشاريع</th><th>المدير</th><th style="width:62px">متوسط الهدف</th></tr></thead>
      <tbody>${objRows}</tbody>
    </table>` : '<p class="nil">لا توجد أهداف مسجلة لهذه الورشة.</p>'}

    ${hasAids ? `<h2>خامسًا: الوسائل التعليمية وأساليب التعلم <small>${count(aids.length, AIDS)} في الحقيبة</small></h2>
    <table class="grid">
      <thead><tr><th style="width:44px">الرمز</th><th>الوسيلة والأسلوب</th><th>كيف ومتى تُستخدم (المخطط)</th><th style="width:70px">الأهداف</th><th>مسؤول إدارة المشاريع</th><th>المدير</th></tr></thead>
      <tbody>${aidRows}</tbody>
    </table>
    <div class="we-com"><h3>تنوع أساليب التعلم المستخدمة${show ? ` — ${covered} من ${MAIN_CATS.length} مجالات` : ''}</h3>
      <small>المجالات التي أكد المقيّمان استخدام وسيلة منها في الورشة${blank ? ' (ضع ✓ على المستخدم)' : ''}:</small>
      <div class="we-cats">${cats}</div>
    </div>` : ''}

    <h2>${hasAids ? 'سادسًا' : 'خامسًا'}: الملاحظات والتوصيات</h2>
    ${comment('ملاحظات مسؤول إدارة المشاريع', ev.pm.comment)}
    ${comment('ملاحظات المدير', ev.manager.comment)}
    ${comment('التوصيات والتعديلات المطلوبة (عند الاعتماد)', approved ? F.approval.note : '')}

    <h2>${hasAids ? 'سابعًا' : 'سادسًا'}: الاعتماد</h2>
    <div class="we-signs">${signBox('pm')}${signBox('manager')}<div><h3>ختم فاب لاب الأحساء</h3><div class="we-stamp"></div></div></div>
    ${approved ? `<p class="we-digital">✓ اعتُمد هذا التقييم إلكترونيًا على منصة فاب لاب الأحساء — ${esc(F.approval.by || 'المدير')} في ${esc(fmtDay(F.approval.at))}.</p>` : ''}
    ${foot(title)}
  </div>
</div>`;

  return shell(`${title} — ${w.title || ''}`, [STYLES + page1, page2]);
};

module.exports = { renderWorkshopEval, STATUS_AR };
