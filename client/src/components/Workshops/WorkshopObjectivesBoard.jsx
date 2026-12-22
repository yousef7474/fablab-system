import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { KitFilters } from '../TrainingKits/KitList';
import WorkshopObjectives from './WorkshopObjectives';
import './WorkshopObjectivesBoard.css';

// «قياس أهداف الورش» — the board of مسؤول إدارة المشاريع (her own board)
// and of the manager (the training kits tab). Every workshop with
// objectives; one launched from a training kit waits for measuring once it
// ends. Either of them measures; whoever did is recorded. Sits inside `.tk`.
//   api + listUrl — '/workshops/pm/objectives-board' or '/workshops/objectives-board'
//   itemBase      — '/workshops/pm' or '/workshops' (WorkshopObjectives)
//   onCount(n)    — the workshops waiting for measuring (sidebar / filter badge)

const errText = (err, fb) => err?.response?.data?.messageAr || err?.response?.data?.message || fb;
const fmtNo = (n) => (n == null ? 'TK-—' : `TK-${String(n).padStart(3, '0')}`);
const fmtD = (s) => {
  if (!s) return '';
  try { return new Date(`${String(s).slice(0, 10)}T00:00:00`).toLocaleDateString('ar-SA-u-nu-latn-ca-gregory', { day: 'numeric', month: 'long', year: 'numeric' }); } catch { return s; }
};
const range = (a, b) => (!a ? 'بدون تاريخ' : !b || a === b ? fmtD(a) : `${fmtD(a)} – ${fmtD(b)}`);

export const waitingForMeasure = (w) => w.fromKit && w.ended && w.summary.pending > 0;
const MATCH = {
  pending: waitingForMeasure,
  upcoming: (w) => w.fromKit && !w.ended,
  done: (w) => w.summary.total > 0 && w.summary.pending === 0,
  manual: (w) => !w.fromKit,
  all: () => true
};
const EMPTY = {
  pending: 'لا توجد ورش بانتظار القياس — كل ورشة من حقيبة تنتهي تظهر هنا.',
  upcoming: 'لا توجد ورش قادمة أو جارية من الحقائب.',
  done: 'لم تُقَس أهداف أي ورشة بعد.',
  manual: 'لا توجد ورش يدوية فيها أهداف.',
  all: 'لا توجد ورش فيها أهداف بعد — تُؤخذ الأهداف من الحقيبة التي أُطلقت منها الورشة.'
};

const State = ({ w }) => {
  const S = w.summary;
  if (S.total && !S.pending) return <span className="tk-pill mint">✓ تم القياس{S.pct != null ? ` · ${S.pct}%` : ''}</span>;
  if (w.ended) {
    return w.fromKit
      ? <span className="tk-pill amber">⏳ بانتظار القياس · {S.pending} من {S.total}</span>
      : <span className="tk-pill muted">لم يُقَس {S.pending} من {S.total}</span>;
  }
  return <span className="tk-pill cyan">{w.started ? '● جارية' : '🗓 قادمة'}</span>;
};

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
  const counts = useMemo(() => Object.fromEntries(Object.keys(MATCH).map(k => [k, list.filter(MATCH[k]).length])), [list]);
  useEffect(() => { if (data && onCount) onCount(counts.pending); }, [data, counts.pending, onCount]);
  // The first view: what waits, else everything — chosen once, so a
  // workshop measured now does not switch the list under the user.
  useEffect(() => { if (data && filter === null) setFilter(counts.pending ? 'pending' : 'all'); }, [data, filter, counts.pending]);

  // A save updates the card (and the counts) without reloading the list.
  const onSaved = (id) => (summary, d) => setData(cur => cur && ({
    ...cur,
    workshops: cur.workshops.map(w => (w.workshopId === id ? { ...w, summary, by: d.by, byRole: d.byRole, byRoleAr: d.byRoleAr, at: d.at } : w))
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
            بعد انتهاء كل ورشة أُطلقت من حقيبة تدريبية تُقاس أهداف الحقيبة: لكل هدف تفصيلي تحقق بالكامل أو جزئيًا أو لم يتحقق.
            يقيسها مسؤول إدارة المشاريع أو المدير، ويُسجَّل من قاسها، وتظهر النتائج في تقرير الورش (Excel).
          </p>
          {!data.canEdit && <span className="tk-pill muted" style={{ marginTop: 8 }}>للاطلاع فقط — القياس لمسؤول إدارة المشاريع والمدير</span>}
        </div>
        <input className="tk-in" style={{ maxWidth: 280 }} placeholder="بحث بالورشة أو الحقيبة أو الموظف…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="بحث في الورش" />
      </div>
      <KitFilters value={f} onChange={(k) => { setFilter(k); setOpen(null); }} options={[
        { key: 'pending', label: 'بانتظار القياس', count: counts.pending },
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
            const S = w.summary;
            return (
              <article key={w.workshopId} className={`wob-card ${isOpen ? 'open' : ''} ${waitingForMeasure(w) ? 'waiting' : ''}`}>
                <button type="button" className="wob-head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : w.workshopId)}>
                  <div className="wob-main">
                    <h4>{w.title}</h4>
                    <div className="wob-meta">
                      <span>🗓 {range(w.startDate, w.endDate)}</span>
                      {w.kit ? <span>🎒 {fmtNo(w.kit.number)} · {w.kit.title}</span> : w.fromKit ? <span>🎒 من حقيبة تدريبية</span> : <span>✎ ورشة بدون حقيبة</span>}
                      {w.employee && <span>👤 {w.employee}</span>}
                      {w.by && <span>📏 قاسها {w.by}{w.byRoleAr && ['pm', 'manager'].includes(w.byRole) ? ` (${w.byRoleAr})` : ''}</span>}
                    </div>
                  </div>
                  <div className="wob-side">
                    <State w={w} />
                    {S.measured > 0 && (
                      <span className="wob-mini" aria-label={`${S.full} بالكامل، ${S.partial} جزئيًا، ${S.none} لم يتحقق`}>
                        <i className="full">✓ {S.full}</i><i className="partial">◐ {S.partial}</i><i className="none">✗ {S.none}</i>
                      </span>
                    )}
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
