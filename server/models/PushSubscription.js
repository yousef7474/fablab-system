const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// A team member's device subscribed to Web Push (the installed app on an
// iPhone / Android, or a desktop browser). One row per push endpoint; a user
// can have several devices. Every e-mail the platform sends to the user's
// account address is mirrored to these devices (utils/webPush.js).
const PushSubscription = sequelize.define('PushSubscription', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  userType: { type: DataTypes.STRING(16), allowNull: false },   // 'employee' | 'admin'
  userId: { type: DataTypes.UUID, allowNull: false },
  endpoint: { type: DataTypes.TEXT, allowNull: false },
  p256dh: { type: DataTypes.STRING(255), allowNull: false },
  auth: { type: DataTypes.STRING(255), allowNull: false },
  platform: { type: DataTypes.STRING(24), allowNull: true },     // ios | android | desktop
  userAgent: { type: DataTypes.STRING(400), allowNull: true },
  lastSuccessAt: { type: DataTypes.DATE, allowNull: true },
  failCount: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }
}, {
  tableName: 'push_subscriptions',
  timestamps: true,
  indexes: [
    { fields: ['userType', 'userId'] },
    { unique: true, fields: ['endpoint'], name: 'push_subscriptions_endpoint_unique' }
  ]
});

module.exports = PushSubscription;
