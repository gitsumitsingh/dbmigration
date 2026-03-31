import { NextRequest, NextResponse } from 'next/server';
import { migrationQueue } from '@/lib/queue';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  try {
    const { jobId } = await context.params;
    
    console.log(`Checking migration status for job: ${jobId}`);
    
    // Validate jobId format
    if (!jobId || typeof jobId !== 'string' || jobId.trim() === '') {
      console.warn('Invalid jobId provided:', jobId);
      return NextResponse.json(
        { error: 'Invalid job ID' },
        { status: 400 }
      );
    }
    
    // Get job from BullMQ using job ID
    const jobs = await migrationQueue.getJobs(['waiting', 'active', 'completed', 'failed']);
    const job = jobs.find(j => j.data?.jobId === jobId);
    
    if (!job) {
      console.warn(`Job not found in queue: ${jobId}`);
      const allJobIds = jobs.map(j => j.data?.jobId).filter(Boolean);
      console.log('Available job IDs:', allJobIds);
      return NextResponse.json(
        { error: 'Job not found' },
        { status: 404 }
      );
    }

    // Map BullMQ job state to our migration job format
    const status = job.processedOn ? 'completed' : job.failedReason ? 'failed' : job.processedOn && !job.finishedOn ? 'running' : 'pending';
    
    const migrationJob = {
      id: jobId,
      status,
      progress: job.progress || {
        tablesCompleted: 0,
        totalTables: job.data?.selectedTables?.length || 0,
        rowsProcessed: 0,
        errors: job.failedReason ? [job.failedReason] : [],
      },
      createdAt: new Date(job.timestamp),
      ...(job.processedOn && { completedAt: new Date(job.processedOn) })
    };

    console.log(`Job ${jobId} found with status: ${status}`);
    return NextResponse.json(migrationJob);
  } catch (error) {
    console.error('Failed to get migration status:', error);
    return NextResponse.json(
      { error: `Failed to get migration status: ${error instanceof Error ? error.message : 'Unknown error'}` },
      { status: 500 }
    );
  }
}