const { Op } = require('sequelize');
const {
  Notification, Task, Employee, TrainingKit, ExecutionPlan, WorkshopRequest, FinancialRequest,
  ProductRequest, MeetingRequest, MediaRequest, CustodyRecord, WorkspaceRequest, StaffMessage
} = require('../models');

// «المراجعة» on the manager dashboard: one call that gathers what is new
// or waiting across the platform — notifications, the latest kits, plans
// and requests, task updates — so the manager sees everything at a glance.

const author = { model: Employee, as: 'author', attributes: ['employeeId', 'name', 'section'], required: false };
const docAttrs = (id, no, extra = []) => [id, no, 'title', 'status', 'completion', 'submittedAt', 'approvedAt', 'updatedAt', 'createdAt', 'employeeId', ...extra];
const DAY = 864e5;

const docRow = (type, id, no, prefix) => (d) => ({
  type,
  id: d[id],
  number: d[no] != null ? `${prefix}-${String(d[no]).padStart(3, '0')}` : '',
  title: d.title || 'بلا عنوان',
  status: d.status,
  completion: d.completion,
  author: d.author?.name || null,
  section: d.author?.section || null,
  submittedAt: d.submittedAt,
  approvedAt: d.approvedAt,
  at: d.updatedAt,
  totalAmount: d.totalAmount != null ? Number(d.totalAmount) : undefined,
  // Training kits: who holds a just-sent kit's review ('pm' | 'manager').
  ...(d.reviewLockBy !== undefined ? { kitLock: d.reviewLockBy || null } : {})
});

const latestDocs = (Model, id, no, { limit = 8, extra = [] } = {}) => Model.findAll({
  where: { status: { [Op.ne]: 'draft' } },
  attributes: docAttrs(id, no, extra),
  include: [author],
  order: [['updatedAt', 'DESC']],
  limit
});

exports.summary = async (req, res) => {
  try {
    const since = new Date(Date.now() - 7 * DAY);
    const waiting = { status: 'manager_review' };
    const [
      notes, unread, kits, plans, workshops, finances, products, meetings, medias, tasks,
      kitsWaiting, plansWaiting, workshopWaiting, financeWaiting, productWaiting, meetingWaiting, mediaWaiting,
      taskRows, custodyPending, workspaceNew, newKits, newPlans, lastMessage
    ] = await Promise.all([
      Notification.findAll({ where: { audience: 'manager' }, order: [['createdAt', 'DESC']], limit: 20 }),
      Notification.count({ where: { audience: 'manager', readAt: null } }),
      latestDocs(TrainingKit, 'kitId', 'kitNumber', { extra: ['reviewLockBy'] }),
      latestDocs(ExecutionPlan, 'planId', 'planNumber'),
      latestDocs(WorkshopRequest, 'requestId', 'requestNumber', { limit: 6 }),
      latestDocs(FinancialRequest, 'requestId', 'requestNumber', { limit: 6, extra: ['totalAmount'] }),
      latestDocs(ProductRequest, 'requestId', 'requestNumber', { limit: 6, extra: ['totalAmount'] }),
      latestDocs(MeetingRequest, 'requestId', 'requestNumber', { limit: 6, extra: ['totalAmount'] }),
      MediaRequest.findAll({
        where: { status: { [Op.ne]: 'draft' } },
        attributes: ['requestId', 'requestNumber', 'title', 'status', 'completion', 'submittedAt', 'approvedAt', 'updatedAt', 'createdAt', 'employeeId'],
        include: [author], order: [['updatedAt', 'DESC']], limit: 6
      }),
      Task.findAll({
        attributes: ['taskId', 'groupId', 'title', 'status', 'acceptance', 'priority', 'dueDate', 'dueDateEnd', 'assignerType', 'statusNote', 'responseReason', 'updatedAt'],
        include: [{ model: Employee, as: 'assignee', attributes: ['name'], required: false }],
        where: { updatedAt: { [Op.gte]: new Date(Date.now() - 30 * DAY) } },
        order: [['updatedAt', 'DESC']],
        limit: 14
      }),
      // Kits reach the manager together with the PM (unless she holds the review).
      TrainingKit.count({ where: { [Op.or]: [waiting, { status: 'pm_review', [Op.or]: [{ reviewLockBy: null }, { reviewLockBy: 'manager' }] }] } }),
      ExecutionPlan.count({ where: waiting }),
      WorkshopRequest.count({ where: waiting }),
      FinancialRequest.count({ where: waiting }),
      ProductRequest.count({ where: waiting }),
      MeetingRequest.count({ where: waiting }),
      MediaRequest.count({ where: { status: { [Op.in]: ['manager_review', 'brief_manager'] } } }),
      Task.findAll({ attributes: ['status', 'acceptance', 'updatedAt'], where: { status: { [Op.notIn]: ['cancelled'] } }, raw: true }),
      CustodyRecord.count({ where: { status: { [Op.in]: ['entry_pending', 'exit_pending'] } } }),
      WorkspaceRequest.count({ where: { status: 'pending' } }),
      TrainingKit.count({ where: { submittedAt: { [Op.gte]: since } } }),
      ExecutionPlan.count({ where: { submittedAt: { [Op.gte]: since } } }),
      StaffMessage.findOne({ order: [['createdAt', 'DESC']], attributes: ['subject', 'sentCount', 'createdAt'] })
    ]);

    const live = taskRows.filter(t => t.acceptance !== 'rejected');
    const taskCounts = {
      overdue: live.filter(t => t.status === 'overdue').length,
      awaiting: live.filter(t => t.acceptance === 'awaiting').length,
      active: live.filter(t => ['pending', 'in_progress'].includes(t.status) && t.acceptance === 'accepted').length,
      doneWeek: live.filter(t => t.status === 'completed' && new Date(t.updatedAt) >= since).length,
      rejected: taskRows.filter(t => t.acceptance === 'rejected').length
    };

    const requests = [
      ...workshops.map(docRow('workshop', 'requestId', 'requestNumber', 'WR')),
      ...finances.map(docRow('finance', 'requestId', 'requestNumber', 'FR')),
      ...products.map(docRow('product', 'requestId', 'requestNumber', 'PD')),
      ...meetings.map(docRow('meeting', 'requestId', 'requestNumber', 'MT')),
      ...medias.map(docRow('media', 'requestId', 'requestNumber', 'MR'))
    ].sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 12);

    res.json({
      generatedAt: new Date(),
      waiting: {
        kits: kitsWaiting, plans: plansWaiting, workshop: workshopWaiting, finance: financeWaiting,
        product: productWaiting, meeting: meetingWaiting, media: mediaWaiting, custody: custodyPending, workspaces: workspaceNew,
        total: kitsWaiting + plansWaiting + workshopWaiting + financeWaiting + productWaiting + meetingWaiting + mediaWaiting + custodyPending + workspaceNew
      },
      week: { kits: newKits, plans: newPlans, tasksDone: taskCounts.doneWeek },
      tasks: taskCounts,
      unread,
      lastMessage,
      notifications: notes.map(n => ({
        id: n.notificationId, type: n.type, title: n.title, body: n.body, tone: n.tone, actor: n.actorName, at: n.createdAt, read: !!n.readAt
      })),
      kits: kits.map(docRow('kit', 'kitId', 'kitNumber', 'TK')),
      plans: plans.map(docRow('plan', 'planId', 'planNumber', 'EP')),
      requests,
      taskUpdates: tasks.map(t => ({
        id: t.taskId, title: t.title, status: t.status, acceptance: t.acceptance, priority: t.priority,
        who: t.assignee?.name || null, source: t.assignerType, note: t.statusNote || t.responseReason || null,
        dueDate: t.dueDate, dueDateEnd: t.dueDateEnd, at: t.updatedAt
      }))
    });
  } catch (e) {
    console.error('manager review:', e);
    res.status(500).json({ message: 'Server error', messageAr: 'تعذّر تحميل المراجعة' });
  }
};
