const crypto = require('crypto');
const { Task, Employee, Admin, Rating } = require('../models');
const { Op } = require('sequelize');
const { shape, groupsOf, emailAssigned, blocksByDefault, ALL_STATUSES } = require('../utils/taskFlow');
const { sendTaskRatingEmail } = require('../utils/emailService');

/**
 * Get all tasks with optional filters
 */
exports.getAllTasks = async (req, res) => {
  try {
    const { status, employeeId, section, startDate, endDate } = req.query;
    const whereClause = {};

    if (status) whereClause.status = status;
    if (employeeId) whereClause.employeeId = employeeId;
    if (section) whereClause.section = section;

    if (startDate && endDate) {
      whereClause.dueDate = {
        [Op.between]: [startDate, endDate]
      };
    } else if (startDate) {
      whereClause.dueDate = {
        [Op.gte]: startDate
      };
    } else if (endDate) {
      whereClause.dueDate = {
        [Op.lte]: endDate
      };
    }

    const tasks = await Task.findAll({
      where: whereClause,
      include: [
        { model: Employee, as: 'assignee', attributes: ['employeeId', 'name', 'email', 'section'] },
        { model: Admin, as: 'creator', attributes: ['adminId', 'fullName', 'role'] }
      ],
      order: [['dueDate', 'ASC'], ['priority', 'DESC'], ['createdAt', 'DESC']]
    });

    res.json(tasks);
  } catch (error) {
    console.error('Error fetching tasks:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

/**
 * Get all tasks (each task is a single entry, may have date range)
 */
exports.getGroupedTasks = async (req, res) => {
  try {
    const { status, employeeId, section, showAll } = req.query;
    const whereClause = {};

    if (status) whereClause.status = status;
    if (employeeId) whereClause.employeeId = employeeId;
    if (section) whereClause.section = section;

    // If user is a manager and not requesting all tasks, show tasks they created
    // OR tasks created by employees themselves (createdByEmployeeId is set)
    // Admins can see all tasks
    if (req.admin && req.admin.role === 'manager' && showAll !== 'true') {
      const { Op } = require('sequelize');
      whereClause[Op.or] = [
        { createdById: req.admin.adminId },
        { createdByEmployeeId: { [Op.not]: null } }
      ];
    }

    const tasks = await Task.findAll({
      where: whereClause,
      include: [
        { model: Employee, as: 'assignee', attributes: ['employeeId', 'name', 'email', 'section'] },
        { model: Admin, as: 'creator', attributes: ['adminId', 'fullName', 'role'] },
        { model: Employee, as: 'employeeCreator', attributes: ['employeeId', 'name', 'email'] }
      ],
      order: [['dueDate', 'DESC'], ['createdAt', 'DESC']]
    });

    // One shape for every task list (acceptance, per-day checks, co-assignees).
    const groups = await groupsOf(tasks);
    res.json(tasks.map(t => shape(t, { co: groups[t.groupId] || [] })));
  } catch (error) {
    console.error('Error fetching tasks:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

/**
 * Get a single task by ID
 */
exports.getTaskById = async (req, res) => {
  try {
    const { id } = req.params;

    const task = await Task.findByPk(id, {
      include: [
        { model: Employee, as: 'assignee', attributes: ['employeeId', 'name', 'email', 'section'] },
        { model: Admin, as: 'creator', attributes: ['adminId', 'fullName', 'role'] }
      ]
    });

    if (!task) {
      return res.status(404).json({ message: 'Task not found' });
    }

    res.json(task);
  } catch (error) {
    console.error('Error fetching task:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

/**
 * Overlaps of a task's date/time with the employees' other tasks and
 * their approved execution-plan time: [{ employeeId, employeeName, tasks }].
 */
const findConflicts = async ({ employeeIds, dueDate, dueDateEnd, dueTime, dueTimeEnd }) => {
  if (!Array.isArray(employeeIds) || !employeeIds.length || !dueDate) return [];

  const { Op } = require('sequelize');
  const conflicts = [];
  // The approved execution plans' time (phase sessions and the planned
  // activities — workshops, programs) counts too.
  const plan = await require('../utils/planSchedule').planOverlaps({
    employeeIds, from: dueDate, to: dueDateEnd || dueDate,
    timeFrom: dueTime && dueTimeEnd ? dueTime : null, timeTo: dueTime && dueTimeEnd ? dueTimeEnd : null
  });

  for (const empId of employeeIds) {
    const employee = await Employee.findByPk(empId, { attributes: ['employeeId', 'name'] });
    if (!employee) continue;

    // Find overlapping tasks by date range
    const dateEnd = dueDateEnd || dueDate;
    const whereClause = {
      employeeId: empId,
      status: { [Op.notIn]: ['cancelled'] },
      acceptance: { [Op.ne]: 'rejected' },
      [Op.or]: [
        // Task starts within new range
        { dueDate: { [Op.between]: [dueDate, dateEnd] } },
        // Task ends within new range (dueDateEnd)
        { dueDateEnd: { [Op.between]: [dueDate, dateEnd] } },
        // Task spans the entire new range
        { [Op.and]: [{ dueDate: { [Op.lte]: dueDate } }, { dueDateEnd: { [Op.gte]: dateEnd } }] },
        // Single-day task on any day in range (dueDateEnd is null)
        { [Op.and]: [{ dueDateEnd: null }, { dueDate: { [Op.between]: [dueDate, dateEnd] } }] }
      ]
    };

    const overlapping = await Task.findAll({
      where: whereClause,
      attributes: ['taskId', 'title', 'dueDate', 'dueDateEnd', 'dueTime', 'dueTimeEnd', 'status', 'priority'],
      order: [['dueDate', 'ASC']]
    });

    // If time is specified, further filter by time overlap
    let conflictingTasks = overlapping;
    if (dueTime && dueTimeEnd) {
      conflictingTasks = overlapping.filter(t => {
        if (!t.dueTime || !t.dueTimeEnd) return true; // no time = all day = always conflicts
        return t.dueTime < dueTimeEnd && t.dueTimeEnd > dueTime;
      });
    }

    const planned = (plan[empId] || []).map(p => ({
      kind: 'plan', title: p.title, dueDate: p.date, dueDateEnd: null, dueTime: p.from, dueTimeEnd: p.to
    }));
    if (conflictingTasks.length > 0 || planned.length > 0) {
      conflicts.push({
        employeeId: empId,
        employeeName: employee.name,
        tasks: [...conflictingTasks.map(t => ({
          kind: 'task',
          taskId: t.taskId,
          title: t.title,
          dueDate: t.dueDate,
          dueDateEnd: t.dueDateEnd,
          dueTime: t.dueTime,
          dueTimeEnd: t.dueTimeEnd,
          status: t.status
        })), ...planned]
      });
    }
  }

  return conflicts;
};
exports.findConflicts = findConflicts;

exports.checkConflicts = async (req, res) => {
  try {
    res.json({ conflicts: await findConflicts(req.body || {}) });
  } catch (error) {
    console.error('Check conflicts error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};


/**
 * Create a new task (single entry, can span multiple days)
 */
exports.createTask = async (req, res) => {
  try {
    const { title, description, employeeId, dueDate, dueDateEnd, dueTime, priority, section, notes } = req.body;
    // Several employees on one task: one row each, sharing a groupId, so
    // each one accepts / rejects and tracks it on their own schedule.
    const ids = [...new Set((Array.isArray(req.body.employeeIds) && req.body.employeeIds.length ? req.body.employeeIds : [employeeId]).filter(Boolean))];

    // Validate required fields
    if (!title || !ids.length || !dueDate) {
      return res.status(400).json({
        message: 'Title, employee, and due date are required',
        messageAr: 'العنوان والموظف وتاريخ الاستحقاق مطلوبة'
      });
    }
    if (dueDateEnd && dueDateEnd < dueDate) {
      return res.status(400).json({ message: 'End date before start date', messageAr: 'تاريخ النهاية قبل تاريخ البداية' });
    }

    // Verify employees exist
    const employees = await Employee.findAll({ where: { employeeId: { [Op.in]: ids } } });
    if (employees.length !== ids.length) {
      return res.status(404).json({
        message: 'Employee not found',
        messageAr: 'الموظف غير موجود'
      });
    }

    const { dueTimeEnd } = req.body;
    // joinTaskId: add more employees to an existing task (edit → add people).
    let groupId = ids.length > 1 ? crypto.randomUUID() : null;
    if (req.body.joinTaskId) {
      const base = await Task.findByPk(req.body.joinTaskId);
      if (base) {
        if (!base.groupId) await base.update({ groupId: crypto.randomUUID() });
        groupId = base.groupId;
      }
    }
    const created = [];
    for (const employee of employees) {
      const task = await Task.create({
        title,
        description,
        employeeId: employee.employeeId,
        createdById: req.admin.adminId,
        dueDate,
        dueDateEnd: dueDateEnd && dueDateEnd !== dueDate ? dueDateEnd : null,
        dueTime: dueTime || null,
        dueTimeEnd: dueTimeEnd || null,
        blocksCalendar: blocksByDefault(req.body),
        priority: priority || 'medium',
        section: (ids.length === 1 && section) || employee.section || section,
        notes,
        groupId,
        assignerType: 'admin',
        acceptance: 'awaiting',
        employeeCanChangeStatus: req.body.employeeCanChangeStatus !== false
      });
      created.push(task);
      // Invitation to accept / reject (fire-and-forget).
      emailAssigned(task, employee, req.admin.fullName || 'المدير', 'المدير').catch(() => {});
    }

    // Fetch with associations
    const createdTask = await Task.findByPk(created[0].taskId, {
      include: [
        { model: Employee, as: 'assignee', attributes: ['employeeId', 'name', 'email', 'section'] },
        { model: Admin, as: 'creator', attributes: ['adminId', 'fullName', 'role'] }
      ]
    });

    res.status(201).json({ ...createdTask.toJSON(), created: created.length, groupId });
  } catch (error) {
    console.error('Error creating task:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

/**
 * Update a task
 */
exports.updateTask = async (req, res) => {
  try {
    const { id } = req.params;
    const { title, description, employeeId, dueDate, dueDateEnd, dueTime, dueTimeEnd, blocksCalendar, priority, status, section, notes, employeeCanChangeStatus } = req.body;

    const task = await Task.findByPk(id);

    if (!task) {
      return res.status(404).json({
        message: 'Task not found',
        messageAr: 'المهمة غير موجودة'
      });
    }

    // If changing employee, verify new employee exists
    if (employeeId && employeeId !== task.employeeId) {
      const employee = await Employee.findByPk(employeeId);
      if (!employee) {
        return res.status(404).json({
          message: 'Employee not found',
          messageAr: 'الموظف غير موجود'
        });
      }
    }

    await task.update({
      title: title !== undefined ? title : task.title,
      description: description !== undefined ? description : task.description,
      employeeId: employeeId !== undefined ? employeeId : task.employeeId,
      dueDate: dueDate !== undefined ? dueDate : task.dueDate,
      dueDateEnd: dueDateEnd !== undefined ? (dueDateEnd && dueDateEnd !== (dueDate || task.dueDate) ? dueDateEnd : null) : task.dueDateEnd,
      employeeCanChangeStatus: employeeCanChangeStatus !== undefined ? employeeCanChangeStatus !== false : task.employeeCanChangeStatus,
      dueTime: dueTime !== undefined ? dueTime : task.dueTime,
      dueTimeEnd: dueTimeEnd !== undefined ? dueTimeEnd : task.dueTimeEnd,
      blocksCalendar: blocksCalendar !== undefined ? blocksCalendar : task.blocksCalendar,
      priority: priority !== undefined ? priority : task.priority,
      status: status !== undefined ? status : task.status,
      section: section !== undefined ? section : task.section,
      notes: notes !== undefined ? notes : task.notes
    });

    // A task shared by several employees stays one task: copy the shared
    // details to every co-assignee's row (their own status / answer stay).
    if (task.groupId) {
      const shared = {};
      ['title', 'description', 'dueDate', 'dueDateEnd', 'dueTime', 'dueTimeEnd', 'blocksCalendar', 'priority', 'notes', 'employeeCanChangeStatus']
        .forEach(k => { shared[k] = task[k]; });
      await Task.update(shared, { where: { groupId: task.groupId, taskId: { [require('sequelize').Op.ne]: task.taskId } } });
    }
    // Moving the date forward takes an overdue task out of «متأخرة»; the
    // scheduler marks it again if the new time passes.
    if (dueDate !== undefined || dueDateEnd !== undefined || dueTimeEnd !== undefined) {
      const { isPastDue } = require('../utils/taskFlow');
      const rows = task.groupId ? await Task.findAll({ where: { groupId: task.groupId } }) : [task];
      for (const r of rows) {
        if (r.status === 'overdue' && !isPastDue(r)) await r.update({ status: 'in_progress', overdueNotifiedAt: null });
      }
    }

    const updatedTask = await Task.findByPk(id, {
      include: [
        { model: Employee, as: 'assignee', attributes: ['employeeId', 'name', 'email', 'section'] },
        { model: Admin, as: 'creator', attributes: ['adminId', 'fullName', 'role'] }
      ]
    });

    res.json(updatedTask);
  } catch (error) {
    console.error('Error updating task:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

/**
 * Delete a task
 */
exports.deleteTask = async (req, res) => {
  try {
    const { id } = req.params;

    const task = await Task.findByPk(id);

    if (!task) {
      return res.status(404).json({
        message: 'Task not found',
        messageAr: 'المهمة غير موجودة'
      });
    }

    // ?group=1 removes the task for every co-assignee.
    if (req.query.group === '1' && task.groupId) await Task.destroy({ where: { groupId: task.groupId } });
    else await task.destroy();

    res.json({
      message: 'Task deleted successfully',
      messageAr: 'تم حذف المهمة بنجاح'
    });
  } catch (error) {
    console.error('Error deleting task:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

/**
 * Get tasks formatted for calendar view
 */
exports.getTasksForCalendar = async (req, res) => {
  try {
    const { section, employeeId } = req.query;
    const whereClause = {
      status: { [Op.ne]: 'cancelled' },
      acceptance: { [Op.ne]: 'rejected' }
    };

    if (section) whereClause.section = section;
    if (employeeId) whereClause.employeeId = employeeId;

    const tasks = await Task.findAll({
      where: whereClause,
      include: [
        { model: Employee, as: 'assignee', attributes: ['name', 'email', 'section'] }
      ],
      order: [['dueDate', 'ASC'], ['dueTime', 'ASC']]
    });

    // Format for calendar view (consistent with getSchedule format)
    const calendarTasks = tasks.map(task => ({
      id: task.taskId,
      title: task.title,
      date: task.dueDate,
      startTime: task.dueTime,
      endTime: null,
      section: task.section,
      type: 'task',
      priority: task.priority,
      status: task.status,
      assignee: task.assignee?.name,
      assigneeEmail: task.assignee?.email,
      description: task.description,
      notes: task.notes
    }));

    res.json(calendarTasks);
  } catch (error) {
    console.error('Error fetching tasks for calendar:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

/**
 * Update task status only
 * When status changes to 'completed', automatically awards 1 point to the employee
 * Points are ONLY awarded when:
 * - The task was assigned by a manager to an employee (not self-assigned)
 * - The manager (different person) marks the task as completed
 */
exports.updateTaskStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!ALL_STATUSES.includes(status)) {
      return res.status(400).json({
        message: 'Invalid status',
        messageAr: 'حالة غير صالحة'
      });
    }

    const task = await Task.findByPk(id);

    if (!task) {
      return res.status(404).json({
        message: 'Task not found',
        messageAr: 'المهمة غير موجودة'
      });
    }

    // Check if task is being marked as completed (and wasn't already completed)
    const previousStatus = task.status;
    const wasCompleted = previousStatus === 'completed';
    const isBeingCompleted = status === 'completed';
    const wasPendingReview = previousStatus === 'pending_review';

    await task.update({ status });

    // Auto-award 1 point to employee when task is completed
    let awardedRating = null;
    if (isBeingCompleted && !wasCompleted && task.employeeId && req.admin) {
      const isManager = req.admin.role === 'manager';
      const isTaskCreator = req.admin.adminId === task.createdById;

      // Award if: manager created the task, OR manager approves a pending_review
      // task, OR confirms a completion the employee reported
      if (isManager && (isTaskCreator || wasPendingReview || task.employeeProgress === 'completed')) {
        try {
          awardedRating = await Rating.create({
            employeeId: task.employeeId,
            createdById: req.admin.adminId,
            type: 'award',
            points: 1,
            criteria: 'Task Completion',
            notes: `Completed task: "${task.title}"`,
            ratingDate: new Date().toISOString().split('T')[0]
          });
          console.log(`Auto-awarded 1 point to employee ${task.employeeId} for completing task: ${task.title}`);
        } catch (ratingError) {
          console.error('Error creating auto-rating for task completion:', ratingError);
        }
      } else {
        console.log(`No points awarded - role: ${req.admin.role}, isTaskCreator: ${isTaskCreator}, task: ${task.title}`);
      }
    }

    // Auto-deduct 1 point from employee when task is marked as uncompleted
    const isBeingUncompleted = status === 'uncompleted';
    let deductedRating = null;
    if (isBeingUncompleted && task.employeeId && req.admin) {
      try {
        deductedRating = await Rating.create({
          employeeId: task.employeeId,
          createdById: req.admin.adminId,
          type: 'deduction',
          points: 1,
          criteria: 'Task Uncompleted',
          notes: `Uncompleted task: "${task.title}"`,
          ratingDate: new Date().toISOString().split('T')[0]
        });
        console.log(`Auto-deducted 1 point from employee ${task.employeeId} for uncompleted task: ${task.title}`);
      } catch (ratingError) {
        console.error('Error creating auto-deduction for uncompleted task:', ratingError);
      }
    }

    // Send email notification to employee on award/deduction
    if ((awardedRating || deductedRating) && task.employeeId) {
      try {
        const employee = await Employee.findByPk(task.employeeId);
        if (employee && employee.email) {
          const type = awardedRating ? 'award' : 'deduction';
          await sendTaskRatingEmail(employee.email, employee.name, task.title, type, task.description);
        }
      } catch (emailError) {
        console.error('Error sending task rating email:', emailError);
      }
    }

    let message = 'Task status updated';
    let messageAr = 'تم تحديث حالة المهمة';
    if (isBeingCompleted && awardedRating) {
      message = 'Task completed and 1 point awarded to employee';
      messageAr = 'تم إكمال المهمة ومنح نقطة واحدة للموظف';
    } else if (isBeingUncompleted && deductedRating) {
      message = 'Task marked uncompleted and 1 point deducted from employee';
      messageAr = 'تم تحديد المهمة كغير مكتملة وخصم نقطة واحدة من الموظف';
    }

    res.json({
      message,
      messageAr,
      task,
      awardedRating,
      deductedRating
    });
  } catch (error) {
    console.error('Error updating task status:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// PATCH /tasks/:id/progress-return { note } — on a task only the assigner
// closes, the employee reported it done; the manager checked and it is not
// done yet: back to the employee with a note. (Confirming is the status
// change to «مكتملة».)
exports.progressReturn = async (req, res) => {
  try {
    const { returnProgress, readReturn } = require('./employeeTaskController');
    const task = await Task.findByPk(req.params.id, { include: [{ model: Employee, as: 'assignee', attributes: ['employeeId', 'name', 'email'] }] });
    const note = readReturn(req, res, task);
    if (!note) return;
    await returnProgress(task, { note, by: req.admin.fullName || req.admin.username || 'المدير' });
    res.json({ ok: true });
  } catch (error) {
    console.error('Task progress return error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

module.exports = exports;
