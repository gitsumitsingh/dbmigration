import { NextRequest, NextResponse } from 'next/server';
import { DatabaseConnectionManager } from '@/lib/db/connections';
import { PostgresConnector } from '@/lib/connectors/postgres';
import { MssqlConnector } from '@/lib/connectors/mssql';
import { SchemaFetcher } from '@/lib/schema/fetchSchema';
import { DatabaseConnection } from '@/lib/types';

export async function POST(request: NextRequest) {
  try {
    const { connection, type }: { connection: DatabaseConnection; type: 'postgres' | 'mssql' } = await request.json();

    const connectionManager = new DatabaseConnectionManager();
    let connector;

    if (type === 'postgres') {
      const pool = await connectionManager.connectPostgres(connection);
      connector = new PostgresConnector(pool);
    } else {
      const pool = await connectionManager.connectMssql(connection);
      connector = new MssqlConnector(pool);
    }

    const schemaFetcher = new SchemaFetcher();
    const schema = await schemaFetcher.fetchSchema(connector);

    // Clean up connections
    await connectionManager.closeConnections();

    return NextResponse.json({ schema });
  } catch (error) {
    console.error('Schema fetch error:', error);
    return NextResponse.json(
      { error: 'Failed to fetch schema' },
      { status: 500 }
    );
  }
}