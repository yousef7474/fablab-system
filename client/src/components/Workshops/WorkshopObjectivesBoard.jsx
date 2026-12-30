import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { KitFilters } from '../TrainingKits/KitList';
import WorkshopObjectives from './WorkshopObjectives';
import './WorkshopObjectivesBoard.css';

// «تقييم الورش» — the board of مسؤول إدارة المشاريع (her own board) and
// of the manager (the training kits tab). Every workshop with objectives;
// one launched from a training kit waits for evaluating once it ends. Both
// of them evaluate each objective and teaching aid; the final result is
// the average of the two, issued by the manager's approval. Sits inside
// `.tk`.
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
// not evaluated fully — for the manager also one waiting for the approval
// (a reader: not approved yet).
export const waitingForMeasure = (w) => !!w.waitingMe;
const ROLE_SHORT = { pm: 'إدارة المشاريع', manager: 'المدير' };
const otherOf = (r) => (r === 'pm' ? 'manager' : r === 'manager' ? 'pm' : null);
const matchers = (mine) => ({
  pending: waitingForMeasure,
  other: (w) => !!mine && w.fromKit && w.ended && w[mine].complete && !w[otherOf(mine)].complete,
  approval: (w) => w.final.stage === 'approval',
  upcoming: (w) => w.fromKit && !w.ended,
  done: (w) => w.final.approved,
  manual: (w) => !w.fromKit,
  all: () => true
});
const EMPTY = {
  pending: 'لا توجد ورش بانتظارك — كل ورشة من حقيبة تنتهي تظهر هنا.',
  other: 'لا توجد ورش قيّمتها وتنتظر التقييم الآخر.',
  approval: 'لا توجد ورش اكتمل تقييمها وتنتظر الاعتماد.',
  upcoming: 'لا توجد ورش قادمة أو جارية من الحقائب.',
  done: 'لم يُعتمد تقييم أي ورشة بعد.',
  manual: 'لا توجد ورش يدوية فيها أهداف.',
  all: 'لا توجد ورش فيها أهداف بعد — تُؤخذ الأهداف من الحقيبة التي أُطلقت منها الورشة.'
};

const State = ({ w, mine }) => {
  if (w.final.approved) return <span className="tk-pill mint">✓ معتمد · النتيجة {w.final.pct}% ({w.final.band})</span>;
  if (w.final.stage === 'approval') return <span className="tk-pill amber">⏳ {mine === 'manager' ? 'بانتظار اعتمادك' : 'بانتظار اعتماد المدير'}</span>;
  if (w.ended) {
    if (!w.fromKit) return <span className="tk-pill muted">{w.pm.started || w.manager.started ? `بانتظار ${w.final.waiting.map(r => ROLE_SHORT[r]).join(' و')}` : 'لم يُقيَّم'}</span>;
    if (mine && !w[mine].complete) return <span className="tk-pill amber">⏳ بانتظار تقييمك · بقي {w[mine].pending} من {w.total + (w.aids || 0)}</span>;
    return <span className="tk-pill amber">⏳ بانتظار {w.final.waiting.map(r => ROLE_SHORT[r]).join(' و')}</span>;
  }
  return <span className="tk-pill cyan">{w.started ? '● جارية' : '🗓 قادمة'}</span>;
};
// «إدارة المشاريع 75% · المدير —» (the score once complete)
const Evals = ({ w }) => (
  <span className="wob-mini" aria-label="التقييمان">
    {['pm', 'manager'].map(r => (
      <i key={r} className={w[r].complete ? 'done' : w[r].started ? 'part' : ''}>{ROLE_SHORT[r]} {w[r].complete ? `${w[r].score}%` : w[r].started ? `بقي ${w[r].pending}` : '—'}</i>
    ))}
  </span>
);
// Still waiting for this login (mirrors the server's waitingMe).
const waitsFor = (n, mine) => n.fromKit && n.ended && !n.final.approved
  && (mine === 'manager' ? (!n.manager.complete || n.final.stage === 'approval') : mine === 'pm' ? !n.pm.complete : true);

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
      return { ...n, waitingMe: waitsFor(n, cur.mine) };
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
          <h3>📏 تقييم الورش</h3>
          <p>
            بعد انتهاء كل ورشة أُطلقت من حقيبة تدريبية تُقيَّم: هل تحقق كل هدف تفصيلي بالكامل أو جزئيًا أو لم يتحقق (وكل هدف مرتبط بالمخرج الذي يثبته)، وهل استُخدمت الوسائل التعليمية المخططة في الحقيبة.
            يقيّمها مسؤول إدارة المشاريع والمدير في الوقت نفسه كلٌّ على حدة، والنتيجة النهائية متوسط التقييمين وتصدر باعتماد المدير، مع تقرير تقييم لكل ورشة يُطبع PDF.
          </p>
          {!data.canEdit && <span className="tk-pill muted" style={{ marginTop: 8 }}>للاطلاع فقط — التقييم لمسؤول إدارة المشاريع والمدير</span>}
        </div>
        <input className="tk-in" style={{ maxWidth: 280 }} placeholder="بحث بالورشة أو الحقيبة أو الموظف…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="بحث في الورش" />
      </div>
      <KitFilters value={f} onChange={(k) => { setFilter(k); setOpen(null); }} options={[
        { key: 'pending', label: mine ? 'بانتظار تقييمك' : 'بانتظار القياس', count: counts.pending },
        ...(mine ? [{ key: 'other', label: `بانتظار ${ROLE_SHORT[otherOf(mine)]}`, count: counts.other }] : []),
        { key: 'approval', label: mine === 'manager' ? 'بانتظار اعتمادك' : 'بانتظار اعتماد المدير', count: counts.approval },
        { key: 'upcoming', label: 'القادمة والجارية', count: counts.upcoming },
        { key: 'done', label: 'معتمدة', count: counts.done },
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
                      {w.aids > 0 && <span>🧰 {w.aids === 1 ? 'وسيلة واحدة' : w.aids === 2 ? 'وسيلتان' : `${w.aids} ${w.aids <= 10 ? 'وسائل' : 'وسيلة'}`}</span>}
                    </div>
                  </div>
                  <div className="wob-side">
                    <State w={w} mine={mine} />
                    {(w.pm.started || w.manager.started) && <Evals w={w} />}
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
