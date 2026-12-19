import { Integration } from './models/Integration.js';
import { Project } from './models/Project.js';
import { User } from './models/User.js';
import { Deployment } from './models/Deployment.js';
import { HealthCheck } from './models/HealthCheck.js';
import { resumeCleanup } from './services/projects.js';
export async function initialize() {
  await Promise.all([User, Project, Deployment, HealthCheck, Integration].map((model) => model.init()));
  await resumeCleanup();
}
