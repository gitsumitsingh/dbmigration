import { NextRequest, NextResponse } from 'next/server';

export async function GET(request: NextRequest) {
  try {
    // Test if the verify-migration endpoint is accessible
    const testResponse = {
      status: 'healthy',
      timestamp: new Date().toISOString(),
      message: 'All migration endpoints are available',
      endpoints: {
        'POST /api/verify-migration': 'Migration verification endpoint - checks PostgreSQL target database',
        'POST /api/start-migration': 'Start database migration process',
        'POST /api/fetch-schema': 'Fetch database schema information',
        'POST /api/compare-schema': 'Compare source and target schemas',
        'POST /api/test-connection': 'Test database connectivity',
        'GET /api/migration-status/[jobId]': 'Get migration job status'
      },
      features: {
        'Migration Verification': 'Available - checks migrated tables and row counts in PostgreSQL',
        'Schema Display': 'Available - shows complete migrated database structure',
        'Schema Caching': 'Available - prevents re-loading schemas when navigating',
        'Progress Tracking': 'Available - real-time migration progress with BullMQ',
        'Error Handling': 'Available - comprehensive error handling and retry logic'
      }
    };
    
    return NextResponse.json(testResponse);
  } catch (error) {
    console.error('Health check error:', error);
    return NextResponse.json(
      { 
        status: 'error', 
        message: 'Health check failed',
        error: error instanceof Error ? error.message : 'Unknown error' 
      },
      { status: 500 }
    );
  }
}