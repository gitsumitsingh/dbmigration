import { NextRequest, NextResponse } from 'next/server';
import { DatabaseConnectionManager } from '@/lib/db/connections';
import { PostgresConnector } from '@/lib/connectors/postgres';
import { MssqlConnector } from '@/lib/connectors/mssql';
import { SchemaFetcher } from '@/lib/schema/fetchSchema';
import { DatabaseConnection } from '@/lib/types';

export async function POST(request: NextRequest) {
  try {
    const { connection, type }: { connection: DatabaseConnection; type: 'postgres' | 'mssql' } = await request.json();

    // Validate input
    if (!connection || !type) {
      return NextResponse.json(
        { error: 'Missing connection details or database type' },
        { status: 400 }
      );
    }

    if (!connection.host || !connection.database || !connection.username) {
      return NextResponse.json(
        { error: 'Incomplete connection information. Please check host, database, and username.' },
        { status: 400 }
      );
    }

    console.log(`Fetching ${type} schema for database: ${connection.database}@${connection.host}:${connection.port}`);

    const connectionManager = new DatabaseConnectionManager();
    let connector;

    try {
      if (type === 'postgres') {
        const pool = await connectionManager.connectPostgres(connection);
        connector = new PostgresConnector(pool);
      } else {
        const pool = await connectionManager.connectMssql(connection);
        connector = new MssqlConnector(pool);
      }
    } catch (connectionError) {
      console.error('Database connection error:', connectionError);
      await connectionManager.closeConnections();
      
      return NextResponse.json(
        { 
          error: `Database connection failed: ${connectionError instanceof Error ? connectionError.message : 'Unknown connection error'}` 
        },
        { status: 503 }
      );
    }

    try {
      const schemaFetcher = new SchemaFetcher();
      
      // Add a timeout wrapper for the schema fetch
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Schema fetch timeout - operation took longer than 40 seconds')), 40000)
      );
      
      const schemaPromise = schemaFetcher.fetchSchema(connector);
      const schema = await Promise.race([schemaPromise, timeoutPromise]);

      console.log(`Schema fetched successfully: ${schema.tables.length} tables found`);

      // Clean up connections
      await connectionManager.closeConnections();

      return NextResponse.json({ schema });
    } catch (schemaError) {
      console.error('Schema fetch error:', schemaError);
      await connectionManager.closeConnections();
      
      let errorMessage = 'Unknown schema error';
      let statusCode = 500;
      
      if (schemaError instanceof Error) {
        if (schemaError.message.includes('timeout')) {
          errorMessage = 'The database took too long to respond. This may indicate a large database or slow connection. Try connecting to a specific schema or check database performance.';
          statusCode = 504; // Gateway Timeout
        } else if (schemaError.message.includes('permission') || schemaError.message.includes('access denied')) {
          errorMessage = 'Permission denied. Please ensure your database user has sufficient privileges to read schema information.';
          statusCode = 403;
        } else {
          errorMessage = `Failed to fetch schema: ${schemaError.message}`;
        }
      }
      
      return NextResponse.json({ error: errorMessage }, { status: statusCode });
    }

  } catch (error) {
    console.error('General fetch-schema error:', error);
    
    return NextResponse.json(
      { 
        error: `Request processing failed: ${error instanceof Error ? error.message : 'Unknown error'}` 
      },
      { status: 500 }
    );
  }
}