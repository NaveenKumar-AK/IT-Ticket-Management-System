const mongoose = require('mongoose');
const {
  ROLES,
  ROLE_LIST,
  USER_STATUSES,
  USER_STATUS_LIST,
  FIELD_LIMITS,
} = require('../config/constants');

const { Schema } = mongoose;

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const UserSchema = new Schema(
  {
    name: {
      type: String,
      required: [true, 'Full name is required'],
      trim: true,
      minlength: [2, 'Full name must be at least 2 characters'],
      maxlength: [
        FIELD_LIMITS.USER_NAME_MAX,
        `Full name cannot exceed ${FIELD_LIMITS.USER_NAME_MAX} characters`,
      ],
    },
    email: {
      type: String,
      required: [true, 'Email address is required'],
      unique: true,
      trim: true,
      lowercase: true,
      maxlength: [
        FIELD_LIMITS.EMAIL_MAX,
        `Email cannot exceed ${FIELD_LIMITS.EMAIL_MAX} characters`,
      ],
      match: [EMAIL_REGEX, 'Please provide a valid email address'],
    },
    passwordHash: {
      type: String,
      default: null,
      select: false,
    },
    role: {
      type: String,
      enum: {
        values: ROLE_LIST,
        message: `Role must be one of: ${ROLE_LIST.join(', ')}`,
      },
      default: ROLES.EMPLOYEE,
      required: true,
    },
    isManager: {
      type: Boolean,
      default: false,
    },
    status: {
      type: String,
      enum: {
        values: USER_STATUS_LIST,
        message: `Account status must be one of: ${USER_STATUS_LIST.join(', ')}`,
      },
      default: USER_STATUSES.ACTIVE,
      required: true,
    },
    inviteTokenHash: {
      type: String,
      default: null,
      select: false,
    },
    inviteExpiresAt: {
      type: Date,
      default: null,
    },
    lastLoginAt: {
      type: Date,
      default: null,
    },
  },
  {
    collection: 'users',
    timestamps: true,
  }
);

UserSchema.pre('save', function enforceRoleInvariants() {
  if (this.role !== ROLES.TECHNICIAN) {
    this.isManager = false;
  }
});

/**
 * Returns a safe public/session representation without sensitive credential fields.
 * @returns {{ id: string, name: string, email: string, role: string, isManager: boolean, status: string }}
 */
UserSchema.methods.toSafeProfile = function toSafeProfile() {
  return {
    id: String(this._id),
    name: this.name,
    email: this.email,
    role: this.role,
    isManager: this.role === ROLES.TECHNICIAN ? Boolean(this.isManager) : false,
    status: this.status,
  };
};

UserSchema.set('toJSON', {
  transform(_doc, ret) {
    ret.id = String(ret._id);
    delete ret.passwordHash;
    delete ret.inviteTokenHash;
    delete ret.__v;
    return ret;
  },
});

const User = mongoose.models.User || mongoose.model('User', UserSchema);

module.exports = User;
