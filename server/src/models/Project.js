import mongoose from 'mongoose';
const { Schema } = mongoose;

const service = new Schema(
  {
    name: { type: String, required: true, maxlength: 80 },
    type: { type: String, enum: ['frontend', 'backend', 'database', 'cache', 'other'], required: true },
    monitoringEnabled: { type: Boolean, default: false },
    monitorTargetId: { type: String, default: '' },
    monitoringSince: Date,
  },
  { timestamps: true },
);

const environment = new Schema(
  {
    name: { type: String, required: true, maxlength: 80 },
    type: { type: String, enum: ['development', 'staging', 'production', 'custom'], required: true },
    branch: { type: String, default: '' },
    url: { type: String, default: '' },
    services: [service],
  },
  { timestamps: true },
);

const project = new Schema(
  {
    owner: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    name: { type: String, required: true, minlength: 2, maxlength: 80 },
    normalizedName: { type: String, required: true },
    description: { type: String, default: '' },
    repositoryUrl: { type: String, default: '' },
    framework: { type: String, default: '' },
    provider: { type: String, default: 'manual' },
    environments: [environment],
    deleting: { type: Boolean, default: false },
  },
  { timestamps: true, optimisticConcurrency: true },
);
project.index({ owner: 1, normalizedName: 1 }, { unique: true });
project.index({ owner: 1, updatedAt: -1 });

export const Project = mongoose.model('Project', project);
