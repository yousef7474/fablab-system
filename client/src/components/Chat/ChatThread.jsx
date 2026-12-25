import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import {
  R, MAX_FILE, errText, blobErrText, uploadChatFile, downloadChatFile, blobUrl, fmtSize, kindOf, extOf,
  dayKey, dayText, timeText, initials, colorOf, splitLinks
} from './chatApi';

const POLL_MS = 3000;
const DELETE_WINDOW_MS = 60 * 60 * 1000;

export const Avatar = ({ id, name, group, size = 40 }) => (
  <span className={`ch-av ${group ? 'grp' : ''}`} style={{ width: size, height: size, background: group ? undefined : colorOf(id), fontSize: size * 0.36 }} aria-hidden="true">
    {group ? '👥' : initials(name)}
  </span>
);

const Text = ({ text }) => (
  <>{splitLinks(text).map((p, i) => (/^https?:\/\//.test(p)
    ? <a key={i} href={p} target="_blank" rel="noopener noreferrer">{p}</a>
    : <React.Fragment key={i}>{p}</React.Fragment>))}</>
);

// Image preview: the small stored preview, else the image itself.
const Thumb = ({ api, file, onOpen, onLoad }) => {
  const [src, setSrc] = useState('');
  const [full, setFull] = useState(!file.hasThumb);
  const [bad, setBad] = useState(false);
  useEffect(() => {
    let live = true;
    blobUrl(api, `${R.file(file.id)}?${full ? '' : 'thumb=1&'}inline=1`).then(u => live && setSrc(u)).catch(() => live && setBad(true));
    return () => { live = false; };
  }, [api, file.id, full]);
  if (bad) return null;
  return (
    <button type="button" className="ch-img" onClick={onOpen} aria-label={`عرض ${file.name}`}>
      {src
        ? <img src={src} alt={file.name} onLoad={onLoad} onError={() => (full ? setBad(true) : setFull(true))} />
        : <span className="ch-img-wait" />}
    </button>
  );
};

// A file with its type badge. `onDownload` replaces the chat download;
// `action` replaces the download button (e.g. remove / progress).
export const FileCard = ({ api, file, compact, onDownload, action }) => {
  const [busy, setBusy] = useState(false);
  const kd = kindOf(file.name);
  const get = async () => {
    setBusy(true);
    try { await (onDownload ? onDownload(file) : downloadChatFile(api, file)); } catch (err) { toast.error(await blobErrText(err, 'تعذّر تنزيل الملف')); } finally { setBusy(false); }
  };
  return (
    <div className={`ch-file ${compact ? 'compact' : ''}`}>
      <span className={`ch-ext t-${kd.tone}`}><b>{(extOf(file.name) || 'file').slice(0, 4).toUpperCase()}</b><small>{kd.label}</small></span>
      <span className="ch-file-txt"><b title={file.name}>{file.name}</b><small>{fmtSize(file.size)}</small></span>
      {action !== undefined ? action : <button type="button" className="ch-dl" onClick={get} disabled={busy} aria-label={`تنزيل ${file.name}`} title="تنزيل">{busy ? '…' : '⬇'}</button>}
    </div>
  );
};

const Lightbox = ({ api, file, onClose }) => {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let live = true;
    blobUrl(api, `${R.file(file.id)}?inline=1`).then(u => live && setSrc(u)).catch(() => {});
    const k = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => { live = false; window.removeEventListener('keydown', k); };
  }, [api, file.id, onClose]);
  return (
    <div className="ch-lightbox" onClick={onClose} role="dialog" aria-modal="true" aria-label={file.name}>
      <div className="ch-lb-bar" onClick={(e) => e.stopPropagation()}>
        <b>{file.name}</b><small>{fmtSize(file.size)}</small>
        <button type="button" className="tk-btn sm" onClick={() => downloadChatFile(api, file).catch(err => toast.error(errText(err, 'تعذّر التنزيل')))}>⬇ تنزيل</button>
        <button type="button" className="tk-btn sm ghost" onClick={onClose} aria-label="إغلاق">✕</button>
      </div>
      {src ? <img src={src} alt={file.name} onClick={(e) => e.stopPropagation()} /> : <span className="ch-img-wait big" />}
    </div>
  );
};

const merge = (list, incoming) => {
  if (!incoming.length) return list;
  const map = new Map(list.map(m => [m.id, m]));
  incoming.forEach(m => map.set(m.id, m));
  return [...map.values()].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt) || (a.id < b.id ? -1 : 1));
};

/**
 * One conversation: history (older pages on scroll up), new messages by
 * polling, text, files (button / drag & drop / paste), read ticks.
 */
const ChatThread = ({ api, conv, me, labels, onBack, onChanged, onOpenPanel, onRead, onMuted }) => {
  const [msgs, setMsgs] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [reads, setReads] = useState([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [uploads, setUploads] = useState([]); // { key, name, size, pct, error }
  const [drag, setDrag] = useState(false);
  const [lightbox, setLightbox] = useState(null);
  const [olderBusy, setOlderBusy] = useState(false);
  const cursor = useRef(null);
  const listRef = useRef(null);
  const stick = useRef(true);       // follow new messages while at the bottom
  const keepFrom = useRef(null);    // scroll anchor when older messages load
  const fileRef = useRef(null);
  const taRef = useRef(null);
  const id = conv.id;

  // «كتم الإشعارات»: no phone notifications for this conversation (this
  // member only; messages and the unread count are unchanged).
  const [muted, setMuted] = useState(!!conv.muted);
  useEffect(() => { setMuted(!!conv.muted); }, [conv.muted]);
  const toggleMute = async () => {
    const next = !muted;
    setMuted(next);
    try {
      await api.post(R.mute(id), { muted: next });
      if (onMuted) onMuted(id, next);
      toast.success(next ? 'كُتمت إشعارات هذه المحادثة على الجوال' : 'ستصلك إشعارات هذه المحادثة على الجوال');
    } catch (err) {
      setMuted(!next);
      toast.error(errText(err, 'تعذّر حفظ الإعداد'));
    }
  };

  const markRead = useCallback(() => {
    if (document.visibilityState !== 'visible') return;
    api.post(R.read(id)).then(() => onRead && onRead(id)).catch(() => {});
  }, [api, id, onRead]);

  // First page
  useEffect(() => {
    let live = true;
    setMsgs(null);
    api.get(R.messages(id), { params: { limit: 50 } }).then(({ data }) => {
      if (!live) return;
      cursor.current = data.cursor;
      setMsgs(data.messages);
      setHasMore(data.hasMore);
      setReads(data.reads || []);
      stick.current = true;
      markRead();
    }).catch(err => { if (live) { toast.error(errText(err, 'تعذّر تحميل الرسائل')); setMsgs([]); } });
    return () => { live = false; };
  }, [api, id, markRead]);

  // Poll for new / changed messages
  useEffect(() => {
    let live = true;
    let busy = false;
    const tick = async () => {
      if (busy || !cursor.current || document.visibilityState === 'hidden') return;
      busy = true;
      try {
        const { data } = await api.get(R.messages(id), { params: { since: cursor.current } });
        if (!live) return;
        cursor.current = data.cursor;
        setReads(data.reads || []);
        if (data.messages.length) {
          let fresh = false;
          setMsgs(prev => {
            const known = new Set((prev || []).map(m => m.id));
            fresh = data.messages.some(m => !known.has(m.id) && m.senderId !== me);
            return merge(prev || [], data.messages);
          });
          if (fresh) { markRead(); onChanged && onChanged(); }
        }
      } catch { /* next tick */ } finally { busy = false; }
    };
    const t = setInterval(tick, POLL_MS);
    const vis = () => { if (document.visibilityState === 'visible') { tick(); markRead(); } };
    document.addEventListener('visibilitychange', vis);
    return () => { live = false; clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, [api, id, me, markRead, onChanged]);

  // Scroll: bottom on new messages (when following), keep place on older.
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el || !msgs) return;
    if (keepFrom.current != null) {
      el.scrollTop = el.scrollHeight - keepFrom.current;
      keepFrom.current = null;
    } else if (stick.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [msgs, uploads.length]);

  // Images finish loading after the first scroll: stay at the bottom.
  const followBottom = useCallback(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, []);

  // The message box grows with its text (up to ~6 lines).
  useLayoutEffect(() => {
    const t = taRef.current;
    if (!t) return;
    t.style.height = 'auto';
    t.style.height = `${Math.min(t.scrollHeight + 2, 160)}px`;
  }, [text]);

  const older = async () => {
    if (!hasMore || olderBusy || !msgs?.length) return;
    setOlderBusy(true);
    try {
      const { data } = await api.get(R.messages(id), { params: { before: msgs[0].createdAt, limit: 50 } });
      keepFrom.current = listRef.current.scrollHeight - listRef.current.scrollTop;
      setMsgs(prev => merge(prev, data.messages));
      setHasMore(data.hasMore);
    } catch (err) {
      toast.error(errText(err, 'تعذّر تحميل الرسائل الأقدم'));
    } finally {
      setOlderBusy(false);
    }
  };
  const onScroll = () => {
    const el = listRef.current;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (el.scrollTop < 60) older();
  };

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      const { data } = await api.post(R.messages(id), { body: text });
      setText('');
      stick.current = true;
      setMsgs(prev => merge(prev || [], [data.message]));
      onChanged && onChanged();
      requestAnimationFrame(() => taRef.current?.focus());
    } catch (err) {
      toast.error(errText(err, 'تعذّر إرسال الرسالة'));
    } finally {
      setSending(false);
    }
  };

  const sendFiles = async (list) => {
    const files = [...list];
    if (!files.length) return;
    const tooBig = files.filter(f => f.size > MAX_FILE);
    if (tooBig.length) toast.error(`أكبر من 50 MB: ${tooBig.map(f => f.name).join('، ')}`);
    const ok = files.filter(f => f.size <= MAX_FILE && f.size > 0);
    // The typed text goes with the first file as its caption.
    let caption = text.trim() ? text : '';
    if (caption && ok.length) setText('');
    const queue = ok.map((f, i) => ({ key: `${Date.now()}-${i}-${f.name}`, name: f.name, size: f.size, pct: 0, file: f }));
    setUploads(u => [...u, ...queue.map(({ file, ...x }) => x)]);
    stick.current = true;
    for (const q of queue) {
      try {
        // eslint-disable-next-line no-await-in-loop
        const m = await uploadChatFile(api, id, q.file, {
          caption,
          onProgress: (pct) => setUploads(u => u.map(x => (x.key === q.key ? { ...x, pct } : x)))
        });
        caption = '';
        setMsgs(prev => merge(prev || [], [m]));
        setUploads(u => u.filter(x => x.key !== q.key));
        onChanged && onChanged();
      } catch (err) {
        setUploads(u => u.map(x => (x.key === q.key ? { ...x, error: errText(err, 'تعذّر الرفع') } : x)));
      }
    }
  };

  const remove = async (m) => {
    if (!window.confirm(m.file ? `حذف الملف «${m.file.name}» من المحادثة لدى الجميع؟` : 'حذف هذه الرسالة لدى الجميع؟')) return;
    try {
      await api.delete(R.message(m.id));
      setMsgs(prev => prev.map(x => (x.id === m.id ? { ...x, deleted: true, body: null, file: null } : x)));
      onChanged && onChanged();
    } catch (err) {
      toast.error(errText(err, 'تعذّر الحذف'));
    }
  };

  const others = useMemo(() => reads.filter(r => r.employeeId !== me), [reads, me]);
  const nameOf = useMemo(() => Object.fromEntries(conv.members.map(x => [x.employeeId, x.name])), [conv.members]);
  const readBy = (m) => others.filter(r => r.lastReadAt && new Date(r.lastReadAt) >= new Date(m.createdAt));

  const active = conv.members.filter(x => x.active);
  const subtitle = conv.type === 'group'
    ? `${active.length} أعضاء · ${active.slice(0, 4).map(x => (x.employeeId === me ? 'أنت' : x.name.split(' ')[0])).join('، ')}${active.length > 4 ? '…' : ''}`
    : (() => {
      const o = conv.members.find(x => x.employeeId !== me);
      return [o?.title, o?.section ? (labels?.[o.section] || o.section) : null].filter(Boolean).join(' · ') || 'محادثة خاصة';
    })();

  // Render: day separators, sender runs.
  const rows = [];
  let lastDay = '';
  let prev = null;
  (msgs || []).forEach((m) => {
    const d = dayKey(m.createdAt);
    if (d !== lastDay) { rows.push(<div className="ch-day" key={`d-${d}`}><span>{dayText(m.createdAt)}</span></div>); lastDay = d; prev = null; }
    if (m.kind === 'system') { rows.push(<div className="ch-sys" key={m.id}>{m.body}</div>); prev = null; return; }
    const mine = m.senderId === me;
    const first = !prev || prev.senderId !== m.senderId || (new Date(m.createdAt) - new Date(prev.createdAt)) > 5 * 60 * 1000;
    prev = m;
    const rb = mine ? readBy(m) : [];
    const allRead = mine && others.length > 0 && rb.length === others.length;
    const canDelete = mine && !m.deleted && Date.now() - new Date(m.createdAt).getTime() < DELETE_WINDOW_MS;
    rows.push(
      <div key={m.id} className={`ch-msg ${mine ? 'me' : ''} ${first ? 'first' : ''}`}>
        {!mine && conv.type === 'group' && (first ? <Avatar id={m.senderId} name={m.senderName} size={30} /> : <span className="ch-av-sp" />)}
        <div className="ch-bub-wrap">
          {!mine && conv.type === 'group' && first && <span className="ch-sender" style={{ color: colorOf(m.senderId) }}>{m.senderName || nameOf[m.senderId] || '—'}</span>}
          <div className={`ch-bub ${m.deleted ? 'gone' : ''} ${m.file ? 'has-file' : ''}`}>
            {m.deleted ? <span className="ch-gone">🚫 حُذفت هذه الرسالة</span> : (
              <>
                {m.file?.isImage && <Thumb api={api} file={m.file} onOpen={() => setLightbox(m.file)} onLoad={followBottom} />}
                {m.file && <FileCard api={api} file={m.file} compact={m.file.isImage} />}
                {m.body && <div className="ch-text" dir="auto"><Text text={m.body} /></div>}
              </>
            )}
            <span className="ch-meta">
              <time dateTime={m.createdAt}>{timeText(m.createdAt)}</time>
              {mine && !m.deleted && (
                <span className={`ch-tick ${allRead ? 'read' : ''}`}
                  title={conv.type === 'group' ? (rb.length ? `قرأها: ${rb.map(r => nameOf[r.employeeId] || '').join('، ')}` : 'لم يقرأها أحد بعد') : (allRead ? 'مقروءة' : 'أُرسلت')}>
                  {allRead || rb.length ? '✓✓' : '✓'}
                </span>
              )}
            </span>
            {canDelete && <button type="button" className="ch-del" onClick={() => remove(m)} title="حذف لدى الجميع (خلال ساعة من الإرسال)" aria-label="حذف الرسالة">🗑</button>}
          </div>
        </div>
      </div>
    );
  });

  const onDrop = (e) => { e.preventDefault(); setDrag(false); if (e.dataTransfer?.files?.length) sendFiles(e.dataTransfer.files); };
  const onPaste = (e) => {
    const files = [...(e.clipboardData?.files || [])];
    if (files.length) { e.preventDefault(); sendFiles(files); }
  };

  return (
    <section className="ch-thread" aria-label={conv.title}
      onDragEnter={(e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); setDrag(true); } }}
      onDragOver={(e) => { if (drag) e.preventDefault(); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDrag(false); }}
      onDrop={onDrop}>
      <header className="ch-thead">
        {onBack && <button type="button" className="ch-ibtn ch-back" onClick={onBack} aria-label="رجوع إلى المحادثات">→</button>}
        <Avatar id={conv.type === 'group' ? conv.id : conv.members.find(x => x.employeeId !== me)?.employeeId} name={conv.title} group={conv.type === 'group'} />
        <div className="ch-thead-txt">
          <b>{conv.title}</b>
          <small>{subtitle}</small>
        </div>
        <div className="ch-thead-act">
          <button type="button" className={`ch-ibtn ch-mute ${muted ? 'is-muted' : ''}`} onClick={toggleMute} aria-pressed={muted}
            title={muted ? 'إشعارات الجوال مكتومة — اضغط لتفعيلها' : 'كتم إشعارات الجوال لهذه المحادثة'}
            aria-label={muted ? 'تفعيل إشعارات المحادثة' : 'كتم إشعارات المحادثة'}>{muted ? '🔕' : '🔔'}</button>
          <button type="button" className="ch-ibtn" onClick={() => onOpenPanel('files')} title="الملفات المشتركة" aria-label="الملفات المشتركة">📁</button>
          <button type="button" className="ch-ibtn" onClick={() => onOpenPanel('export')} title="تصدير المحادثة" aria-label="تصدير المحادثة">⬇</button>
          {conv.type === 'group' && <button type="button" className="ch-ibtn" onClick={() => onOpenPanel('members')} title="الأعضاء والإعدادات" aria-label="أعضاء المجموعة">👥</button>}
        </div>
      </header>

      <div className="ch-list" ref={listRef} onScroll={onScroll} aria-live="polite">
        {msgs === null && <div className="ch-loading">جارٍ تحميل الرسائل…</div>}
        {hasMore && <button type="button" className="ch-older" onClick={older} disabled={olderBusy}>{olderBusy ? 'جارٍ التحميل…' : 'رسائل أقدم'}</button>}
        {msgs && !msgs.length && (
          <div className="ch-hello">
            <span>👋</span>
            <b>ابدأ المحادثة</b>
            <small>اكتب رسالة أو اسحب ملفات إلى هنا — يُقبل أي نوع: PDF، صور، DXF، STL، PowerPoint، Excel… حتى 50 MB للملف.</small>
          </div>
        )}
        {rows}
        {uploads.map(u => (
          <div key={u.key} className="ch-msg me">
            <div className="ch-bub-wrap"><div className={`ch-bub ch-up ${u.error ? 'err' : ''}`}>
              <div className="ch-file compact">
                <span className={`ch-ext t-${kindOf(u.name).tone}`}><b>{(extOf(u.name) || 'file').slice(0, 4).toUpperCase()}</b></span>
                <span className="ch-file-txt"><b>{u.name}</b><small>{u.error || `${fmtSize(u.size)} · ${u.pct}%`}</small></span>
                {u.error && <button type="button" className="ch-dl" onClick={() => setUploads(x => x.filter(y => y.key !== u.key))} aria-label="إخفاء">✕</button>}
              </div>
              {!u.error && <span className="ch-bar"><i style={{ width: `${u.pct}%` }} /></span>}
            </div></div>
          </div>
        ))}
      </div>

      <footer className="ch-compose">
        <input ref={fileRef} type="file" multiple hidden onChange={(e) => { sendFiles(e.target.files); e.target.value = ''; }} />
        <button type="button" className="ch-ibtn ch-attach" onClick={() => fileRef.current?.click()} title="إرفاق ملفات (أي نوع، حتى 50 MB)" aria-label="إرفاق ملفات">📎</button>
        <textarea ref={taRef} className="ch-input" rows={1} value={text} maxLength={5000} dir="auto"
          placeholder="اكتب رسالة…"
          title="Enter للإرسال، Shift+Enter لسطر جديد"
          onChange={(e) => setText(e.target.value)}
          onPaste={onPaste}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
          aria-label="نص الرسالة" />
        <button type="button" className="ch-send" onClick={send} disabled={sending || !text.trim()} aria-label="إرسال">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 2 11 13" /><path d="M22 2 15 22l-4-9-9-4 20-7z" /></svg>
        </button>
      </footer>

      {drag && <div className="ch-drop"><span>📎</span><b>أفلت الملفات لإرسالها</b><small>أي نوع — حتى 50 MB للملف</small></div>}
      {lightbox && <Lightbox api={api} file={lightbox} onClose={() => setLightbox(null)} />}
    </section>
  );
};

export default ChatThread;
