import { NextRequest, NextResponse } from 'next/server';
import { migrationQueue } from '@/lib/queue';
import { v4 as uuidv4 } from 'uuid';
import { MigrationJobMemoryStore } from '@/workers/migrationWorker';
import { DatabaseConnection, MigrationJob } from '@/lib/types';

export async function POST(request: NextRequest) {
  try {
    const {
      sourceConnection,
      targetConnection,
      sourceType,
      selectedTables,
    }: {
      sourceConnection: DatabaseConnection;
      targetConnection: DatabaseConnection;
      sourceType: 'postgres' | 'mssql';
      selectedTables: string[];
    } = await request.json();

    // Generate unique job ID
    const jobId = uuidv4();

    // Create migration job record
    const migrationJob: MigrationJob = {
      id: jobId,
      status: 'pending',
      sourceConnection,
      targetConnection,
      selectedTables,
      progress: {
        tablesCompleted: 0,
        totalTables: selectedTables.length,
        rowsProcessed: 0,
        errors: [],
      },
      createdAt: new Date(),
    };

    // Store job in memory (in production, use a proper database)
    MigrationJobMemoryStore.setJob(jobId, migrationJob);

    // Add job to queue
    await migrationQueue.add(
      'migrate-database',
      {
        jobId,
        sourceConnection,
        targetConnection,
        sourceType,
        selectedTables,
      },
      {
        delay: 0,
        attempts: 1,
      }
    );

    return NextResponse.json({ jobId });
  } catch (error) {
    console.error('Failed to start migration:', error);
    return NextResponse.json(
      { error: 'Failed to start migration' },
      { status: 500 }
    );
  }
}