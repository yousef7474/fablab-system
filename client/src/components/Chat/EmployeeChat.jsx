import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import employeeApi from '../../config/employeeApi';
import ChatThread, { Avatar } from './ChatThread';
import { NewChatDialog, MembersDialog, ExportDialog, FilesDialog } from './ChatDialogs';
import { R, errText, listTime, SECTION_AR, chatFromLink } from './chatApi';
import '../TrainingKits/TrainingKits.css';
import './Chat.css';

const LIST_POLL_MS = 8000;

/**
 * Employee dashboard tab «المحادثات»: private chats and groups between
 * employees, with files of any type, saved history and export.
 */
// `api` is the axios client of whoever is signed in: employeeApi (employees,
// the project manager) or the manager dashboard's api.
const EmployeeChat = ({ api = employeeApi, portalTarget, theme = 'dark', sectionLabels = SECTION_AR, onUnreadChange }) => {
  const [me, setMe] = useState(null);
  const [convs, setConvs] = useState(null);
  const [activeId, setActiveId] = useState(() => chatFromLink() || sessionStorage.getItem('chatActive') || null);
  const [q, setQ] = useState('');
  const [panel, setPanel] = useState(null); // new | members | export | files

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(R.list);
      setMe(data.me);
      setConvs(data.conversations);
    } catch (err) {
      setConvs(c => c || []);
      if (!convs) toast.error(errText(err, 'تعذّر تحميل المحادثات'));
    }
  }, [api]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, LIST_POLL_MS);
    return () => clearInterval(t);
  }, [load]);
  useEffect(() => {
    if (activeId) sessionStorage.setItem('chatActive', activeId); else sessionStorage.removeItem('chatActive');
  }, [activeId]);

  // The open conversation (kept even before it shows in the list — a new
  // private chat appears there after its first message).
  const [openConv, setOpenConv] = useState(null);
  const active = (convs || []).find(c => c.id === activeId) || (openConv?.id === activeId ? openConv : null);
  useEffect(() => {
    if (activeId && convs && !convs.some(c => c.id === activeId) && openConv?.id !== activeId) {
      api.get(R.conv(activeId)).then(({ data }) => setOpenConv(data.conversation)).catch(() => setActiveId(null));
    }
  }, [api, activeId, convs, openConv]);

  const open = (c) => { setOpenConv(c); setActiveId(c.id); setPanel(null); };
  const onRead = useCallback((id) => {
    setConvs(list => (list ? list.map(c => (c.id === id ? { ...c, unread: 0 } : c)) : list));
  }, []);
  // Keep the dashboard's sidebar badge in step with the list.
  useEffect(() => {
    if (convs && onUnreadChange) onUnreadChange(convs.reduce((a, c) => a + (c.unread || 0), 0));
  }, [convs, onUnreadChange]);
  const onMuted = useCallback((id, muted) => {
    setConvs(list => (list ? list.map(c => (c.id === id ? { ...c, muted } : c)) : list));
    setOpenConv(o => (o && o.id === id ? { ...o, muted } : o));
  }, []);
  const replaceConv = (c) => { setOpenConv(c); setConvs(list => (list || []).map(x => (x.id === c.id ? { ...x, ...c, unread: x.unread } : x))); };

  const s = q.trim();
  const shown = (convs || []).filter(c => !s || `${c.title} ${c.members.map(m => m.name).join(' ')}`.includes(s));
  const totalUnread = (convs || []).reduce((a, c) => a + (c.unread || 0), 0);

  return (
    <div className={`tk ch ${active ? 'has-active' : ''}`} data-theme={theme} dir="rtl">
      <div className="ch-shell">
        <aside className="ch-side" aria-label="المحادثات">
          <header className="ch-side-head">
            <div>
              <h3>المحادثات {totalUnread > 0 && <span className="ch-badge">{totalUnread}</span>}</h3>
              <small>خاصة ومجموعات بين موظفي فاب لاب</small>
            </div>
            <button type="button" className="tk-btn primary sm" onClick={() => setPanel('new')}>＋ جديدة</button>
          </header>
          <div className="ch-search">
            <input className="tk-in" placeholder="بحث في المحادثات…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="بحث في المحادثات" />
          </div>
          <div className="ch-convs" role="list">
            {convs === null && <div className="ch-none">جارٍ التحميل…</div>}
            {convs && !shown.length && (
              <div className="ch-empty">
                <span>💬</span>
                <b>{s ? 'لا نتائج' : 'لا توجد محادثات بعد'}</b>
                {!s && <small>ابدأ محادثة خاصة مع زميل أو أنشئ مجموعة لفريقك.</small>}
                {!s && <button type="button" className="tk-btn primary sm" onClick={() => setPanel('new')}>＋ محادثة جديدة</button>}
              </div>
            )}
            {shown.map(c => {
              const other = c.type === 'direct' ? c.members.find(m => m.employeeId !== me?.employeeId) : null;
              const who = c.lastSenderName && c.type === 'group' ? `${c.lastSenderName === me?.name ? 'أنت' : c.lastSenderName.split(' ')[0]}: ` : '';
              return (
                <button type="button" role="listitem" key={c.id} className={`ch-conv ${c.id === activeId ? 'on' : ''} ${c.unread ? 'unread' : ''}`} onClick={() => open(c)}>
                  <Avatar id={other?.employeeId || c.id} name={c.title} group={c.type === 'group'} size={44} />
                  <span className="ch-conv-txt">
                    <span className="ch-conv-top"><b>{c.title}</b>{c.muted && <span className="ch-muted" title="إشعارات الجوال مكتومة" aria-label="مكتومة">🔕</span>}<time>{listTime(c.lastMessageAt || c.createdAt)}</time></span>
                    <span className="ch-conv-bot"><small>{c.lastPreview ? `${who}${c.lastPreview}` : (c.type === 'group' ? `${c.members.filter(m => m.active).length} أعضاء` : 'ابدأ المحادثة')}</small>{c.unread > 0 && <span className="ch-badge">{c.unread > 99 ? '99+' : c.unread}</span>}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </aside>

        <main className="ch-main">
          {active && me ? (
            <ChatThread key={active.id} api={api} conv={active} me={me.employeeId} labels={sectionLabels}
              onBack={() => setActiveId(null)}
              onChanged={load}
              onRead={onRead}
              onMuted={onMuted}
              onOpenPanel={setPanel} />
          ) : (
            <div className="ch-welcome">
              <span className="ch-welcome-ico">💬</span>
              <h3>محادثات الفريق</h3>
              <p>تواصل مع زملائك في محادثات خاصة أو مجموعات، وشارك أي ملف — PDF، صور، DXF، STL، عروض PowerPoint، جداول Excel وغيرها حتى 50 MB، ونزّلها في أي وقت. تُحفظ المحادثات ويمكنك تصديرها PDF أو أرشيفًا كاملًا بالملفات.</p>
              <button type="button" className="tk-btn primary" onClick={() => setPanel('new')}>＋ ابدأ محادثة</button>
            </div>
          )}
        </main>
      </div>

      {panel === 'new' && <NewChatDialog api={api} target={portalTarget} theme={theme} labels={sectionLabels} onClose={() => setPanel(null)} onOpened={(c) => { open(c); load(); }} />}
      {panel === 'members' && active && (
        <MembersDialog api={api} target={portalTarget} theme={theme} conv={active} me={me?.employeeId} labels={sectionLabels}
          onClose={() => setPanel(null)} onChanged={replaceConv} onLeft={() => { setPanel(null); setActiveId(null); load(); }} />
      )}
      {panel === 'export' && active && <ExportDialog api={api} target={portalTarget} theme={theme} conv={active} onClose={() => setPanel(null)} />}
      {panel === 'files' && active && <FilesDialog api={api} target={portalTarget} theme={theme} conv={active} onClose={() => setPanel(null)} />}
    </div>
  );
};

export default EmployeeChat;
