import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import './WorkshopObjectives.css';

// «قياس تحقق الأهداف» of one workshop: each detailed objective (from the
// training kit the workshop was made from, or its objectives text) is
// marked after the workshop as achieved fully / partly / not achieved, with
// an optional note. Saved on every choice. Only مسؤول إدارة المشاريع and
// the manager measure (the server says so in `canEdit`); others read.
//   base — '/workshops' (admin / manager) or '/workshops/pm' (the project
//   manager); api — the matching axios instance; onSaved(summary) after a
//   save (the board updates its counts).

const OPTS = [
  { v: 'full', l: 'تحقق بالكامل', i: '✓' },
  { v: 'partial', l: 'تحقق جزئيًا', i: '◐' },
  { v: 'none', l: 'لم يتحقق', i: '✗' }
];
const errText = (err, fb) => err?.response?.data?.messageAr || err?.response?.data?.message || fb;
const fmtAt = (iso) => { try { return new Date(iso).toLocaleString('ar-SA-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' }); } catch { return ''; } };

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
      setNotes(Object.fromEntries((data.items || []).map(x => [x.id, x.note || ''])));
    } catch (err) { setLoadErr(errText(err, 'تعذّر تحميل الأهداف')); }
  }, [api, url]);
  useEffect(() => { load(); }, [load]);

  const save = async (items) => {
    setBusy(true);
    try {
      const { data } = await api.put(url, { items: items.map(({ id, status, note }) => ({ id, status, note })) });
      setD(data);
      if (onSaved) onSaved(data.summary, data);
    } catch (err) {
      toast.error(errText(err, 'تعذّر حفظ القياس'));
      load();
    } finally { setBusy(false); }
  };
  const choose = (id, v) => {
    if (readOnly || !d) return;
    const items = d.items.map(x => (x.id === id ? { ...x, status: x.status === v ? null : v } : x));
    setD({ ...d, items });
    save(items);
  };
  const saveNote = (id) => {
    if (readOnly || !d) return;
    const it = d.items.find(x => x.id === id);
    const note = (notes[id] || '').trim();
    if (!it || (it.note || '') === note) return;
    const items = d.items.map(x => (x.id === id ? { ...x, note } : x));
    setD({ ...d, items });
    save(items);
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
  const S = d.summary || {};
  const readOnly = readOnlyProp || d.canEdit === false;
  return (
    <section className="wobj" aria-label="قياس تحقق الأهداف" aria-busy={busy}>
      <header className="wobj-head">
        <div>
          <h4>📏 {readOnly ? 'نتائج قياس الأهداف' : 'قياس تحقق الأهداف'}</h4>
          <p>{readOnly
            ? 'يقيس الأهداف مسؤول إدارة المشاريع أو المدير بعد الورشة — هنا النتائج كما سُجّلت.'
            : 'بعد الورشة: حدّد لكل هدف تفصيلي هل تحقق بالكامل أو جزئيًا أو لم يتحقق — يُحفظ فورًا، ويظهر في تقرير الورش (Excel).'}</p>
        </div>
        {S.total > 0 && (
          <ul className="wobj-sum" aria-label="ملخص القياس">
            <li className="full">✓ {S.full} بالكامل</li>
            <li className="partial">◐ {S.partial} جزئيًا</li>
            <li className="none">✗ {S.none} لم يتحقق</li>
            {S.pending > 0 && <li className="pending">{S.pending} لم يُقَس</li>}
            {S.pct != null && <li className="pct" title="بالكامل = 1، جزئيًا = ½، من الأهداف المقيسة">التحقق {S.pct}%</li>}
          </ul>
        )}
      </header>
      {!d.items.length ? (
        <p className="wobj-empty">لا توجد أهداف مسجلة لهذه الورشة — تُؤخذ من الحقيبة التدريبية التي أُنشئت منها، أو من خانة «الأهداف» في بيانات الورشة (هدف في كل سطر).</p>
      ) : groups.map(g => (
        <div key={g.key} className="wobj-group">
          {(g.goal || groups.length > 1) && <p className="wobj-goal"><b>الهدف العام{groups.length > 1 && g.n ? ` ${g.n}` : ''}:</b> {g.goal || '—'}</p>}
          <ol className="wobj-list">
            {g.items.map(x => (
              <li key={x.id} className={`wobj-item ${x.status || ''}`}>
                <div className="wobj-row">
                  <span className="wobj-code">{x.code}</span>
                  <span className="wobj-text">{x.text}</span>
                  <div className="wobj-opts" role="radiogroup" aria-label={`نتيجة ${x.code}`}>
                    {OPTS.map(o => (
                      <button key={o.v} type="button" role="radio" aria-checked={x.status === o.v} disabled={readOnly}
                        className={`wobj-opt ${o.v} ${x.status === o.v ? 'on' : ''}`} onClick={() => choose(x.id, o.v)} title={x.status === o.v ? 'اضغط مرة أخرى لإلغاء الاختيار' : o.l}>
                        <span aria-hidden="true">{o.i}</span> {o.l}
                      </button>
                    ))}
                  </div>
                </div>
                {(!readOnly || x.note) && (
                  <input className="wobj-note" type="text" maxLength={500} value={notes[x.id] ?? ''} readOnly={readOnly}
                    onChange={(e) => setNotes(n => ({ ...n, [x.id]: e.target.value }))} onBlur={() => saveNote(x.id)}
                    onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                    placeholder="ملاحظة (اختياري): كيف قيس الهدف، أو لماذا لم يتحقق" aria-label={`ملاحظة على ${x.code}`} />
                )}
              </li>
            ))}
          </ol>
        </div>
      ))}
      {d.by && <p className="wobj-by">آخر قياس: {d.by}{d.byRoleAr && ['pm', 'manager'].includes(d.byRole) ? ` (${d.byRoleAr})` : ''}{d.at ? ` · ${fmtAt(d.at)}` : ''}</p>}
    </section>
  );
}
