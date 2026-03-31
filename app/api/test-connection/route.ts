import { NextRequest, NextResponse } from 'next/server';
import { DatabaseConnectionManager } from '@/lib/db/connections';
import { DatabaseConnection } from '@/lib/types';

export async function POST(request: NextRequest) {
  try {
    const { connection, type }: { connection: DatabaseConnection; type: 'postgres' | 'mssql' } = await request.json();

    const connectionManager = new DatabaseConnectionManager();
    const isValid = await connectionManager.testConnection(connection, type);

    if (isValid) {
      return NextResponse.json({ success: true });
    } else {
      return NextResponse.json({ success: false, error: 'Connection failed' }, { status: 400 });
    }
  } catch (error) {
    console.error('Connection test error:', error);
    return NextResponse.json(
      { success: false, error: 'Connection test failed' },
      { status: 500 }
    );
  }
}