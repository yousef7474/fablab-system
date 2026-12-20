// Technical meeting proposals (مقترح لقاء تقني): an employee plans a
// meeting or talk from the FabLab template — the meeting card, idea and
// goals, invitations and registration, the programme, the opening script,
// the dialogue's axes, the specialists' interventions, consultations, the
// supported ideas, the budget and each team member's role — and sends it
// through the shared review flow: project manager, then manager (final
// approval). A reviewer can return it with notes for the employee to edit
// and re-send. See reviewFlow.js.
const models = require('../models');
const { MeetingRequest, MeetingRequestVersion, MeetingRequestFile } = models;
const { renderMeetingDocument, fmtMeetingNo } = require('../utils/meetingRequestDoc');
const { createReviewFlow } = require('./reviewFlow');

const titleOf = (data) => String(data?.header?.name || '').trim().slice(0, 250) || null;

// Every fileId the proposal refers to (attachments).
const fileIdsOf = (data) => {
  const ids = new Set();
  (Array.isArray(data?.attachments) ? data.attachments : [])
    .forEach(f => { if (f && typeof f.fileId === 'string' && f.fileId) ids.add(f.fileId); });
  return ids;
};

// Notifications for the PM's and the manager's «الإشعارات».
const EVENT = {
  submitted: { feeds: ['pm'], type: 'meeting_submitted', tone: 'info', title: (n, t) => `${n} أرسل مقترح لقاء تقني للمراجعة — ${t}` },
  pm_approved: { feeds: ['manager'], type: 'meeting_pm_approved', tone: 'info', title: (n, t) => `مقترح لقاء تقني بانتظار اعتمادك: ${t} (${n})` },
  pm_returned: { feeds: ['manager'], type: 'meeting_returned', tone: 'warn', title: (n, t) => `أُعيد مقترح لقاء ${n} للتعديل من إدارة المشاريع — ${t}` },
  approved: { feeds: ['pm'], type: 'meeting_approved', tone: 'good', title: (n, t) => `اعتمد المدير مقترح لقاء ${n} — ${t}` },
  returned: { feeds: ['pm'], type: 'meeting_returned', tone: 'warn', title: (n, t) => `أعاد المدير مقترح لقاء ${n} للتعديل — ${t}` }
};
const onEvent = async (type, { doc, comment, actor }) => {
  const e = EVENT[type];
  if (!e || !models.Notification) return;
  try {
    const author = doc.author || await models.Employee.findByPk(doc.employeeId, { attributes: ['name'] });
    await models.Notification.bulkCreate(e.feeds.map(audience => ({
      audience, type: e.type, title: e.title(author?.name || 'موظف', doc.title || fmtMeetingNo(doc.requestNumber)).slice(0, 300),
      body: comment || null, employeeId: doc.employeeId, actorName: actor || null, tone: e.tone
    })));
  } catch (err) { console.error('meeting notification failed:', err.message); }
};

const flow = createReviewFlow({
  Doc: MeetingRequest,
  Version: MeetingRequestVersion,
  File: MeetingRequestFile,
  ID: 'requestId',
  NO: 'requestNumber',
  table: 'meeting_requests',
  lock: 'meeting-request-number',
  fmtNo: fmtMeetingNo,
  titleOf,
  fileIdsOf,
  validData: (data) => !!data.header && Array.isArray(data.schedule?.rows),
  readyToSend: (data) => !!titleOf(data),
  meta: (d) => ({ amount: d.totalAmount != null ? Number(d.totalAmount) : null, meetingDate: d.meetingDate || null }),
  render: (o) => (o.part ? null : renderMeetingDocument(o)),
  zip: ({ data, byId, add, safeName }) => {
    (data.attachments || []).forEach(f => { const row = byId.get(f.fileId); if (row) add(`المرفقات/${safeName(row.name)}`, row.content); });
  },
  onEvent,
  w: {
    m: true,
    the: 'مقترح اللقاء',
    the_: 'مقترح اللقاء التقني',
    a: 'مقترح لقاء تقني',
    one: 'مقترح لقاء',
    your: 'مقترح اللقاء الخاص بك',
    tab: 'الطلبات ← اللقاءات التقنية',
    mailTag: 'مقترحات اللقاءات التقنية',
    logTag: 'meeting',
    zipName: 'tech-meeting',
    notReady: 'اكتب اسم اللقاء قبل الإرسال',
    approvedNote: '<p>يمكن البدء في التحضير للقاء ودعوة الحضور وفق البرنامج والميزانية المعتمدة.</p>'
  }
});

module.exports = flow;
