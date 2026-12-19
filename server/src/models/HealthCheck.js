import mongoose from 'mongoose';
const { Schema } = mongoose;
const incident = new Schema(
  {
    status: { type: String, enum: ['open', 'resolved', 'retired'] },
    startedAt: Date,
    lastFailedAt: Date,
    recoveredAt: Date,
    failedChecks: Number,
    durationMs: Number,
    recoveryStatus: String,
    hasGaps: Boolean,
  },
  { _id: false },
);
const schema = new Schema({
  owner: { type: Schema.Types.ObjectId, required: true },
  project: { type: Schema.Types.ObjectId, required: true },
  environmentId: Schema.Types.ObjectId,
  serviceId: { type: Schema.Types.ObjectId, required: true },
  projectName: String,
  environmentName: String,
  serviceName: String,
  checkedAt: { type: Date, required: true },
  expiresAt: Date,
  status: { type: String, enum: ['up', 'down', 'degraded'], required: true },
  responseTimeMs: Number,
  statusCode: Number,
  errorCategory: String,
  incident,
});
schema.index({ serviceId: 1, checkedAt: -1 });
schema.index({ owner: 1, project: 1, checkedAt: -1 });
schema.index({ owner: 1, 'incident.status': 1, checkedAt: -1 });
schema.index(
  { serviceId: 1 },
  { unique: true, partialFilterExpression: { 'incident.status': 'open' } },
);
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const HealthCheck = mongoose.model('HealthCheck', schema);
