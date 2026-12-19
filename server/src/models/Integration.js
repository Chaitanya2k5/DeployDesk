import mongoose from 'mongoose';
const schema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    provider: { type: String, required: true },
    host: String,
    encrypted: { type: String, select: false, required: true },
    status: { type: String, enum: ['connected', 'connection error'] },
    checkedAt: Date,
  },
  { timestamps: true },
);
schema.index({ owner: 1, provider: 1 }, { unique: true });
export const Integration = mongoose.model('Integration', schema);
