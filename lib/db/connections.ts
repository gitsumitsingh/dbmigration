import { Pool } from 'pg';
import sql from 'mssql';
import { DatabaseConnection } from '../types';

export class DatabaseConnectionManager {
  private postgresPool: Pool | null = null;
  private mssqlPool: sql.ConnectionPool | null = null;

  async connectPostgres(connection: DatabaseConnection): Promise<Pool> {
    try {
      const pool = new Pool({
        host: connection.host,
        port: connection.port,
        user: connection.username,
        password: connection.password,
        database: connection.database,
        max: 20,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 2000,
      });

      // Test connection
      const client = await pool.connect();
      await client.query('SELECT 1');
      client.release();

      this.postgresPool = pool;
      return pool;
    } catch (error) {
      throw new Error(`PostgreSQL connection failed: ${error}`);
    }
  }

  async connectMssql(connection: DatabaseConnection): Promise<sql.ConnectionPool> {
    try {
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
      await pool.request().query('SELECT 1');

      this.mssqlPool = pool;
      return pool;
    } catch (error) {
      throw new Error(`SQL Server connection failed: ${error}`);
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