// Review workflow shared by the training kits (الحقائب التدريبية) and the
// execution plans (الخطط التنفيذية): the employee fills the form and sends
// it to the project manager (مسؤول إدارة المشاريع); she approves it on to
// the manager or returns it with comments; the manager gives the final
// approval or returns it. Every submission is frozen as a version, so the
// edit history and every comment stay visible.
//
// createReviewFlow(cfg) builds the route handlers for one document type:
//   Doc / Version / File — the Sequelize models
//   ID / NO              — the document's id and number attributes
//   table, lock          — table name (numbering) and advisory-lock name
//   fmtNo(n)             — 'TK-001' / 'EP-001'
//   titleOf(data)        — list title (null = not ready to send)
//   fileIdsOf(data)      — Set of fileIds the data refers to
//   render(o)            — printable HTML document
//   zip(o)               — adds the files to the "download everything" ZIP
//   prepare(data, doc)   — optional async lookups for render (→ o.extra),
//                          e.g. the live status of documents a plan links
//   onApproved(o)        — optional; runs inside the manager's approval
//                          transaction (e.g. create the workshop). Throw
//                          { status, message, messageAr } to refuse.
//   onDeleted(doc)       — optional; after the manager's (soft) delete
//   onEvent(type, o)     — optional; after submit ('submitted') and each
//                          review decision ('pm_approved' | 'pm_returned' |
//                          'approved' | 'returned') — e.g. notifications
//   checkSubmit(doc, req) — optional async check before sending; return
//                          { status, message, messageAr } to refuse
//   meta(doc)            — optional extra summary fields (e.g. workshopId)
//   directManager        — optional (training kits): a sent document reaches
//                          the PM and the manager together. Whoever opens it
//                          chooses (POST …/claim): review it themselves or
//                          hand it to the other one. That holds the review
//                          (reviewLockBy 'pm' | 'manager' on the Doc); the
//                          other sees who has it, and only the holder decides.
//                          The PM's approval still goes on to the manager;
//                          the manager's approval is final straight away.
//   managerOnly          — optional (financial requests): no project manager
//                          stage. A sent document goes straight to the
//                          manager (manager_review); older ones still at
//                          pm_review are the manager's too. Or a function
//                          (data) → boolean, per document (financial
//                          requests: those issued from a workshop request go
//                          through the PM — pm_review is then the PM's).
//                          pmScopeSql: the SQL condition of the documents
//                          the PM sees then (the others never reach her).
//   managerEdit          — optional { keys, check(data), at? }: during review
//                          the manager fills / edits these parts of the
//                          data (PUT …/admin/…/:id/data) — written to the
//                          draft and the version under review — and
//                          check(data) lists what is still missing before
//                          the manager may approve. `at` ('forms.finance')
//                          puts the parts in a nested object of the data
//                          (the training kit's finance form); the body's
//                          data is then that object.
//   editWindow()         — optional async () → boolean (training kits): while
//                          true the author may also edit a sent or approved
//                          document and send it again — a new version that
//                          goes back to review (the approved version stays
//                          the approved one until the new one is approved).
//   editInReview         — optional true (execution plans): the author may
//                          edit a document under review (pm_review /
//                          manager_review — never an approved one) and send
//                          it again: a new version, back to the PM. The
//                          reviewers keep seeing the sent version until
//                          then (a decision names the version it read —
//                          body.version — so a newer one is never decided
//                          unseen); on approval, edits not sent are dropped
//                          (the data goes back to the approved version).
//   withdraw             — optional (training kits; the Doc has a `withdrawal`
//                          JSON column and the Version withdrawnAt /
//                          withdrawnBy / withdrawComment): the manager may
//                          withdraw the approval of an approved document
//                          (POST …/admin/…/:id/withdraw { comment }) — it goes
//                          back to its author with the notes and loses its
//                          approved version until it is approved again.
//   extraCols(data)      — optional: more columns to store on save (e.g. the
//                          kit's category, so lists need not load the data)
//   onSubmitted(o)       — optional; runs inside the submit's transaction
//                          ({ doc, versionNumber, employee, transaction }).
//                          Throw an Error with status + messageAr to refuse
//                          (nothing is sent). The workshop request issues its
//                          finance request here.
//   _issue(o)            — (returned) creates a document already sent, for
//                          another flow: { employeeId, data, note, actorName,
//                          transaction, attach?, asDraft? } → the new doc
//                          (version 1, pm_review — or manager_review with
//                          managerOnly); asDraft: a draft its author checks
//                          and sends (no version yet, nobody is told).
//                          attach(doc, transaction) → the final data, after
//                          copying files to the new doc (before version 1 is
//                          frozen). The manager is told after the commit.
//   label(d)             — optional: the document's number as shown (the
//                          training kit's levels: TK-002.3); default fmtNo(n)
//   beforeCreate(req, t) — optional async, inside the create transaction:
//                          → { cols, noNumber } more columns for the new
//                          document, and noNumber = no number of its own (a
//                          kit's level). Throw status + messageAr to refuse.
//   beforeDelete(doc)    — optional async → { status, messageAr } refuses the
//                          delete (the employee's or the manager's)
//   onClaimed(o) / onReleased(o) — optional (directManager), after the review
//                          hold is taken ({ doc, target, holderName, via }) or
//                          let go ({ doc, stage })
//   extraFull(doc)       — optional async → more fields for the full view
//   w                    — the wording; w.m = masculine noun (الطلب)
const path = require('path');
const sgMail = require('@sendgrid/mail');
const JSZip = require('jszip');
const { Op, literal } = require('sequelize');
const { sequelize } = require('../config/database');
const { Employee, Settings, Notification, Admin } = require('../models');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
if (process.env.SENDGRID_API_KEY) sgMail.setApiKey(process.env.SENDGRID_API_KEY);

const PM_SETTING = 'training_kit_pm';
const EDITABLE = ['draft', 'returned'];
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_DATA_CHARS = 2 * 1024 * 1024;

const bad = (res, status, message, messageAr, extra = {}) => res.status(status).json({ message, messageAr, ...extra });
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeName = (s) => String(s || '').replace(/[\\/:*?"<>|]+/g, '-').trim().slice(0, 120) || 'file';

// ─────────────── People ───────────────

// The project manager is chosen by the manager (Settings); until then the
// employee named …البوعبيد (م. نوف) is used. One PM reviews every type.
const pmEmployee = async () => {
  const row = await Settings.findByPk(PM_SETTING);
  const id = row?.value?.employeeId;
  if (id) {
    const e = await Employee.findByPk(id);
    if (e && e.isActive) return e;
  }
  return Employee.findOne({ where: { isActive: true, name: { [Op.iLike]: '%البوعبيد%' } } });
};

const isPM = async (employee) => {
  const pm = await pmEmployee();
  return !!(pm && employee && pm.employeeId === employee.employeeId);
};

const sendMail = async (tag, to, subject, bodyHtml) => {
  if (!to || (Array.isArray(to) && !to.length) || !process.env.SENDGRID_API_KEY) return;
  try {
    await sgMail.send({
      to,
      from: { email: process.env.SENDGRID_FROM_EMAIL, name: process.env.SENDGRID_FROM_NAME || 'FABLAB Al-Ahsa' },
      subject,
      html: `<div dir="rtl" style="font-family:Segoe UI,Tahoma,Arial,sans-serif;background:#f4f6fb;padding:24px;color:#0f172a">
        <div style="max-width:620px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 20px rgba(15,23,42,.08)">
          <div style="background:linear-gradient(135deg,#7f1d1d,#EE2329);color:#fff;padding:18px 22px">
            <div style="font-size:12px;opacity:.85">FABLAB الأحساء · ${esc(tag)}</div>
            <div style="font-size:19px;font-weight:800;margin-top:4px">${esc(subject)}</div>
          </div>
          <div style="padding:20px 22px;font-size:14px;line-height:1.8">${bodyHtml}</div>
        </div></div>`
    });
  } catch (err) {
    console.error(`${tag} email failed:`, err?.response?.body || err.message);
  }
};

const commentBox = (label, text) => (text
  ? `<div style="background:#fff7ed;border-right:4px solid #f59e0b;border-radius:8px;padding:10px 14px;margin:12px 0"><b>${esc(label)}</b><div style="white-space:pre-wrap">${esc(text)}</div></div>`
  : '');

const sendFile = (res, f) => {
  res.set('Content-Type', f.mime || 'application/octet-stream');
  res.set('Content-Disposition', `attachment; filename="file"; filename*=UTF-8''${encodeURIComponent(f.name)}`);
  res.send(Buffer.from(f.content));
};

const createReviewFlow = (cfg) => {
  const { Doc, Version, File, ID, NO, table, lock, fmtNo, titleOf, fileIdsOf, render, zip, w } = cfg;
  // Gender agreement: g('feminine', 'masculine')
  const g = (f, m) => (w.m ? m : f);
  const log = (fn, err) => console.error(`${w.logTag} ${fn}:`, err);
  const fail = (res, fn) => (err) => { log(fn, err); res.status(500).json({ message: 'Server error' }); };
  const notFound = (res) => bad(res, 404, 'Not found', `${w.the} غير ${g('موجودة', 'موجود')}`);
  const withAuthor = { model: Employee, as: 'author', attributes: ['employeeId', 'name', 'section', 'email'] };
  const direct = !!cfg.directManager;
  // No PM stage: for every document (true), or per document (a function).
  const mgrOnly = cfg.managerOnly === true;
  const mgrOnlyOf = (data) => (typeof cfg.managerOnly === 'function' ? !!cfg.managerOnly(data || {}) : mgrOnly);
  // Statuses the manager decides on.
  const MGR_STATUSES = mgrOnly ? ['manager_review', 'pm_review'] : ['manager_review'];
  // Clears the review hold (training kits only have the columns).
  const unlock = direct ? { reviewLockBy: null, reviewLockName: null, reviewLockAt: null, reviewLockVia: null } : {};
  const lockOf = (d) => (direct && d.status === 'pm_review' && d.reviewLockBy
    ? { by: d.reviewLockBy, name: d.reviewLockName, at: d.reviewLockAt, via: d.reviewLockVia || null } : null);
  const LOCK_MSG = {
    pm: (d) => `${w.the} قيد المراجعة عند إدارة المشاريع${d.reviewLockName ? ` (${d.reviewLockName})` : ''}`,
    manager: (d) => `${w.the} قيد المراجعة عند المدير${d.reviewLockName ? ` (${d.reviewLockName})` : ''}`
  };
  const CLAIM_MSG = `اختر أولًا من ${g('يراجعها', 'يراجعه')}: «أراجعها أنا» أو التحويل للطرف الآخر`;
  const refuse = (status, message, messageAr, code) => Object.assign(new Error(message), { status, messageAr, code });

  const noOf = (d) => (cfg.label ? cfg.label(d) : fmtNo(d[NO]));
  const assignNumber = (transaction) => sequelize.query(
    `SELECT COALESCE(MAX("${NO}"), 0) + 1 AS next FROM ${table}`, { transaction }
  ).then(([rows]) => Number(rows?.[0]?.next) || 1);

  // `id` / `number` are the type-neutral names the shared client views use.
  const summary = (d) => ({
    id: d[ID],
    number: d[NO],
    label: noOf(d),
    [ID]: d[ID],
    [NO]: d[NO],
    title: d.title,
    status: d.status,
    returnedBy: d.returnedBy,
    completion: d.completion,
    currentVersion: d.currentVersion,
    submittedAt: d.submittedAt,
    approvedAt: d.approvedAt,
    approvedVersion: d.approvedVersion,
    ...(direct ? { lock: lockOf(d) } : {}),
    ...(cfg.withdraw ? { withdrawal: d.withdrawal || null } : {}),
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    author: d.author ? { employeeId: d.author.employeeId, name: d.author.name, section: d.author.section } : undefined,
    ...(cfg.meta ? cfg.meta(d) : {})
  });

  const versions = (id) => Version.findAll({ where: { [ID]: id }, order: [['versionNumber', 'ASC']] });
  const filesMeta = (id) => File.findAll({
    where: { [ID]: id }, attributes: ['fileId', 'kind', 'name', 'mime', 'size', 'createdAt'], order: [['createdAt', 'ASC']]
  });
  const full = async (d, { withDraft = true } = {}) => {
    const [vs, fs, more] = await Promise.all([versions(d[ID]), filesMeta(d[ID]), cfg.extraFull ? cfg.extraFull(d) : null]);
    return { ...summary(d), ...(more || {}), data: withDraft ? d.data : undefined, versions: vs, files: fs };
  };

  // Files the data refers to: rows, images as data URLs, name/size.
  const assets = async (id, data) => {
    const ids = [...fileIdsOf(data)];
    const rows = ids.length ? await File.findAll({ where: { [ID]: id, fileId: ids } }) : [];
    const images = {}; const files = {};
    rows.forEach(f => {
      files[f.fileId] = { name: f.name, size: f.size };
      if (f.kind === 'image') images[f.fileId] = `data:${f.mime || 'image/jpeg'};base64,${Buffer.from(f.content).toString('base64')}`;
    });
    return { rows, images, files };
  };

  // The data + version a reviewer asked for (?version=N; default latest).
  const pick = async (d, versionParam, { allowDraft, preferDraft = false }) => {
    if (allowDraft && preferDraft) return { version: null, data: d.data };
    const vs = await versions(d[ID]);
    const n = Number(versionParam);
    const version = n ? vs.find(v => v.versionNumber === n) : vs[vs.length - 1];
    if (version) return { version, data: version.data };
    if (allowDraft) return { version: null, data: d.data };
    return null;
  };

  const authorOf = async (d) => d.author || Employee.findByPk(d.employeeId, { attributes: ['name', 'section'] });

  // ?part=<key> renders one part (an attachment form) on its own;
  // ?audience=participant leaves out answer keys.
  const sendDocument = async (req, res, d, picked) => {
    const author = await authorOf(d);
    const { images, files } = await assets(d[ID], picked.data);
    const extra = cfg.prepare ? await cfg.prepare(picked.data || {}, d) : {};
    const html = render({ doc: d, version: picked.version, data: picked.data, author, images, files, extra, part: req.query.part || null, audience: req.query.audience || null });
    if (!html) return notFound(res);
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  };

  const sendZip = async (res, d, picked) => {
    const author = await authorOf(d);
    const data = picked.data || {};
    const { rows, images, files } = await assets(d[ID], data);
    const extra = cfg.prepare ? await cfg.prepare(data, d) : {};
    const byId = new Map(rows.map(f => [f.fileId, f]));
    const out = new JSZip();
    const used = new Set();
    const add = (p, content) => {
      let q = p; let i = 2;
      while (used.has(q)) { const dot = p.lastIndexOf('.'); q = dot > 0 ? `${p.slice(0, dot)} (${i})${p.slice(dot)}` : `${p} (${i})`; i++; }
      used.add(q);
      out.file(q, content);
    };
    const base = `${noOf(d)} - ${safeName(d.title || w.a)}${picked.version ? ` - v${picked.version.versionNumber}` : ''}`;
    add(`${base}.html`, render({ doc: d, version: picked.version, data, author, images, files, extra }));
    add('data.json', JSON.stringify(data, null, 2));
    zip({ data, byId, add, safeName, extra, renderPart: (part, audience) => render({ doc: d, version: picked.version, data, author, images, files, extra, part, audience }) });
    const buf = await out.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
    res.set('Content-Type', 'application/zip');
    res.set('Content-Disposition', `attachment; filename="${w.zipName}.zip"; filename*=UTF-8''${encodeURIComponent(`${base}.zip`)}`);
    res.send(buf);
  };

  // ═════════════════════ Employee ═════════════════════

  const mine = (req) => Doc.findOne({ where: { [ID]: req.params.id, employeeId: req.employee.employeeId } });
  // cfg.editWindow: the author may edit a sent / approved document too.
  const editOpen = async () => (cfg.editWindow ? !!(await cfg.editWindow()) : false);
  const inReviewEdit = (d) => !!cfg.editInReview && ['pm_review', 'manager_review'].includes(d.status);
  const canEdit = async (d) => EDITABLE.includes(d.status) || inReviewEdit(d) || (d.status !== 'draft' && await editOpen());
  const editFlag = (d, open) => (cfg.editWindow ? { editOpen: open } : cfg.editInReview ? { editOpen: inReviewEdit(d) } : {});
  // cfg.editInReview: edits made since the version under review, not sent yet.
  const unsentOf = async (d) => {
    if (!inReviewEdit(d)) return {};
    const last = await Version.findOne({ where: { [ID]: d[ID], versionNumber: d.currentVersion }, attributes: ['data'] });
    return { unsent: !!last && JSON.stringify(last.data) !== JSON.stringify(d.data) };
  };
  const extra = (data) => (cfg.extraCols && data ? cfg.extraCols(data) : {});

  const myList = async (req, res) => {
    try {
      const docs = await Doc.findAll({
        where: { employeeId: req.employee.employeeId },
        attributes: { exclude: ['data'] },
        order: [['updatedAt', 'DESC']]
      });
      // latest reviewer comment, so the list can say why it came back
      const returned = docs.filter(d => d.status === 'returned').map(d => d[ID]);
      const latest = returned.length ? await Version.findAll({ where: { [ID]: returned }, order: [['versionNumber', 'DESC']] }) : [];
      const open = await editOpen();
      res.json(docs.map(d => {
        const v = latest.find(x => x[ID] === d[ID]);
        const withdrawn = cfg.withdraw && d.status === 'returned' && d.withdrawal && !d.withdrawal.resentAt;
        return { ...summary(d), lastComment: withdrawn ? d.withdrawal.comment : v ? (v.managerDecision === 'returned' ? v.managerComment : v.pmComment) : null, ...editFlag(d, open) };
      }));
    } catch (err) { fail(res, 'myList')(err); }
  };

  const myCreate = async (req, res) => {
    try {
      const data = req.body?.data || null;
      if (data && JSON.stringify(data).length > MAX_DATA_CHARS) return bad(res, 413, 'Data too large', `بيانات ${w.the} كبيرة جدًا`);
      const d = await sequelize.transaction(async (transaction) => {
        await sequelize.query(`SELECT pg_advisory_xact_lock(hashtext('${lock}'))`, { transaction });
        const pre = cfg.beforeCreate ? await cfg.beforeCreate(req, transaction) : null;
        const number = pre?.noNumber ? null : await assignNumber(transaction);
        return Doc.create({
          [NO]: number,
          employeeId: req.employee.employeeId,
          title: titleOf(data, req.employee),
          data,
          ...extra(data),
          ...(pre?.cols || {}),
          completion: Math.max(0, Math.min(100, Number(req.body?.completion) || 0))
        }, { transaction });
      });
      res.status(201).json(await full(d));
    } catch (err) {
      if (err && err.status && err.messageAr) return bad(res, err.status, err.message || 'Refused', err.messageAr);
      fail(res, 'myCreate')(err);
    }
  };

  const myGet = async (req, res) => {
    try {
      const d = await mine(req);
      if (!d) return notFound(res);
      res.json({ ...(await full(d)), pm: (await pmEmployee())?.name || null, ...editFlag(d, cfg.editWindow ? await editOpen() : false), ...(await unsentOf(d)) });
    } catch (err) { fail(res, 'myGet')(err); }
  };

  const mySave = async (req, res) => {
    try {
      const d = await mine(req);
      if (!d) return notFound(res);
      if (!(await canEdit(d))) {
        return bad(res, 409, 'Under review — cannot be edited', d.status === 'approved'
          ? `${g('اعتُمدت', 'اعتُمد')} ${w.the} ولا يمكن ${g('تعديلها', 'تعديله')} — أغلقها وافتحها من جديد`
          : `${w.the} قيد المراجعة ولا يمكن ${g('تعديلها', 'تعديله')} الآن`, { code: 'LOCKED' });
      }
      const data = req.body?.data;
      if (!data || typeof data !== 'object' || !cfg.validData(data)) return bad(res, 400, 'Invalid data', `بيانات ${w.the} غير صحيحة`);
      if (JSON.stringify(data).length > MAX_DATA_CHARS) return bad(res, 413, 'Data too large', `بيانات ${w.the} كبيرة جدًا`);
      // A sent / approved document edited in the edit window keeps the
      // title (and summary columns) of its sent version for the reviewers'
      // lists until it is sent again.
      const sentDoc = !EDITABLE.includes(d.status);
      await d.update({ data, ...(sentDoc ? {} : { title: titleOf(data, req.employee), ...extra(data) }), completion: Math.max(0, Math.min(100, Number(req.body?.completion) || 0)) });
      res.json({ ok: true, updatedAt: d.updatedAt });
    } catch (err) { fail(res, 'mySave')(err); }
  };

  // Only a draft that was never sent; its files go with it.
  const myDelete = async (req, res) => {
    try {
      const d = await mine(req);
      if (!d) return notFound(res);
      if (cfg.beforeDelete) {
        const no = await cfg.beforeDelete(d);
        if (no) return bad(res, no.status || 409, no.message || 'Refused', no.messageAr);
      }
      // Types with an archive (training kits): any of them, approved or
      // not, goes to the employee's «المحذوفة» and can be restored.
      if (cfg.trash) {
        await d.update({ deletedBy: 'employee' });
        await d.destroy();
        console.log(`${w.logTag} ${noOf(d)} (${d[ID]}) moved to the archive by employee ${req.employee.employeeId}`);
        return res.json({ ok: true, archived: true });
      }
      if (d.currentVersion > 0) return bad(res, 409, 'Already submitted', `لا يمكن حذف ${w.one} سبق ${g('إرسالها', 'إرساله')} للمراجعة`);
      await File.destroy({ where: { [ID]: d[ID] } });
      await d.destroy({ force: true });
      res.json({ ok: true });
    } catch (err) { fail(res, 'myDelete')(err); }
  };

  // GET /mine/trash — what the employee deleted (restorable).
  const myTrash = async (req, res) => {
    try {
      if (!cfg.trash) return res.json([]);
      const docs = await Doc.findAll({
        where: { employeeId: req.employee.employeeId, deletedBy: 'employee', deletedAt: { [Op.ne]: null } },
        attributes: { exclude: ['data'] },
        paranoid: false,
        order: [['deletedAt', 'DESC']]
      });
      res.json(docs.map(d => ({ ...summary(d), deletedAt: d.deletedAt })));
    } catch (err) { fail(res, 'myTrash')(err); }
  };

  // POST /mine/:id/restore — back where it was, with the same status.
  const myRestore = async (req, res) => {
    try {
      if (!cfg.trash) return notFound(res);
      const d = await Doc.findOne({ where: { [ID]: req.params.id, employeeId: req.employee.employeeId, deletedBy: 'employee' }, paranoid: false });
      if (!d || !d.deletedAt) return notFound(res);
      await d.restore();
      await d.update({ deletedBy: null });
      console.log(`${w.logTag} ${noOf(d)} (${d[ID]}) restored by employee ${req.employee.employeeId}`);
      res.json({ ok: true, ...summary(d) });
    } catch (err) { fail(res, 'myRestore')(err); }
  };

  // POST /mine/:id/files — raw body; name in X-File-Name (URI-encoded),
  // type in X-File-Type, ?kind=image|attachment.
  const myUpload = async (req, res) => {
    try {
      const d = await mine(req);
      if (!d) return notFound(res);
      if (!(await canEdit(d))) return bad(res, 409, 'Under review', `${w.the} قيد المراجعة ولا يمكن ${g('تعديلها', 'تعديله')} الآن`);
      const buf = req.body;
      if (!Buffer.isBuffer(buf) || !buf.length) return bad(res, 400, 'Empty file', 'الملف فارغ');
      if (buf.length > MAX_FILE_BYTES) return bad(res, 413, 'File too large', `الملف أكبر من ${MAX_FILE_BYTES / 1048576} MB`);
      let name = 'file';
      try { name = decodeURIComponent(String(req.get('X-File-Name') || 'file')); } catch { /* keep default */ }
      const f = await File.create({
        [ID]: d[ID],
        kind: req.query.kind === 'image' ? 'image' : 'attachment',
        name: name.slice(0, 250),
        mime: String(req.get('X-File-Type') || 'application/octet-stream').slice(0, 120),
        size: buf.length,
        content: buf,
        uploadedBy: req.employee.employeeId
      });
      res.status(201).json({ fileId: f.fileId, name: f.name, size: f.size, mime: f.mime, kind: f.kind });
    } catch (err) { fail(res, 'myUpload')(err); }
  };

  // Removing a file from the draft deletes it unless a submitted version
  // still refers to it (the history keeps it).
  const myDeleteFile = async (req, res) => {
    try {
      const d = await mine(req);
      if (!d) return notFound(res);
      if (!(await canEdit(d))) return bad(res, 409, 'Under review', `${w.the} قيد المراجعة ولا يمكن ${g('تعديلها', 'تعديله')} الآن`);
      const vs = await versions(d[ID]);
      const kept = vs.some(v => fileIdsOf(v.data).has(req.params.fileId));
      if (!kept) await File.destroy({ where: { [ID]: d[ID], fileId: req.params.fileId } });
      res.json({ ok: true, kept });
    } catch (err) { fail(res, 'myDeleteFile')(err); }
  };

  const myFile = async (req, res) => {
    try {
      const f = await File.findByPk(req.params.fileId);
      const d = f && await Doc.findByPk(f[ID], { attributes: [ID, 'employeeId'] });
      if (!f || !d || d.employeeId !== req.employee.employeeId) return bad(res, 404, 'File not found', 'الملف غير موجود');
      sendFile(res, f);
    } catch (err) { fail(res, 'myFile')(err); }
  };

  const mySubmit = async (req, res) => {
    try {
      const d = await mine(req);
      if (!d) return notFound(res);
      // A sent / approved document goes again only through the edit window,
      // and only with something changed since the last version.
      const resend = !EDITABLE.includes(d.status);
      if (resend && !(await canEdit(d))) return bad(res, 409, 'Already sent', `${w.the} ${g('مُرسلة', 'مُرسل')} بالفعل وقيد المراجعة`);
      if (resend) {
        const last = await Version.findOne({ where: { [ID]: d[ID], versionNumber: d.currentVersion } });
        if (last && JSON.stringify(last.data) === JSON.stringify(d.data)) {
          return bad(res, 409, 'Nothing changed', `لا توجد تعديلات جديدة منذ الإصدار ${d.currentVersion} — عدّل ${w.the} أولًا ثم أرسلها`, { code: 'NO_CHANGES' });
        }
      }
      if (!cfg.readyToSend(d.data)) return bad(res, 400, 'Not ready to send', w.notReady);
      if (cfg.checkSubmit) {
        const refuse = await cfg.checkSubmit(d, req);
        if (refuse) return bad(res, refuse.status || 400, refuse.message || 'Refused', refuse.messageAr);
      }
      const note = String(req.body?.note || '').trim();
      if (d.currentVersion > 0 && !note) {
        return bad(res, 400, 'Describe what you changed', 'اكتب ما الذي عدّلته في هذا الإصدار قبل إعادة الإرسال');
      }
      const wasAt = d.status;
      const skipPm = mgrOnlyOf(d.data);
      const pm = skipPm ? null : await pmEmployee();
      if (!pm && !skipPm) {
        return bad(res, 409, 'No project manager is set', 'لم يُحدَّد مسؤول إدارة المشاريع بعد — تواصل مع المدير', { code: 'NO_PM' });
      }
      const versionNumber = d.currentVersion + 1;
      await sequelize.transaction(async (transaction) => {
        await Version.create({
          [ID]: d[ID], versionNumber, data: d.data, completion: d.completion,
          note: note || null, submittedAt: new Date()
        }, { transaction });
        // Sent again after a withdrawn approval: the notes were addressed.
        const resent = cfg.withdraw && d.withdrawal && !d.withdrawal.resentAt ? { withdrawal: { ...d.withdrawal, resentAt: new Date().toISOString(), resentVersion: versionNumber } } : {};
        await d.update({ status: skipPm ? 'manager_review' : 'pm_review', returnedBy: null, currentVersion: versionNumber, submittedAt: new Date(), title: titleOf(d.data, req.employee), ...extra(d.data), ...unlock, ...resent }, { transaction });
        if (cfg.onSubmitted) await cfg.onSubmitted({ doc: d, versionNumber, employee: req.employee, transaction });
      });
      if (cfg.onEvent) cfg.onEvent('submitted', { doc: d, version: versionNumber, actor: req.employee.name });
      // Sent again while it waited for the manager: it goes back to the PM first.
      if (cfg.editInReview && wasAt === 'manager_review' && !skipPm) {
        Notification.create({
          audience: 'manager', type: cfg.resentType || `${w.logTag}_resent`, tone: 'info', actorName: req.employee.name, employeeId: d.employeeId,
          title: `${g('عُدّلت', 'عُدّل')} ${w.the_} قبل ${g('اعتمادها', 'اعتماده')} — ${d.title || w.a} (${req.employee.name})`.slice(0, 300),
          body: `${noOf(d)} — الإصدار ${versionNumber} حلّ محل الإصدار ${versionNumber - 1} الذي كان بانتظار اعتمادك، ${g('وتعود', 'ويعود')} إلى مسؤول إدارة المشاريع أولًا.${note ? ` ما تغيّر: ${note}` : ''}`.slice(0, 2000)
        }).catch(() => {});
      }
      if (skipPm) {
        tellManager(d, { versionNumber, actorName: req.employee.name, note });
        return res.json(await full(d));
      }
      const name = d.title || w.a;
      sendMail(w.mailTag, pm.email, `${w.a} للمراجعة — ${name}`,
        `<p>مرحباً ${esc(pm.name)}،</p><p>أرسل <b>${esc(req.employee.name)}</b> ${w.the_} <b>«${esc(name)}»</b> (${noOf(d)} — الإصدار ${versionNumber}) لمراجعتك.</p>
         ${commentBox('ما الذي تغيّر في هذا الإصدار:', note)}<p>افتحي «لوحة إدارة المشاريع» من لوحة الموظف ${g('لمراجعتها', 'لمراجعته')}.</p>${direct
        ? `<p style="color:#64748b;font-size:13px">${w.the} ${g('متاحة', 'متاح')} للمدير أيضًا: عند ${g('فتحها', 'فتحه')} تختارين ${g('مراجعتها', 'مراجعته')} بنفسك أو ${g('تحويلها', 'تحويله')} للمدير.</p>` : ''}`);
      res.json(await full(d));
    } catch (err) {
      if (err && err.status && err.messageAr) return bad(res, err.status, err.message || 'Refused', err.messageAr, err.code ? { code: err.code } : {});
      fail(res, 'mySubmit')(err);
    }
  };

  // A managerOnly document reached the manager: their feed + email (it is
  // theirs to review and complete). `issuedVia` — issued by another flow.
  const tellManager = (d, { versionNumber, actorName, note = '', issuedVia = '' }) => {
    const name = d.title || w.a;
    const verb = issuedVia ? `صدر ${w.a} تلقائيًا من ${issuedVia}` : `${actorName} ${g('أرسلت', 'أرسل')} ${w.a} للمراجعة`;
    Notification.create({
      audience: 'manager', type: `${w.logTag}_submitted`, tone: 'info', actorName, employeeId: d.employeeId,
      title: `${verb} — ${name}`.slice(0, 300),
      body: `${noOf(d)} — الإصدار ${versionNumber}.${cfg.managerEdit ? ' أكمل البنود الخاصة بالمدير ثم اعتمده.' : ''}${note ? ` ${issuedVia ? '' : 'ما تغيّر: '}${note}` : ''}`
    }).catch(() => {});
    Admin.findAll({ where: { role: 'manager', isActive: true }, attributes: ['email', 'fullName'] }).then(ms => {
      const to = ms.map(x => x.email).filter(Boolean);
      if (!to.length) return;
      const intro = issuedVia
        ? `<p>صدر ${w.the_} <b>«${esc(name)}»</b> (${noOf(d)}) تلقائيًا من ${esc(issuedVia)} الذي ${g('أرسلته', 'أرسله')} <b>${esc(actorName || '')}</b>، لمراجعتك واعتمادك.</p>`
        : `<p>أرسل <b>${esc(actorName)}</b> ${w.the_} <b>«${esc(name)}»</b> (${noOf(d)} — الإصدار ${versionNumber}) لمراجعتك واعتمادك.</p>`;
      sendMail(w.mailTag, to, `${w.a} للمراجعة — ${name}`,
        `${intro}${issuedVia ? commentBox('ملاحظة:', note) : commentBox('ما الذي تغيّر في هذا الإصدار:', note)}${cfg.managerEdit ? `<p>${w.managerEditNote || ''}</p>` : ''}<p>افتح «الاعتمادات والطلبات» في لوحة المدير ${g('لمراجعتها', 'لمراجعته')}.</p>`);
    }).catch(() => {});
  };

  // Another flow issues a document already sent (see _issue above).
  const issue = async ({ employeeId, data, note = '', actorName = '', issuedVia = '', transaction, attach, asDraft = false }) => {
    await sequelize.query(`SELECT pg_advisory_xact_lock(hashtext('${lock}'))`, { transaction });
    const number = await assignNumber(transaction);
    const now = new Date();
    const skipPm = mgrOnlyOf(data);
    const d = await Doc.create({
      [NO]: number, employeeId, title: titleOf(data), data, ...extra(data),
      completion: 100,
      ...(asDraft
        ? { status: 'draft', currentVersion: 0, submittedAt: null }
        : { status: skipPm ? 'manager_review' : 'pm_review', currentVersion: 1, submittedAt: now })
    }, { transaction });
    let final = data;
    if (attach) {
      final = await attach(d, transaction);
      await d.update({ data: final }, { transaction });
    }
    // A draft: its author checks it and sends it (mySubmit).
    if (asDraft) return d;
    await Version.create({ [ID]: d[ID], versionNumber: 1, data: final, completion: 100, note: note || null, submittedAt: now }, { transaction });
    transaction.afterCommit(() => {
      if (cfg.onEvent) cfg.onEvent('submitted', { doc: d, version: 1, actor: actorName });
      if (skipPm) tellManager(d, { versionNumber: 1, actorName, note, issuedVia });
    });
    return d;
  };

  const myDocument = async (req, res) => {
    try {
      const d = await mine(req);
      if (!d) return notFound(res);
      await sendDocument(req, res, d, await pick(d, req.query.version, { allowDraft: true, preferDraft: req.query.draft === '1' }));
    } catch (err) { fail(res, 'myDocument')(err); }
  };

  const myZip = async (req, res) => {
    try {
      const d = await mine(req);
      if (!d) return notFound(res);
      await sendZip(res, d, await pick(d, req.query.version, { allowDraft: true, preferDraft: req.query.draft === '1' }));
    } catch (err) { fail(res, 'myZip')(err); }
  };

  // ═════════════════════ Reviewers ═════════════════════

  // Reviewers see a document once it has been sent at least once.
  const reviewDoc = (id) => Doc.findOne({ where: { [ID]: id, currentVersion: { [Op.gt]: 0 } }, include: [withAuthor] });

  // With a per-document PM stage the PM sees only the documents that go
  // through her.
  const pmScope = typeof cfg.managerOnly === 'function' && cfg.pmScopeSql ? literal(cfg.pmScopeSql) : null;
  const pmList = async (req, res) => {
    try {
      const where = { currentVersion: { [Op.gt]: 0 }, ...(pmScope ? { [Op.and]: [pmScope] } : {}) };
      if (req.query.scope === 'queue') where.status = 'pm_review';
      const docs = await Doc.findAll({ where, attributes: { exclude: ['data'] }, include: [withAuthor], order: [['updatedAt', 'DESC']] });
      res.json(docs.map(summary));
    } catch (err) { fail(res, 'pmList')(err); }
  };

  const nameOf = (req, stage) => (stage === 'pm' ? req.employee?.name : (req.admin?.fullName || req.admin?.username || 'المدير'));
  // What a reviewer sees of the hold (directManager): theirs, someone
  // else's (lockMessage), or nobody's yet (canClaim — they choose).
  const holdFor = (d, stage) => {
    if (!direct) return {};
    const lock = lockOf(d);
    return {
      lockMine: !!lock && lock.by === stage,
      lockMessage: lock && lock.by !== stage ? LOCK_MSG[lock.by](d) : null,
      canClaim: d.status === 'pm_review' && !d.reviewLockBy
    };
  };

  // Opening a document only shows it; the reviewer then chooses who
  // reviews it (claimFor).
  const reviewGetFor = (stage) => async (req, res) => {
    try {
      const d = await reviewDoc(req.params.id);
      if (!d) return notFound(res);
      res.json({ ...(await full(d, { withDraft: false })), ...holdFor(d, stage), ...(await unsentOf(d)) });
    } catch (err) { fail(res, 'reviewGet')(err); }
  };
  const reviewGet = reviewGetFor(null);

  // POST …/:id/claim  body: { to: 'me' | 'other' } (directManager).
  // 'me' holds the review for the caller; 'other' hands it to the other
  // reviewer (PM ⇄ manager), who gets a notification. One UPDATE … WHERE
  // reviewLockBy IS NULL, so two people choosing at the same moment can't
  // both get it.
  const claimFor = (stage) => async (req, res) => {
    try {
      if (!direct) return notFound(res);
      const d = await reviewDoc(req.params.id);
      if (!d) return notFound(res);
      const handOver = req.body?.to === 'other';
      const target = handOver ? (stage === 'pm' ? 'manager' : 'pm') : stage;
      const me = nameOf(req, stage);
      const pm = target === 'pm' ? (stage === 'pm' ? null : await pmEmployee()) : null;
      if (target === 'pm' && handOver && !pm) {
        return bad(res, 409, 'No project manager is set', 'لم يُحدَّد مسؤول إدارة المشاريع بعد', { code: 'NO_PM' });
      }
      // The manager's name is known only when they take it themselves.
      const holderName = !handOver ? me : (target === 'pm' ? pm.name : null);
      const [n] = await Doc.update(
        { reviewLockBy: target, reviewLockName: String(holderName || '').slice(0, 200) || null, reviewLockAt: new Date(), reviewLockVia: handOver ? String(me || '').slice(0, 200) : null },
        { where: { [ID]: d[ID], status: 'pm_review', reviewLockBy: null } }
      );
      const fresh = await reviewDoc(d[ID]);
      if (!n) {
        if (fresh.status === 'pm_review' && fresh.reviewLockBy) {
          return bad(res, 409, 'Someone already has it', LOCK_MSG[fresh.reviewLockBy](fresh), { code: 'HELD' });
        }
        return bad(res, 409, 'Not waiting for review', `${w.the} ${g('ليست', 'ليس')} بانتظار المراجعة`);
      }
      console.log(`${w.logTag} ${noOf(d)} review held by ${target}${handOver ? ` (handed over by ${stage}: ${me})` : ` (${me})`}`);
      if (cfg.onClaimed) {
        try { await cfg.onClaimed({ doc: fresh, target, holderName, via: handOver ? me : null }); } catch (e) { log('onClaimed', e); }
      }
      if (handOver) {
        const title = `حوّل ${me} إليك ${w.the} ${noOf(d)} للمراجعة`;
        const body = `«${d.title || w.a}» — إعداد ${d.author?.name || 'الموظف'}`;
        try {
          await Notification.create({ audience: target, type: 'kit_transfer', title: title.slice(0, 300), body, employeeId: d.employeeId, actorName: me, tone: 'info' });
        } catch (e) { console.error(`${w.logTag} transfer notification failed:`, e.message); }
        if (pm?.email) {
          sendMail(w.mailTag, pm.email, `${w.a} ${g('محوّلة', 'محوّل')} إليك للمراجعة — ${d.title || w.a}`,
            `<p>مرحباً ${esc(pm.name)}،</p><p>حوّل <b>${esc(me)}</b> ${w.the_} <b>«${esc(d.title || w.a)}»</b> (${noOf(d)}) إليك ${g('لمراجعتها', 'لمراجعته')}.</p><p>افتحي «لوحة إدارة المشاريع» من لوحة الموظف.</p>`);
        }
      }
      res.json({ ...(await full(fresh, { withDraft: false })), ...holdFor(fresh, stage) });
    } catch (err) { fail(res, 'claim')(err); }
  };

  // POST …/:id/release — the holder lets the review go (directManager).
  const releaseFor = (stage) => async (req, res) => {
    try {
      if (!direct) return notFound(res);
      const [n] = await Doc.update(unlock, { where: { [ID]: req.params.id, status: 'pm_review', reviewLockBy: stage } });
      const d = await reviewDoc(req.params.id);
      if (!d) return notFound(res);
      if (n) console.log(`${w.logTag} ${noOf(d)} review hold released by ${stage}`);
      if (n && cfg.onReleased) {
        try { await cfg.onReleased({ doc: d, stage }); } catch (e) { log('onReleased', e); }
      }
      res.json({ ...(await full(d, { withDraft: false })), ...holdFor(d, stage) });
    } catch (err) { fail(res, 'release')(err); }
  };

  // stage 'pm' | 'manager' | 'direct' (the manager on a pm_review document).
  // `guard(fresh)` re-checks the status / hold on the locked row.
  // `seen` — the version the reviewer read (body.version): a newer one sent
  // meanwhile is refused (NEW_VERSION) rather than decided unseen.
  const decideOn = async ({ d, stage, decision, comment, reviewer, guard, seen }) => {
    const version = await Version.findOne({ where: { [ID]: d[ID], versionNumber: d.currentVersion } });
    const now = new Date();
    let dropped = false;
    await sequelize.transaction(async (transaction) => {
      const fresh = await Doc.findByPk(d[ID], { transaction, lock: transaction.LOCK.UPDATE });
      if (guard) guard(fresh);
      if (seen && fresh && fresh.currentVersion !== seen) {
        throw refuse(409, 'A newer version was sent', `${g('وصلت', 'وصل')} ${w.the} بإصدار جديد (الإصدار ${fresh.currentVersion}) بعد أن ${g('فتحتها', 'فتحته')} — ${g('راجِعها', 'راجِعه')} من جديد قبل القرار`, 'NEW_VERSION');
      }
      // Approved with edits the author did not send: the approved version wins.
      if (cfg.editInReview && stage !== 'pm' && decision === 'approved' && fresh && JSON.stringify(fresh.data) !== JSON.stringify(version.data)) dropped = true;
      if (stage === 'pm') {
        await version.update({ pmDecision: decision, pmComment: comment || null, pmName: reviewer.name, pmEmployeeId: reviewer.id, pmAt: now }, { transaction });
        await d.update(decision === 'approved'
          ? { status: 'manager_review', returnedBy: null, ...unlock }
          : { status: 'returned', returnedBy: 'pm', ...unlock }, { transaction });
      } else {
        await version.update({ managerDecision: decision, managerComment: comment || null, managerName: reviewer.name, managerAdminId: reviewer.id, managerAt: now }, { transaction });
        await d.update(decision === 'approved'
          ? { status: 'approved', returnedBy: null, approvedAt: now, approvedVersion: d.currentVersion, ...unlock,
            ...(dropped ? { data: version.data, completion: version.completion } : {}),
            ...(cfg.withdraw && d.withdrawal && !d.withdrawal.reapprovedAt ? { withdrawal: { ...d.withdrawal, reapprovedAt: now.toISOString(), reapprovedVersion: d.currentVersion } } : {}) }
          : { status: 'returned', returnedBy: 'manager', ...unlock }, { transaction });
        if (decision === 'approved' && cfg.onApproved) await cfg.onApproved({ doc: d, version, reviewer, transaction });
      }
    });
    version.droppedUnsent = dropped;
    return version;
  };

  const readDecision = (req, res) => {
    const decision = req.body?.decision === 'approve' ? 'approved' : req.body?.decision === 'return' ? 'returned' : null;
    const comment = String(req.body?.comment || '').trim();
    if (!decision) { bad(res, 400, 'Choose approve or return', 'اختر الاعتماد أو الإعادة'); return null; }
    if (decision === 'returned' && !comment) { bad(res, 400, 'Write what needs fixing', `اكتب الملاحظات المطلوب تعديلها قبل إعادة ${w.the}`); return null; }
    return { decision, comment };
  };

  const pmDecide = async (req, res) => {
    try {
      const dec = readDecision(req, res);
      if (!dec) return;
      const d = await reviewDoc(req.params.id);
      if (!d) return notFound(res);
      const pmGuard = (fresh) => {
        if (!fresh || fresh.status !== 'pm_review') throw refuse(409, 'Not waiting for your review', `${w.the} ${g('ليست', 'ليس')} بانتظار مراجعتك`);
        if (direct && fresh.reviewLockBy === 'manager') throw refuse(409, 'The manager is reviewing it', LOCK_MSG.manager(fresh), 'HELD');
        if (direct && !fresh.reviewLockBy) throw refuse(409, 'Choose who reviews it first', CLAIM_MSG, 'CLAIM');
      };
      pmGuard(d);
      await decideOn({ d, stage: 'pm', ...dec, reviewer: { name: req.employee.name, id: req.employee.employeeId }, guard: pmGuard, seen: Number(req.body?.version) || null });
      const name = d.title || w.a;
      if (cfg.onEvent) cfg.onEvent(dec.decision === 'approved' ? 'pm_approved' : 'pm_returned', { doc: d, comment: dec.comment, actor: req.employee.name });
      if (dec.decision === 'approved') {
        sendMail(w.mailTag, d.author?.email, `اعتُمدت مراجعة ${w.the} — ${name}`,
          `<p>مرحباً ${esc(d.author?.name)}،</p><p>راجعت <b>${esc(req.employee.name)}</b> ${w.your} <b>«${esc(name)}»</b> (الإصدار ${d.currentVersion}) ${g('وأرسلتها', 'وأرسلته')} إلى المدير للاعتماد النهائي.</p>${commentBox('ملاحظة:', dec.comment)}`);
      } else {
        sendMail(w.mailTag, d.author?.email, `مطلوب تعديل على ${w.the} — ${name}`,
          `<p>مرحباً ${esc(d.author?.name)}،</p><p>أعادت <b>${esc(req.employee.name)}</b> ${w.your} <b>«${esc(name)}»</b> (الإصدار ${d.currentVersion}) مع ملاحظات للتعديل:</p>${commentBox('الملاحظات:', dec.comment)}<p>افتح «${w.tab}» في لوحة الموظف، ${g('عدّلها ثم أعد إرسالها', 'عدّله ثم أعد إرساله')}.</p>`);
      }
      res.json(await full(await reviewDoc(d[ID]), { withDraft: false }));
    } catch (err) {
      if (err && err.status && err.messageAr) return bad(res, err.status, err.message, err.messageAr, err.code ? { code: err.code } : {});
      fail(res, 'pmDecide')(err);
    }
  };

  const reviewFile = async (req, res) => {
    try {
      const f = await File.findByPk(req.params.fileId);
      if (!f) return bad(res, 404, 'File not found', 'الملف غير موجود');
      sendFile(res, f);
    } catch (err) { fail(res, 'reviewFile')(err); }
  };

  const reviewDocument = async (req, res) => {
    try {
      const d = await reviewDoc(req.params.id);
      if (!d) return notFound(res);
      await sendDocument(req, res, d, await pick(d, req.query.version, { allowDraft: false }));
    } catch (err) { fail(res, 'reviewDocument')(err); }
  };

  const reviewZip = async (req, res) => {
    try {
      const d = await reviewDoc(req.params.id);
      if (!d) return notFound(res);
      await sendZip(res, d, await pick(d, req.query.version, { allowDraft: false }));
    } catch (err) { fail(res, 'reviewZip')(err); }
  };

  // ═════════════════════ Manager ═════════════════════

  const adminList = async (req, res) => {
    try {
      const where = { currentVersion: { [Op.gt]: 0 } };
      // Waiting for the manager; with directManager also what reaches the
      // PM and the manager together, unless the PM is reviewing it.
      if (req.query.scope === 'pending') {
        if (direct) {
          where[Op.or] = [
            { status: 'manager_review' },
            { status: 'pm_review', [Op.or]: [{ reviewLockBy: null }, { reviewLockBy: 'manager' }] }
          ];
        } else where.status = { [Op.in]: MGR_STATUSES };
      }
      // With the edit window a document approved before may be back in
      // review: it stays in the approved archive (its approved version).
      if (req.query.scope === 'approved') {
        if (cfg.editWindow) where.approvedVersion = { [Op.gt]: 0 };
        else where.status = 'approved';
      }
      const docs = await Doc.findAll({ where, attributes: { exclude: ['data'] }, include: [withAuthor], order: [['updatedAt', 'DESC']] });
      res.json(docs.map(summary));
    } catch (err) { fail(res, 'adminList')(err); }
  };

  const adminDecide = async (req, res) => {
    try {
      const dec = readDecision(req, res);
      if (!dec) return;
      const d = await reviewDoc(req.params.id);
      if (!d) return notFound(res);
      // Direct: a document still at the PM stage, not held by the PM.
      const isDirect = direct && d.status === 'pm_review';
      const mgrGuard = (fresh) => {
        if (!fresh) throw refuse(404, 'Not found', `${w.the} غير ${g('موجودة', 'موجود')}`);
        if (MGR_STATUSES.includes(fresh.status) && !isDirect) return;
        if (isDirect && fresh.status === 'pm_review') {
          if (fresh.reviewLockBy === 'pm') throw refuse(409, 'The project manager is reviewing it', LOCK_MSG.pm(fresh), 'HELD');
          if (!fresh.reviewLockBy) throw refuse(409, 'Choose who reviews it first', CLAIM_MSG, 'CLAIM');
          return;
        }
        throw refuse(409, 'Not waiting for the manager', `${w.the} ${g('ليست', 'ليس')} بانتظار اعتماد المدير`);
      };
      mgrGuard(d);
      if (dec.decision === 'approved' && cfg.managerEdit?.check) {
        const missing = cfg.managerEdit.check(d.data || {});
        if (missing.length) return bad(res, 400, 'Complete your part first', `أكمل البنود الخاصة بالمدير قبل الاعتماد: ${missing.join('، ')}`, { code: 'MANAGER_PART', missing });
      }
      const reviewer = { name: req.admin.fullName || req.admin.username || 'المدير', id: req.admin.adminId };
      const version = await decideOn({ d, stage: 'manager', ...dec, reviewer, guard: mgrGuard, seen: Number(req.body?.version) || null });
      const name = d.title || w.a;
      if (cfg.onEvent) cfg.onEvent(dec.decision, { doc: d, comment: dec.comment, actor: reviewer.name });
      // The PM hears of it too — also when the manager decided directly.
      const pm = version.pmEmployeeId ? await Employee.findByPk(version.pmEmployeeId) : (isDirect ? await pmEmployee() : null);
      const to = [...new Set([d.author?.email, pm?.email].filter(Boolean))];
      const how = isDirect ? ' مباشرةً دون المرور بإدارة المشاريع' : '';
      if (dec.decision === 'approved') {
        sendMail(w.mailTag, to, `${g('اعتُمدت', 'اعتُمد')} ${w.the_} — ${name}`,
          `<p>اعتمد <b>${esc(reviewer.name)}</b> ${w.the_} <b>«${esc(name)}»</b> (${noOf(d)} — الإصدار ${d.currentVersion}) اعتمادًا نهائيًا${how}.</p>${version.droppedUnsent ? `<p style="color:#b45309">التعديلات التي أُجريت على ${w.the} بعد إرسال الإصدار ${d.currentVersion} ولم تُرسل لم تدخل في الاعتماد — ${g('اعتُمدت', 'اعتُمد')} كما ${g('أُرسلت', 'أُرسل')}.</p>` : ''}${commentBox('ملاحظة:', dec.comment)}${typeof w.approvedNote === 'function' ? w.approvedNote(d) : (w.approvedNote || '')}`);
      } else {
        sendMail(w.mailTag, to, `مطلوب تعديل على ${w.the} — ${name}`,
          `<p>أعاد <b>${esc(reviewer.name)}</b> ${w.the_} <b>«${esc(name)}»</b> (الإصدار ${d.currentVersion}) مع ملاحظات للتعديل:</p>${commentBox('الملاحظات:', dec.comment)}<p>${direct
            ? `بعد التعديل ${g('تُعاد', 'يُعاد')} للمراجعة لدى مسؤول إدارة المشاريع والمدير.`
            : `بعد التعديل ${g('تُعاد', 'يُعاد')} إلى مسؤول إدارة المشاريع ثم إلى المدير.`}</p>`);
      }
      res.json(await full(await reviewDoc(d[ID]), { withDraft: false }));
    } catch (err) {
      if (err && err.status && err.messageAr) return bad(res, err.status, err.message || 'Refused', err.messageAr, err.code ? { code: err.code } : {});
      fail(res, 'adminDecide')(err);
    }
  };

  // POST …/admin/…/:id/withdraw  body { comment } — «سحب الاعتماد»
  // (cfg.withdraw). The manager noticed changes needed in an approved
  // document: it goes back to its author (returned, by the manager) with
  // the notes, and loses its approved version (approvedAt / approvedVersion
  // cleared — e.g. no workshop request from a kit until it is approved
  // again). The approved version keeps the record (withdrawnAt / By /
  // Comment), the Doc the note (withdrawal). A newer version already in
  // review (edit window) is returned with the same notes.
  const adminWithdraw = async (req, res) => {
    try {
      if (!cfg.withdraw) return notFound(res);
      const comment = String(req.body?.comment || '').trim().slice(0, 4000);
      if (comment.length < 5) return bad(res, 400, 'Write the notes', `اكتب الملاحظات المطلوب تعديلها — تصل لمُعدّ ${w.the} ولا ${g('تُعتمد', 'يُعتمد')} قبل إجرائها`);
      const d = await reviewDoc(req.params.id);
      if (!d) return notFound(res);
      if (!d.approvedVersion) return bad(res, 409, 'Not approved', `${w.the} ${g('ليست معتمدة', 'ليس معتمدًا')} — لا يوجد اعتماد لسحبه`);
      const reviewer = { name: req.admin.fullName || req.admin.username || 'المدير', id: req.admin.adminId };
      const now = new Date();
      let approvedVersion = d.approvedVersion;
      await sequelize.transaction(async (transaction) => {
        const fresh = await Doc.findByPk(d[ID], { transaction, lock: transaction.LOCK.UPDATE });
        if (!fresh || !fresh.approvedVersion) throw refuse(409, 'Not approved', `${w.the} ${g('ليست معتمدة', 'ليس معتمدًا')} — لا يوجد اعتماد لسحبه`);
        approvedVersion = fresh.approvedVersion;
        const av = await Version.findOne({ where: { [ID]: d[ID], versionNumber: approvedVersion }, transaction });
        if (av) await av.update({ withdrawnAt: now, withdrawnBy: reviewer.name, withdrawComment: comment }, { transaction });
        if (['pm_review', 'manager_review'].includes(fresh.status) && fresh.currentVersion > approvedVersion) {
          const cv = await Version.findOne({ where: { [ID]: d[ID], versionNumber: fresh.currentVersion }, transaction });
          if (cv && !cv.managerDecision) await cv.update({ managerDecision: 'returned', managerComment: comment, managerName: reviewer.name, managerAdminId: reviewer.id, managerAt: now }, { transaction });
        }
        await fresh.update({
          status: ['draft', 'returned'].includes(fresh.status) ? fresh.status : 'returned',
          returnedBy: 'manager', approvedAt: null, approvedVersion: null, ...unlock,
          withdrawal: { by: reviewer.name, adminId: reviewer.id, at: now.toISOString(), comment, version: approvedVersion, approvedAt: fresh.approvedAt, seenAt: null, resentAt: null, reapprovedAt: null }
        }, { transaction });
      });
      if (cfg.onEvent) cfg.onEvent('withdrawn', { doc: d, comment, actor: reviewer.name });
      const name = d.title || w.a;
      const pm = mgrOnlyOf(d.data) ? null : await pmEmployee();
      const to = [...new Set([d.author?.email, pm?.email].filter(Boolean))];
      sendMail(w.mailTag, to, `سُحب اعتماد ${w.the} للتعديل — ${name}`,
        `<p>سحب <b>${esc(reviewer.name)}</b> اعتماد ${w.the_} <b>«${esc(name)}»</b> (${noOf(d)} — الإصدار المعتمد ${approvedVersion}) لملاحظات تحتاج إلى تعديل:</p>${commentBox('الملاحظات المطلوب تعديلها:', comment)}
         <p>${g('أُعيدت', 'أُعيد')} ${w.the} إلى ${esc(d.author?.name || 'مُعدّها')}: ${g('عدّلها ثم أعد إرسالها', 'عدّله ثم أعد إرساله')} من «${w.tab}» في لوحة الموظف. لا ${g('تُستخدم', 'يُستخدم')} حتى ${g('تُعتمد', 'يُعتمد')} من جديد.</p>`);
      console.log(`${w.logTag} ${noOf(d)} approval (v${approvedVersion}) withdrawn by admin ${reviewer.id}`);
      const fresh = await reviewDoc(d[ID]);
      res.json({ ...(await full(fresh, { withDraft: false })), messageAr: `سُحب الاعتماد ${g('وأُعيدت', 'وأُعيد')} ${w.the} لمُعدّها مع ملاحظاتك` });
    } catch (err) {
      if (err && err.status && err.messageAr) return bad(res, err.status, err.message || 'Refused', err.messageAr);
      fail(res, 'adminWithdraw')(err);
    }
  };

  // PUT …/admin/…/:id/data  body: { data } — the manager fills / edits the
  // parts in cfg.managerEdit.keys while reviewing. Written to the draft
  // (lists and totals) and to the version under review (the document the
  // manager approves and prints).
  const adminEdit = async (req, res) => {
    try {
      if (!cfg.managerEdit) return notFound(res);
      const incoming = req.body?.data;
      if (!incoming || typeof incoming !== 'object') return bad(res, 400, 'Invalid data', 'بيانات غير صالحة');
      if (JSON.stringify(incoming).length > MAX_DATA_CHARS) return bad(res, 413, 'Too large', 'البيانات كبيرة جدًا');
      const d = await reviewDoc(req.params.id);
      if (!d) return notFound(res);
      // The manager's: waiting for them, or (direct) held by them at the PM stage.
      const held = direct && d.status === 'pm_review' && d.reviewLockBy === 'manager';
      if (!held && (!MGR_STATUSES.includes(d.status) || (direct && d.status === 'pm_review'))) {
        return bad(res, 409, 'Not under your review', `${w.the} ${g('ليست', 'ليس')} بانتظار اعتمادك — لا يمكن تعديلها الآن`);
      }
      const name = req.admin.fullName || req.admin.username || 'المدير';
      const at = cfg.managerEdit.at ? cfg.managerEdit.at.split('.') : [];
      const merge = (base) => {
        const next = { ...(base || {}) };
        let target = next;
        at.forEach(k => { target[k] = { ...(target[k] && typeof target[k] === 'object' ? target[k] : {}) }; target = target[k]; });
        cfg.managerEdit.keys.forEach(k => { if (incoming[k] !== undefined) target[k] = incoming[k]; });
        target.managerEdit = { by: name, at: new Date().toISOString() };
        return next;
      };
      await sequelize.transaction(async (transaction) => {
        const version = await Version.findOne({ where: { [ID]: d[ID], versionNumber: d.currentVersion }, transaction, lock: transaction.LOCK.UPDATE });
        if (version) await version.update({ data: merge(version.data) }, { transaction });
        await d.update({ data: merge(d.data) }, { transaction });
      });
      const fresh = await reviewDoc(d[ID]);
      res.json({ ...(await full(fresh, { withDraft: false })), data: fresh.data, missing: cfg.managerEdit.check ? cfg.managerEdit.check(fresh.data || {}) : [] });
    } catch (err) { fail(res, 'adminEdit')(err); }
  };

  // Manager only. A soft delete (deletedAt): it disappears from every
  // list and screen, but the row, its versions and files stay in the
  // database so a mistake can still be undone there.
  const adminDelete = async (req, res) => {
    try {
      const d = await Doc.findByPk(req.params.id);
      if (!d) return notFound(res);
      if (cfg.beforeDelete) {
        const no = await cfg.beforeDelete(d);
        if (no) return bad(res, no.status || 409, no.message || 'Refused', no.messageAr);
      }
      if (cfg.trash) await d.update({ deletedBy: 'manager' });
      await d.destroy();
      if (cfg.onDeleted) await cfg.onDeleted(d);
      console.log(`${w.logTag} deleted ${noOf(d)} (${d[ID]}) by admin ${req.admin.adminId}`);
      res.json({ ok: true });
    } catch (err) { fail(res, 'adminDelete')(err); }
  };

  return {
    myList, myCreate, myGet, mySave, myDelete, myTrash, myRestore, myUpload, myDeleteFile, myFile, mySubmit, myDocument, myZip,
    pmList, pmGet: direct ? reviewGetFor('pm') : (pmScope ? async (req, res) => {
      const d = await reviewDoc(req.params.id).catch(() => null);
      if (d && mgrOnlyOf(d.data)) return notFound(res);
      return reviewGet(req, res);
    } : reviewGet), pmDecide, pmFile: reviewFile, reviewDocument, reviewZip,
    adminList, adminGet: direct ? reviewGetFor('manager') : reviewGet, adminDecide, adminFile: reviewFile, adminDelete, adminEdit, adminWithdraw,
    pmRelease: releaseFor('pm'), adminRelease: releaseFor('manager'),
    pmClaim: claimFor('pm'), adminClaim: claimFor('manager'),
    // for type-specific review actions (the kits' «تحويل إلى حقيبة أنشطة»)
    _decideOn: decideOn, _reviewDoc: reviewDoc, _full: full, _summary: summary, _issue: issue
  };
};

// Shared by every type: who the PM is, and the manager's setting for it.
const pmStatus = async (req, res) => {
  try {
    const pm = await pmEmployee();
    res.json({ isPM: !!(pm && pm.employeeId === req.employee.employeeId), pmName: pm?.name || null });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

const requirePM = async (req, res, next) => {
  try {
    if (!(await isPM(req.employee))) return bad(res, 403, 'Project manager only', 'هذه الصفحة مخصصة لمسؤول إدارة المشاريع');
    next();
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

const adminSettings = async (req, res) => {
  try {
    const [pm, employees] = await Promise.all([
      pmEmployee(),
      Employee.findAll({ where: { isActive: true }, attributes: ['employeeId', 'name', 'section'], order: [['name', 'ASC']] })
    ]);
    res.json({ pm: pm ? { employeeId: pm.employeeId, name: pm.name } : null, employees });
  } catch (err) {
    console.error('reviewFlow adminSettings:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

const adminSaveSettings = async (req, res) => {
  try {
    const id = req.body?.pmEmployeeId;
    const e = id ? await Employee.findByPk(id) : null;
    if (!e || !e.isActive) return bad(res, 400, 'Choose an active employee', 'اختر موظفًا نشطًا');
    await Settings.upsert({ key: PM_SETTING, value: { employeeId: e.employeeId } });
    res.json({ pm: { employeeId: e.employeeId, name: e.name } });
  } catch (err) {
    console.error('reviewFlow adminSaveSettings:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

module.exports = { createReviewFlow, pmStatus, requirePM, adminSettings, adminSaveSettings, pmEmployee, isPM, sendMail, commentBox, esc };
