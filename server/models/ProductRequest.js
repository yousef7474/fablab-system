const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');
const { computeProduct } = require('../utils/productRequestDoc');

// Product request (طلب إنشاء منتج): an employee designs a product to make
// in the FabLab — what it is and why, on what basis, the materials and
// their cost, and the plan to finish it by a date — with images, links
// and files. It goes through the shared review flow: employee → project
// manager → manager (returned with notes to the employee to edit).
// `data` is the working draft
// (client/src/components/Products/productModel.js); every submission
// freezes a copy in ProductRequestVersion, which is what reviewers see.
const ProductRequest = sequelize.define('ProductRequest', {
  requestId: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true
  },
  requestNumber: {
    type: DataTypes.INTEGER,
    allowNull: true,
    unique: true
  },
  employeeId: {
    type: DataTypes.UUID,
    allowNull: false
  },
  title: {
    type: DataTypes.STRING,
    allowNull: true
  },
  data: {
    type: DataTypes.JSON,
    allowNull: true,
    // Keep totalAmount in step with the draft, so lists can show the
    // estimated cost without loading every request's data.
    set(value) {
      this.setDataValue('data', value);
      this.setDataValue('totalAmount', value ? Math.round(computeProduct(value).total * 100) / 100 : null);
    }
  },
  // التكلفة التقديرية (from the data — see computeProduct).
  totalAmount: {
    type: DataTypes.DECIMAL(12, 2),
    allowNull: true
  },
  // Completion % of the draft (the template's checks), saved by the editor.
  completion: {
    type: DataTypes.INTEGER,
    defaultValue: 0
  },
  // draft → pm_review → manager_review → approved; a reviewer can send
  // it back (returned, with returnedBy = 'pm' | 'manager').
  status: {
    type: DataTypes.STRING(20),
    allowNull: false,
    defaultValue: 'draft'
  },
  returnedBy: {
    type: DataTypes.STRING(10),
    allowNull: true
  },
  currentVersion: {
    type: DataTypes.INTEGER,
    defaultValue: 0
  },
  submittedAt: {
    type: DataTypes.DATE,
    allowNull: true
  },
  approvedAt: {
    type: DataTypes.DATE,
    allowNull: true
  },
  approvedVersion: {
    type: DataTypes.INTEGER,
    allowNull: true
  }
}, {
  tableName: 'product_requests',
  timestamps: true,
  // The manager's delete is a soft delete (deletedAt) — gone from every
  // screen, still recoverable in the database.
  paranoid: true
});

module.exports = ProductRequest;
