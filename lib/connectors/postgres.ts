import { Pool } from 'pg';
import { Table, Column, Index } from '../types';

export class PostgresConnector {
  constructor(private pool: Pool) {}

  async getSchemas(): Promise<string[]> {
    const query = `
      SELECT schema_name 
      FROM information_schema.schemata 
      WHERE schema_name NOT IN ('information_schema', 'pg_catalog', 'pg_toast')
      ORDER BY schema_name;
    `;
    
    const result = await this.pool.query(query);
    return result.rows.map(row => row.schema_name);
  }

  async getTables(schemaName: string = 'public'): Promise<Table[]> {
    console.log(`Fetching tables for schema: ${schemaName}`);
    
    try {
      // Step 1: Get all table names - simple and fast
      const tablesQuery = `
        SELECT table_name
        FROM information_schema.tables 
        WHERE table_schema = $1 AND table_type = 'BASE TABLE'
        ORDER BY table_name;
      `;
      
      const tablesResult = await this.pool.query(tablesQuery, [schemaName]);
      const tableNames = tablesResult.rows.map(row => row.table_name);
      console.log(`Found ${tableNames.length} tables`);

      if (tableNames.length === 0) {
        return [];
      }

      // Step 2: Get all columns for all tables in one query
      const columnsQuery = `
        SELECT 
          c.table_name,
          c.column_name,
          c.data_type,
          c.is_nullable = 'YES' as is_nullable,
          c.column_default,
          c.ordinal_position,
          CASE WHEN c.column_default LIKE 'nextval%' THEN true ELSE false END as is_auto_increment
        FROM information_schema.columns c
        WHERE c.table_schema = $1 AND c.table_name = ANY($2)
        ORDER BY c.table_name, c.ordinal_position;
      `;

      const columnsResult = await this.pool.query(columnsQuery, [schemaName, tableNames]);

      // Step 3: Get primary keys for all tables
      const primaryKeysQuery = `
        SELECT 
          ku.table_name,
          array_agg(ku.column_name ORDER BY ku.ordinal_position) as columns
        FROM information_schema.table_constraints tc
        JOIN information_schema.key_column_usage ku
          ON tc.constraint_name = ku.constraint_name
          AND tc.table_schema = ku.table_schema
          AND tc.table_name = ku.table_name
        WHERE tc.constraint_type = 'PRIMARY KEY'
          AND tc.table_schema = $1 AND tc.table_name = ANY($2)
        GROUP BY ku.table_name;
      `;

      const primaryKeysResult = await this.pool.query(primaryKeysQuery, [schemaName, tableNames]);

      // Step 4: Get indexes for all tables
      const indexesQuery = `
        SELECT 
          t.relname as table_name,
          i.relname as index_name,
          array_agg(a.attname ORDER BY c.ordinality) as column_names,
          ix.indisunique as is_unique
        FROM pg_class t
        JOIN pg_index ix ON t.oid = ix.indrelid
        JOIN pg_class i ON i.oid = ix.indexrelid
        JOIN unnest(ix.indkey) WITH ORDINALITY c (colnum, ordinality) ON true
        JOIN pg_attribute a ON t.oid = a.attrelid AND a.attnum = c.colnum
        JOIN pg_namespace n ON t.relnamespace = n.oid
        WHERE n.nspname = $1 AND t.relname = ANY($2) AND NOT ix.indisprimary
        GROUP BY t.relname, i.relname, ix.indisunique;
      `;

      const indexesResult = await this.pool.query(indexesQuery, [schemaName, tableNames]);

      // Group results by table
      const columnsMap = new Map<string, any[]>();
      const primaryKeysMap = new Map<string, string[]>();
      const indexesMap = new Map<string, any[]>();

      // Process columns
      columnsResult.rows.forEach(row => {
        if (!columnsMap.has(row.table_name)) {
          columnsMap.set(row.table_name, []);
        }
        columnsMap.get(row.table_name)!.push({
          name: row.column_name,
          dataType: row.data_type,
          isNullable: row.is_nullable,
          defaultValue: row.column_default,
          isPrimaryKey: false, // Will be set later
          isAutoIncrement: row.is_auto_increment,
          ordinalPosition: row.ordinal_position
        });
      });

      // Process primary keys
      primaryKeysResult.rows.forEach(row => {
        primaryKeysMap.set(row.table_name, row.columns);
      });

      // Process indexes
      indexesResult.rows.forEach(row => {
        if (!indexesMap.has(row.table_name)) {
          indexesMap.set(row.table_name, []);
        }
        indexesMap.get(row.table_name)!.push({
          name: row.index_name,
          columns: row.column_names,
          isUnique: row.is_unique
        });
      });

      // Combine into final result
      const tables = tableNames.map(tableName => {
        const columns = columnsMap.get(tableName) || [];
        const primaryKeys = primaryKeysMap.get(tableName) || [];
        const indexes = indexesMap.get(tableName) || [];

        // Mark primary key columns
        columns.forEach(col => {
          col.isPrimaryKey = primaryKeys.includes(col.name);
        });

        return {
          name: tableName,
          schema: schemaName,
          columns: columns,
          primaryKeys: primaryKeys,
          indexes: indexes,
        };
      });

      console.log(`Schema fetched successfully: ${tables.length} tables with ${columnsResult.rows.length} total columns`);
      return tables;

    } catch (error) {
      console.error('Error fetching PostgreSQL schema:', error);
      
      if (error instanceof Error && error.message.includes('timeout')) {
        throw new Error(`Schema fetch timed out. The database may be too large or slow to respond. Try connecting to a smaller schema or check database performance.`);
      }
      
      throw new Error(`Failed to fetch schema: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  private async getColumns(schemaName: string, tableName: string): Promise<Column[]> {
    const query = `
      SELECT 
        c.column_name,
        c.data_type,
        c.is_nullable,
        c.column_default,
        CASE WHEN pk.constraint_name IS NOT NULL THEN true ELSE false END as is_primary_key,
        CASE WHEN c.column_default LIKE 'nextval%' THEN true ELSE false END as is_auto_increment
      FROM information_schema.columns c
      LEFT JOIN (
        SELECT ku.column_name, tc.constraint_name
        FROM information_schema.table_constraints tc
        JOIN information_schema.key_column_usage ku
          ON tc.constraint_name = ku.constraint_name
          AND tc.table_schema = ku.table_schema
          AND tc.table_name = ku.table_name
        WHERE tc.constraint_type = 'PRIMARY KEY'
          AND tc.table_schema = $1
          AND tc.table_name = $2
      ) pk ON c.column_name = pk.column_name
      WHERE c.table_schema = $1 
        AND c.table_name = $2
      ORDER BY c.ordinal_position;
    `;
    
    const result = await this.pool.query(query, [schemaName, tableName]);
    
    return result.rows.map(row => ({
      name: row.column_name,
      dataType: row.data_type,
      isNullable: row.is_nullable === 'YES',
      defaultValue: row.column_default,
      isPrimaryKey: row.is_primary_key,
      isAutoIncrement: row.is_auto_increment,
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
        AND tc.table_schema = $1
        AND tc.table_name = $2
      ORDER BY ku.ordinal_position;
    `;
    
    const result = await this.pool.query(query, [schemaName, tableName]);
    return result.rows.map(row => row.column_name);
  }

  private async getIndexes(schemaName: string, tableName: string): Promise<Index[]> {
    const query = `
      SELECT 
        i.relname as index_name,
        array_agg(a.attname ORDER BY c.ordinality) as column_names,
        ix.indisunique as is_unique
      FROM pg_class t
      JOIN pg_index ix ON t.oid = ix.indrelid
      JOIN pg_class i ON i.oid = ix.indexrelid
      JOIN unnest(ix.indkey) WITH ORDINALITY c (colnum, ordinality) ON true
      JOIN pg_attribute a ON t.oid = a.attrelid AND a.attnum = c.colnum
      JOIN pg_namespace n ON t.relnamespace = n.oid
      WHERE n.nspname = $1 
        AND t.relname = $2
        AND NOT ix.indisprimary
      GROUP BY i.relname, ix.indisunique;
    `;
    
    const result = await this.pool.query(query, [schemaName, tableName]);
    
    return result.rows.map(row => ({
      name: row.index_name,
      columns: row.column_names,
      isUnique: row.is_unique,
    }));
  }

  async executeQuery(query: string, params: any[] = []): Promise<any> {
    return await this.pool.query(query, params);
  }

  async getSampleData(schemaName: string, tableName: string, limit: number = 5): Promise<any[]> {
    const query = `SELECT * FROM "${schemaName}"."${tableName}" LIMIT $1`;
    const result = await this.pool.query(query, [limit]);
    return result.rows;
  }
}