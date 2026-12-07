import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import axios from 'axios';
import { toast } from 'react-toastify';
import KitList, { KitFilters } from '../../TrainingKits/KitList';
import { errorText } from '../../TrainingKits/kitApi';
import MediaReview from './MediaReview';
import { MEDIA_KIND, deskRoutes } from './mediaKind';
import '../../TrainingKits/TrainingKits.css';
import './Media.css';

// No login: the key in the link is the access. A plain client, so the
// admin/employee clients' token and 401 redirects never apply here.
const deskApi = axios.create({
  baseURL: process.env.NODE_ENV === 'production' ? '/api' : (process.env.REACT_APP_API_URL || 'http://localhost:5000/api')
});

const MATCH = {
  todo: (x) => x.status === 'design',
  sent: (x) => ['admin_check', 'pm_review', 'manager_review'].includes(x.status),
  approved: (x) => x.status === 'approved',
  all: () => true
};

/**
 * صفحة المشرف العام على الإعلام — /media-desk/:token. Every design request
 * the admin page forwarded to him: he reads it, downloads its images,
 * uploads the final design and sends it back to the admin page; requests
 * returned with notes come back to «بانتظار التصميم».
 */
const MediaDesk = () => {
  const { token } = useParams();
  const R = useMemo(() => deskRoutes(token), [token]);
  const [items, setItems] = useState([]);
  const [name, setName] = useState('');
  const [state, setState] = useState('loading'); // loading | ok | denied
  const [filter, setFilter] = useState('todo');
  const [open, setOpen] = useState(null);
  const [theme, setTheme] = useState(() => { try { return localStorage.getItem('mediaDeskTheme') || 'light'; } catch { return 'light'; } });

  const load = useCallback(async () => {
    try {
      const { data } = await deskApi.get(R.list);
      setItems(Array.isArray(data.requests) ? data.requests : []);
      setName(data.supervisorName || '');
      setState('ok');
    } catch (err) {
      if (err?.response?.status === 404) setState('denied');
      else { toast.error(errorText(err, 'تعذّر تحميل الطلبات')); setState(s => (s === 'loading' ? 'denied' : s)); }
    }
  }, [R]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { document.title = 'طلبات التصميم — المشرف العام على الإعلام'; }, []);
  useEffect(() => { try { localStorage.setItem('mediaDeskTheme', theme); } catch { /* ignore */ } }, [theme]);

  const counts = useMemo(() => Object.fromEntries(Object.keys(MATCH).map(k => [k, items.filter(MATCH[k]).length])), [items]);
  const shown = items.filter(MATCH[filter]);

  return (
    <div className="tk mr-desk" data-theme={theme} dir="rtl" lang="ar">
      <header className="mr-desk-top">
        <img src="/fablab.png" alt="FabLab الأحساء" />
        <div className="ttl">
          <b>طلبات التصميم والإعلان</b>
          <span>{name || 'المشرف العام على الإعلام'}</span>
        </div>
        <span className="tk-sp" />
        <button type="button" className="tk-btn ghost" onClick={() => setTheme(t => (t === 'light' ? 'dark' : 'light'))} aria-label="تبديل الوضع الليلي">{theme === 'light' ? '🌙' : '☀'}</button>
        {state === 'ok' && <button type="button" className="tk-btn" onClick={load}>↻ <span className="hide-sm">تحديث</span></button>}
      </header>

      <main className="mr-desk-main">
        {state === 'loading' && <div className="tk-doc-loading">جارٍ التحميل…</div>}
        {state === 'denied' && (
          <div className="tk-blank">
            <span className="big">🔒</span>
            <b>الرابط غير صحيح أو لم يعد يعمل</b>
            <span>اطلب الرابط الجديد من إدارة فاب لاب الأحساء.</span>
          </div>
        )}
        {state === 'ok' && (
          <>
            <div className="tk-tab-head">
              <div>
                <h3>📣 الطلبات المحوّلة إليك</h3>
                <p>افتح الطلب لقراءة بيانات النشاط وتنزيل صوره، ثم ارفع التصميم النهائي واضغط «إرسال التصميم النهائي لصفحة الإدارة». تراجعه الإدارة ثم مسؤول إدارة المشاريع ثم المدير؛ وإن طُلب تعديل يعود الطلب إلى «بانتظار التصميم» مع الملاحظات.</p>
              </div>
            </div>
            <KitFilters value={filter} onChange={setFilter} options={[
              { key: 'todo', label: 'بانتظار التصميم', count: counts.todo },
              { key: 'sent', label: 'أُرسلت للمراجعة والاعتماد', count: counts.sent },
              { key: 'approved', label: 'المعتمدة', count: counts.approved },
              { key: 'all', label: 'الكل', count: counts.all }
            ]} />
            <KitList kits={shown} kind={MEDIA_KIND} showAuthor onOpen={(x) => setOpen(x.id)} empty={{
              title: filter === 'todo' ? 'لا توجد طلبات بانتظار التصميم' : 'لا توجد طلبات هنا',
              text: filter === 'todo' ? 'تصلك الطلبات هنا وعلى بريدك عند تحويلها من إدارة فاب لاب.' : ''
            }} />
          </>
        )}
      </main>

      {open && <MediaReview api={deskApi} role="desk" routes={R} requestId={open} theme={theme} onClose={() => { setOpen(null); load(); }} onChanged={load} />}
    </div>
  );
};

export default MediaDesk;
