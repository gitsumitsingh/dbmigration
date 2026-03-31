import { NextRequest, NextResponse } from 'next/server';
import { Pool } from 'pg';
import { DatabaseConnection } from '@/lib/types';

interface VerificationRequest {
  targetConnection: DatabaseConnection;
  migratedTables: string[];
  schemaName?: string;
}

interface TableVerification {
  tableName: string;
  exists: boolean;
  rowCount: number | null;
  error?: string;
}

interface VerificationResponse {
  success: boolean;
  totalTables: number;
  existingTables: number;
  totalRows: number;
  tables: TableVerification[];
  error?: string;
}

export async function POST(request: NextRequest) {
  let pool: Pool | null = null;
  
  try {
    console.log('Starting migration verification...');
    
    const body: VerificationRequest = await request.json();
    const { targetConnection, migratedTables, schemaName = 'public' } = body;

    if (!targetConnection || !migratedTables || migratedTables.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Target connection and migrated tables are required' },
        { status: 400 }
      );
    }

    // Create PostgreSQL connection
    pool = new Pool({
      host: targetConnection.host,
      port: targetConnection.port,
      user: targetConnection.username,
      password: targetConnection.password,
      database: targetConnection.database,
      ssl: false,
      connectionTimeoutMillis: 10000,
      idleTimeoutMillis: 30000,
      max: 10
    });

    console.log(`Verifying ${migratedTables.length} tables in PostgreSQL database: ${targetConnection.host}:${targetConnection.port}/${targetConnection.database}`);

    const verificationResults: TableVerification[] = [];
    let totalRows = 0;
    let existingTablesCount = 0;

    // Check each migrated table
    for (const tableName of migratedTables) {
      try {
        console.log(`Verifying table: ${tableName}`);
        
        // Check if table exists
        const existsQuery = `
          SELECT EXISTS (
            SELECT 1 
            FROM information_schema.tables 
            WHERE table_schema = $1 AND table_name = $2
          );
        `;
        
        const existsResult = await pool.query(existsQuery, [schemaName, tableName]);
        const tableExists = existsResult.rows[0].exists;

        let rowCount: number | null = null;
        let tableError: string | undefined;

        if (tableExists) {
          existingTablesCount++;
          
          try {
            // Get row count for existing table
            const countQuery = `SELECT COUNT(*) as count FROM "${schemaName}"."${tableName}";`;
            const countResult = await pool.query(countQuery);
            rowCount = parseInt(countResult.rows[0].count);
            totalRows += rowCount;
            
            console.log(`Table ${tableName}: EXISTS with ${rowCount} rows`);
          } catch (countError) {
            tableError = `Failed to count rows: ${countError instanceof Error ? countError.message : 'Unknown error'}`;
            console.error(`Error counting rows for ${tableName}:`, countError);
          }
        } else {
          console.log(`Table ${tableName}: DOES NOT EXIST`);
        }

        verificationResults.push({
          tableName,
          exists: tableExists,
          rowCount,
          error: tableError
        });

      } catch (tableError) {
        console.error(`Error verifying table ${tableName}:`, tableError);
        verificationResults.push({
          tableName,
          exists: false,
          rowCount: null,
          error: `Verification failed: ${tableError instanceof Error ? tableError.message : 'Unknown error'}`
        });
      }
    }

    const response: VerificationResponse = {
      success: true,
      totalTables: migratedTables.length,
      existingTables: existingTablesCount,
      totalRows,
      tables: verificationResults
    };

    console.log(`Verification completed: ${existingTablesCount}/${migratedTables.length} tables exist with ${totalRows} total rows`);

    return NextResponse.json(response);

  } catch (error) {
    console.error('Migration verification error:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown verification error';
    
    return NextResponse.json(
      { 
        success: false, 
        error: errorMessage,
        totalTables: 0,
        existingTables: 0,
        totalRows: 0,
        tables: []
      },
      { status: 500 }
    );
  } finally {
    if (pool) {
      try {
        await pool.end();
        console.log('PostgreSQL connection pool closed');
      } catch (error) {
        console.error('Error closing pool:', error);
      }
    }
  }
}