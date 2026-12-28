import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { diffData, fmtDateTime, fmtDay, statusOf } from './kitModel';

// ── Inputs ──────────────────────────────────────────────────────

// Textarea that grows with its content (the template's autosize).
export const AutoArea = ({ value, onChange, rows = 1, ...rest }) => {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const t = ref.current;
    if (!t) return;
    t.style.height = 'auto';
    t.style.height = `${t.scrollHeight + 2}px`;
  }, [value]);
  return <textarea ref={ref} className="tk-in" rows={rows} value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...rest} />;
};

// Chips input: Enter / comma adds, Backspace on empty removes the last.
export const TagsInput = ({ id, value = [], onChange, list, placeholder }) => {
  const [draft, setDraft] = useState('');
  const inputRef = useRef(null);
  const add = (text) => {
    const next = [...value];
    String(text).split(/[,،]/).map(s => s.trim()).filter(Boolean).forEach(v => { if (!next.includes(v)) next.push(v); });
    setDraft('');
    if (next.length !== value.length) onChange(next);
  };
  return (
    <div className="tk-tags" onClick={() => inputRef.current?.focus()}>
      {value.map((t, i) => (
        <span className="tk-chip" key={`${t}-${i}`}>
          <bdi>{t}</bdi>
          <button type="button" aria-label={`إزالة ${t}`} onClick={(e) => { e.stopPropagation(); onChange(value.filter((_, j) => j !== i)); }}>×</button>
        </span>
      ))}
      <input
        ref={inputRef}
        id={id}
        value={draft}
        list={list}
        placeholder={placeholder}
        autoComplete="off"
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter' || e.key === ',' || e.key === '،') { e.preventDefault(); add(draft); }
          else if (e.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1));
        }}
        onBlur={() => { if (draft.trim()) add(draft); }}
      />
    </div>
  );
};

// Single-choice buttons (radio group).
export const Seg = ({ id, options, value, onChange, labelledBy }) => (
  <div className="tk-seg" id={id} role="radiogroup" aria-labelledby={labelledBy}>
    {options.map(o => {
      // a plain string, or { v: stored value, l: label }
      const v = typeof o === 'string' ? o : o.v;
      return <button key={v} type="button" role="radio" aria-checked={v === value} onClick={() => onChange(v)}>{typeof o === 'string' ? o : o.l}</button>;
    })}
  </div>
);

// A reviewer turned the kit into an activity kit (حقيبة أنشطة): who, why
// and the changes asked for before it can be approved. «تم الاطلاع»
// marks it read (the badge in the kits tab counts the unread ones).
// `mine`: the author's own view (shows «تم الاطلاع»).
export const ActivityNote = ({ api, kit, mine = false, onSeen }) => {
  const n = kit?.activityNote;
  const [seen, setSeen] = useState(!!n?.seenAt);
  if (!n) return null;
  const mark = async () => {
    try {
      await api.post(`/training-kits/mine/${kit.kitId || kit.id}/activity-seen`);
      setSeen(true);
      onSeen?.();
    } catch { /* stays unread */ }
  };
  return (
    <div className={`tk-note ${seen ? 'cyan' : 'violet'}`} role="status">
      <span className="tk-note-ico">🎯</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <b>حوّل {n.by || 'المراجع'} الحقيبة إلى حقيبة أنشطة · {fmtDay(n.at)}</b>
        <div className="tk-quote"><b style={{ display: 'inline' }}>السبب: </b>{n.reason}</div>
        {n.changes && <div className="tk-quote"><b style={{ display: 'inline' }}>التعديلات المطلوبة: </b>{n.changes}</div>}
        {n.changes && <div className="tk-muted-s" style={{ marginTop: 6 }}>لا تُعتمد الحقيبة حتى تُجري هذه التعديلات وتعيد إرسالها — مثل الإعادة للتعديل.</div>}
      </div>
      {mine && !seen && <button type="button" className="tk-btn sm" style={{ alignSelf: 'center' }} onClick={mark}>✓ تم الاطلاع</button>}
    </div>
  );
};

// «سحب الاعتماد»: the manager withdrew the kit's approval for changes —
// who, when, the notes, and (later) that it was sent again / re-approved.
// `mine`: the author's view («تم الاطلاع» marks it read).
export const WithdrawalNote = ({ api, kit, mine = false, seenUrl, onSeen }) => {
  const n = kit?.withdrawal;
  const [seen, setSeen] = useState(!!n?.seenAt);
  if (!n) return null;
  const mark = async () => {
    try { await api.post(seenUrl); setSeen(true); onSeen?.(); } catch { /* stays unread */ }
  };
  if (n.reapprovedAt) {
    return (
      <div className="tk-note cyan" role="status">
        <span className="tk-note-ico">↺</span>
        <div><b>اعتُمدت من جديد بعد سحب الاعتماد · {fmtDay(n.reapprovedAt)}</b>
          <span className="tk-muted-s">سحب {n.by || 'المدير'} اعتماد الإصدار {n.version} بتاريخ {fmtDay(n.at)}، ثم اعتُمد الإصدار {n.reapprovedVersion} بعد التعديل.</span>
        </div>
      </div>
    );
  }
  if (n.resentAt) {
    return (
      <div className="tk-note cyan" role="status">
        <span className="tk-note-ico">↺</span>
        <div><b>أُرسلت بعد تعديل ملاحظات سحب الاعتماد · {fmtDay(n.resentAt)}</b>
          <div className="tk-quote"><b style={{ display: 'inline' }}>ملاحظات {n.by || 'المدير'}: </b>{n.comment}</div>
        </div>
      </div>
    );
  }
  return (
    <div className="tk-note red tk-withdrawn" role="status">
      <span className="tk-note-ico">⛔</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <b>سحب {n.by || 'المدير'} اعتماد الحقيبة · {fmtDay(n.at)}</b>
        <span className="tk-muted-s">كانت معتمدة (الإصدار {n.version}{n.approvedAt ? ` — اعتُمد ${fmtDay(n.approvedAt)}` : ''})، وسُحب اعتمادها لهذه الملاحظات:</span>
        <div className="tk-quote">{n.comment}</div>
        <div className="tk-muted-s" style={{ marginTop: 6 }}>{mine
          ? 'عدّل الحقيبة حسب الملاحظات ثم أعد إرسالها — لا تُستخدم في طلب ورشة حتى تُعتمد من جديد.'
          : 'أُعيدت لمُعدّها، ولا تُستخدم في طلب ورشة حتى تُعدَّل وتُعتمد من جديد.'}</div>
      </div>
      {mine && !seen && <button type="button" className="tk-btn sm" style={{ alignSelf: 'center' }} onClick={mark}>✓ تم الاطلاع</button>}
    </div>
  );
};

// ── Files ───────────────────────────────────────────────────────

// Authenticated image (kit files need the bearer token, so <img src>
// can't load them directly). Cached per URL for the session.
const _imgCache = new Map();
export const AuthedImage = ({ api, url, alt }) => {
  const [src, setSrc] = useState(() => _imgCache.get(url) || '');
  useEffect(() => {
    let live = true;
    if (!url || _imgCache.has(url)) { setSrc(_imgCache.get(url) || ''); return undefined; }
    api.get(url, { responseType: 'blob' })
      .then(res => { const u = URL.createObjectURL(res.data); _imgCache.set(url, u); if (live) setSrc(u); })
      .catch(() => {});
    return () => { live = false; };
  }, [api, url]);
  return src ? <img src={src} alt={alt || ''} /> : <span className="tk-muted-s">…</span>;
};

// ── Layout helpers ──────────────────────────────────────────────

export const Portal = ({ target, children }) => createPortal(children, target || document.body);

// Theme of the host page that sets html[data-theme] (admin / manager
// boards), kept in sync when the user switches it.
export const useHostTheme = () => {
  const read = () => (document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark');
  const [theme, setTheme] = useState(read);
  useEffect(() => {
    const mo = new MutationObserver(() => setTheme(read()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => mo.disconnect();
  }, []);
  return theme;
};

// Locks the page behind a full-screen layer.
export const useBodyLock = () => {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);
};

// `statusOf` overrides the shared labels for a type with its own stages
// (the media design request).
export const StatusPill = ({ kit, m = false, statusOf: own }) => {
  const s = own ? own(kit) : statusOf(kit, m);
  return <span className={`tk-pill ${s.tone}`}>{s.label}</span>;
};

export const Modal = ({ children, onClose, labelledBy }) => {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="tk-modal-scrim" onClick={onClose}>
      <div className="tk-modal" role="dialog" aria-modal="true" aria-labelledby={labelledBy} onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
};

// ── History of versions + reviewer comments + what changed ──────

const Step = ({ who, role, decision, comment, at, the, direct = false }) => {
  if (!decision) {
    return (
      <div className="tk-step">
        <span className="ico wait">…</span>
        <div><span className="who">{role}</span> <span className="when">— بانتظار المراجعة</span></div>
      </div>
    );
  }
  const ok = decision === 'approved';
  return (
    <div className="tk-step">
      <span className={`ico ${ok ? 'ok' : 'back'}`}>{ok ? '✓' : '↩'}</span>
      <div>
        <span className="who">{who || role}</span>{' '}
        <span>{ok ? (role === 'المدير' ? `اعتمد ${the}${direct ? ' مباشرةً' : ''}` : 'اعتمدت المراجعة وأرسلتها للمدير') : `أعاد ${the} للتعديل`}</span>{' '}
        <span className="when">· {fmtDateTime(at)}</span>
        {comment && <div className="cmt">{comment}</div>}
      </div>
    </div>
  );
};

export const KitHistory = ({ versions = [], onView, currentVersion, diff = diffData, the = 'الحقيبة' }) => {
  const [open, setOpen] = useState(() => new Set());
  if (!versions.length) {
    return <div className="tk-blank"><span className="big">🗂</span><b>لا توجد إصدارات بعد</b><span>يظهر هنا كل إصدار تُرسله للمراجعة مع ملاحظات المراجعين.</span></div>;
  }
  const list = [...versions].sort((a, b) => b.versionNumber - a.versionNumber);
  const toggle = (n) => setOpen(s => { const x = new Set(s); if (x.has(n)) x.delete(n); else x.add(n); return x; });
  return (
    <div className="tk-history">
      {list.map(v => {
        const prev = versions.find(x => x.versionNumber === v.versionNumber - 1);
        const showDiff = open.has(v.versionNumber);
        const changes = showDiff && prev ? diff(prev.data, v.data) : [];
        return (
          <article key={v.versionId || v.versionNumber} className={`tk-ver ${v.versionNumber === currentVersion ? 'latest' : ''}`}>
            <div className="tk-ver-head">
              <h4>الإصدار <span className="mono">{v.versionNumber}</span></h4>
              <span className="when">أُرسل {fmtDateTime(v.submittedAt)}</span>
              <span className="tk-pill muted">اكتمال {v.completion || 0}%</span>
              {v.managerDecision === 'approved' && (v.withdrawnAt ? <span className="tk-pill red">سُحب اعتماده</span> : <span className="tk-pill mint">الإصدار المعتمد</span>)}
            </div>
            {v.note && <div className="tk-ver-note"><b>ما الذي تغيّر (من مُعدّ الحقيبة):</b>{v.note}</div>}
            {/* The manager may have decided directly, without the PM step. */}
            {(v.pmDecision || !v.managerDecision) && <Step role="مسؤول إدارة المشاريع" who={v.pmName} decision={v.pmDecision} comment={v.pmComment} at={v.pmAt} the={the} />}
            {(v.pmDecision === 'approved' || v.managerDecision) && (
              <Step role="المدير" who={v.managerName} decision={v.managerDecision} comment={v.managerComment} at={v.managerAt} the={the} direct={!v.pmDecision} />
            )}
            {v.withdrawnAt && (
              <div className="tk-step">
                <span className="ico back">⛔</span>
                <div>
                  <span className="who">{v.withdrawnBy || 'المدير'}</span>{' '}
                  <span>سحب اعتماد {the} وأعادها للتعديل</span>{' '}
                  <span className="when">· {fmtDateTime(v.withdrawnAt)}</span>
                  {v.withdrawComment && <div className="cmt">{v.withdrawComment}</div>}
                </div>
              </div>
            )}
            <div className="tk-ver-actions">
              {onView && <button type="button" className="tk-btn sm" onClick={() => onView(v.versionNumber)}>📄 عرض هذا الإصدار</button>}
              {prev && (
                <button type="button" className="tk-btn sm ghost" onClick={() => toggle(v.versionNumber)} aria-expanded={showDiff}>
                  {showDiff ? 'إخفاء التعديلات' : `ما الذي تغيّر عن الإصدار ${prev.versionNumber}؟`}
                </button>
              )}
            </div>
            {showDiff && (
              <div className="tk-diff">
                {!changes.length && <p className="tk-diff-empty">لا توجد تغييرات في البيانات بين الإصدارين.</p>}
                {changes.slice(0, 80).map((c, i) => (
                  <div key={i} className="tk-diff-row">
                    <span className="lbl">{c.label} <span className={`tk-pill ${c.kind === 'added' ? 'mint' : c.kind === 'removed' ? 'red' : 'amber'}`}>{c.kind === 'added' ? 'أُضيف' : c.kind === 'removed' ? 'حُذف' : 'عُدّل'}</span></span>
                    {c.before && <del>{c.before.length > 400 ? `${c.before.slice(0, 400)}…` : c.before}</del>}
                    {c.after && <ins>{c.after.length > 400 ? `${c.after.slice(0, 400)}…` : c.after}</ins>}
                  </div>
                ))}
                {changes.length > 80 && <p className="tk-diff-empty">و{changes.length - 80} تعديلًا آخر.</p>}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
};
