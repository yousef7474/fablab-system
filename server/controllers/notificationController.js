// «الإشعارات» — the update feed of the manager dashboard (audience
// 'manager') and of the project manager's board (audience 'pm').
const { Op } = require('sequelize');
const { Notification } = require('../models');

const list = (audience) => async (req, res) => {
  try {
    const limit = Math.min(Math.max(Number(req.query.limit) || 60, 1), 200);
    const where = { audience };
    if (req.query.before) where.createdAt = { [Op.lt]: new Date(req.query.before) };
    if (req.query.unread === '1') where.readAt = null;
    if (req.query.type) where.type = { [Op.in]: String(req.query.type).split(',') };
    const [items, unread] = await Promise.all([
      Notification.findAll({ where, order: [['createdAt', 'DESC']], limit }),
      Notification.count({ where: { audience, readAt: null } })
    ]);
    res.set('Cache-Control', 'no-store');
    res.json({ items, unread });
  } catch (err) {
    console.error('notifications list:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

const count = (audience) => async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json({ unread: await Notification.count({ where: { audience, readAt: null } }) });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
};

// POST { ids: [...] } marks those read; { all: true } marks everything read.
const read = (audience) => async (req, res) => {
  try {
    const where = { audience, readAt: null };
    if (!req.body?.all) {
      const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter(Boolean) : [];
      if (!ids.length) return res.json({ updated: 0 });
      where.notificationId = { [Op.in]: ids };
    }
    const [updated] = await Notification.update({ readAt: new Date() }, { where });
    res.json({ updated });
  } catch (err) {
    console.error('notifications read:', err);
    res.status(500).json({ message: 'Server error' });
  }
};

module.exports = {
  manager: { list: list('manager'), count: count('manager'), read: read('manager') },
  pm: { list: list('pm'), count: count('pm'), read: read('pm') }
};
