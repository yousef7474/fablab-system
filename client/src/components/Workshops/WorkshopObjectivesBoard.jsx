import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { KitFilters } from '../TrainingKits/KitList';
import WorkshopObjectives from './WorkshopObjectives';
import './WorkshopObjectivesBoard.css';

// «قياس أهداف الورش» — the board of مسؤول إدارة المشاريع (her own board)
// and of the manager (the training kits tab). Every workshop with
// objectives; one launched from a training kit waits for measuring once it
// ends. Both of them measure each objective; the final percentage is the
// average of the two evaluations. Sits inside `.tk`.
//   api + listUrl — '/workshops/pm/objectives-board' or '/workshops/objectives-board'
//   itemBase      — '/workshops/pm' or '/workshops' (WorkshopObjectives)
//   onCount(n)    — the workshops waiting for this login's evaluation
//                   (sidebar / filter badge)

const errText = (err, fb) => err?.response?.data?.messageAr || err?.response?.data?.message || fb;
const fmtNo = (n) => (n == null ? 'TK-—' : `TK-${String(n).padStart(3, '0')}`);
const fmtD = (s) => {
  if (!s) return '';
  try { return new Date(`${String(s).slice(0, 10)}T00:00:00`).toLocaleDateString('ar-SA-u-nu-latn-ca-gregory', { day: 'numeric', month: 'long', year: 'numeric' }); } catch { return s; }
};
const range = (a, b) => (!a ? 'بدون تاريخ' : !b || a === b ? fmtD(a) : `${fmtD(a)} – ${fmtD(b)}`);

// waitingMe (server): a kit workshop that ended and that this login has
// not measured fully (a reader: not measured fully by both).
export const waitingForMeasure = (w) => !!w.waitingMe;
const ROLE_SHORT = { pm: 'إدارة المشاريع', manager: 'المدير' };
const otherOf = (r) => (r === 'pm' ? 'manager' : r === 'manager' ? 'pm' : null);
const matchers = (mine) => ({
  pending: waitingForMeasure,
  other: (w) => !!mine && w.fromKit && w.ended && w[mine].complete && !w[otherOf(mine)].complete,
  upcoming: (w) => w.fromKit && !w.ended,
  done: (w) => w.final.complete,
  manual: (w) => !w.fromKit,
  all: () => true
});
const EMPTY = {
  pending: 'لا توجد ورش بانتظار تقييمك — كل ورشة من حقيبة تنتهي تظهر هنا.',
  other: 'لا توجد ورش قيّمتها وتنتظر التقييم الآخر.',
  upcoming: 'لا توجد ورش قادمة أو جارية من الحقائب.',
  done: 'لم يكتمل قياس أهداف أي ورشة بعد.',
  manual: 'لا توجد ورش يدوية فيها أهداف.',
  all: 'لا توجد ورش فيها أهداف بعد — تُؤخذ الأهداف من الحقيبة التي أُطلقت منها الورشة.'
};

const State = ({ w, mine }) => {
  if (w.final.complete) return <span className="tk-pill mint">✓ تم القياس · النهائية {w.final.pct}%</span>;
  if (w.ended) {
    if (!w.fromKit) return <span className="tk-pill muted">{w.pm.measured || w.manager.measured ? `بانتظار ${w.final.waiting.map(r => ROLE_SHORT[r]).join(' و')}` : 'لم يُقَس'}</span>;
    if (mine && !w[mine].complete) return <span className="tk-pill amber">⏳ بانتظار تقييمك · {w[mine].pending} من {w.total}</span>;
    return <span className="tk-pill amber">⏳ بانتظار {w.final.waiting.map(r => ROLE_SHORT[r]).join(' و')}</span>;
  }
  return <span className="tk-pill cyan">{w.started ? '● جارية' : '🗓 قادمة'}</span>;
};
// «إدارة المشاريع 75% · المدير —»
const Evals = ({ w }) => (
  <span className="wob-mini" aria-label="التقييمان">
    {['pm', 'manager'].map(r => (
      <i key={r} className={w[r].complete ? 'done' : w[r].measured ? 'part' : ''}>{ROLE_SHORT[r]} {w[r].measured ? `${w[r].pct}%` : '—'}</i>
    ))}
  </span>
);

export default function WorkshopObjectivesBoard({ api, listUrl, itemBase, onCount }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [filter, setFilter] = useState(null);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(null);

  const load = useCallback(async () => {
    try {
      const { data: d } = await api.get(listUrl);
      setData(d); setErr('');
    } catch (e) { setErr(errText(e, 'تعذّر تحميل الورش')); }
  }, [api, listUrl]);
  useEffect(() => { load(); }, [load]);

  const list = useMemo(() => data?.workshops || [], [data]);
  const mine = data?.mine || null;
  const MATCH = useMemo(() => matchers(mine), [mine]);
  const counts = useMemo(() => Object.fromEntries(Object.keys(MATCH).map(k => [k, list.filter(MATCH[k]).length])), [list, MATCH]);
  useEffect(() => { if (data && onCount) onCount(counts.pending); }, [data, counts.pending, onCount]);
  // The first view: what waits, else everything — chosen once, so a
  // workshop measured now does not switch the list under the user.
  useEffect(() => { if (data && filter === null) setFilter(counts.pending ? 'pending' : 'all'); }, [data, filter, counts.pending]);

  // A save updates the card (and the counts) without reloading the list.
  const onSaved = (id) => (d) => setData(cur => cur && ({
    ...cur,
    workshops: cur.workshops.map(w => {
      if (w.workshopId !== id) return w;
      const n = { ...w, pm: d.pm, manager: d.manager, final: d.final };
      return { ...n, waitingMe: n.fromKit && n.ended && (cur.mine ? !n[cur.mine].complete : !n.final.complete) };
    })
  }));

  if (err) return <div className="tk-blank"><span className="big">📏</span><b>{err}</b><button type="button" className="tk-btn" onClick={load}>إعادة المحاولة</button></div>;
  if (!data) return <div className="tk-blank"><span className="big">📏</span><b>جارٍ تحميل الورش…</b></div>;

  const f = filter || (counts.pending ? 'pending' : 'all');
  const q = search.trim().toLowerCase();
  // The open card stays while it is being measured, even once it no longer
  // fits the filter (e.g. «بانتظار القياس» after its last objective).
  const shown = list.filter(w => w.workshopId === open || (MATCH[f](w)
    && (!q || `${w.title} ${w.presenter || ''} ${w.employee || ''} ${w.kit?.title || ''} ${w.kit ? fmtNo(w.kit.number) : ''}`.toLowerCase().includes(q))));

  return (
    <div className="wob">
      <div className="tk-tab-head">
        <div>
          <h3>📏 قياس أهداف الورش</h3>
          <p>
            بعد انتهاء كل ورشة أُطلقت من حقيبة تدريبية تُقاس أهداف الحقيبة — وهي نفسها قياس المخرجات، فكل هدف مرتبط بالمخرج الذي يثبته: لكل هدف تفصيلي تحقق بالكامل أو جزئيًا أو لم يتحقق.
            يقيّمها مسؤول إدارة المشاريع والمدير كلٌّ على حدة، والنسبة النهائية متوسط التقييمين، وتظهر في تقرير الورش (Excel).
          </p>
          {!data.canEdit && <span className="tk-pill muted" style={{ marginTop: 8 }}>للاطلاع فقط — القياس لمسؤول إدارة المشاريع والمدير</span>}
        </div>
        <input className="tk-in" style={{ maxWidth: 280 }} placeholder="بحث بالورشة أو الحقيبة أو الموظف…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="بحث في الورش" />
      </div>
      <KitFilters value={f} onChange={(k) => { setFilter(k); setOpen(null); }} options={[
        { key: 'pending', label: mine ? 'بانتظار تقييمك' : 'بانتظار القياس', count: counts.pending },
        ...(mine ? [{ key: 'other', label: `بانتظار ${ROLE_SHORT[otherOf(mine)]}`, count: counts.other }] : []),
        { key: 'upcoming', label: 'القادمة والجارية', count: counts.upcoming },
        { key: 'done', label: 'تم قياسها', count: counts.done },
        { key: 'manual', label: 'ورش بدون حقيبة', count: counts.manual },
        { key: 'all', label: 'الكل', count: counts.all }
      ]} />
      {!shown.length ? (
        <div className="tk-blank"><span className="big">📏</span><b>{q ? 'لا نتائج لهذا البحث' : EMPTY[f]}</b></div>
      ) : (
        <div className="wob-list">
          {shown.map(w => {
            const isOpen = open === w.workshopId;
            return (
              <article key={w.workshopId} className={`wob-card ${isOpen ? 'open' : ''} ${waitingForMeasure(w) ? 'waiting' : ''}`}>
                <button type="button" className="wob-head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : w.workshopId)}>
                  <div className="wob-main">
                    <h4>{w.title}</h4>
                    <div className="wob-meta">
                      <span>🗓 {range(w.startDate, w.endDate)}</span>
                      {w.kit ? <span>🎒 {fmtNo(w.kit.number)} · {w.kit.title}</span> : w.fromKit ? <span>🎒 من حقيبة تدريبية</span> : <span>✎ ورشة بدون حقيبة</span>}
                      {w.employee && <span>👤 {w.employee}</span>}
                      <span>🎯 {w.total === 1 ? 'هدف واحد' : w.total === 2 ? 'هدفان' : `${w.total} ${w.total <= 10 ? 'أهداف' : 'هدفًا'}`}</span>
                    </div>
                  </div>
                  <div className="wob-side">
                    <State w={w} mine={mine} />
                    {(w.pm.measured > 0 || w.manager.measured > 0) && <Evals w={w} />}
                    <span className="wob-chev" aria-hidden="true">▾</span>
                  </div>
                </button>
                {isOpen && (
                  <div className="wob-body">
                    <WorkshopObjectives api={api} base={itemBase} workshopId={w.workshopId} onSaved={onSaved(w.workshopId)} />
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
