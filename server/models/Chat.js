const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// «المحادثات» — employee chat: private (two people) and group
// conversations, their members, messages and shared files.

// A conversation. Private ones are unique per pair (directKey = the two
// employee ids, sorted, joined by ':').
const ChatConversation = sequelize.define('ChatConversation', {
  conversationId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  type: { type: DataTypes.STRING(8), allowNull: false }, // direct | group
  title: { type: DataTypes.STRING(120), allowNull: true }, // groups only
  directKey: { type: DataTypes.STRING(80), allowNull: true, unique: true },
  createdById: { type: DataTypes.UUID, allowNull: true },
  lastMessageAt: { type: DataTypes.DATE, allowNull: true },
  lastPreview: { type: DataTypes.STRING(220), allowNull: true },
  lastSenderName: { type: DataTypes.STRING(200), allowNull: true }
}, {
  tableName: 'chat_conversations',
  timestamps: true,
  indexes: [{ fields: ['lastMessageAt'] }]
});

// Who is in a conversation. leftAt set = no longer a member (left or
// removed); the history they saw stays.
const ChatMember = sequelize.define('ChatMember', {
  id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  conversationId: { type: DataTypes.UUID, allowNull: false },
  employeeId: { type: DataTypes.UUID, allowNull: false },
  role: { type: DataTypes.STRING(8), allowNull: false, defaultValue: 'member' }, // admin | member
  lastReadAt: { type: DataTypes.DATE, allowNull: true },
  muted: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }, // no phone notifications for this conversation
  joinedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
  leftAt: { type: DataTypes.DATE, allowNull: true }
}, {
  tableName: 'chat_members',
  timestamps: true,
  indexes: [{ unique: true, fields: ['conversationId', 'employeeId'] }, { fields: ['employeeId'] }]
});

// A message: text, a file (with an optional caption) or a system line
// («أضاف فلان …»). A deleted message keeps its row (deletedAt) so the
// history shows «حُذفت هذه الرسالة».
const ChatMessage = sequelize.define('ChatMessage', {
  messageId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  conversationId: { type: DataTypes.UUID, allowNull: false },
  senderId: { type: DataTypes.UUID, allowNull: true },
  kind: { type: DataTypes.STRING(8), allowNull: false, defaultValue: 'text' }, // text | file | system
  body: { type: DataTypes.TEXT, allowNull: true },
  fileId: { type: DataTypes.UUID, allowNull: true },
  fileName: { type: DataTypes.STRING(255), allowNull: true },
  fileMime: { type: DataTypes.STRING(150), allowNull: true },
  fileSize: { type: DataTypes.INTEGER, allowNull: true },
  hasThumb: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
  replyToId: { type: DataTypes.UUID, allowNull: true },
  deletedAt: { type: DataTypes.DATE, allowNull: true }
}, {
  tableName: 'chat_messages',
  timestamps: true,
  indexes: [{ fields: ['conversationId', 'createdAt'] }, { fields: ['conversationId', 'updatedAt'] }]
});

// The bytes of a shared file (any type), plus a small preview for images.
const ChatFile = sequelize.define('ChatFile', {
  fileId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  conversationId: { type: DataTypes.UUID, allowNull: false },
  uploadedBy: { type: DataTypes.UUID, allowNull: true },
  name: { type: DataTypes.STRING(255), allowNull: false },
  mime: { type: DataTypes.STRING(150), allowNull: true },
  size: { type: DataTypes.INTEGER, allowNull: false },
  content: { type: DataTypes.BLOB('long'), allowNull: false },
  thumb: { type: DataTypes.BLOB, allowNull: true }
}, {
  tableName: 'chat_files',
  timestamps: true,
  indexes: [{ fields: ['conversationId'] }]
});

module.exports = { ChatConversation, ChatMember, ChatMessage, ChatFile };
