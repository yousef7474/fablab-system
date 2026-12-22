import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import './WorkshopObjectives.css';

// «قياس تحقق الأهداف» of one workshop. After the workshop مسؤول إدارة
// المشاريع and the manager each mark every detailed objective (from the
// training kit the workshop was made from — with the outputs that prove it
// and the result required — or its objectives text): achieved fully /
// partly / not achieved, with an optional note. Each sees the other's
// marks; the final percentage is the average of the two, once both have
// measured every objective. Saved on every choice. Others read only.
//   base — '/workshops' (admin / manager) or '/workshops/pm' (the project
//   manager); api — the matching axios instance; onSaved(data) after a
//   save (the board updates its card).

const OPTS = [
  { v: 'full', l: 'تحقق بالكامل', i: '✓' },
  { v: 'partial', l: 'تحقق جزئيًا', i: '◐' },
  { v: 'none', l: 'لم يتحقق', i: '✗' }
];
const LABEL = Object.fromEntries(OPTS.map(o => [o.v, o]));
const ROLE_SHORT = { pm: 'إدارة المشاريع', manager: 'المدير' };
const errText = (err, fb) => err?.response?.data?.messageAr || err?.response?.data?.message || fb;
const fmtAt = (iso) => { try { return new Date(iso).toLocaleString('ar-SA-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' }); } catch { return ''; } };

// One evaluator's line in the summary.
const EvalSum = ({ role, S, mine }) => (
  <li className={`wobj-esum ${S.complete ? 'done' : ''}`}>
    <b>{mine ? `تقييمك (${ROLE_SHORT[role]})` : ROLE_SHORT[role]}</b>
    {S.measured > 0
      ? <span>{S.pct}%<small> · ✓{S.full} ◐{S.partial} ✗{S.none}{S.pending ? ` · بقي ${S.pending}` : ''}</small></span>
      : <span className="muted">لم يقيّم بعد</span>}
  </li>
);

export default function WorkshopObjectives({ api, base, workshopId, readOnly: readOnlyProp = false, onSaved }) {
  const [d, setD] = useState(null);
  const [loadErr, setLoadErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState({});
  const url = `${base}/${workshopId}/objectives`;

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(url);
      setD(data); setLoadErr('');
      const mine = data.mine;
      setNotes(Object.fromEntries((data.items || []).map(x => [x.id, (mine && x[mine]?.note) || ''])));
    } catch (err) { setLoadErr(errText(err, 'تعذّر تحميل الأهداف')); }
  }, [api, url]);
  useEffect(() => { load(); }, [load]);

  const mine = d?.mine || null;
  const readOnly = readOnlyProp || !d || d.canEdit === false || !mine;
  const other = mine === 'pm' ? 'manager' : mine === 'manager' ? 'pm' : null;

  // Only the objective changed is sent (the server keeps the others), and
  // one save at a time, so quick choices never undo each other.
  const queue = useRef(Promise.resolve());
  const pending = useRef(0);
  const save = (change) => {
    pending.current += 1;
    setBusy(true);
    queue.current = queue.current.then(async () => {
      try {
        const { data } = await api.put(url, { items: [change] });
        if (pending.current === 1) setD(data);
        if (onSaved) onSaved(data);
      } catch (err) {
        toast.error(errText(err, 'تعذّر حفظ القياس'));
        load();
      } finally {
        pending.current -= 1;
        if (!pending.current) setBusy(false);
      }
    });
  };
  const setMine = (id, patch) => setD(prev => ({ ...prev, items: prev.items.map(x => (x.id === id ? { ...x, [mine]: { ...x[mine], ...patch } } : x)) }));
  const choose = (id, v) => {
    if (readOnly) return;
    const it = d.items.find(x => x.id === id);
    if (!it) return;
    const status = it[mine].status === v ? null : v;
    setMine(id, { status });
    save({ id, status });
  };
  const saveNote = (id) => {
    if (readOnly) return;
    const it = d.items.find(x => x.id === id);
    const note = (notes[id] || '').trim();
    if (!it || (it[mine].note || '') === note) return;
    setMine(id, { note });
    save({ id, status: it[mine].status, note });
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
  if (!d) return <div className="wobj"><p className="wobj-empty">جارٍ تحميل الأهداف…</p></div>;
  const F = d.final || {};
  // The evaluators in reading order: mine first.
  const order = mine ? [mine, other] : ['pm', 'manager'];
  return (
    <section className="wobj" aria-label="قياس تحقق الأهداف" aria-busy={busy}>
      <header className="wobj-head">
        <div>
          <h4>📏 {readOnly ? 'نتائج قياس الأهداف' : 'قياس تحقق الأهداف'}</h4>
          <p>{readOnly
            ? 'يقيّم الأهداف مسؤول إدارة المشاريع والمدير كلٌّ على حدة بعد الورشة، والنسبة النهائية متوسط تقييميهما.'
            : `حدّد لكل هدف تفصيلي هل تحقق بالكامل أو جزئيًا أو لم يتحقق — يُحفظ فورًا. يقيّمها ${other === 'manager' ? 'المدير' : 'مسؤول إدارة المشاريع'} أيضًا، والنسبة النهائية متوسط التقييمين، وتظهر في تقرير الورش (Excel).`}</p>
        </div>
        {d.items.length > 0 && (
          <div className="wobj-final" title="بالكامل = 1، جزئيًا = ½، لكل مقيّم، ثم متوسط المقيّمَين">
            <small>النسبة النهائية</small>
            {F.complete
              ? <b>{F.pct}%</b>
              : <span>بانتظار {(F.waiting || []).map(r => ROLE_SHORT[r]).join(' و')}</span>}
          </div>
        )}
      </header>
      {d.items.length > 0 && (
        <ul className="wobj-sum" aria-label="ملخص التقييمين">
          {order.map(r => <EvalSum key={r} role={r} S={d[r]} mine={r === mine} />)}
        </ul>
      )}
      {!d.items.length ? (
        <p className="wobj-empty">لا توجد أهداف مسجلة لهذه الورشة — تُؤخذ من الحقيبة التدريبية التي أُنشئت منها، أو من خانة «الأهداف» في بيانات الورشة (هدف في كل سطر).</p>
      ) : groups.map(g => (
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
                  <div className="wobj-evals">
                    {order.map(r => {
                      const m = x[r] || {};
                      const editable = !readOnly && r === mine;
                      return (
                        <div key={r} className={`wobj-eval ${editable ? 'mine' : ''}`}>
                          <span className="wobj-who">{r === mine ? 'تقييمك' : ROLE_SHORT[r]}</span>
                          {editable ? (
                            <div className="wobj-opts" role="radiogroup" aria-label={`تقييمك لـ ${x.code}`}>
                              {OPTS.map(o => (
                                <button key={o.v} type="button" role="radio" aria-checked={m.status === o.v}
                                  className={`wobj-opt ${o.v} ${m.status === o.v ? 'on' : ''}`} onClick={() => choose(x.id, o.v)} title={m.status === o.v ? 'اضغط مرة أخرى لإلغاء الاختيار' : o.l}>
                                  <span aria-hidden="true">{o.i}</span> {o.l}
                                </button>
                              ))}
                            </div>
                          ) : (
                            <span className={`wobj-chip ${m.status || 'pending'}`}>{m.status ? `${LABEL[m.status].i} ${LABEL[m.status].l}` : 'لم يقيّم بعد'}</span>
                          )}
                          {editable ? (
                            <input className="wobj-note" type="text" maxLength={500} value={notes[x.id] ?? ''}
                              onChange={(e) => setNotes(n => ({ ...n, [x.id]: e.target.value }))} onBlur={() => saveNote(x.id)}
                              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                              placeholder="ملاحظة (اختياري): كيف قيس الهدف، أو لماذا لم يتحقق" aria-label={`ملاحظتك على ${x.code}`} />
                          ) : (m.note && <span className="wobj-onote">«{m.note}»</span>)}
                        </div>
                      );
                    })}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      ))}
      {(d.pm?.by || d.manager?.by) && (
        <p className="wobj-by">
          {['pm', 'manager'].filter(r => d[r]?.by).map(r => `${ROLE_SHORT[r]}: ${d[r].by}${d[r].at ? ` (${fmtAt(d[r].at)})` : ''}`).join(' · ')}
        </p>
      )}
    </section>
  );
}
