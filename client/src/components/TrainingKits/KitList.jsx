import React, { useMemo, useState } from 'react';
import { fmtDay, fmtKitNo, levelText } from './kitModel';
import { StatusPill } from './KitParts';
import { KIT_KIND, idOfDoc, numberOfDoc, g } from './kinds';

// Levels (مستويات الحقيبة): the cards of one kit's levels sit together in
// a box under the kit, in level order — wherever the first one appears.
const arrange = (kits) => {
  const out = []; const fam = new Map();
  kits.forEach(k => {
    const key = k.levelNo && k.rootKitId ? k.rootKitId : null;
    if (!key) { out.push({ k }); return; }
    if (!fam.has(key)) { const f = { key, items: [] }; fam.set(key, f); out.push({ family: f }); }
    fam.get(key).items.push(k);
  });
  fam.forEach(f => f.items.sort((a, b) => (a.levelNo || 0) - (b.levelNo || 0)));
  return out;
};

// Cards — the employee's own kits / plans, the project manager's queue /
// archive and the manager's approvals / approved archive.
// `cardAction(k)` adds a small button beside a card (delete / restore);
// `onAddLevel(k)` a «＋ مستوى» button on a kit's levels box (its author).
const KitList = ({ kits, onOpen, showAuthor = false, empty, kind = KIT_KIND, cardAction, onAddLevel }) => {
  if (!kits.length) {
    return (
      <div className="tk-blank">
        <span className="big">{kind.icon}</span>
        <b>{empty?.title || 'لا توجد عناصر'}</b>
        {empty?.text && <span>{empty.text}</span>}
        {empty?.action}
      </div>
    );
  }
  const renderCard = (k) => {
        const card = (
        <button type="button" className={`tk-card${k.levelNo && k.rootKitId ? ' is-level' : ''}`} key={idOfDoc(k)} onClick={() => onOpen(k)}>
          <span className="no">{k.label || kind.fmtNo(numberOfDoc(k))}</span>
          <div style={{ minWidth: 0 }}>
            <h4>{k.title || kind.untitled}</h4>
            <div className="meta">
              <StatusPill kit={k} m={kind.m} statusOf={kind.statusOf} />
              {k.levelNo ? <span className="tk-level">🧩 {levelText(k)}</span> : null}
              {showAuthor && k.author?.name && <span>👤 {k.author.name}</span>}
              {k.category === 'activity' && <span className="tk-cat">🎯 حقيبة أنشطة{k.activityNote && !k.activityNote.seenAt && !showAuthor ? ' · جديد' : ''}</span>}
              {kind.cardMeta ? kind.cardMeta(k) : (k.currentVersion > 0 && <span>الإصدار {k.currentVersion}</span>)}
              {k.status === 'approved'
                ? <span>{g(kind, 'اعتُمدت', 'اعتُمد')} {fmtDay(k.approvedAt)}</span>
                : <span>آخر تحديث {fmtDay(k.updatedAt)}</span>}
            </div>
            {k.lastComment && k.status === 'returned' && <div className="cmt" title={k.lastComment}>↩ {k.lastComment}</div>}
          </div>
          <div className="side">
            <span className="mono" style={{ fontSize: 13 }}>{k.completion || 0}%</span>
            <span className="tk-meter"><i style={{ width: `${k.completion || 0}%` }} /></span>
          </div>
        </button>
        );
        return cardAction ? <div className="tk-card-row" key={idOfDoc(k)}>{card}<div className="tk-card-act">{cardAction(k)}</div></div> : card;
  };
  return (
    <div className="tk-list">
      {arrange(kits).map(x => {
        if (x.k) return renderCard(x.k);
        const { key, items } = x.family;
        const first = items.find(k => k.levelNo === 1) || items[0];
        const approved = items.filter(k => k.approvedVersion).length;
        return (
          <section className="tk-family" key={`fam-${key}`} aria-label={`مستويات الحقيبة ${fmtKitNo({ kitNumber: first.groupNumber })}`}>
            <div className="tk-family-head">
              <span className="tk-family-ic" aria-hidden="true">🧩</span>
              <div className="tk-family-t">
                <b>{first.title || kind.untitled}</b>
                <small><span className="mono">{fmtKitNo({ kitNumber: first.groupNumber })}</span> · حقيبة بمستويات · {items.length === 1 ? 'مستوى واحد' : items.length === 2 ? 'مستويان' : `${items.length} مستويات`} هنا{approved ? ` · ${approved} ${approved === 1 ? 'معتمد' : 'معتمدة'}` : ''}</small>
              </div>
              {onAddLevel && <button type="button" className="tk-btn sm ghost" onClick={() => onAddLevel(first)}>＋ مستوى</button>}
            </div>
            <div className="tk-family-levels">{items.map(renderCard)}</div>
          </section>
        );
      })}
    </div>
  );
};

/**
 * The same cards split by the employee who prepared them (the manager's
 * and the project manager's kit lists), so each employee's kits sit
 * together. A section folds; `waiting(k)` counts what waits for the
 * viewer in its header. The other props go to KitList.
 */
export const KitGroups = ({ kits, waiting, empty, kind = KIT_KIND, ...rest }) => {
  const [folded, setFolded] = useState(() => new Set());
  const [who, setWho] = useState('');
  const groups = useMemo(() => {
    const by = new Map();
    kits.forEach(k => {
      const id = k.author?.employeeId || k.employeeId || '—';
      if (!by.has(id)) by.set(id, { id, name: k.author?.name || 'موظف', section: k.author?.section || '', kits: [] });
      by.get(id).kits.push(k);
    });
    return [...by.values()].sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  }, [kits]);
  if (!kits.length) return <KitList kits={kits} empty={empty} kind={kind} {...rest} />;
  const shown = who ? groups.filter(x => x.id === who) : groups;
  const toggle = (id) => setFolded(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  return (
    <div className="tk-groups">
      {groups.length > 1 && (
        <div className="tk-groups-bar">
          <select className="tk-select" value={who} onChange={(e) => setWho(e.target.value)} aria-label="الموظف">
            <option value="">كل الموظفين ({groups.length})</option>
            {groups.map(x => <option key={x.id} value={x.id}>{x.name} ({x.kits.length})</option>)}
          </select>
          {!who && (
            <button type="button" className="tk-btn sm ghost" onClick={() => setFolded(s => (s.size ? new Set() : new Set(groups.map(x => x.id))))}>
              {folded.size ? '▾ فتح الكل' : '▸ طي الكل'}
            </button>
          )}
        </div>
      )}
      {shown.map(x => {
        const open = !!who || !folded.has(x.id);
        const n = waiting ? x.kits.filter(waiting).length : 0;
        return (
          <section className={`tk-group ${open ? 'open' : ''}`} key={x.id}>
            <button type="button" className="tk-group-head" aria-expanded={open} onClick={() => !who && toggle(x.id)}>
              <span className="tk-group-av" aria-hidden="true">{x.name.trim().charAt(0)}</span>
              <span className="tk-group-name"><b>{x.name}</b>{x.section && <small>{x.section}</small>}</span>
              {n > 0 && <span className="tk-pill amber">{n} بانتظارك</span>}
              <span className="tk-group-count">{x.kits.length} {x.kits.length === 1 ? 'حقيبة' : x.kits.length === 2 ? 'حقيبتان' : x.kits.length <= 10 ? 'حقائب' : 'حقيبة'}</span>
              {!who && <span className="tk-group-chev" aria-hidden="true">▾</span>}
            </button>
            {open && <KitList kits={x.kits} kind={kind} {...rest} showAuthor={false} />}
          </section>
        );
      })}
    </div>
  );
};

export const KitFilters = ({ options, value, onChange }) => (
  <div className="tk-filters" role="group">
    {options.map(o => (
      <button key={o.key} type="button" aria-pressed={value === o.key} onClick={() => onChange(o.key)}>
        {o.label}{o.count != null && <> <span className="c">{o.count}</span></>}
      </button>
    ))}
  </div>
);

/**
 * The manager's approvals queue (kits / plans) split by stage, so the
 * Approvals-hub badge — every document sent and not approved yet — is
 * exactly what the tab shows: what waits for the manager first, then
 * what is still with the project manager or back with its author (for
 * reference). `isMine(d)` = waits for the manager; `grouped` lists each
 * stage by employee (KitGroups).
 */
export const OPEN_STATUS = (d) => !['approved', 'draft'].includes(d.status);
export const ApprovalStages = ({ docs, isMine, kind = KIT_KIND, grouped = false, onOpen, emptyTitle }) => {
  const open = docs.filter(OPEN_STATUS);
  const mine = open.filter(isMine);
  const rest = open.filter(d => !isMine(d));
  const stages = [
    { key: 'pm', title: 'لدى مسؤول إدارة المشاريع', note: `${g(kind, 'تصل', 'يصل')} إليك بعد مراجعة إدارة المشاريع واعتمادها — للاطلاع فقط.`, items: rest.filter(d => d.status !== 'returned') },
    { key: 'returned', title: 'معادة للموظف للتعديل', note: `${g(kind, 'يعدّلها', 'يعدّله')} الموظف ثم ${g(kind, 'يرسلها', 'يرسله')} للمراجعة من جديد — للاطلاع فقط.`, items: rest.filter(d => d.status === 'returned') }
  ].filter(x => x.items.length);
  const List = (props) => (grouped
    ? <KitGroups kind={kind} waiting={isMine} onOpen={onOpen} {...props} />
    : <KitList kind={kind} showAuthor onOpen={onOpen} {...props} />);
  if (!open.length) return <KitList kits={[]} kind={kind} empty={{ title: emptyTitle }} />;
  return (
    <div className="tk-stages">
      <section className="tk-stage mine">
        <h4 className="tk-stage-head"><span>بانتظار اعتمادك</span><b>{mine.length}</b></h4>
        {mine.length
          ? <List kits={mine} />
          : <div className="tk-stage-none">لا يوجد شيء بانتظار اعتمادك الآن.</div>}
      </section>
      {stages.map(x => (
        <section key={x.key} className={`tk-stage ${x.key}`}>
          <h4 className="tk-stage-head"><span>{x.title}</span><b>{x.items.length}</b></h4>
          <p className="tk-stage-note">{x.note}</p>
          <List kits={x.items} />
        </section>
      ))}
    </div>
  );
};

export default KitList;
