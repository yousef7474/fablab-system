const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

// A discount code for the 3D printing service, made by an admin or the
// 3D printing staff. `percent` 0..100 comes off the quote total (100 =
// free). Optional use limit (requests that are not rejected / cancelled)
// and last valid day (Riyadh). See utils/print3dCoupons.js.
const Print3DCoupon = sequelize.define('Print3DCoupon', {
  couponId: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
  code: { type: DataTypes.STRING(32), allowNull: false, unique: true },
  percent: { type: DataTypes.INTEGER, allowNull: false, validate: { min: 0, max: 100 } },
  maxUses: { type: DataTypes.INTEGER, allowNull: true },
  expiresOn: { type: DataTypes.DATEONLY, allowNull: true },
  isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
  note: { type: DataTypes.STRING(300), allowNull: true },
  createdBy: { type: DataTypes.STRING(150), allowNull: true }
}, {
  tableName: 'print3d_coupons',
  timestamps: true
});

module.exports = Print3DCoupon;
