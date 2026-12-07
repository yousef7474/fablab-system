import React, { useEffect, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { diffData, ar } from './kitModel';
import { AutoArea, Modal } from './KitParts';
import { errorText } from './kitApi';
import { runAi, aiSection, kitContext, importTemplate, readSpreadsheet, mergeSection, mergeImport, ENUMS } from './kitAi';

const FIELDS = ['حقل واحد', 'حقلان', 'حقول', 'حقلًا'];
const KIND = { added: 'إضافة', changed: 'تعديل', removed: 'حذف' };

/**
 * One AI task over the kit, in a dialog: fill a section's empty fields
 * (task = { mode: 'complete', key }) or import a kit from Excel
 * (task = { mode: 'import', file }). Nothing changes until the employee
 * sees the list of fields the AI fills and presses «تطبيق».
 */
export const AiDialog = ({ api, kit, data, task, onApply, onClose }) => {
  const sec = task.mode === 'complete' ? aiSection(task.key, data) : null;
  const [phase, setPhase] = useState(task.mode === 'import' ? 'running' : 'ask');
  const [hint, setHint] = useState('');
  const [step, setStep] = useState('');
  const [result, setResult] = useState(null); // { after, changes }
  const [error, setError] = useState('');
  const abort = useRef(null);

  const start = async () => {
    setPhase('running'); setError('');
    abort.current = new AbortController();
    try {
      let after;
      if (task.mode === 'import') {
        setStep('قراءة الملف…');
        const text = await readSpreadsheet(task.file);
        if (!text.trim()) throw Object.assign(new Error('empty'), { response: { data: { messageAr: 'لم نجد نصًا في الملف — تأكد أنه ملف Excel للحقيبة' } } });
        setStep('يقرأ الذكاء الاصطناعي الحقيبة ويوزّعها على الحقول… قد يستغرق ذلك دقيقة أو دقيقتين');
        const answer = await runAi(api, kit.kitId, { mode: 'import', text, fileName: task.file.name, template: importTemplate(), enums: ENUMS }, { signal: abort.current.signal });
        after = mergeImport(data, answer);
      } else {
        setStep(`يكتب الذكاء الاصطناعي «${sec.label}» من بيانات حقيبتك… قد يستغرق ذلك دقيقة`);
        const answer = await runAi(api, kit.kitId, {
          mode: 'complete', section: task.key, label: sec.label, current: sec.current, context: kitContext(data), enums: ENUMS,
          hint: [sec.hint, hint.trim()].filter(Boolean).join('\n')
        }, { signal: abort.current.signal });
        after = mergeSection(data, task.key, answer);
      }
      const changes = diffData(data, after).filter(c => c.kind !== 'removed');
      setResult({ after, changes });
      setPhase('preview');
    } catch (err) {
      if (err.message === 'aborted') return;
      setError(errorText(err, 'تعذّر الحصول على اقتراحات الذكاء الاصطناعي'));
      setPhase('error');
    }
  };

  useEffect(() => {
    if (task.mode === 'import') start();
    return () => abort.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const title = task.mode === 'import' ? `📥 استيراد الحقيبة من Excel — ${task.file.name}` : `✨ إكمال «${sec?.label}» بالذكاء الاصطناعي`;
  return (
    <Modal onClose={() => phase !== 'running' && onClose()} labelledBy="tk-ai-title">
      <h3 id="tk-ai-title">{title}</h3>
      {phase === 'ask' && (
        <>
          <p>يقرأ الذكاء الاصطناعي ما كتبته في الحقيبة (البطاقة والأهداف والمخرجات والخطة…) ويقترح محتوى <b>للحقول الفارغة فقط</b> في هذا القسم — لا يغيّر ما كتبته. تراجع الاقتراحات قبل تطبيقها.</p>
          <div className="tk-field">
            <label className="tk-lbl" htmlFor="tk-ai-hint">توجيه إضافي (اختياري)</label>
            <AutoArea id="tk-ai-hint" rows={2} value={hint} onChange={setHint} placeholder="مثال: ركّز على الجانب العملي، واجعل الأسئلة مناسبة لعمر 10 – 12 سنة." />
          </div>
          <div className="tk-modal-actions">
            <button type="button" className="tk-btn ghost" onClick={onClose}>إلغاء</button>
            <button type="button" className="tk-btn primary" onClick={start}>✨ ابدأ</button>
          </div>
        </>
      )}
      {phase === 'running' && (
        <>
          <div className="tk-ai-wait" role="status"><span className="tk-ai-spin" aria-hidden="true" /><span>{step || 'جارٍ العمل…'}</span></div>
          <div className="tk-modal-actions"><button type="button" className="tk-btn ghost" onClick={() => { abort.current?.abort(); onClose(); }}>إلغاء</button></div>
        </>
      )}
      {phase === 'error' && (
        <>
          <div className="tk-note red"><span className="tk-note-ico">!</span><div>{error}</div></div>
          <div className="tk-modal-actions">
            <button type="button" className="tk-btn ghost" onClick={onClose}>إغلاق</button>
            <button type="button" className="tk-btn" onClick={start}>↻ إعادة المحاولة</button>
          </div>
        </>
      )}
      {phase === 'preview' && result && (
        <>
          {result.changes.length
            ? <p>يقترح الذكاء الاصطناعي تعبئة <b>{ar(result.changes.length, FIELDS)}</b>. راجعها ثم اضغط «تطبيق» — يمكنك تعديل أي حقل بعد ذلك.</p>
            : <p>لم يجد الذكاء الاصطناعي ما يضيفه — الحقول ممتلئة أو لا تكفي البيانات لاقتراح محتوى.</p>}
          {result.changes.length > 0 && (
            <ol className="tk-ai-changes">
              {result.changes.slice(0, 300).map((c, i) => (
                <li key={i}>
                  <span className={`tk-pill ${c.kind === 'added' ? 'mint' : 'amber'}`}>{KIND[c.kind]}</span>
                  <b>{c.label}</b>
                  <span className="v">{c.after}</span>
                </li>
              ))}
            </ol>
          )}
          <div className="tk-modal-actions">
            <button type="button" className="tk-btn ghost" onClick={onClose}>{result.changes.length ? 'تجاهل' : 'إغلاق'}</button>
            {result.changes.length > 0 && <button type="button" className="tk-btn primary" onClick={() => { onApply(result.after); toast.success('طُبّقت الاقتراحات — راجعها وعدّل ما يلزم'); onClose(); }}>✓ تطبيق</button>}
          </div>
        </>
      )}
    </Modal>
  );
};

/**
 * «🤖 مساعد الحقيبة» — a chat drawer beside the kit. The kit as it is now
 * is sent with every question, so answers refer to the employee's kit.
 * `messages` / `setMessages` live in the editor so the chat survives
 * closing the drawer.
 */
export const AiChat = ({ api, kit, data, messages, setMessages, onClose }) => {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const listRef = useRef(null);

  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }); }, [messages, busy]);

  const send = async (q) => {
    const question = String(q ?? text).trim();
    if (!question || busy) return;
    const next = [...messages, { role: 'user', text: question }];
    setMessages(next); setText(''); setBusy(true);
    try {
      const r = await runAi(api, kit.kitId, { mode: 'chat', messages: next, context: kitContext(data) });
      setMessages(m => [...m, { role: 'assistant', text: String(r?.text || '').trim() || '—' }]);
    } catch (err) {
      setMessages(m => [...m, { role: 'assistant', error: true, text: errorText(err, 'تعذّر الحصول على إجابة — حاول مرة أخرى') }]);
    } finally {
      setBusy(false);
    }
  };
  const copy = (t) => { navigator.clipboard?.writeText(t).then(() => toast.success('نُسخ النص')).catch(() => {}); };

  const SUGGEST = ['اقترح أهدافًا قابلة للقياس لهذا البرنامج', 'هل خطة الأيام مناسبة لمدة البرنامج والفئة العمرية؟', 'اقترح مخرجًا نهائيًا مميزًا للمشاركين', 'ما الذي ينقص الحقيبة قبل إرسالها للمراجعة؟'];
  return (
    <aside className="tk-ai-drawer" aria-label="مساعد الحقيبة">
      <header>
        <b>🤖 مساعد الحقيبة</b>
        <small>يعرف محتوى حقيبتك ويجيب عن أسئلتك</small>
        <span className="tk-sp" />
        {messages.length > 0 && <button type="button" className="tk-btn sm ghost" onClick={() => setMessages([])} title="محادثة جديدة">↺</button>}
        <button type="button" className="tk-ibtn" onClick={onClose} aria-label="إغلاق المساعد">✕</button>
      </header>
      <div className="tk-ai-list" ref={listRef}>
        {!messages.length && (
          <div className="tk-ai-empty">
            <p>اسأل عن أي شيء في حقيبتك: صياغة الأهداف، توزيع الأيام، أسئلة الاختبار، الاحتياجات…</p>
            {SUGGEST.map(s => <button type="button" key={s} className="tk-ai-sug" onClick={() => send(s)}>{s}</button>)}
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={`tk-ai-msg ${m.role}${m.error ? ' err' : ''}`}>
            <div className="t">{m.text}</div>
            {m.role === 'assistant' && !m.error && <button type="button" className="tk-ai-copy" onClick={() => copy(m.text)}>⧉ نسخ</button>}
          </div>
        ))}
        {busy && <div className="tk-ai-msg assistant"><span className="tk-ai-spin" aria-hidden="true" /> يكتب…</div>}
      </div>
      <form className="tk-ai-input" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <AutoArea rows={2} value={text} onChange={setText} placeholder="اكتب سؤالك…" aria-label="سؤالك للمساعد"
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
        <button type="submit" className="tk-btn primary" disabled={busy || !text.trim()}>إرسال</button>
      </form>
    </aside>
  );
};
