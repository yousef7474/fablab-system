import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { Modal } from '../TrainingKits/KitParts';
import { errorText, downloadFile } from '../TrainingKits/kitApi';
import { sectionAr } from './planModel';
import '../TrainingKits/TrainingKits.css';
import './Plans.css';

// «سير الخطة» and «التقرير الشهري».
//
// The month of an employee's approved execution plans: a timeline of the
// phases and their work sessions, with the targets added on top of the
// approved plan (تكليفات إضافية — PlanDisruption, with their effect:
// ترحيل / تعثر) laid over the days they took — the plan stays, the overlay
// shows what pushed it. An added target is ticked done here or in the
// report. At month end the same board becomes the monthly report: the
// executed targets (the plan's phases, then the added ones, with the
// phases each added target stalled or postponed), the assigned tasks and
// extra work (who assigned it + proof).
//
// scope 'mine' — the employee (editable); 'pm' / 'admin' — read-only, with
// an employee picker.

const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const EFFECT = { postponed: 'ترحيل (تأجيل)', stalled: 'تعثر', none: 'لم تتأثر الخطة' };
const EFFECT_TONE = { postponed: 'amber', stalled: 'red', none: 'muted' };
const WD = ['ح', 'ن', 'ث', 'ر', 'خ', 'ج', 'س'];
const uid = () => Math.random().toString(36).slice(2, 10);
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtDay = (d) => { try { return new Date(`${d}T12:00:00`).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'short' }); } catch { return d; } };
const fmtRange = (a, b) => (!b || a === b ? fmtDay(a) : `${fmtDay(a)} – ${fmtDay(b)}`);
const size = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const base = (scope) => `/plan-progress/${scope}`;

const emptyItems = () => ({ phases: {}, disruptions: {}, tasks: {} });
// «تسبب في تعثر: «المرحلة» — المستهدف» for an added target.
const hitNames = (d) => (d.affected || []).map(a => `«${a.phaseTask || 'مرحلة'}»${a.targetName ? ` — المستهدف «${a.targetName}»` : ''}`).join('، ');
const impactText = (d) => (d.effect === 'none' || !(d.affected || []).length ? 'لم تتأثر الخطة'
  : `${d.effect === 'stalled' ? 'تسبب في تعثر' : 'تسبب في ترحيل'} ${hitNames(d)}${d.effect === 'postponed' && d.postponedTo ? ` — إلى ${fmtDay(d.postponedTo)}` : ''}`);

// openAdd { year, month } — open «إضافة مستهدف فوق الخطة» on that month
// (from an approved plan's view).
const PlanProgress = ({ api, scope = 'mine', theme = 'dark', initialView = 'progress', openAdd = null }) => {
  const now = new Date();
  const [ym, setYm] = useState({ year: now.getFullYear(), month: now.getMonth() + 1 });
  const [view, setView] = useState(initialView);
  const [employees, setEmployees] = useState(null);
  const [empId, setEmpId] = useState('');
  const [board, setBoard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(null); // disruption being added / edited
  const mine = scope === 'mine';

  const load = useCallback(async () => {
    if (!mine && !empId) { setBoard(null); setLoading(false); return; }
    setLoading(true);
    try {
      const { data } = await api.get(`${base(scope)}/month`, { params: { ...ym, ...(mine ? {} : { employeeId: empId }) } });
      setBoard(data);
    } catch (err) { toast.error(errorText(err, 'تعذّر تحميل الخطة')); setBoard(null); }
    finally { setLoading(false); }
  }, [api, scope, mine, ym, empId]);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (mine) return;
    api.get(`${base(scope)}/employees`, { params: ym })
      .then(({ data }) => {
        const list = data.employees || [];
        setEmployees(list);
        setEmpId(cur => cur || (list.find(e => e.phases || e.report) || list[0] || {}).employeeId || '');
      })
      .catch(err => toast.error(errorText(err, 'تعذّر تحميل الموظفين')));
  }, [api, scope, mine, ym]);

  // Opened from an approved plan: its month, then the add form.
  const pendingAdd = useRef(false);
  useEffect(() => {
    if (!openAdd || !mine) return;
    setView('progress');
    setYm({ year: openAdd.year, month: openAdd.month });
    pendingAdd.current = true;
  }, [openAdd, mine]);
  useEffect(() => {
    if (pendingAdd.current && board && !loading && board.month.year === ym.year && board.month.month === ym.month) {
      pendingAdd.current = false;
      setForm({});
    }
  }, [board, loading, ym]);

  // Tick an added target done (the report's item, saved at once).
  const markAdded = async (d, done) => {
    const r = board.report || {};
    const items = { ...emptyItems(), ...(r.items || {}) };
    items.disruptions = { ...items.disruptions, [d.disruptionId]: { note: '', files: [], ...(items.disruptions[d.disruptionId] || {}), done } };
    try {
      const { data } = await api.put('/plan-progress/mine/report', { year: board.month.year, month: board.month.month, items, extras: r.extras || [], summary: r.summary || '' });
      setBoard(b => ({ ...b, report: data }));
      toast.success(done ? `عُلّم «${d.title}» منفّذًا — ويظهر كذلك في التقرير الشهري` : 'أُلغي تعليم التنفيذ');
    } catch (err) { toast.error(errorText(err, 'تعذّر الحفظ')); }
  };

  const shift = (d) => setYm(({ year, month }) => {
    const m = month + d;
    return m < 1 ? { year: year - 1, month: 12 } : m > 12 ? { year: year + 1, month: 1 } : { year, month: m };
  });

  return (
    <div className="tk pp" data-theme={theme} dir="rtl">
      <div className="pp-bar">
        <div className="tk-tabs" role="tablist" aria-label="عرض">
          <button type="button" role="tab" aria-selected={view === 'progress'} onClick={() => setView('progress')}>📈 سير الخطة</button>
          <button type="button" role="tab" aria-selected={view === 'report'} onClick={() => setView('report')}>📊 التقرير الشهري</button>
        </div>
        <div className="pp-month" role="group" aria-label="الشهر">
          <button type="button" className="tk-btn sm icon" onClick={() => shift(-1)} aria-label="الشهر السابق">›</button>
          <b>{MONTHS[ym.month - 1]} {ym.year}</b>
          <button type="button" className="tk-btn sm icon" onClick={() => shift(1)} aria-label="الشهر التالي">‹</button>
        </div>
        {!mine && employees && (
          <select className="tk-in pp-emp" value={empId} onChange={(e) => setEmpId(e.target.value)} aria-label="الموظف">
            {employees.map(e => (
              <option key={e.employeeId} value={e.employeeId}>
                {e.name}{e.phases ? ` — ${e.phases} مرحلة` : ''}{e.report ? (e.report.status === 'submitted' ? ' · التقرير مرفوع ✓' : ' · التقرير مسودة') : ''}
              </option>
            ))}
          </select>
        )}
      </div>

      {!mine && employees && <EmployeeStrip list={employees} value={empId} onPick={setEmpId} />}

      {loading ? <div className="tk-doc-loading">جارٍ التحميل…</div> : !board ? (
        <p className="tk-empty">{mine ? 'تعذّر التحميل' : 'اختر موظفًا'}</p>
      ) : view === 'progress' ? (
        <Progress board={board} mine={mine} onAdd={(preset) => setForm(preset || {})} onEdit={(d) => setForm(d)} onDeleted={load} onMark={markAdded} api={api} />
      ) : (
        <Report key={`${board.employee.employeeId}-${ym.year}-${ym.month}`} api={api} scope={scope} board={board} mine={mine} onSaved={(report) => setBoard(b => ({ ...b, report }))} />
      )}

      {form && mine && board && (
        <DisruptionForm api={api} board={board} initial={form} onClose={() => setForm(null)} onSaved={() => { setForm(null); load(); }} />
      )}
    </div>
  );
};

// ─────────────── PM / manager: the employees of the month ───────────────

const EmployeeStrip = ({ list, value, onPick }) => {
  const active = list.filter(e => e.phases || e.report || e.disruptions);
  if (!active.length) return <p className="tk-muted-s">لا توجد خطط معتمدة أو تقارير لأي موظف في هذا الشهر.</p>;
  return (
    <div className="pp-strip">
      {active.map(e => (
        <button type="button" key={e.employeeId} className={`pp-emp-card${e.employeeId === value ? ' on' : ''}`} onClick={() => onPick(e.employeeId)} aria-pressed={e.employeeId === value}>
          <b>{e.name}</b>
          <span>{sectionAr(e.section)}</span>
          <span className="pp-emp-stats">
            <span>{e.phases} مرحلة</span>
            {e.disruptions > 0 && <span className="tk-pill amber">{e.disruptions} مُضافة</span>}
            {e.report ? <span className={`tk-pill ${e.report.status === 'submitted' ? 'mint' : 'muted'}`}>{e.report.status === 'submitted' ? 'التقرير مرفوع' : 'تقرير مسودة'}</span> : <span className="tk-pill muted">لا تقرير</span>}
          </span>
        </button>
      ))}
    </div>
  );
};

// ─────────────── سير الخطة ───────────────

const daysOf = (m) => {
  const out = [];
  const n = new Date(m.year, m.month, 0).getDate();
  for (let d = 1; d <= n; d++) out.push(`${m.year}-${String(m.month).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  return out;
};
const wday = (d) => new Date(`${d}T12:00:00`).getDay();

const Progress = ({ board, mine, onAdd, onEdit, onDeleted, onMark, api }) => {
  const days = useMemo(() => daysOf(board.month), [board.month]);
  const n = days.length;
  const col = (d) => Math.max(1, Math.min(n, days.indexOf(d) + 1 || (d < days[0] ? 1 : n)));
  const sessionsOf = (key) => board.sessions.filter(s => s.key === key);
  const disOf = (key) => board.disruptions.filter(d => (d.affected || []).some(a => `${a.planId}:${a.phaseId}` === key));
  const extras = board.sessions.filter(s => s.kind === 'extra');
  const displaced = board.sessions.filter(s => s.displacedBy).length;
  const undocumented = board.tasks.filter(t => !t.documented);
  const totalSessions = board.sessions.filter(s => s.kind === 'session').length;
  const doneAdded = (d) => !!board.report?.items?.disruptions?.[d.disruptionId]?.done;

  const del = async (d) => {
    if (!window.confirm(`حذف «${d.title}» من المستهدفات المُضافة؟ تعود جلسات الخطة المتأثرة إلى مكانها.`)) return;
    try { await api.delete(`/plan-progress/mine/disruptions/${d.disruptionId}`); toast.success('حُذفت'); onDeleted(); }
    catch (err) { toast.error(errorText(err, 'تعذّر الحذف')); }
  };

  return (
    <div className="pp-body">
      <div className="pp-kpis">
        <div className="tk-tile"><span>مراحل الخطة هذا الشهر</span><b>{board.phases.length}</b></div>
        <div className="tk-tile"><span>جلسات عمل على الجدول</span><b>{totalSessions}{displaced > 0 && <small>· {displaced} مؤجلة</small>}</b></div>
        <div className="tk-tile pp-amber"><span>مستهدفات مُضافة بعد الاعتماد</span><b>{board.disruptions.length}{board.disruptions.length > 0 && <small>· {board.disruptions.filter(doneAdded).length} منفّذ</small>}</b></div>
        <div className="tk-tile"><span>مهام مسندة هذا الشهر</span><b>{board.tasks.length}{undocumented.length > 0 && <small>· {undocumented.length} غير موثقة</small>}</b></div>
      </div>

      <div className="tk-panel">
        <div className="tk-panel-head">
          <h4 className="tk-panel-title">الخطة على أيام الشهر</h4>
          <p className="tk-panel-note">الشريط = فترة المرحلة · المربع = جلسة عمل · المخطط بالأصفر = مستهدف مُضاف غطّى الخطة</p>
        </div>
        {!board.phases.length && !board.disruptions.length ? (
          <p className="tk-empty">{mine ? 'لا توجد مراحل معتمدة في هذا الشهر. تظهر الخطة هنا بعد اعتمادها النهائي من المدير.' : 'لا توجد مراحل معتمدة لهذا الموظف في هذا الشهر.'}</p>
        ) : (
          <div className="pp-gantt" style={{ '--n': n }} role="table" aria-label="الخطة على أيام الشهر">
            <div className="pp-g-row pp-g-head" role="row">
              <span className="pp-g-lbl" role="columnheader">المرحلة</span>
              <span className="pp-g-days" aria-hidden="true">
                {days.map(d => <span key={d} className={`${[5, 6].includes(wday(d)) ? 'we' : ''}${d === board.today ? ' today' : ''}`}><i>{WD[wday(d)]}</i>{Number(d.slice(8))}</span>)}
              </span>
            </div>
            {board.disruptions.length > 0 && (
              <div className="pp-g-row pp-g-dis" role="row">
                <span className="pp-g-lbl" role="cell"><b>⚠ مستهدفات مُضافة</b><small>فوق الخطة المعتمدة</small></span>
                <span className="pp-g-track" role="cell">
                  {board.disruptions.map((d, k) => (
                    <span key={d.disruptionId} className={`pp-g-ov ${d.effect}`} style={{ gridColumn: `${col(d.startDate)} / ${col(d.endDate || d.startDate) + 1}`, gridRow: (k % 3) + 1 }}
                      title={`${d.title} — كلّفه: ${d.assignedBy}\nالسبب: ${d.reason}\n${EFFECT[d.effect]}`}>{d.title}</span>
                  ))}
                </span>
              </div>
            )}
            {board.phases.map(p => {
              const ss = sessionsOf(p.key);
              const over = disOf(p.key);
              return (
                <div className="pp-g-row" role="row" key={p.key}>
                  <span className="pp-g-lbl" role="cell">
                    <b>{p.phaseTask || 'مرحلة'}</b>
                    <small>{p.targetName}{p.planNumber != null ? ` · EP-${String(p.planNumber).padStart(3, '0')}` : ''}</small>
                  </span>
                  <span className="pp-g-track" role="cell">
                    <span className="pp-g-bar" style={{ gridColumn: `${col(p.start)} / ${col(p.end) + 1}` }} title={`${fmtRange(p.start, p.end)}${p.criterion ? ` — ${p.criterion}` : ''}`} />
                    {over.map(d => (
                      <span key={d.disruptionId} className={`pp-g-hatch ${d.effect}`} style={{ gridColumn: `${col(d.startDate)} / ${col(d.endDate || d.startDate) + 1}` }} title={`${d.effect === 'stalled' ? 'تعثرت' : 'رُحّلت'} بسبب المستهدف المُضاف «${d.title}»`} />
                    ))}
                    {ss.map(s => (
                      <span key={s.sessionId} className={`pp-g-ses${s.displacedBy ? ' off' : ''}`} style={{ gridColumn: `${col(s.date)} / span 1` }}
                        title={`${fmtDay(s.date)} ${s.from}–${s.to}${s.displacedBy ? ' — مؤجلة بسبب مستهدف مُضاف' : ''}`} />
                    ))}
                  </span>
                </div>
              );
            })}
            {extras.length > 0 && (
              <div className="pp-g-row" role="row">
                <span className="pp-g-lbl" role="cell"><b>وقت محجوز لأعمال مُضافة</b></span>
                <span className="pp-g-track" role="cell">
                  {extras.map(s => <span key={s.sessionId} className="pp-g-ses extra" style={{ gridColumn: `${col(s.date)} / span 1` }} title={`${s.title} — ${fmtDay(s.date)} ${s.from}–${s.to}`} />)}
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="tk-panel">
        <div className="tk-panel-head">
          <div>
            <h4 className="tk-panel-title">المستهدفات المُضافة بعد اعتماد الخطة (تكليفات إضافية)</h4>
            <p className="tk-panel-note">تكليف أو عمل طُلب أثناء الشهر: يظهر فوق الخطة، ويُذكر تلقائيًا في التقرير الشهري ضمن المستهدفات المنفذة ومعه ما تعثر أو رُحّل بسببه.</p>
          </div>
          {mine && <button type="button" className="tk-btn sm primary" onClick={() => onAdd()}>＋ إضافة مستهدف فوق الخطة</button>}
        </div>
        {!board.disruptions.length ? (
          <p className="tk-empty">لا توجد مستهدفات مُضافة في هذا الشهر.{mine ? ' عند تكليفك بعمل إضافي أثناء الشهر أضفه هنا مع من كلّفك وسبب التكليف — تبقى خطتك المعتمدة كما هي ويظهر المستهدف فوقها.' : ''}</p>
        ) : (
          <ul className="pp-dis-list">
            {board.disruptions.map(d => {
              const ok = doneAdded(d);
              return (
                <li key={d.disruptionId} className={`pp-dis ${d.effect}${ok ? ' done' : ''}`}>
                  <div className="pp-dis-top">
                    <b>{d.title}</b>
                    <span className={`tk-pill ${EFFECT_TONE[d.effect]}`}>{EFFECT[d.effect]}</span>
                    {d.taskId && <span className="tk-pill cyan">مهمة مسندة</span>}
                    {mine ? (
                      <label className={`pp-dis-done${ok ? ' on' : ''}`}>
                        <input type="checkbox" checked={ok} onChange={(e) => onMark(d, e.target.checked)} /> {ok ? 'نُفّذ ✓' : 'تم التنفيذ؟'}
                      </label>
                    ) : <span className={`tk-pill ${ok ? 'mint' : 'muted'}`}>{ok ? 'نُفّذ ✓' : 'لم يُعلَّم منفّذًا'}</span>}
                    <span className="pp-dis-when">{fmtRange(d.startDate, d.endDate)}{d.timeFrom ? <> · <bdi dir="ltr">{d.timeFrom}–{d.timeTo}</bdi></> : ''}</span>
                    {mine && (
                      <span className="pp-dis-acts">
                        <button type="button" className="tk-ibtn" onClick={() => onEdit(d)} aria-label="تعديل" title="تعديل">✎</button>
                        <button type="button" className="tk-ibtn danger" onClick={() => del(d)} aria-label="حذف" title="حذف">🗑</button>
                      </span>
                    )}
                  </div>
                  <dl className="pp-dis-dl">
                    <dt>كلّفه</dt><dd>{d.assignedBy}</dd>
                    <dt>سبب التكليف</dt><dd>{d.reason}</dd>
                    <dt>ملاحظة الموظف</dt><dd>{d.note}</dd>
                    {d.effect !== 'none' && (d.affected || []).length > 0 && <><dt>{d.effect === 'stalled' ? 'تسبب في تعثر' : 'تسبب في ترحيل'}</dt><dd>{hitNames(d)}</dd></>}
                    {d.postponedTo && <><dt>رُحّلت إلى</dt><dd>{fmtDay(d.postponedTo)}</dd></>}
                  </dl>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="tk-panel">
        <div className="tk-panel-head">
          <h4 className="tk-panel-title">المهام المسندة هذا الشهر</h4>
          <p className="tk-panel-note">{mine ? 'إن أثّرت مهمة على خطتك فوثّقها كمستهدف مُضاف ليظهر فوق الخطة وفي التقرير.' : 'المهام التي أُسندت للموظف خلال الشهر.'}</p>
        </div>
        {!board.tasks.length ? <p className="tk-empty">لا توجد مهام مسندة في هذا الشهر.</p> : (
          <ul className="pp-task-list">
            {board.tasks.map(t => (
              <li key={t.taskId}>
                <b>{t.title}</b>
                <span className="tk-muted-s">{fmtRange(t.start, t.end)}{t.from ? ` · ${t.from}–${t.to}` : ''}{t.assignedBy ? ` · من ${t.assignedBy}` : ''}</span>
                {t.status === 'completed' && <span className="tk-pill mint">مكتملة</span>}
                {t.documented ? <span className="tk-pill amber">موثقة كمستهدف مُضاف</span> : mine && (
                  <button type="button" className="tk-btn sm" onClick={() => onAdd({
                    taskId: t.taskId, title: t.title, startDate: t.start, endDate: t.end !== t.start ? t.end : '',
                    timeFrom: t.from || '', timeTo: t.to || '', assignedBy: t.assignedBy || ''
                  })}>توثيق كمستهدف مُضاف</button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

// ─────────────── Add / edit a disruption ───────────────

const DisruptionForm = ({ api, board, initial, onClose, onSaved }) => {
  const [f, setF] = useState(() => ({
    title: '', startDate: board.today >= board.month.first && board.today <= board.month.last ? board.today : board.month.first,
    endDate: '', timeFrom: '', timeTo: '', assignedBy: '', reason: '', note: '', effect: 'postponed', postponedTo: '', taskId: null, affected: [],
    ...initial,
    endDate: initial.endDate || '', timeFrom: initial.timeFrom || '', timeTo: initial.timeTo || '', postponedTo: initial.postponedTo || ''
  }));
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const end = f.endDate || f.startDate;
  // Phases running during the disruption's dates come first.
  const phases = useMemo(() => {
    const during = (p) => p.start <= end && p.end >= f.startDate;
    return board.phases.slice().sort((a, b) => Number(during(b)) - Number(during(a)));
  }, [board.phases, f.startDate, end]);
  const picked = (p) => f.affected.some(a => a.planId === p.planId && String(a.phaseId) === String(p.phaseId));
  const toggle = (p) => set('affected', picked(p) ? f.affected.filter(a => !(a.planId === p.planId && String(a.phaseId) === String(p.phaseId))) : [...f.affected, { planId: p.planId, phaseId: p.phaseId }]);

  const save = async () => {
    setSaving(true);
    try {
      const body = { ...f, affected: f.effect === 'none' ? [] : f.affected };
      if (initial.disruptionId) await api.put(`/plan-progress/mine/disruptions/${initial.disruptionId}`, body);
      else await api.post('/plan-progress/mine/disruptions', body);
      toast.success(initial.disruptionId ? 'حُفظ المستهدف المُضاف' : 'أُضيف المستهدف فوق الخطة وأُبلغ مسؤول إدارة المشاريع والمدير');
      onSaved();
    } catch (err) { toast.error(errorText(err, 'تعذّر الحفظ')); }
    finally { setSaving(false); }
  };

  const fld = (label, el, req) => <label className="tk-field"><span className="tk-lbl">{label}{req && <span className="tk-req">*</span>}</span>{el}</label>;
  return (
    <Modal onClose={onClose} labelledBy="pp-dis-h">
      <div className="pp-form">
        <h3 id="pp-dis-h">{initial.disruptionId ? 'تعديل مستهدف مُضاف' : 'إضافة مستهدف فوق الخطة'}</h3>
        <p>لتكليف أو عمل طُلب منك أثناء الشهر بعد اعتماد الخطة. تبقى خطتك المعتمدة كما هي ويظهر هذا المستهدف فوقها في الأيام التي شغلها، ويُذكر تلقائيًا في التقرير الشهري ضمن المستهدفات المنفذة، ومعه المراحل التي تعثرت أو رُحّلت بسببه. جلسات المراحل المختارة في هذه الفترة تُعلَّم مؤجلة ويتحرر وقتها.</p>
        {fld('المستهدف أو العمل المُضاف', <input className="tk-in" value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="مثال: تجهيز زيارة وفد الجامعة" />, 1)}
        <div className="pp-form-2">
          {fld('من تاريخ', <input className="tk-in" type="date" value={f.startDate} onChange={(e) => set('startDate', e.target.value)} />, 1)}
          {fld('إلى تاريخ', <input className="tk-in" type="date" value={f.endDate} min={f.startDate} onChange={(e) => set('endDate', e.target.value)} />)}
          {fld('من الساعة', <input className="tk-in" type="time" value={f.timeFrom} onChange={(e) => set('timeFrom', e.target.value)} />)}
          {fld('إلى الساعة', <input className="tk-in" type="time" value={f.timeTo} onChange={(e) => set('timeTo', e.target.value)} />)}
        </div>
        <p className="tk-muted-s">اترك الوقت فارغًا إن شغل اليوم كله. مع الوقت يُحجز في جدولك ولا تتأثر إلا الجلسات المتداخلة معه.</p>
        {fld('من كلّفك بها', <input className="tk-in" value={f.assignedBy} onChange={(e) => set('assignedBy', e.target.value)} placeholder="الاسم أو المنصب" list="pp-assigners" />, 1)}
        <datalist id="pp-assigners"><option value="المدير" /><option value="مسؤول إدارة المشاريع" /></datalist>
        {fld('سبب التكليف', <textarea className="tk-in" rows={2} value={f.reason} onChange={(e) => set('reason', e.target.value)} />, 1)}
        {fld('ملاحظتك', <textarea className="tk-in" rows={2} value={f.note} onChange={(e) => set('note', e.target.value)} placeholder="أثر المهمة على خطتك وكيف ستعوّض" />, 1)}
        <div className="tk-field">
          <span className="tk-lbl">أثره على مستهدفات الخطة</span>
          <div className="tk-seg" role="radiogroup">
            {Object.entries(EFFECT).map(([k, l]) => <button type="button" key={k} role="radio" aria-checked={f.effect === k} onClick={() => set('effect', k)}>{l}</button>)}
          </div>
        </div>
        {f.effect === 'postponed' && fld('رُحّل المتأثر إلى (اختياري)', <input className="tk-in" type="date" value={f.postponedTo} onChange={(e) => set('postponedTo', e.target.value)} />)}
        {f.effect !== 'none' && (
          <div className="tk-field">
            <span className="tk-lbl">{f.effect === 'stalled' ? 'المراحل التي تعثرت بسببه' : 'المراحل التي رُحّلت بسببه'}<span className="tk-req">*</span></span>
            {!phases.length ? <p className="tk-muted-s">لا توجد مراحل معتمدة في هذا الشهر — اختر «لم تتأثر الخطة».</p> : (
              <div className="pp-checks">
                {phases.map(p => (
                  <label key={p.key} className={picked(p) ? 'on' : ''}>
                    <input type="checkbox" checked={picked(p)} onChange={() => toggle(p)} />
                    <span><b>{p.phaseTask}</b><small>{p.targetName} · {fmtRange(p.start, p.end)}</small></span>
                  </label>
                ))}
              </div>
            )}
          </div>
        )}
        <div className="tk-modal-actions">
          <button type="button" className="tk-btn ghost" onClick={onClose}>إلغاء</button>
          <button type="button" className="tk-btn primary" onClick={save} disabled={saving}>{saving ? 'جارٍ الحفظ…' : 'حفظ'}</button>
        </div>
      </div>
    </Modal>
  );
};

// ─────────────── التقرير الشهري ───────────────

const Report = ({ api, scope, board, mine, onSaved }) => {
  const r = board.report;
  const [items, setItems] = useState(() => ({ ...emptyItems(), ...(r?.items || {}) }));
  const [extras, setExtras] = useState(() => r?.extras || []);
  const [summary, setSummary] = useState(() => r?.summary || '');
  const [files, setFiles] = useState(() => r?.files || []);
  const [state, setState] = useState('idle');
  const [sending, setSending] = useState(false);
  const dirty = useRef(false);
  const timer = useRef(null);
  const latest = useRef({ items, extras, summary });
  latest.current = { items, extras, summary };
  const savedRef = useRef(onSaved);
  savedRef.current = onSaved;
  const m = board.month;
  const fileUrl = (id) => `${base(scope)}/report/files/${id}`;

  const persist = useCallback(async () => {
    if (!dirty.current) return true;
    dirty.current = false;
    setState('saving');
    try {
      const { data } = await api.put('/plan-progress/mine/report', { year: m.year, month: m.month, ...latest.current });
      setState('saved');
      setFiles(data.files || []);
      savedRef.current(data);
      return true;
    } catch (err) {
      dirty.current = true;
      setState('error');
      toast.error(errorText(err, 'تعذّر حفظ التقرير'));
      return false;
    }
  }, [api, m.year, m.month]);
  const persistRef = useRef(persist);
  persistRef.current = persist;
  const touch = () => {
    dirty.current = true;
    setState('dirty');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => persistRef.current(), 1200);
  };
  // Leaving the report (month / view / employee change) saves what is pending.
  useEffect(() => () => { clearTimeout(timer.current); if (dirty.current) persistRef.current(); }, []);

  const mark = (group, key, patch) => {
    if (!mine) return;
    setItems(x => ({ ...x, [group]: { ...x[group], [key]: { done: false, note: '', ...(x[group][key] || {}), ...patch } } }));
    touch();
  };
  const ex = (id, patch) => { setExtras(list => list.map(x => (x.id === id ? { ...x, ...patch } : x))); touch(); };

  const upload = async (x, list) => {
    for (const file of list) {
      if (file.size > 25 * 1024 * 1024) { toast.error(`«${file.name}» أكبر من 25 MB`); continue; }
      try {
        const { data: f } = await api.post('/plan-progress/mine/report/files', file, {
          params: { year: m.year, month: m.month },
          headers: { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name), 'X-File-Type': file.type || 'application/octet-stream' },
          maxBodyLength: Infinity, maxContentLength: Infinity
        });
        setExtras(all => all.map(e => (e.id === x.id ? { ...e, files: [...(e.files || []), f] } : e)));
        dirty.current = true;
      } catch (err) { toast.error(errorText(err, 'تعذّر رفع الملف')); }
    }
    touch();
  };
  const dropFile = (x, f) => {
    ex(x.id, { files: (x.files || []).filter(y => y.fileId !== f.fileId) });
    api.delete(`/plan-progress/mine/report/files/${f.fileId}`).catch(() => {});
  };
  const download = (f) => downloadFile(api, fileUrl(f.fileId), f.name).catch(err => toast.error(errorText(err, 'تعذّر التنزيل')));

  const submit = async () => {
    clearTimeout(timer.current);
    dirty.current = true;
    if (!(await persist())) return;
    setSending(true);
    try {
      const { data } = await api.post('/plan-progress/mine/report/submit', { year: m.year, month: m.month });
      savedRef.current(data);
      toast.success('رُفع التقرير الشهري لمسؤول إدارة المشاريع والمدير');
    } catch (err) { toast.error(errorText(err, 'تعذّر رفع التقرير')); }
    finally { setSending(false); }
  };

  const done = (g, k) => !!items[g]?.[k]?.done;
  const tasks = board.tasks.filter(t => !t.documented);
  const impactOf = (key) => board.disruptions.filter(d => d.effect !== 'none' && (d.affected || []).some(a => `${a.planId}:${a.phaseId}` === key));
  const impacts = board.disruptions.filter(d => d.effect !== 'none' && (d.affected || []).length);
  const stat = {
    phases: board.phases.filter(p => done('phases', p.key)).length,
    dis: board.disruptions.filter(d => done('disruptions', d.disruptionId)).length,
    tasks: tasks.filter(t => done('tasks', t.taskId)).length
  };
  const planPct = board.phases.length ? Math.round((stat.phases / board.phases.length) * 100) : 0;
  const label = `${MONTHS[m.month - 1]} ${m.year}`;

  const print = () => {
    const w = window.open('', '_blank');
    if (!w) { toast.warn('اسمح بالنوافذ المنبثقة للطباعة'); return; }
    w.document.write(reportHtml({ board, items, extras, summary, label, stat, planPct, tasks, impacts }));
    w.document.close();
    setTimeout(() => { try { w.focus(); w.print(); } catch { /* user prints manually */ } }, 400);
  };

  const row = (group, key, title, sub, extra) => {
    const it = items[group]?.[key] || {};
    return (
      <li key={key} className={`pp-rep-item${it.done ? ' done' : ''}`}>
        <label className="pp-rep-ck">
          <input type="checkbox" checked={!!it.done} disabled={!mine} onChange={(e) => mark(group, key, { done: e.target.checked })} />
          <span><b>{title}</b><small>{sub}</small>{extra}</span>
        </label>
        {mine ? (
          <input className="tk-in pp-rep-note" value={it.note || ''} onChange={(e) => mark(group, key, { note: e.target.value })} placeholder={it.done ? 'ما الذي تحقق؟ (اختياري)' : 'سبب عدم الإنجاز (اختياري)'} />
        ) : it.note ? <p className="pp-rep-note-ro">{it.note}</p> : null}
      </li>
    );
  };

  return (
    <div className="pp-body">
      <div className="pp-rep-head">
        <div>
          <h4>التقرير الشهري والمنجزات — {label}</h4>
          <p className="tk-muted-s">
            {board.employee.name} · {sectionAr(board.employee.section)} ·{' '}
            {r?.status === 'submitted' ? <span className="tk-pill mint">مرفوع {r.submittedAt ? fmtDay(String(r.submittedAt).slice(0, 10)) : ''}</span> : <span className="tk-pill muted">{r ? 'مسودة' : 'لم يبدأ'}</span>}
            {mine && <span className="pp-save"> {state === 'saving' ? 'جارٍ الحفظ…' : state === 'saved' ? 'حُفظ ✓' : state === 'dirty' ? 'تعديلات غير محفوظة' : state === 'error' ? 'لم يُحفظ' : ''}</span>}
          </p>
        </div>
        <div className="pp-rep-acts">
          <button type="button" className="tk-btn sm" onClick={print}>🖨 طباعة / PDF</button>
          {mine && <button type="button" className="tk-btn sm primary" onClick={submit} disabled={sending}>{sending ? 'جارٍ الرفع…' : r?.status === 'submitted' ? 'تحديث التقرير المرفوع' : 'رفع التقرير'}</button>}
        </div>
      </div>

      <div className="pp-kpis">
        <div className="tk-tile"><span>إنجاز الخطة</span><b>{planPct}%<small>{stat.phases} من {board.phases.length} مرحلة</small></b></div>
        <div className="tk-tile pp-amber"><span>مستهدفات مُضافة منفذة</span><b>{stat.dis}<small>من {board.disruptions.length}</small></b></div>
        <div className="tk-tile"><span>مهام مسندة منجزة</span><b>{stat.tasks}<small>من {tasks.length}</small></b></div>
        <div className="tk-tile"><span>أعمال إضافية</span><b>{extras.length}</b></div>
      </div>

      <div className="tk-panel">
        <div className="tk-panel-head"><h4 className="tk-panel-title">١. المستهدفات المنفذة</h4><p className="tk-panel-note">علّم ما اكتمل هذا الشهر: مراحل الخطة المعتمدة، والمستهدفات المُضافة بعد اعتمادها.</p></div>
        <h5 className="pp-rep-sub">من الخطة المعتمدة</h5>
        {!board.phases.length ? <p className="tk-empty">لا توجد مراحل معتمدة في هذا الشهر.</p> : (
          <ul className="pp-rep-list">
            {board.phases.map(p => row('phases', p.key, p.phaseTask || 'مرحلة', `${p.targetName || ''} · ${fmtRange(p.start, p.end)}${p.criterion ? ` · معيار الاكتمال: ${p.criterion}` : ''}`,
              impactOf(p.key).map(d => <small key={d.disruptionId} className={`pp-rep-hit ${d.effect}`}>{d.effect === 'stalled' ? '⚠ تعثرت' : '↪ رُحّلت'} بسبب المستهدف المُضاف «{d.title}»{d.effect === 'postponed' && d.postponedTo ? ` — إلى ${fmtDay(d.postponedTo)}` : ''}</small>)))}
          </ul>
        )}
        <h5 className="pp-rep-sub">＋ مُضافة بعد اعتماد الخطة (تكليفات إضافية)</h5>
        {!board.disruptions.length ? <p className="tk-empty">لا توجد مستهدفات مُضافة هذا الشهر — تُضاف من «سير الخطة».</p> : (
          <ul className="pp-rep-list">
            {board.disruptions.map(d => row('disruptions', d.disruptionId, <>{d.title} <span className="tk-pill amber pp-added-tag">مُضاف</span></>, `${fmtRange(d.startDate, d.endDate)} · كلّفه: ${d.assignedBy}`,
              <><small className="pp-rep-why">السبب: {d.reason}</small><small className={`pp-rep-hit ${d.effect}`}>{impactText(d)}</small></>))}
          </ul>
        )}
        {impacts.length > 0 && (
          <div className="tk-note amber pp-impacts">
            <span className="tk-note-ico">⚠</span>
            <div>
              <b>أثر المستهدفات المُضافة على الخطة</b>
              <ul>{impacts.map(d => <li key={d.disruptionId}>«{d.title}» (كلّفه {d.assignedBy}): {impactText(d)}.</li>)}</ul>
            </div>
          </div>
        )}
      </div>

      {tasks.length > 0 && (
        <div className="tk-panel">
          <div className="tk-panel-head"><h4 className="tk-panel-title">٢. المهام المسندة</h4></div>
          <ul className="pp-rep-list">
            {tasks.map(t => row('tasks', t.taskId, t.title, `${fmtRange(t.start, t.end)}${t.assignedBy ? ` · من ${t.assignedBy}` : ''}${t.status === 'completed' ? ' · مكتملة في المهام' : ''}`))}
          </ul>
        </div>
      )}

      <div className="tk-panel">
        <div className="tk-panel-head">
          <h4 className="tk-panel-title">{tasks.length ? '٣' : '٢'}. أعمال إضافية أُنجزت هذا الشهر</h4>
          <p className="tk-panel-note">أعمال خارج الخطة: اذكر من كلّفك وأرفق ما يثبت التنفيذ الكامل.</p>
        </div>
        {!extras.length && <p className="tk-empty">لا توجد أعمال إضافية.</p>}
        <ul className="pp-extras">
          {extras.map((x, k) => (
            <li key={x.id}>
              {mine ? (
                <>
                  <div className="pp-form-2">
                    <label className="tk-field"><span className="tk-lbl">العمل<span className="tk-req">*</span></span><input className="tk-in" value={x.title} onChange={(e) => ex(x.id, { title: e.target.value })} /></label>
                    <label className="tk-field"><span className="tk-lbl">تاريخ التنفيذ</span><input className="tk-in" type="date" value={x.date} min={m.first} max={m.last} onChange={(e) => ex(x.id, { date: e.target.value })} /></label>
                    <label className="tk-field"><span className="tk-lbl">من كلّفك به<span className="tk-req">*</span></span><input className="tk-in" value={x.assignedBy} list="pp-assigners-r" onChange={(e) => ex(x.id, { assignedBy: e.target.value })} /></label>
                    <label className="tk-field"><span className="tk-lbl">سبب التكليف</span><input className="tk-in" value={x.reason} onChange={(e) => ex(x.id, { reason: e.target.value })} /></label>
                  </div>
                  <label className="tk-field"><span className="tk-lbl">وصف مختصر لما نُفّذ</span><textarea className="tk-in" rows={2} value={x.desc} onChange={(e) => ex(x.id, { desc: e.target.value })} /></label>
                </>
              ) : (
                <div className="pp-extra-ro">
                  <b>{x.title}</b>
                  <span className="tk-muted-s">{x.date ? fmtDay(x.date) : ''}{x.assignedBy ? ` · كلّفه: ${x.assignedBy}` : ''}{x.reason ? ` · ${x.reason}` : ''}</span>
                  {x.desc && <p>{x.desc}</p>}
                </div>
              )}
              <div className="pp-proof">
                <span className="tk-lbl">إثبات التنفيذ{mine && <span className="tk-req">*</span>}</span>
                {(x.files || []).map(f => (
                  <span className="tk-chip pp-file" key={f.fileId}>
                    <button type="button" className="pp-file-name" onClick={() => download(f)} title="تنزيل"><bdi>{f.name}</bdi> <small>{size(f.size)}</small></button>
                    {mine && <button type="button" onClick={() => dropFile(x, f)} aria-label={`حذف ${f.name}`}>✕</button>}
                  </span>
                ))}
                {mine && (
                  <label className="tk-btn sm ghost pp-up">📎 إرفاق
                    <input type="file" multiple hidden onChange={(e) => { upload(x, Array.from(e.target.files || [])); e.target.value = ''; }} />
                  </label>
                )}
                {!(x.files || []).length && !mine && <span className="tk-muted-s">لا يوجد</span>}
              </div>
              {mine && <button type="button" className="tk-ibtn danger pp-extra-del" onClick={() => { (x.files || []).forEach(f => api.delete(`/plan-progress/mine/report/files/${f.fileId}`).catch(() => {})); setExtras(l => l.filter(y => y.id !== x.id)); touch(); }} aria-label={`حذف العمل ${k + 1}`} title="حذف">🗑</button>}
            </li>
          ))}
        </ul>
        <datalist id="pp-assigners-r"><option value="المدير" /><option value="مسؤول إدارة المشاريع" /></datalist>
        {mine && <div className="tk-list-foot"><button type="button" className="tk-add" onClick={() => { setExtras(l => [...l, { id: uid(), title: '', desc: '', date: '', assignedBy: '', reason: '', files: [] }]); touch(); }}>＋ إضافة عمل</button></div>}
      </div>

      <div className="tk-panel">
        <div className="tk-panel-head"><h4 className="tk-panel-title">ملخص الشهر</h4></div>
        {mine ? (
          <textarea className="tk-in" rows={3} value={summary} onChange={(e) => { setSummary(e.target.value); touch(); }} placeholder="أبرز المنجزات والتحديات وما يُرحّل للشهر القادم (اختياري)" />
        ) : <p className="pp-rep-note-ro">{summary || '—'}</p>}
        {files.length > 0 && !mine && <p className="tk-muted-s">{files.length} ملف مرفق</p>}
      </div>
    </div>
  );
};

// Printable report (opened in a new window).
const reportHtml = ({ board, items, extras, summary, label, stat, planPct, tasks, impacts }) => {
  const hitOf = (key) => board.disruptions.filter(d => d.effect !== 'none' && (d.affected || []).some(a => `${a.planId}:${a.phaseId}` === key))
    .map(d => `${d.effect === 'stalled' ? 'تعثرت' : 'رُحّلت'} بسبب «${esc(d.title)}»`).join('<br>');
  const ck = (g, k) => (items[g]?.[k]?.done ? '<span class="y">✔ منجز</span>' : '<span class="n">—</span>');
  const note = (g, k) => esc(items[g]?.[k]?.note || '');
  const rows = (list, cells) => list.map(x => `<tr>${cells(x).map(c => `<td>${c}</td>`).join('')}</tr>`).join('');
  return `<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>التقرير الشهري — ${esc(board.employee.name)} — ${esc(label)}</title>
<style>
body{font-family:'Segoe UI',Tahoma,sans-serif;color:#1c2333;margin:28px;font-size:13px}
h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:22px 0 8px;border-bottom:2px solid #c81e25;padding-bottom:4px}
.meta{color:#566;margin-bottom:12px}.kpi{display:flex;gap:10px;flex-wrap:wrap}.kpi div{border:1px solid #dde;border-radius:8px;padding:8px 12px;min-width:120px}
.kpi b{display:block;font-size:18px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #d5d9e2;padding:6px 8px;text-align:right;vertical-align:top}
th{background:#f1f3f7}.y{color:#0f7a43;font-weight:600}.n{color:#999}.sum{white-space:pre-wrap;border:1px solid #dde;border-radius:8px;padding:10px}
h3{font-size:13.5px;margin:14px 0 6px;color:#334}.hit{color:#b45309}.imp{border:1px solid #f3d9a6;background:#fffaf0;border-radius:8px;padding:8px 14px;margin-top:10px}.imp li{margin:3px 0}
.sig{display:flex;justify-content:space-between;margin-top:40px}.sig div{width:30%;border-top:1px solid #999;padding-top:6px;text-align:center;color:#556}
@media print{body{margin:12mm}}
</style></head><body>
<h1>التقرير الشهري والمنجزات — ${esc(label)}</h1>
<div class="meta">الموظف: <b>${esc(board.employee.name)}</b> · القسم: ${esc(sectionAr(board.employee.section))} · فاب لاب الأحساء</div>
<div class="kpi"><div>إنجاز الخطة<b>${planPct}%</b>${stat.phases} من ${board.phases.length} مرحلة</div><div>مستهدفات مُضافة منفذة<b>${stat.dis} / ${board.disruptions.length}</b></div><div>مهام مسندة منجزة<b>${stat.tasks} / ${tasks.length}</b></div><div>أعمال إضافية<b>${extras.length}</b></div></div>
<h2>١. المستهدفات المنفذة</h2>
<h3>من الخطة المعتمدة</h3>
${board.phases.length ? `<table><tr><th>المستهدف</th><th>المرحلة</th><th>الفترة</th><th>معيار الاكتمال</th><th>الحالة</th><th>أثر المستهدفات المُضافة</th><th>ملاحظة</th></tr>${rows(board.phases, p => [esc(p.targetName), esc(p.phaseTask), esc(fmtRange(p.start, p.end)), esc(p.criterion), ck('phases', p.key), `<span class="hit">${hitOf(p.key)}</span>`, note('phases', p.key)])}</table>` : '<p>لا توجد مراحل معتمدة.</p>'}
<h3>مُضافة بعد اعتماد الخطة (تكليفات إضافية)</h3>
${board.disruptions.length ? `<table><tr><th>المستهدف المُضاف</th><th>الفترة</th><th>كلّفه</th><th>سبب التكليف</th><th>الأثر على الخطة</th><th>الحالة</th><th>ملاحظة</th></tr>${rows(board.disruptions, d => [esc(d.title), esc(fmtRange(d.startDate, d.endDate)), esc(d.assignedBy), esc(d.reason), esc(impactText(d)), ck('disruptions', d.disruptionId), note('disruptions', d.disruptionId) || esc(d.note)])}</table>` : '<p>لا توجد.</p>'}
${impacts.length ? `<div class="imp"><b>أثر المستهدفات المُضافة على الخطة</b><ul>${impacts.map(d => `<li>«${esc(d.title)}» (كلّفه ${esc(d.assignedBy)}): ${esc(impactText(d))}.</li>`).join('')}</ul></div>` : ''}
${tasks.length ? `<h2>٢. المهام المسندة</h2><table><tr><th>المهمة</th><th>الفترة</th><th>من</th><th>الحالة</th><th>ملاحظة</th></tr>${rows(tasks, t => [esc(t.title), esc(fmtRange(t.start, t.end)), esc(t.assignedBy || ''), ck('tasks', t.taskId), note('tasks', t.taskId)])}</table>` : ''}
<h2>${tasks.length ? '٣' : '٢'}. أعمال إضافية</h2>
${extras.length ? `<table><tr><th>العمل</th><th>التاريخ</th><th>كلّفه</th><th>سبب التكليف</th><th>الوصف</th><th>الإثبات</th></tr>${rows(extras, x => [esc(x.title), esc(x.date ? fmtDay(x.date) : ''), esc(x.assignedBy), esc(x.reason), esc(x.desc), (x.files || []).map(f => esc(f.name)).join('<br>')])}</table>` : '<p>لا توجد.</p>'}
<h2>ملخص الشهر</h2><div class="sum">${esc(summary || '—')}</div>
<div class="sig"><div>الموظف</div><div>مسؤول إدارة المشاريع</div><div>المدير</div></div>
</body></html>`;
};

export default PlanProgress;
