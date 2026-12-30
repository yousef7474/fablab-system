import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { download, printHtml } from '../ProjectSupport/ProjectFinance';
import './WorkshopObjectives.css';

// «تقييم الورشة» of one workshop. After the workshop مسؤول إدارة المشاريع
// and the manager each evaluate it, at the same time and independently:
//   • every detailed objective (from the training kit the workshop was made
//     from — with the outputs that prove it and the result required — or
//     its objectives text): achieved fully / partly / not achieved;
//   • every teaching aid of the kit: used ✓ / not used ✗;
//   • a general comment and recommendations.
// Each sees the other's evaluation; saved on every choice. Once both are
// complete the manager approves — that issues the final result (the
// average of the two scores) and locks the evaluation until the manager
// withdraws the approval. The report prints as HTML / PDF, and the blank
// form as PDF. Others read only.
//   base — '/workshops' (admin / manager) or '/workshops/pm' (the project
//   manager); api — the matching axios instance; onSaved(data) after a
//   save (the board updates its card).

const OPTS = [
  { v: 'full', l: 'تحقق بالكامل', i: '✓' },
  { v: 'partial', l: 'تحقق جزئيًا', i: '◐' },
  { v: 'none', l: 'لم يتحقق', i: '✗' }
];
const AID_OPTS = [
  { v: true, l: 'استُخدمت', i: '✓', c: 'full' },
  { v: false, l: 'لم تُستخدم', i: '✗', c: 'none' }
];
const LABEL = Object.fromEntries(OPTS.map(o => [o.v, o]));
const ROLE_SHORT = { pm: 'إدارة المشاريع', manager: 'المدير' };
const errText = (err, fb) => err?.response?.data?.messageAr || err?.response?.data?.message || fb;
const fmtAt = (iso) => { try { return new Date(iso).toLocaleString('ar-SA-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' }); } catch { return ''; } };
const fmtDay = (iso) => { try { return new Date(iso).toLocaleDateString('ar-SA-u-nu-latn-ca-gregory', { dateStyle: 'medium' }); } catch { return ''; } };
// Arabic number agreement: [one, two, 3–10, 11+]
const count = (n, f) => (n === 1 ? f[0] : n === 2 ? f[1] : `${n} ${n % 100 >= 3 && n % 100 <= 10 ? f[2] : f[3]}`);
const safeName = (s) => String(s || '').replace(/[\\/:*?"<>|]/g, ' ').slice(0, 80);

// One evaluator's line in the summary.
const EvalSum = ({ role, S, mine, hasAids }) => (
  <li className={`wobj-esum ${S.complete ? 'done' : ''}`}>
    <b>{mine ? `تقييمك (${ROLE_SHORT[role]})` : ROLE_SHORT[role]}</b>
    {S.started
      ? (
        <span>
          {S.score != null ? `${S.score}%` : `${S.measured ? `${S.pct}%` : '—'}`}
          <small> · الأهداف ✓{S.full} ◐{S.partial} ✗{S.none}{hasAids ? ` · الوسائل ${S.aids.used}/${S.aids.total}` : ''}{S.pending ? ` · بقي ${S.pending}` : ' · مكتمل'}</small>
        </span>
      )
      : <span className="muted">لم يقيّم بعد</span>}
  </li>
);

export default function WorkshopObjectives({ api, base, workshopId, readOnly: readOnlyProp = false, onSaved }) {
  const [d, setD] = useState(null);
  const [loadErr, setLoadErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState({});
  const [aidNotes, setAidNotes] = useState({});
  const [comment, setComment] = useState('');
  const [apNote, setApNote] = useState('');
  const [acting, setActing] = useState(false);
  const url = `${base}/${workshopId}/objectives`;

  const fill = useCallback((data) => {
    const mine = data.mine;
    setNotes(Object.fromEntries((data.items || []).map(x => [x.id, (mine && x[mine]?.note) || ''])));
    setAidNotes(Object.fromEntries((data.aids || []).map(x => [x.id, (mine && x[mine]?.note) || ''])));
    setComment((mine && data[mine]?.comment) || '');
  }, []);
  const load = useCallback(async () => {
    try {
      const { data } = await api.get(url);
      setD(data); setLoadErr(''); fill(data);
    } catch (err) { setLoadErr(errText(err, 'تعذّر تحميل التقييم')); }
  }, [api, url, fill]);
  useEffect(() => { load(); }, [load]);

  const mine = d?.mine || null;
  const readOnly = readOnlyProp || !d || d.canEdit === false || !mine;
  const other = mine === 'pm' ? 'manager' : mine === 'manager' ? 'pm' : null;

  // Only what changed is sent (the server keeps the rest), and one save at
  // a time, so quick choices never undo each other.
  const queue = useRef(Promise.resolve());
  const pending = useRef(0);
  const save = (body) => {
    pending.current += 1;
    setBusy(true);
    queue.current = queue.current.then(async () => {
      try {
        const { data } = await api.put(url, body);
        if (pending.current === 1) setD(data);
        if (onSaved) onSaved(data);
      } catch (err) {
        toast.error(errText(err, 'تعذّر حفظ التقييم'));
        load();
      } finally {
        pending.current -= 1;
        if (!pending.current) setBusy(false);
      }
    });
  };
  const patch = (list, id, p) => setD(prev => ({ ...prev, [list]: prev[list].map(x => (x.id === id ? { ...x, [mine]: { ...x[mine], ...p } } : x)) }));
  const choose = (id, v) => {
    if (readOnly) return;
    const it = d.items.find(x => x.id === id);
    if (!it) return;
    const status = it[mine].status === v ? null : v;
    patch('items', id, { status });
    save({ items: [{ id, status }] });
  };
  const saveNote = (id) => {
    if (readOnly) return;
    const it = d.items.find(x => x.id === id);
    const note = (notes[id] || '').trim();
    if (!it || (it[mine].note || '') === note) return;
    patch('items', id, { note });
    save({ items: [{ id, status: it[mine].status, note }] });
  };
  const chooseAid = (id, v) => {
    if (readOnly) return;
    const a = d.aids.find(x => x.id === id);
    if (!a) return;
    const used = a[mine].used === v ? null : v;
    patch('aids', id, { used });
    save({ aids: [{ id, used }] });
  };
  const saveAidNote = (id) => {
    if (readOnly) return;
    const a = d.aids.find(x => x.id === id);
    const note = (aidNotes[id] || '').trim();
    if (!a || (a[mine].note || '') === note) return;
    patch('aids', id, { note });
    save({ aids: [{ id, used: a[mine].used, note }] });
  };
  const saveComment = () => {
    if (readOnly || (d[mine]?.comment || '') === comment.trim()) return;
    save({ comment: comment.trim() });
  };
  const act = async (fn, ok) => {
    setActing(true);
    try {
      const { data } = await fn();
      setD(data); fill(data);
      if (onSaved) onSaved(data);
      toast.success(ok);
    } catch (err) { toast.error(errText(err, 'تعذّر الحفظ')); }
    setActing(false);
  };
  const approve = () => act(() => api.post(`${url}/approve`, { note: apNote.trim() }), 'اعتُمد التقييم وصدرت النتيجة النهائية');
  const revoke = () => {
    if (!window.confirm('إلغاء اعتماد التقييم؟ تُفتح البنود للتعديل ولا تظهر النتيجة النهائية حتى يُعتمد من جديد.')) return;
    act(() => api.delete(`${url}/approve`), 'أُلغي الاعتماد — التقييم مفتوح للتعديل');
  };

  const groups = useMemo(() => {
    const out = [];
    (d?.items || []).forEach(x => {
      const key = `${x.goalN || 0}|${x.goal || ''}`;
      let g = out.find(y => y.key === key);
      if (!g) { g = { key, n: x.goalN, goal: x.goal, items: [] }; out.push(g); }
      g.items.push(x);
    });
    return out;
  }, [d]);

  if (loadErr) return <div className="wobj"><p className="wobj-empty">{loadErr}</p></div>;
  if (!d) return <div className="wobj"><p className="wobj-empty">جارٍ تحميل التقييم…</p></div>;
  const F = d.final || {};
  const aids = d.aids || [];
  const hasAids = aids.length > 0;
  const W = d.weights || {};
  // The evaluators in reading order: mine first.
  const order = mine ? [mine, other] : ['pm', 'manager'];
  const report = `${url}/report`;
  const head = readOnly && !d.locked ? 'نتائج تقييم الورشة' : 'تقييم الورشة';

  // One evaluator's line under an item (editable for mine).
  const evalLine = (x, r, kind) => {
    const m = x[r] || {};
    const editable = !readOnly && r === mine;
    const isAid = kind === 'aid';
    return (
      <div key={r} className={`wobj-eval ${editable ? 'mine' : ''}`}>
        <span className="wobj-who">{r === mine ? 'تقييمك' : ROLE_SHORT[r]}</span>
        {editable ? (
          <div className="wobj-opts" role="radiogroup" aria-label={`تقييمك لـ ${x.code}`}>
            {(isAid ? AID_OPTS : OPTS).map(o => {
              const on = isAid ? m.used === o.v : m.status === o.v;
              return (
                <button key={String(o.v)} type="button" role="radio" aria-checked={on}
                  className={`wobj-opt ${isAid ? o.c : o.v} ${on ? 'on' : ''}`} onClick={() => (isAid ? chooseAid(x.id, o.v) : choose(x.id, o.v))}
                  title={on ? 'اضغط مرة أخرى لإلغاء الاختيار' : o.l}>
                  <span aria-hidden="true">{o.i}</span> {o.l}
                </button>
              );
            })}
          </div>
        ) : isAid ? (
          <span className={`wobj-chip ${m.used === true ? 'full' : m.used === false ? 'none' : 'pending'}`}>{m.used === true ? '✓ استُخدمت' : m.used === false ? '✗ لم تُستخدم' : 'لم يقيّم بعد'}</span>
        ) : (
          <span className={`wobj-chip ${m.status || 'pending'}`}>{m.status ? `${LABEL[m.status].i} ${LABEL[m.status].l}` : 'لم يقيّم بعد'}</span>
        )}
        {editable ? (
          <input className="wobj-note" type="text" maxLength={500} value={(isAid ? aidNotes : notes)[x.id] ?? ''}
            onChange={(e) => (isAid ? setAidNotes : setNotes)(n => ({ ...n, [x.id]: e.target.value }))} onBlur={() => (isAid ? saveAidNote(x.id) : saveNote(x.id))}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            placeholder={isAid ? 'ملاحظة (اختياري): كيف استُخدمت، أو ما الذي استُبدلت به' : 'ملاحظة (اختياري): كيف قيس الهدف، أو لماذا لم يتحقق'} aria-label={`ملاحظتك على ${x.code}`} />
        ) : (m.note && <span className="wobj-onote">«{m.note}»</span>)}
      </div>
    );
  };

  return (
    <section className="wobj" aria-label="تقييم الورشة" aria-busy={busy}>
      <header className="wobj-head">
        <div>
          <h4>📏 {head}</h4>
          <p>{readOnly && !mine
            ? 'يقيّم الورشة مسؤول إدارة المشاريع والمدير كلٌّ على حدة: تحقق الأهداف واستخدام الوسائل التعليمية، والنتيجة النهائية متوسط تقييميهما وتصدر باعتماد المدير.'
            : `قيّم كل هدف (تحقق بالكامل / جزئيًا / لم يتحقق)${hasAids ? ' وكل وسيلة تعليمية (استُخدمت / لم تُستخدم)' : ''} — يُحفظ فورًا. يقيّمها ${other === 'manager' ? 'المدير' : 'مسؤول إدارة المشاريع'} أيضًا في الوقت نفسه، ${mine === 'manager' ? 'ثم تعتمد التقييم فتصدر النتيجة النهائية.' : 'ثم يعتمد المدير التقييم فتصدر النتيجة النهائية.'}`}</p>
        </div>
        {d.items.length > 0 && (
          <div className={`wobj-final ${F.approved ? 'ok' : ''}`} title={hasAids ? `نتيجة كل مقيّم = الأهداف ${Math.round((W.objectives || 0) * 100)}% + الوسائل ${Math.round((W.aids || 0) * 100)}%، ثم متوسط المقيّمَين` : 'بالكامل = 1، جزئيًا = ½، لكل مقيّم، ثم متوسط المقيّمَين'}>
            <small>النتيجة النهائية</small>
            {F.approved
              ? <><b>{F.pct}%</b><em>{F.band}</em></>
              : F.stage === 'approval'
                ? <span>بانتظار اعتماد المدير</span>
                : <span>بانتظار {(F.waiting || []).map(r => ROLE_SHORT[r]).join(' و')}</span>}
          </div>
        )}
      </header>
      {d.items.length > 0 && (
        <ul className="wobj-sum" aria-label="ملخص التقييمين">
          {order.map(r => <EvalSum key={r} role={r} S={d[r]} mine={r === mine} hasAids={hasAids} />)}
        </ul>
      )}
      {d.locked && (
        <div className="wobj-approved">
          <b>✓ اعتمد {F.approval?.by || 'المدير'} التقييم{F.approval?.at ? ` في ${fmtDay(F.approval.at)}` : ''}</b>
          {F.approved && <span> — النتيجة النهائية {F.pct}% ({F.band}) · تحقق الأهداف {F.objectivesPct}%{F.aidsPct != null ? ` · استخدام الوسائل ${F.aidsPct}%` : ''}</span>}
          {F.approval?.note && <p>التوصيات: {F.approval.note}</p>}
          {mine && <small> التقييم مقفل بعد الاعتماد{mine === 'manager' ? '' : ' — يلغي المدير الاعتماد عند الحاجة للتعديل'}.</small>}
        </div>
      )}

      {!d.items.length ? (
        <p className="wobj-empty">لا توجد أهداف مسجلة لهذه الورشة — تُؤخذ من الحقيبة التدريبية التي أُنشئت منها، أو من خانة «الأهداف» في بيانات الورشة (هدف في كل سطر).</p>
      ) : (
        <>
          <h5 className="wobj-part">أولًا: تحقق الأهداف <small>{count(d.items.length, ['هدف واحد', 'هدفان', 'أهداف', 'هدفًا'])}</small></h5>
          {groups.map(g => (
            <div key={g.key} className="wobj-group">
              {(g.goal || groups.length > 1) && <p className="wobj-goal"><b>الهدف العام{groups.length > 1 && g.n ? ` ${g.n}` : ''}:</b> {g.goal || '—'}</p>}
              <ol className="wobj-list">
                {g.items.map(x => {
                  const my = mine ? x[mine] : null;
                  const tone = (my && my.status) || (x.avg == null ? '' : x.avg >= 75 ? 'full' : x.avg >= 25 ? 'partial' : 'none');
                  return (
                    <li key={x.id} className={`wobj-item ${tone}`}>
                      <div className="wobj-row">
                        <span className="wobj-code">{x.code}</span>
                        <span className="wobj-text">{x.text}</span>
                        {x.avg != null && <span className="wobj-avg" title="متوسط تقييمي إدارة المشاريع والمدير لهذا الهدف">متوسط {x.avg}%</span>}
                      </div>
                      {(x.outputs?.length > 0 || x.result) && (
                        <p className="wobj-link">
                          {x.outputs?.length > 0 && <span>📦 يُثبته: {x.outputs.join('، ')}</span>}
                          {x.result && <span>🎯 النتيجة المطلوبة: {x.result}</span>}
                        </p>
                      )}
                      <div className="wobj-evals">{order.map(r => evalLine(x, r, 'obj'))}</div>
                    </li>
                  );
                })}
              </ol>
            </div>
          ))}

          {hasAids && (
            <>
              <h5 className="wobj-part">ثانيًا: الوسائل التعليمية وأساليب التقديم <small>{count(aids.length, ['وسيلة واحدة', 'وسيلتان', 'وسائل', 'وسيلة'])} في الحقيبة — هل استخدمها المدرب في تقديم المحتوى؟</small></h5>
              <ol className="wobj-list">
                {aids.map(a => {
                  const my = mine ? a[mine] : null;
                  const tone = my && my.used != null ? (my.used ? 'full' : 'none') : (a.both ? 'full' : '');
                  return (
                    <li key={a.id} className={`wobj-item ${tone}`}>
                      <div className="wobj-row">
                        <span className="wobj-code">{a.code}</span>
                        <span className="wobj-text"><b>{a.title}</b>{a.name && a.name !== a.kind ? <small className="wobj-kind"> — {a.kind}</small> : null}</span>
                        {a.catAr && <span className="wobj-cat">{a.catAr}</span>}
                      </div>
                      <p className="wobj-link">
                        {a.use && <span>🧭 المخطط: {a.use}</span>}
                        {a.objectives?.length > 0 && <span>🎯 تخدم: {a.objectives.join('، ')}</span>}
                      </p>
                      <div className="wobj-evals">{order.map(r => evalLine(a, r, 'aid'))}</div>
                    </li>
                  );
                })}
              </ol>
            </>
          )}

          <h5 className="wobj-part">{hasAids ? 'ثالثًا' : 'ثانيًا'}: الملاحظات العامة والتوصيات</h5>
          {!readOnly && (
            <textarea className="wobj-comment" rows={3} maxLength={3000} value={comment} onChange={(e) => setComment(e.target.value)} onBlur={saveComment}
              placeholder="نقاط القوة، وما يحتاج تحسينًا في تقديم الحقيبة أو الوسائل، والتوصيات للورش القادمة (اختياري)" aria-label="ملاحظاتك العامة" />
          )}
          {order.filter(r => (readOnly || r !== mine) && d[r]?.comment).map(r => (
            <p key={r} className="wobj-ocomment"><b>{ROLE_SHORT[r]}:</b> {d[r].comment}</p>
          ))}
          {readOnly && !order.some(r => d[r]?.comment) && <p className="wobj-empty">لا توجد ملاحظات عامة.</p>}

          {mine === 'manager' && !d.locked && (
            <div className={`wobj-approve ${F.ready ? 'ready' : ''}`}>
              <b>الاعتماد النهائي وإصدار النتيجة</b>
              <ul>
                <li className={d.pm.complete ? 'ok' : ''}>{d.pm.complete ? '✓' : '○'} أكمل مسؤول إدارة المشاريع تقييم كل البنود{d.pm.complete ? '' : ` — بقي ${d.pm.pending}`}</li>
                <li className={d.manager.complete ? 'ok' : ''}>{d.manager.complete ? '✓' : '○'} اكتمل تقييمك لكل البنود{d.manager.complete ? '' : ` — بقي ${d.manager.pending}`}</li>
              </ul>
              {F.ready && <p className="wobj-preview">النتيجة عند الاعتماد: <b>{F.preview}%</b> (متوسط {d.pm.score}% و{d.manager.score}%)</p>}
              <textarea className="wobj-comment" rows={2} maxLength={3000} value={apNote} onChange={(e) => setApNote(e.target.value)} disabled={!F.ready || acting}
                placeholder="التوصيات والتعديلات المطلوبة — تظهر في تقرير التقييم (اختياري)" aria-label="التوصيات عند الاعتماد" />
              <button type="button" className="wobj-btn primary" disabled={!F.ready || acting || busy} onClick={approve}>
                {acting ? 'جارٍ الاعتماد…' : '✓ الاعتماد النهائي وإصدار النتيجة'}
              </button>
            </div>
          )}
          {mine === 'pm' && !d.locked && (
            <p className="wobj-empty">{F.stage === 'approval' ? 'اكتمل التقييمان — بانتظار اعتماد المدير لإصدار النتيجة النهائية.' : 'بعد اكتمال تقييمك وتقييم المدير لكل البنود يعتمد المدير التقييم فتصدر النتيجة النهائية.'}</p>
          )}
        </>
      )}

      <div className="wobj-foot">
        {d.items.length > 0 && (
          <div className="wobj-docs">
            <button type="button" className="wobj-btn" onClick={() => printHtml(api, report, 'جارٍ تجهيز تقرير التقييم…')}>🖨 تقرير التقييم</button>
            <button type="button" className="wobj-btn" onClick={() => download(api, `${report}?format=pdf`, `تقرير تقييم ورشة — ${safeName(d.title)}.pdf`)}>⬇ PDF</button>
            <button type="button" className="wobj-btn ghost" onClick={() => download(api, `${report}?format=pdf&blank=1`, `نموذج تقييم ورشة — ${safeName(d.title)}.pdf`)} title="النموذج فارغًا للتعبئة اليدوية">📄 النموذج فارغًا</button>
          </div>
        )}
        {mine === 'manager' && d.locked && (
          <button type="button" className="wobj-btn ghost" disabled={acting} onClick={revoke}>↺ إلغاء الاعتماد لإعادة التقييم</button>
        )}
      </div>
      {(d.pm?.by || d.manager?.by) && (
        <p className="wobj-by">
          {['pm', 'manager'].filter(r => d[r]?.by).map(r => `${ROLE_SHORT[r]}: ${d[r].by}${d[r].at ? ` (${fmtAt(d[r].at)})` : ''}`).join(' · ')}
        </p>
      )}
    </section>
  );
}
