import { Pool } from 'pg';
import sql from 'mssql';
import { DatabaseConnection } from '../types';

export class DatabaseConnectionManager {
  private postgresPool: Pool | null = null;
  private mssqlPool: sql.ConnectionPool | null = null;

  async connectPostgres(connection: DatabaseConnection): Promise<Pool> {
    try {
      console.log(`Attempting PostgreSQL connection to ${connection.host}:${connection.port}/${connection.database}`);
      
      const pool = new Pool({
        host: connection.host,
        port: connection.port,
        user: connection.username,
        password: connection.password,
        database: connection.database,
        max: 10, // Reduced connection pool for better resource management
        min: 2, 
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 15000, // Increased connection timeout
        statement_timeout: 45000, // 45 second query timeout
        query_timeout: 45000, // 45 second query timeout  
        application_name: 'database_migration_tool'
      });

      // Test connection with timeout
      const client = await pool.connect();
      try {
        await client.query('SELECT 1 as test');
        console.log('PostgreSQL connection test successful');
      } finally {
        client.release();
      }

      this.postgresPool = pool;
      return pool;
    } catch (error) {
      console.error('PostgreSQL connection failed:', error);
      
      if (error instanceof Error) {
        if (error.message.includes('ECONNREFUSED')) {
          throw new Error(`Cannot connect to PostgreSQL server at ${connection.host}:${connection.port}. Please check if the server is running and accessible.`);
        } else if (error.message.includes('password authentication failed')) {
          throw new Error(`Authentication failed for user "${connection.username}". Please check your username and password.`);
        } else if (error.message.includes('database') && error.message.includes('does not exist')) {
          throw new Error(`Database "${connection.database}" does not exist on the PostgreSQL server.`);
        } else if (error.message.includes('timeout')) {
          throw new Error(`Connection timeout. The PostgreSQL server took too long to respond.`);
        }
      }
      
      throw new Error(`PostgreSQL connection failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  async connectMssql(connection: DatabaseConnection): Promise<sql.ConnectionPool> {
    try {
      console.log(`Attempting SQL Server connection to ${connection.host}:${connection.port}/${connection.database}`);
      
      const config: sql.config = {
        server: connection.host,
        port: connection.port,
        user: connection.username,
        password: connection.password,
        database: connection.database,
        options: {
          encrypt: false,
          trustServerCertificate: true,
        },
        requestTimeout: 30000,
        connectionTimeout: 30000,
      };

      const pool = new sql.ConnectionPool(config);
      await pool.connect();

      // Test connection
      await pool.request().query('SELECT 1 as test');
      console.log('SQL Server connection test successful');

      this.mssqlPool = pool;
      return pool;
    } catch (error) {
      console.error('SQL Server connection failed:', error);
      
      if (error instanceof Error) {
        if (error.message.includes('ECONNREFUSED') || error.message.includes('Failed to connect')) {
          throw new Error(`Cannot connect to SQL Server at ${connection.host}:${connection.port}. Please check if the server is running and accessible.`);
        } else if (error.message.includes('Login failed') || error.message.includes('authentication')) {
          throw new Error(`Authentication failed for user "${connection.username}". Please check your username and password.`);
        } else if (error.message.includes('Cannot open database')) {
          throw new Error(`Database "${connection.database}" does not exist or you don't have permission to access it.`);
        } else if (error.message.includes('timeout')) {
          throw new Error(`Connection timeout. The SQL Server took too long to respond.`);
        } else if (error.message.includes('Network error')) {
          throw new Error(`Network error connecting to SQL Server. Please check your network connection and server address.`);
        }
      }
      
      throw new Error(`SQL Server connection failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  async testConnection(connection: DatabaseConnection, type: 'postgres' | 'mssql'): Promise<boolean> {
    try {
      if (type === 'postgres') {
        await this.connectPostgres(connection);
      } else {
        await this.connectMssql(connection);
      }
      return true;
    } catch (error) {
      console.error('Connection test failed:', error);
      return false;
    }
  }

  async closeConnections(): Promise<void> {
    try {
      if (this.postgresPool) {
        await this.postgresPool.end();
        this.postgresPool = null;
      }
      if (this.mssqlPool) {
        await this.mssqlPool.close();
        this.mssqlPool = null;
      }
    } catch (error) {
      console.error('Error closing connections:', error);
    }
  }

  getPostgresPool(): Pool | null {
    return this.postgresPool;
  }

  getMssqlPool(): sql.ConnectionPool | null {
    return this.mssqlPool;
  }
}