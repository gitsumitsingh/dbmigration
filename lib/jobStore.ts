import { MigrationJob } from './types';

// Shared job store for both API routes and worker
class SharedMigrationJobStore {
  private static jobs = new Map<string, MigrationJob>();

  static setJob(jobId: string, job: MigrationJob) {
    console.log(`Setting job ${jobId} with status: ${job.status}`);
    this.jobs.set(jobId, job);
  }

  static getJob(jobId: string): MigrationJob | undefined {
    const job = this.jobs.get(jobId);
    console.log(`Getting job ${jobId}: ${job ? `found with status ${job.status}` : 'not found'}`);
    return job;
  }

  static updateJob(jobId: string, updates: Partial<MigrationJob>) {
    const job = this.jobs.get(jobId);
    if (job) {
      Object.assign(job, updates);
      this.jobs.set(jobId, job);
      console.log(`Updated job ${jobId} with status: ${job.status}`);
    } else {
      console.warn(`Attempted to update non-existent job: ${jobId}`);
    }
  }

  static deleteJob(jobId: string) {
    const existed = this.jobs.has(jobId);
    this.jobs.delete(jobId);
    console.log(`Deleted job ${jobId}: ${existed ? 'existed' : 'did not exist'}`);
  }

  static getAllJobs(): Map<string, MigrationJob> {
    return new Map(this.jobs);
  }

  static clearAllJobs() {
    const count = this.jobs.size;
    this.jobs.clear();
    console.log(`Cleared all jobs (${count} jobs removed)`);
  }

  static getJobCount(): number {
    return this.jobs.size;
  }
}

export { SharedMigrationJobStore };