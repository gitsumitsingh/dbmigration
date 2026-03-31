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
    console.log(`Fetching tables for schema: ${schemaName}`);
    
    // Single optimized query to get all table information at once
    const query = `
      WITH table_info AS (
        SELECT table_name
        FROM information_schema.tables 
        WHERE table_schema = @schemaName AND table_type = 'BASE TABLE'
      ),
      column_info AS (
        SELECT 
          c.table_name,
          c.column_name,
          c.data_type,
          c.is_nullable,
          c.column_default,
          c.ordinal_position,
          COLUMNPROPERTY(OBJECT_ID(c.table_schema + '.' + c.table_name), c.column_name, 'IsIdentity') as is_auto_increment
        FROM information_schema.columns c
        WHERE c.table_schema = @schemaName
      ),
      primary_keys AS (
        SELECT ku.table_name, ku.column_name, ku.ordinal_position
        FROM information_schema.table_constraints tc
        JOIN information_schema.key_column_usage ku
          ON tc.constraint_name = ku.constraint_name
          AND tc.table_schema = ku.table_schema
          AND tc.table_name = ku.table_name
        WHERE tc.constraint_type = 'PRIMARY KEY'
          AND tc.table_schema = @schemaName
      )
      SELECT 
        ti.table_name,
        (
          SELECT 
            ci.column_name as [name],
            ci.data_type as [dataType],
            CASE WHEN ci.is_nullable = 'YES' THEN CAST(1 as bit) ELSE CAST(0 as bit) END as [isNullable],
            ci.column_default as [defaultValue],
            CASE WHEN pk.column_name IS NOT NULL THEN CAST(1 as bit) ELSE CAST(0 as bit) END as [isPrimaryKey],
            CASE WHEN ci.is_auto_increment = 1 THEN CAST(1 as bit) ELSE CAST(0 as bit) END as [isAutoIncrement],
            ci.ordinal_position as [ordinalPosition]
          FROM column_info ci
          LEFT JOIN primary_keys pk ON ci.table_name = pk.table_name AND ci.column_name = pk.column_name
          WHERE ci.table_name = ti.table_name
          ORDER BY ci.ordinal_position
          FOR JSON PATH
        ) as columns_json,
        ISNULL(
          STUFF((
            SELECT ',' + pk.column_name
            FROM primary_keys pk
            WHERE pk.table_name = ti.table_name
            ORDER BY pk.ordinal_position
            FOR XML PATH('')
          ), 1, 1, ''),
          ''
        ) as primary_keys_csv
      FROM table_info ti
      ORDER BY ti.table_name;
    `;
    
    console.log('Executing optimized MSSQL schema query...');
    const request = this.pool.request();
    request.input('schemaName', sql.NVarChar, schemaName);
    const result = await request.query(query);
    console.log(`Found ${result.recordset.length} tables`);

    const tables = await Promise.all(result.recordset.map(async (row) => {
      let columns = [];
      
      try {
        columns = row.columns_json ? JSON.parse(row.columns_json) : [];
      } catch (e) {
        console.warn(`Failed to parse JSON for table ${row.table_name}:`, e);
        columns = [];
      }

      // Map SQL Server data types to PostgreSQL
      columns = columns.map((col: any) => ({
        name: col.name,
        dataType: this.mapDataType(col.dataType),
        isNullable: col.isNullable,
        defaultValue: col.defaultValue,
        isPrimaryKey: col.isPrimaryKey,
        isAutoIncrement: col.isAutoIncrement,
      }));

      const primaryKeys = row.primary_keys_csv 
        ? row.primary_keys_csv.split(',').filter((key: string) => key.trim())
        : [];

      // Get indexes separately to avoid complex query issues
      const indexes = await this.getTableIndexes(row.table_name, schemaName);

      return {
        name: row.table_name,
        schema: schemaName,
        columns,
        primaryKeys,
        indexes,
      };
    }));

    return tables;
  }

  private async getTableIndexes(tableName: string, schemaName: string): Promise<Index[]> {
    try {
      const query = `
        SELECT 
          i.name as index_name,
          i.is_unique,
          c.name as column_name,
          ic.key_ordinal
        FROM sys.indexes i
        JOIN sys.index_columns ic ON i.object_id = ic.object_id AND i.index_id = ic.index_id
        JOIN sys.columns c ON ic.object_id = c.object_id AND ic.column_id = c.column_id
        JOIN sys.tables t ON i.object_id = t.object_id
        JOIN sys.schemas s ON t.schema_id = s.schema_id
        WHERE s.name = @schemaName 
          AND t.name = @tableName 
          AND i.is_primary_key = 0
          AND i.type > 0  -- Exclude heaps
        ORDER BY i.name, ic.key_ordinal
      `;

      const request = this.pool.request();
      request.input('schemaName', sql.NVarChar, schemaName);
      request.input('tableName', sql.NVarChar, tableName);
      const result = await request.query(query);

      // Group columns by index name
      const indexMap = new Map<string, { columns: string[], isUnique: boolean }>();
      
      for (const row of result.recordset) {
        if (!indexMap.has(row.index_name)) {
          indexMap.set(row.index_name, {
            columns: [],
            isUnique: row.is_unique
          });
        }
        indexMap.get(row.index_name)!.columns.push(row.column_name);
      }

      return Array.from(indexMap.entries()).map(([name, info]) => ({
        name,
        columns: info.columns,
        isUnique: info.isUnique,
      }));
    } catch (error) {
      console.warn(`Failed to fetch indexes for table ${tableName}:`, error);
      return [];
    }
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