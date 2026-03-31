import { NextRequest, NextResponse } from 'next/server';
import { migrationQueue } from '@/lib/queue';
import { v4 as uuidv4 } from 'uuid';
import { DatabaseConnection } from '@/lib/types';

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

    console.log('Starting migration request:', {
      sourceType,
      selectedTables,
      sourceHost: sourceConnection.host,
      targetHost: targetConnection.host,
    });

    // Validate input
    if (!sourceConnection || !targetConnection || !sourceType || !selectedTables?.length) {
      const error = 'Invalid migration parameters';
      console.error(error, { sourceConnection: !!sourceConnection, targetConnection: !!targetConnection, sourceType, tablesCount: selectedTables?.length });
      return NextResponse.json(
        { error },
        { status: 400 }
      );
    }

    // Generate unique job ID
    const jobId = uuidv4();
    console.log('Generated job ID:', jobId);

    // Add job to queue with all necessary data
    try {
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
      console.log('Job added to migration queue with all data included');
    } catch (queueError) {
      console.error('Failed to add job to queue:', queueError);
      return NextResponse.json(
        { error: 'Failed to start migration job' },
        { status: 500 }
      );
    }

    console.log('Migration started successfully with job ID:', jobId);
    return NextResponse.json({ jobId });
  } catch (error) {
    console.error('Failed to start migration:', error);
    return NextResponse.json(
      { error: `Failed to start migration: ${error instanceof Error ? error.message : 'Unknown error'}` },
      { status: 500 }
    );
  }
}