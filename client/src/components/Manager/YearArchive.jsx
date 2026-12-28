import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import api from '../../config/api';
import { useHostTheme } from '../TrainingKits/KitParts';
import '../TrainingKits/TrainingKits.css';
import './ManagerHub.css';
import './YearArchive.css';

/**
 * «العام والأرشيف» — the platform's year (PlatformYear).
 *
 * The active year live: every service's numbers, the months, workshops,
 * supported projects, 3D printing and what is still open, against the year's
 * goals. From December 1 the manager starts the next year: the active year is
 * archived (its numbers frozen into the annual report — nothing is deleted),
 * the new year opens with its goals and the next Mawhiba / Summer FabLab
 * seasons are prepared. The latest start can be undone for a few days.
 * Every year prints as an annual report (also on the shared overview link).
 *
 * API: /platform-years (status, list, start, undo, :year, :year/refresh, :year/report).
 */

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
const errText = (err, fb) => err?.response?.data?.messageAr || err?.response?.data?.message || fb;
const int = (v) => Number(v || 0).toLocaleString('en-US');
const fmt = (d) => (d ? new Date(d).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' }) : '');

const printHtml = async (url) => {
  const w = window.open('', '_blank');
  if (w) w.document.write('<p dir="rtl" style="font-family:sans-serif;padding:24px">جارٍ تجهيز التقرير السنوي…</p>');
  try {
    const { data } = await api.get(url, { responseType: 'text' });
    if (!w) return;
    w.document.open(); w.document.write(data); w.document.close();
    setTimeout(() => { try { w.focus(); w.print(); } catch { /* print from the tab */ } }, 900);
  } catch (err) { if (w) w.close(); toast.error(errText(err, 'تعذّر تجهيز التقرير')); }
};
const downloadPdf = async (url, name) => {
  const t = toast.info('جارٍ تجهيز ملف PDF…', { autoClose: false });
  try {
    const { data } = await api.get(url, { responseType: 'blob' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(data); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } catch (err) { toast.error(errText(err, 'تعذّر تنزيل الملف')); }
  toast.dismiss(t);
};

// Monthly activity: one series, one hue; the value on hover and on the busiest month.
const MonthBars = ({ months, year, calendarYear }) => {
  const max = Math.max(1, ...months);
  const top = months.indexOf(Math.max(...months));
  const nowMonth = year === calendarYear ? new Date().getMonth() : -1;
  return (
    <div className="ya-chart" role="img" aria-label={`النشاط الشهري لعام ${year}: ${months.map((v, i) => `${MONTHS[i]} ${v}`).join('، ')}`}>
      {months.map((v, i) => (
        <div key={i} className={`ya-bar ${i === nowMonth ? 'is-now' : ''} ${i > nowMonth && nowMonth >= 0 ? 'is-future' : ''}`} title={`${MONTHS[i]}: ${int(v)}`}>
          <em>{(i === top && v > 0) || i === nowMonth ? int(v) : ''}</em>
          <i style={{ height: `${Math.max(v ? 3 : 0, Math.round((v / max) * 100))}%` }} />
          <span>{MONTHS[i].slice(0, 3)}</span>
        </div>
      ))}
    </div>
  );
};

const Kpi = ({ label, value, goal, tone = '' }) => {
  const pct = goal ? Math.round((Number(value || 0) / goal) * 100) : null;
  return (
    <div className={`mh-kpi plain ${tone}`}>
      <span>{label}</span>
      <b>{int(value)}</b>
      {goal ? (
        <>
          <div className="ya-goalbar" aria-hidden="true"><i style={{ width: `${Math.min(100, pct)}%` }} className={pct >= 100 ? 'done' : ''} /></div>
          <small>الهدف {int(goal)} · <bdi dir="ltr">{pct}%</bdi></small>
        </>
      ) : null}
    </div>
  );
};

// canStart: only the manager starts (or undoes) a year — a supervisor
// («مشرف», role admin) sees the year and its archive but not the buttons.
const YearArchive = ({ onStatus, canStart = true }) => {
  const theme = useHostTheme();
  const [d, setD] = useState(null);
  const [goals, setGoals] = useState(null);
  const [wiz, setWiz] = useState(null); // { seasons, targets, notes, confirm }
  const [busy, setBusy] = useState(false);
  // The parent's callback changes every render — keep it out of `load`'s deps.
  const statusRef = useRef(onStatus);
  statusRef.current = onStatus;

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/platform-years');
      setD(data);
      const cur = data.years.find(y => y.year === data.active);
      setGoals(Object.fromEntries(TARGETS.map(([k]) => [k, cur?.targets?.[k] ?? ''])));
      statusRef.current?.({ overdue: data.overdue, canStartNext: data.canStartNext, next: data.next, active: data.active });
    } catch (err) { toast.error(errText(err, 'تعذّر تحميل بيانات العام')); setD(x => x || { error: true }); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const archived = useMemo(() => (d?.years || []).filter(y => y.status === 'archived'), [d]);
  if (!d) return <div className="tk mh ya" data-theme={theme} dir="rtl"><div className="mh-skel"><i /><i /><i /></div></div>;
  if (d.error) return <div className="tk mh ya" data-theme={theme} dir="rtl"><div className="tk-note red">تعذّر تحميل بيانات العام.</div></div>;

  const s = d.live;
  const cur = d.years.find(y => y.year === d.active) || { targets: {} };
  const t = cur.targets || {};
  const run = async (fn, okText) => {
    setBusy(true);
    try { const { data } = await fn(); toast.success(data?.messageAr || okText); await load(); setBusy(false); return data; } catch (err) { toast.error(errText(err, 'تعذّر الحفظ')); setBusy(false); return null; }
  };
  const suggest = () => Object.fromEntries(TARGETS.map(([k, , get]) => { const v = Number(get(s) || 0); return [k, v ? String(Math.ceil((v * 1.1) / 5) * 5) : '']; }));
  const openWizard = () => setWiz({ seasons: { mawhba: !d.seasons.mawhba, summer: !d.seasons.summer }, targets: Object.fromEntries(TARGETS.map(([k]) => [k, ''])), notes: '', confirm: '' });
  const startNext = async () => {
    const targets = Object.fromEntries(Object.entries(wiz.targets).filter(([, v]) => Number(v) > 0).map(([k, v]) => [k, Number(v)]));
    const data = await run(() => api.post('/platform-years/start', { confirm: wiz.confirm, targets, seasons: wiz.seasons, notes: wiz.notes }), 'بدأ العام الجديد');
    if (data) setWiz(null);
  };
  const openCount = (d.open || []).reduce((a, x) => a + x.count, 0);

  return (
    <div className="tk mh ya" data-theme={theme} dir="rtl">
      <div className="mh-hero">
        <div>
          <small>العام الحالي في المنصة</small>
          <h2>عام {d.active}</h2>
          <p>أرقام العام مباشرة من كل الخدمات، مقابل أهدافه. ومن 1 ديسمبر تبدأ العام التالي: يُؤرشف هذا العام بتقريره السنوي — دون حذف أي بيانات — وتبدأ أرقام العام الجديد من الصفر بإعدادات وأهداف جديدة.</p>
        </div>
        <div className="ya-hero-tools">
          <button type="button" className="tk-btn sm" onClick={() => printHtml(`/platform-years/${d.active}/report`)}>🖨 تقرير {d.active} حتى الآن</button>
          <button type="button" className="tk-btn sm" onClick={() => downloadPdf(`/platform-years/${d.active}/report?format=pdf`, `التقرير السنوي ${d.active}.pdf`)}>⬇ PDF</button>
        </div>
      </div>

      {d.overdue && <div className="tk-note amber ya-note"><div><b>بدأ عام {d.calendarYear} في التقويم والمنصة ما زالت على عام {d.active}</b>أرقام «هذه السنة» ما زالت لعام {d.active} — أرشفه وابدأ عام {d.next} من «بدء عام {d.next}» في الأسفل.</div></div>}
      {d.canUndo && canStart && (
        <div className="tk-note cyan ya-undo">
          <div><b>بدأ عام {d.active} — يمكنك التراجع</b>إن بدأته بالخطأ يعود عام {d.active - 1} عامًا نشطًا (يُتاح التراجع قبل بداية العام في التقويم أو خلال 7 أيام).</div>
          <button type="button" className="tk-btn sm ghost" disabled={busy} onClick={() => window.confirm(`التراجع عن بدء عام ${d.active} والعودة إلى عام ${d.active - 1}؟`) && run(() => api.post('/platform-years/undo'), 'تم التراجع')}>↩ التراجع عن بدء {d.active}</button>
        </div>
      )}

      <div className="mh-kpis">
        <Kpi label="تسجيل وطلب في كل الخدمات" value={s.total} goal={t.registrations} tone="info" />
        <Kpi label="مستفيد سجّل في الأقسام" value={s.beneficiaries} goal={t.beneficiaries} tone="info" />
        <Kpi label={`ورشة منفذة (${int(s.workshops?.completed)} مكتملة)`} value={s.workshops?.held} goal={t.workshops} tone="good" />
        <Kpi label="متدرب في الورش" value={s.workshops?.students} goal={t.students} tone="good" />
        <Kpi label="زيارة لفاب لاب" value={s.visits} goal={t.visits} />
        <Kpi label="مشروعًا مدعومًا قُبل" value={s.projects?.approved} goal={t.projects} tone="warn" />
        <Kpi label="قصة نجاح" value={s.projects?.success} goal={t.successStories} tone="warn" />
        <Kpi label="طلب طباعة ثلاثية الأبعاد" value={s.services?.print3d?.requests} goal={t.print3d} />
      </div>

      <section className="mh-panel ya-panel" aria-labelledby="ya-months-h">
        <header className="ya-panel-h"><h3 id="ya-months-h">النشاط الشهري — {d.active}</h3><small>كل التسجيلات والطلبات في الخدمات</small></header>
        <MonthBars months={s.months} year={d.active} calendarYear={d.calendarYear} />
      </section>

      <div className="mh-grid">
        <section className="mh-panel ya-panel" aria-labelledby="ya-mod-h">
          <header className="ya-panel-h"><h3 id="ya-mod-h">الخدمات خلال العام</h3><small>والإجمالي التراكمي</small></header>
          <div className="ya-table-wrap">
            <table className="ya-table">
              <thead><tr><th>الخدمة</th><th>{d.active}</th><th>الإجمالي</th></tr></thead>
              <tbody>{s.modules.slice().sort((a, b) => b.year - a.year).map(m => <tr key={m.key}><td>{m.ar}</td><td>{int(m.year)}</td><td>{int(m.upto)}</td></tr>)}</tbody>
            </table>
          </div>
        </section>
        <section className="mh-panel ya-panel" aria-labelledby="ya-open-h">
          <header className="ya-panel-h"><h3 id="ya-open-h">المفتوح الآن</h3><small>ينتقل كما هو إلى العام التالي</small></header>
          {(d.open || []).length ? (
            <ul className="ya-open">{d.open.map(o => <li key={o.key}><span>{o.ar}</span><b>{int(o.count)}</b></li>)}</ul>
          ) : <div className="mh-empty">لا توجد طلبات مفتوحة</div>}
          <div className="ya-mini">
            <div><small>دعم المشاريع</small><b>{int(s.projects?.requests)}</b><span>طلب · {int(s.projects?.approved)} مقبول · المصروف {int(s.projects?.spent)} ر.س</span></div>
            <div><small>المتجر</small><b>{int(s.services?.store?.orders)}</b><span>طلب · {int(s.services?.store?.completed)} مكتمل</span></div>
          </div>
        </section>
      </div>

      {/* The year's goals */}
      <section className="mh-panel ya-panel" aria-labelledby="ya-goals-h">
        <header className="ya-panel-h"><h3 id="ya-goals-h">🎯 أهداف عام {d.active}</h3><small>اختيارية — تظهر نسبة التحقق على البطاقات وفي التقرير السنوي</small></header>
        <div className="ya-goals">
          {TARGETS.map(([k, label, get]) => (
            <label key={k} className="ya-field"><span>{label}</span>
              <input className="tk-in" type="number" min={0} dir="ltr" value={goals?.[k] ?? ''} placeholder={`المحقق ${int(get(s))}`} onChange={(e) => setGoals(g => ({ ...g, [k]: e.target.value }))} />
            </label>
          ))}
        </div>
        <div className="ya-actions">
          <button type="button" className="tk-btn sm primary" disabled={busy} onClick={() => run(() => api.put(`/platform-years/${d.active}`, { targets: Object.fromEntries(Object.entries(goals).map(([k, v]) => [k, Number(v) || 0])) }), 'حُفظت الأهداف')}>حفظ الأهداف</button>
        </div>
      </section>

      {/* Start the next year */}
      <section className={`mh-panel ya-panel ya-next ${d.canStartNext ? 'is-ready' : ''}`} aria-labelledby="ya-next-h">
        <header className="ya-panel-h"><h3 id="ya-next-h">📦 بدء عام {d.next}</h3><small>{d.canStartNext ? `أرشفة عام ${d.active} وبدء عام ${d.next}` : d.startWhy}</small></header>
        {!d.canStartNext && <div className="tk-note">{d.startWhy} — حتى ذلك الحين تابع أرقام العام وأهدافه من الأعلى.</div>}
        {d.canStartNext && !wiz && (
          <div className="ya-next-intro">
            <ul className="ya-facts">
              <li><b>✓</b>تبقى كل البيانات كما هي: المستفيدون، الطلبات، الورش، المشاريع، الملفات والحسابات — لا يُحذف شيء.</li>
              <li><b>✓</b>تُحفظ أرقام عام {d.active} في الأرشيف مع تقريرها السنوي{d.calendarYear === d.active ? `، وتُحدَّث تلقائيًا بعد 31 ديسمبر لتشمل آخر أيام العام` : ''}.</li>
              <li><b>✓</b>تبدأ الأرقام والإحصائيات من الصفر لعام {d.next} في كل المنصة: صفحة المدير، ولوحة الأدمن، ولوحات الموظفين، وإدارة المشاريع — بأهداف جديدة.</li>
              <li><b>✓</b>لا تُغلق أي صفحة: الاعتمادات والطلبات الجارية ({int(openCount)})، والحقائب التدريبية قيد الاعتماد، وقصص النجاح تبقى كما هي وتُستكمل في عام {d.next}.</li>
              <li><b>✓</b>حدّ طلبات دعم المشاريع (طلب في السنة لكل شخص) يبدأ من جديد مع السنة الميلادية تلقائيًا، والترقيم يستمر بلا تكرار.</li>
            </ul>
            {canStart
              ? <button type="button" className="tk-btn primary" onClick={openWizard}>ابدأ إعداد عام {d.next}</button>
              : <div className="tk-note">بدء العام الجديد من صلاحية المدير فقط.</div>}
          </div>
        )}
        {wiz && canStart && (
          <div className="ya-wizard">
            <div className="ya-step">
              <h4><span>1</span>المواسم</h4>
              <label className={`ya-check ${d.seasons.mawhba ? 'is-off' : ''}`}><input type="checkbox" disabled={d.seasons.mawhba} checked={!d.seasons.mawhba && wiz.seasons.mawhba} onChange={(e) => setWiz(w => ({ ...w, seasons: { ...w.seasons, mawhba: e.target.checked } }))} /> إنشاء موسم «موهبة {d.next}» {d.seasons.mawhba && <small>— موجود مسبقًا</small>}</label>
              <label className={`ya-check ${d.seasons.summer ? 'is-off' : ''}`}><input type="checkbox" disabled={d.seasons.summer} checked={!d.seasons.summer && wiz.seasons.summer} onChange={(e) => setWiz(w => ({ ...w, seasons: { ...w.seasons, summer: e.target.checked } }))} /> إنشاء موسم «صيف فاب لاب {d.next}» {d.seasons.summer && <small>— موجود مسبقًا</small>}</label>
              <small className="ya-hint">تُنشأ المواسم غير مفعّلة — فعّلها من صفحتي موهبة والفاب لاب الصيفي عند بدايتها، فتبقى قوائم {d.active} محفوظة في مواسمها.</small>
            </div>
            <div className="ya-step">
              <h4><span>2</span>أهداف عام {d.next} <small>(اختيارية)</small></h4>
              <button type="button" className="tk-btn sm ghost" onClick={() => setWiz(w => ({ ...w, targets: suggest() }))}>✨ اقتراح من أرقام {d.active} (+10%)</button>
              <div className="ya-goals">
                {TARGETS.map(([k, label, get]) => (
                  <label key={k} className="ya-field"><span>{label}</span>
                    <input className="tk-in" type="number" min={0} dir="ltr" value={wiz.targets[k]} placeholder={`${d.active}: ${int(get(s))}`} onChange={(e) => setWiz(w => ({ ...w, targets: { ...w.targets, [k]: e.target.value } }))} />
                  </label>
                ))}
              </div>
              <label className="ya-field"><span>ملاحظات العام الجديد</span>
                <textarea className="tk-in" rows={2} value={wiz.notes} onChange={(e) => setWiz(w => ({ ...w, notes: e.target.value }))} placeholder={`توجهات عام ${d.next}، ما يُركّز عليه…`} />
              </label>
            </div>
            <div className="ya-step">
              <h4><span>3</span>التأكيد</h4>
              <label className="ya-field"><span>اكتب <b dir="ltr">{d.active}</b> للتأكيد</span>
                <input className="tk-in ya-confirm" dir="ltr" inputMode="numeric" value={wiz.confirm} onChange={(e) => setWiz(w => ({ ...w, confirm: e.target.value }))} />
              </label>
              <div className="ya-actions">
                <button type="button" className="tk-btn primary" disabled={busy || wiz.confirm.trim() !== String(d.active)} onClick={startNext}>{busy ? 'جارٍ الأرشفة…' : `📦 أرشفة ${d.active} وبدء ${d.next}`}</button>
                <button type="button" className="tk-btn ghost" disabled={busy} onClick={() => setWiz(null)}>إلغاء</button>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* The archive */}
      <section className="mh-panel ya-panel" aria-labelledby="ya-arch-h">
        <header className="ya-panel-h"><h3 id="ya-arch-h">📚 أرشيف الأعوام</h3><small>{archived.length ? `${archived.length} ${archived.length === 1 ? 'عام' : 'أعوام'}` : 'يظهر هنا كل عام بعد أرشفته'}</small></header>
        {archived.length ? (
          <div className="ya-years">
            {archived.map(y => {
              const sn = y.snapshot || {};
              const final = !!(y.finalizedAt || sn.complete);
              return (
                <article key={y.year} className="ya-year">
                  <div className="ya-year-top">
                    <h4>عام {y.year}</h4>
                    <span className={`tk-pill ${final ? 'mint' : 'amber'}`}>{final ? 'أرقام نهائية' : `حتى ${fmt(sn.takenAt)}`}</span>
                  </div>
                  <div className="ya-year-nums">
                    <div><b>{int(sn.total)}</b><small>تسجيل وطلب</small></div>
                    <div><b>{int(sn.beneficiaries)}</b><small>مستفيد</small></div>
                    <div><b>{int(sn.workshops?.held)}</b><small>ورشة</small></div>
                    <div><b>{int(sn.projects?.success)}</b><small>قصة نجاح</small></div>
                  </div>
                  <small className="ya-year-by">أُرشف {fmt(y.archivedAt)}{y.archivedBy ? ` — ${y.archivedBy}` : ''}</small>
                  <div className="ya-actions">
                    <button type="button" className="tk-btn sm" onClick={() => printHtml(`/platform-years/${y.year}/report`)}>🖨 التقرير السنوي</button>
                    <button type="button" className="tk-btn sm ghost" onClick={() => downloadPdf(`/platform-years/${y.year}/report?format=pdf`, `التقرير السنوي ${y.year}.pdf`)}>⬇ PDF</button>
                    <button type="button" className="tk-btn sm ghost" disabled={busy} title="إعادة حساب أرقام العام من بيانات المنصة" onClick={() => run(() => api.post(`/platform-years/${y.year}/refresh`), 'حُدّثت الأرقام')}>↻ تحديث الأرقام</button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : <div className="mh-empty">لا توجد أعوام مؤرشفة بعد — أول أرشيف يكون عند بدء عام {d.next}.</div>}
      </section>
    </div>
  );
};

export default YearArchive;
