import mongoose from 'mongoose';
const { Schema } = mongoose;
export const statuses = ['queued', 'running', 'success', 'failed', 'cancelled'];
const schema = new Schema(
  {
    owner: { type: Schema.Types.ObjectId, required: true },
    project: { type: Schema.Types.ObjectId, required: true },
    projectName: String,
    environmentId: { type: Schema.Types.ObjectId, required: true },
    environmentName: String,
    source: { type: String, default: 'manual' },
    provider: { type: String, default: 'manual' },
    externalDeploymentId: String,
    version: String,
    commitHash: String,
    branch: String,
    deploymentUrl: String,
    status: { type: String, enum: statuses, required: true },
    startedAt: Date,
    finishedAt: Date,
    history: [{ _id: false, status: String, at: Date }],
  },
  { timestamps: true },
);
schema.index({ owner: 1, createdAt: -1 });
schema.index({ project: 1, environmentId: 1, createdAt: -1 });
schema.index({ project: 1, createdAt: -1 });
export const Deployment = mongoose.model('Deployment', schema);
