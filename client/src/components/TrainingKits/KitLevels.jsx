import React, { useState } from 'react';
import { toast } from 'react-toastify';
import { Modal } from './KitParts';
import { LEVEL_TOPICS, levelTopicText, blankState, normalize, analyze, statusOf } from './kitModel';
import { errorText } from './kitApi';

// ── Levels (مستويات الحقيبة) ──
// A kit can be split into levels — design, fabrication, programming… —
// each a kit of its own (content, versions and approval) under the first:
// TK-002.1, TK-002.2 … The author adds a level from the kit; the first level
// added makes the kit itself level 1. Server: trainingKitController.js
// (beforeCreate, extraFull, the shared reviewer).

const TopicPicker = ({ value, onChange, label, id }) => (
  <div className="tk-field">
    <span className="tk-lbl" id={id}>{label}</span>
    <div className="tk-lvl-topics" role="group" aria-labelledby={id}>
      {LEVEL_TOPICS.map(t => (
        <button type="button" key={t.v} aria-pressed={value === t.v} onClick={() => onChange(t.v)}>{t.icon} {t.l}</button>
      ))}
    </div>
  </div>
);

// The new level starts from the kit's identity (names, category, audience);
// its content is its own.
const seedFrom = (rootData) => {
  const r = normalize(rootData || {});
  const d = blankState();
  ['name', 'marketingName', 'category', 'target', 'ageMin', 'ageMax', 'language', 'delivery', 'primaryDomain'].forEach(k => { d.card[k] = r.card[k]; });
  d.card.supportDomains = [...(r.card.supportDomains || [])];
  return d;
};

/**
 * «＋ إضافة مستوى» — `kit` is any kit of the family (or a kit without levels
 * yet). onCreated(full) opens the new level in the editor.
 */
export const AddLevelDialog = ({ api, kit, onClose, onCreated }) => {
  const firstTime = !kit.levelNo;
  const [rootTopic, setRootTopic] = useState('');
  const [rootName, setRootName] = useState('');
  const [topic, setTopic] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const rootId = kit.rootKitId || kit.kitId;
  const ok = topic && (topic !== 'other' || name.trim()) && (!firstTime || (rootTopic && (rootTopic !== 'other' || rootName.trim())));
  const go = async () => {
    setBusy(true);
    try {
      const { data: root } = await api.get(`/training-kits/mine/${rootId}`);
      const data = seedFrom(root.data);
      const { data: created } = await api.post('/training-kits/mine', {
        data, completion: analyze(data).pct, parentKitId: rootId,
        levelTopic: topic, levelName: name.trim() || undefined,
        ...(firstTime ? { rootTopic, rootName: rootName.trim() || undefined } : {})
      });
      const { data: full } = await api.get(`/training-kits/mine/${created.kitId}`);
      toast.success(`أُضيف ${full.label} — المستوى ${full.levelNo} من «${root.title || 'الحقيبة'}»`);
      onCreated?.(full);
    } catch (err) {
      toast.error(errorText(err, 'تعذّر إضافة المستوى'));
      setBusy(false);
    }
  };
  return (
    <Modal onClose={() => !busy && onClose()} labelledBy="tk-lvl-title">
      <h3 id="tk-lvl-title">🧩 إضافة مستوى إلى «{kit.title || 'الحقيبة'}»</h3>
      <p>كل مستوى حقيبة مستقلة بمحتواها وإصداراتها، ويُعتمد وحده. تظهر المستويات معًا تحت الحقيبة نفسها عندك وعند إدارة المشاريع والمدير، ويراجعها كلها المراجع الذي يُختار للحقيبة.</p>
      {firstTime && (
        <>
          <div className="tk-note cyan"><span className="tk-note-ico">ℹ️</span><div><b>أول تقسيم للحقيبة</b>تصبح الحقيبة الحالية المستوى 1 (برقمها نفسه مع .1)، والمستوى الجديد المستوى 2.</div></div>
          <TopicPicker id="tk-lvl-root" label="مجال المستوى 1 (الحقيبة الحالية)" value={rootTopic} onChange={setRootTopic} />
          {rootTopic === 'other' && <input className="tk-in" value={rootName} maxLength={150} onChange={(e) => setRootName(e.target.value)} placeholder="اسم المستوى 1" aria-label="اسم المستوى 1" />}
        </>
      )}
      <TopicPicker id="tk-lvl-new" label={`مجال المستوى ${firstTime ? 2 : 'الجديد'}`} value={topic} onChange={setTopic} />
      <input className="tk-in" value={name} maxLength={150} onChange={(e) => setName(e.target.value)}
        placeholder={topic === 'other' ? 'اسم المستوى (مطلوب)' : 'اسم مختصر للمستوى (اختياري) — مثال: برمجة الحساسات'} aria-label="اسم المستوى" />
      <div className="tk-modal-actions">
        <button type="button" className="tk-btn ghost" onClick={onClose} disabled={busy}>إلغاء</button>
        <button type="button" className="tk-btn primary" onClick={go} disabled={busy || !ok}>{busy ? 'جارٍ الإضافة…' : '＋ إضافة المستوى وفتحه'}</button>
      </div>
    </Modal>
  );
};

/** The kit's levels in one line (editor / review); onOpen(level) to switch. */
export const LevelsStrip = ({ levels, onOpen, onAdd }) => {
  if (!Array.isArray(levels) || !levels.length) return null;
  return (
    <div className="tk-levels" aria-label="مستويات الحقيبة">
      <b>🧩 مستويات الحقيبة:</b>
      {levels.map(l => {
        const inner = <><span className="mono">{l.label}</span>{levelTopicText(l) || `المستوى ${l.levelNo}`}<span className="st">· {l.approvedVersion ? 'معتمد' : statusOf(l).label}</span></>;
        return onOpen && !l.current
          ? <button type="button" key={l.id} className={`lv${l.closed ? ' closed' : ''}`} onClick={() => onOpen(l)} title={l.closed ? 'مسودة لم تُرسل بعد' : l.title || ''}>{inner}</button>
          : <span key={l.id} className={`lv${l.current ? ' on' : ''}`} title={l.title || ''}>{inner}</span>;
      })}
      {onAdd && <button type="button" className="tk-btn sm ghost" onClick={onAdd}>＋ مستوى</button>}
    </div>
  );
};
