const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// «ربط المنصات (API)» — read-only access to the platform's data for another
// platform of the organization.
//
// The manager creates a client and gets its API key ONCE: only a SHA-256
// hash of the key is stored (keyPrefix is the first characters, to tell keys
// apart). A client reads the datasets in its scope (all by default — the
// internal communications group only when includePrivate), never writes.
const ApiClient = sequelize.define('ApiClient', {
  clientId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  name: { type: DataTypes.STRING(120), allowNull: false },
  notes: { type: DataTypes.TEXT, allowNull: true },
  keyPrefix: { type: DataTypes.STRING(20), allowNull: false },
  keyHash: { type: DataTypes.STRING(64), allowNull: false, unique: true },
  // '*' = every dataset (internal communications only with includePrivate),
  // or an array of dataset names (table names).
  datasets: { type: DataTypes.JSON, allowNull: false, defaultValue: '*' },
  includePrivate: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  // Mask national ID numbers (keep the last 4 digits).
  maskIds: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  rateLimit: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 120 }, // requests / minute
  allowedIps: { type: DataTypes.JSON, allowNull: false, defaultValue: [] },
  expiresAt: { type: DataTypes.DATE, allowNull: true },
  isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  revokedAt: { type: DataTypes.DATE, allowNull: true },
  revokedBy: { type: DataTypes.STRING(120), allowNull: true },
  createdBy: { type: DataTypes.STRING(120), allowNull: true },
  rotatedAt: { type: DataTypes.DATE, allowNull: true },
  lastUsedAt: { type: DataTypes.DATE, allowNull: true },
  lastIp: { type: DataTypes.STRING(64), allowNull: true },
  requestCount: { type: DataTypes.BIGINT, allowNull: false, defaultValue: 0 }
}, { tableName: 'api_clients', timestamps: true });

// Every call to the external API (also rejected ones), kept 180 days.
const ApiAccessLog = sequelize.define('ApiAccessLog', {
  logId: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true },
  clientId: { type: DataTypes.UUID, allowNull: true },
  keyPrefix: { type: DataTypes.STRING(20), allowNull: true },
  method: { type: DataTypes.STRING(8), allowNull: false },
  path: { type: DataTypes.STRING(300), allowNull: false },
  dataset: { type: DataTypes.STRING(80), allowNull: true },
  status: { type: DataTypes.INTEGER, allowNull: false },
  rows: { type: DataTypes.INTEGER, allowNull: true },
  ms: { type: DataTypes.INTEGER, allowNull: true },
  ip: { type: DataTypes.STRING(64), allowNull: true },
  userAgent: { type: DataTypes.STRING(200), allowNull: true },
  error: { type: DataTypes.STRING(60), allowNull: true }
}, {
  tableName: 'api_access_logs',
  timestamps: true,
  updatedAt: false,
  indexes: [{ fields: ['clientId', 'createdAt'] }, { fields: ['createdAt'] }]
});

module.exports = { ApiClient, ApiAccessLog };
