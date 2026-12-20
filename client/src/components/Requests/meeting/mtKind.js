// The technical meeting proposal as a document type for the shared review
// screens (KitList, KitReview, KitHistory) — see TrainingKits/kinds.js.
import React from 'react';
import { routesFor } from '../../TrainingKits/kinds';
import { fmtMeetingNo, normalize, diffData } from './meetingModel';

const NF = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const day = (d) => {
  const x = new Date(`${d}T12:00:00`);
  return Number.isNaN(x.getTime()) ? d : new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'short', year: 'numeric' }).format(x);
};

export const MEETING_KIND = {
  key: 'meeting',
  m: true, // مقترح — masculine
  routes: routesFor('/meeting-requests', 'requests'),
  fmtNo: fmtMeetingNo,
  icon: '🎤',
  the: 'مقترح اللقاء',
  a: 'مقترح لقاء تقني',
  untitled: 'لقاء بلا اسم',
  docTab: '📄 مقترح اللقاء',
  archive: '«اللقاءات المعتمدة»',
  approvedMine: ' يمكنك البدء في التحضير للقاء ودعوة الحضور وفق البرنامج والميزانية المعتمدة.',
  cardMeta: (k) => (
    <>
      {k.meetingDate && <span>📅 {day(k.meetingDate)}</span>}
      {k.amount > 0 && <span>{NF.format(k.amount)} ر.س</span>}
      {k.currentVersion > 0 && <span>الإصدار {k.currentVersion}</span>}
    </>
  ),
  normalize,
  diff: diffData,
  filesOf: (s) => s.attachments.map(f => ({ ...f, label: 'المرفقات' })),
  imagesOf: () => [],
  partsOf: () => []
};
