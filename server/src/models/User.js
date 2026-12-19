import mongoose from 'mongoose';
import isEmail from 'validator/lib/isEmail.js';

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  email: {
    type: String, required: true, unique: true, lowercase: true, trim: true,
    maxlength: 254, validate: isEmail,
  },
  passwordHash: { type: String, required: true, select: false },
  sessionIds: { type: [String], default: [], select: false },
}, { timestamps: true });

userSchema.methods.toJSON = function () {
  return { id: this.id, name: this.name, email: this.email };
};

export const User = mongoose.model('User', userSchema);
