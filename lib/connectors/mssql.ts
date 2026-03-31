import sql from 'mssql';
import { Table, Column, Index } from '../types';

export class MssqlConnector {
  constructor(private pool: sql.ConnectionPool) {}

  async getSchemas(): Promise<string[]> {
    const query = `
      SELECT schema_name 
      FROM information_schema.schemata 
      WHERE schema_name NOT IN ('information_schema', 'sys', 'guest', 'db_owner', 'db_accessadmin', 'db_securityadmin', 'db_ddladmin', 'db_backupoperator', 'db_datareader', 'db_datawriter', 'db_denydatareader', 'db_denydatawriter')
      ORDER BY schema_name;
    `;
    
    const result = await this.pool.request().query(query);
    return result.recordset.map(row => row.schema_name);
  }

  async getTables(schemaName: string = 'dbo'): Promise<Table[]> {
    const tablesQuery = `
      SELECT table_name
      FROM information_schema.tables 
      WHERE table_schema = @schemaName AND table_type = 'BASE TABLE'
      ORDER BY table_name;
    `;
    
    const request = this.pool.request();
    request.input('schemaName', sql.NVarChar, schemaName);
    const tablesResult = await request.query(tablesQuery);
    
    const tables: Table[] = [];

    for (const tableRow of tablesResult.recordset) {
      const tableName = tableRow.table_name;
      
      // Get columns
      const columns = await this.getColumns(schemaName, tableName);
      // Get primary keys
      const primaryKeys = await this.getPrimaryKeys(schemaName, tableName);
      // Get indexes
      const indexes = await this.getIndexes(schemaName, tableName);

      tables.push({
        name: tableName,
        schema: schemaName,
        columns,
        primaryKeys,
        indexes,
      });
    }

    return tables;
  }

  private async getColumns(schemaName: string, tableName: string): Promise<Column[]> {
    const query = `
      SELECT 
        c.column_name,
        c.data_type,
        c.is_nullable,
        c.column_default,
        CASE WHEN pk.constraint_name IS NOT NULL THEN CAST(1 as bit) ELSE CAST(0 as bit) END as is_primary_key,
        COLUMNPROPERTY(OBJECT_ID(c.table_schema + '.' + c.table_name), c.column_name, 'IsIdentity') as is_auto_increment
      FROM information_schema.columns c
      LEFT JOIN (
        SELECT ku.column_name, tc.constraint_name
        FROM information_schema.table_constraints tc
        JOIN information_schema.key_column_usage ku
          ON tc.constraint_name = ku.constraint_name
          AND tc.table_schema = ku.table_schema
          AND tc.table_name = ku.table_name
        WHERE tc.constraint_type = 'PRIMARY KEY'
          AND tc.table_schema = @schemaName
          AND tc.table_name = @tableName
      ) pk ON c.column_name = pk.column_name
      WHERE c.table_schema = @schemaName 
        AND c.table_name = @tableName
      ORDER BY c.ordinal_position;
    `;
    
    const request = this.pool.request();
    request.input('schemaName', sql.NVarChar, schemaName);
    request.input('tableName', sql.NVarChar, tableName);
    const result = await request.query(query);
    
    return result.recordset.map(row => ({
      name: row.column_name,
      dataType: this.mapDataType(row.data_type),
      isNullable: row.is_nullable === 'YES',
      defaultValue: row.column_default,
      isPrimaryKey: row.is_primary_key,
      isAutoIncrement: row.is_auto_increment === 1,
    }));
  }

  private async getPrimaryKeys(schemaName: string, tableName: string): Promise<string[]> {
    const query = `
      SELECT ku.column_name
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage ku
        ON tc.constraint_name = ku.constraint_name
        AND tc.table_schema = ku.table_schema
        AND tc.table_name = ku.table_name
      WHERE tc.constraint_type = 'PRIMARY KEY'
        AND tc.table_schema = @schemaName
        AND tc.table_name = @tableName
      ORDER BY ku.ordinal_position;
    `;
    
    const request = this.pool.request();
    request.input('schemaName', sql.NVarChar, schemaName);
    request.input('tableName', sql.NVarChar, tableName);
    const result = await request.query(query);
    
    return result.recordset.map(row => row.column_name);
  }

  private async getIndexes(schemaName: string, tableName: string): Promise<Index[]> {
    const query = `
      SELECT 
        i.name as index_name,
        STRING_AGG(c.name, ',') as column_names,
        i.is_unique
      FROM sys.indexes i
      JOIN sys.index_columns ic ON i.object_id = ic.object_id AND i.index_id = ic.index_id
      JOIN sys.columns c ON ic.object_id = c.object_id AND ic.column_id = c.column_id
      JOIN sys.tables t ON i.object_id = t.object_id
      JOIN sys.schemas s ON t.schema_id = s.schema_id
      WHERE s.name = @schemaName 
        AND t.name = @tableName
        AND i.is_primary_key = 0
      GROUP BY i.name, i.is_unique;
    `;
    
    const request = this.pool.request();
    request.input('schemaName', sql.NVarChar, schemaName);
    request.input('tableName', sql.NVarChar, tableName);
    const result = await request.query(query);
    
    return result.recordset.map(row => ({
      name: row.index_name,
      columns: row.column_names.split(','),
      isUnique: row.is_unique,
    }));
  }

  private mapDataType(mssqlType: string): string {
    const typeMap: Record<string, string> = {
      'nvarchar': 'text',
      'varchar': 'varchar',
      'nchar': 'char',
      'char': 'char',
      'text': 'text',
      'ntext': 'text',
      'int': 'integer',
      'bigint': 'bigint',
      'smallint': 'smallint',
      'tinyint': 'smallint',
      'bit': 'boolean',
      'decimal': 'decimal',
      'numeric': 'numeric',
      'float': 'real',
      'real': 'real',
      'money': 'money',
      'smallmoney': 'money',
      'datetime': 'timestamp',
      'datetime2': 'timestamp',
      'smalldatetime': 'timestamp',
      'date': 'date',
      'time': 'time',
      'datetimeoffset': 'timestamptz',
      'uniqueidentifier': 'uuid',
      'binary': 'bytea',
      'varbinary': 'bytea',
      'image': 'bytea',
    };

    return typeMap[mssqlType.toLowerCase()] || 'text';
  }

  async executeQuery(query: string): Promise<any> {
    return await this.pool.request().query(query);
  }

  async getSampleData(schemaName: string, tableName: string, limit: number = 5): Promise<any[]> {
    const query = `SELECT TOP(@limit) * FROM [${schemaName}].[${tableName}]`;
    const request = this.pool.request();
    request.input('limit', sql.Int, limit);
    const result = await request.query(query);
    return result.recordset;
  }
}