import { Pool } from 'pg';
import { PostgresConnector } from '../connectors/postgres';
import { MssqlConnector } from '../connectors/mssql';
import { Table } from '../types';
import { SqlGenerator } from './generateSQL';

export interface MigrationProgress {
  tablesBatch: number;
  totalBatches: number;
  rowsProcessed: number;
  currentTable: string;
  errors: string[];
}

export class DataMigrator {
  private sqlGenerator = new SqlGenerator();
  private batchSize = 10000; // Increased from 1000 to 10000 for better performance
  private maxConnections = 4; // Use multiple connections for parallel processing

  constructor(
    private sourceConnector: PostgresConnector | MssqlConnector,
    private targetConnector: PostgresConnector,
    private targetPool: Pool
  ) {}

  async migrateTable(
    table: Table,
    onProgress?: (progress: MigrationProgress) => void
  ): Promise<void> {
    try {
      console.log(`Starting migration for table: ${table.name}`);
      const startTime = Date.now();

      // Get total row count
      const totalRows = await this.getRowCount(table);
      const totalBatches = Math.ceil(totalRows / this.batchSize);
      
      let rowsProcessed = 0;
      const errors: string[] = [];

      console.log(`Table ${table.name}: ${totalRows} rows to migrate in ${totalBatches} batches of ${this.batchSize}`);

      // Process batches in parallel (up to maxConnections)
      const batchPromises: Promise<void>[] = [];
      
      for (let batch = 0; batch < totalBatches; batch++) {
        const batchPromise = this.processBatch(table, batch, errors).then((batchRowCount) => {
          rowsProcessed += batchRowCount;
          
          // Report progress
          if (onProgress) {
            onProgress({
              tablesBatch: batch + 1,
              totalBatches,
              rowsProcessed,
              currentTable: table.name,
              errors: [...errors],
            });
          }
        });
        
        batchPromises.push(batchPromise);
        
        // Process in groups to avoid overwhelming the database
        if (batchPromises.length >= this.maxConnections || batch === totalBatches - 1) {
          await Promise.all(batchPromises);
          batchPromises.length = 0; // Clear the array
        }
      }

      // Reset sequences for auto-increment columns
      await this.resetSequences(table);

      const duration = Date.now() - startTime;
      console.log(`Completed migration for table: ${table.name} (${rowsProcessed}/${totalRows} rows in ${duration}ms)`);
    } catch (error) {
      console.error(`Failed to migrate table ${table.name}:`, error);
      throw error;
    }
  }

  private async processBatch(table: Table, batch: number, errors: string[]): Promise<number> {
    try {
      const offset = batch * this.batchSize;
      const data = await this.fetchDataBatch(table, offset, this.batchSize);

      if (data.length > 0) {
        await this.insertDataBatch(table, data);
        return data.length;
      }
      return 0;
    } catch (error) {
      const errorMsg = `Batch ${batch + 1} failed: ${error}`;
      errors.push(errorMsg);
      console.error(errorMsg);
      return 0;
    }
  }

  async migrateTables(
    tables: Table[],
    onProgress?: (tableIndex: number, tableProgress: MigrationProgress) => void
  ): Promise<void> {
    for (let i = 0; i < tables.length; i++) {
      const table = tables[i];
      
      await this.migrateTable(table, (progress) => {
        if (onProgress) {
          onProgress(i, progress);
        }
      });
    }
  }

  private async getRowCount(table: Table): Promise<number> {
    try {
      const startTime = Date.now();
      
      if (this.sourceConnector instanceof PostgresConnector) {
        // Use efficient row count estimation for large tables
        const estimateResult = await this.sourceConnector.executeQuery(`
          SELECT schemaname, tablename, n_tup_ins - n_tup_del as estimate
          FROM pg_stat_user_tables 
          WHERE schemaname = $1 AND tablename = $2
        `, [table.schema, table.name]);
        
        if (estimateResult.rows.length > 0 && estimateResult.rows[0].estimate != null) {
          const estimate = parseInt(estimateResult.rows[0].estimate);
          // Use estimate if it's reasonable, otherwise fall back to exact count
          if (estimate > 100000) {
            console.log(`Using estimated row count for large table ${table.name}: ${estimate}`);
            return estimate;
          }
        }
        
        // Fall back to exact count for smaller tables
        const result = await this.sourceConnector.executeQuery(
          `SELECT COUNT(*) as count FROM "${table.schema}"."${table.name}"`
        );
        
        const duration = Date.now() - startTime;
        const count = parseInt(result.rows[0].count);
        console.log(`Row count for ${table.name}: ${count} (${duration}ms)`);
        
        return count;
      } else {
        const result = await this.sourceConnector.executeQuery(
          `SELECT COUNT_BIG(*) as count FROM [${table.schema}].[${table.name}]`
        );
        
        const duration = Date.now() - startTime;
        const count = parseInt(result.recordset[0].count);
        console.log(`Row count for ${table.name}: ${count} (${duration}ms)`);
        
        return count;
      }
    } catch (error) {
      console.error(`Failed to get row count for ${table.name}:`, error);
      return 0;
    }
  }

  private async fetchDataBatch(table: Table, offset: number, limit: number): Promise<Record<string, any>[]> {
    try {
      const startTime = Date.now();
      
      if (this.sourceConnector instanceof PostgresConnector) {
        const result = await this.sourceConnector.executeQuery(
          `SELECT * FROM "${table.schema}"."${table.name}" ORDER BY "${table.primaryKeys[0] || table.columns[0].name}" LIMIT $1 OFFSET $2`,
          [limit, offset]
        );
        
        const duration = Date.now() - startTime;
        if (duration > 1000) { // Log slow queries
          console.warn(`Slow fetch for ${table.name}: ${duration}ms for ${result.rows.length} rows`);
        }
        
        return result.rows;
      } else {
        const result = await this.sourceConnector.executeQuery(
          `SELECT * FROM [${table.schema}].[${table.name}] ORDER BY [${table.primaryKeys[0] || table.columns[0].name}] OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY`
        );
        
        const duration = Date.now() - startTime;
        if (duration > 1000) { // Log slow queries
          console.warn(`Slow fetch for ${table.name}: ${duration}ms for ${result.recordset.length} rows`);
        }
        
        return result.recordset;
      }
    } catch (error) {
      console.error(`Failed to fetch data batch for ${table.name} (offset: ${offset}, limit: ${limit}):`, error);
      return [];
    }
  }

  private async insertDataBatch(table: Table, data: Record<string, any>[]): Promise<void> {
    if (data.length === 0) return;

    // Pre-convert all data in parallel (more efficient)
    const convertedData = data.map(row => this.convertRowData(row, table));

    // Generate optimized bulk upsert with larger batches
    const upsertSql = this.sqlGenerator.generateUpsertSql(table, convertedData);
    
    // Generate flat array of values for parameterized query
    const values: any[] = [];
    for (const row of convertedData) {
      for (const column of table.columns) {
        values.push(row[column.name] !== undefined ? row[column.name] : null);
      }
    }
    
    try {
      // Use prepared statement for better performance
      await this.targetPool.query({
        text: upsertSql,
        values,
        rowMode: 'array' // Faster than object mode
      });
    } catch (error) {
      // Provide more detailed error context for constraint-related issues
      const errorMsg = error instanceof Error ? error.message : String(error);
      if (errorMsg.includes('foreign key') || errorMsg.includes('constraint')) {
        console.error(`Constraint violation in table ${table.name}:`, errorMsg);
        console.error('This may indicate missing referenced data or invalid relationships');
      } else {
        console.error(`Failed to insert batch for table ${table.name}:`, error);
      }
      throw error;
    }
  }

  private convertRowData(row: Record<string, any>, table: Table): Record<string, any> {
    const convertedRow: Record<string, any> = {};

    for (const column of table.columns) {
      const value = row[column.name];
      
      if (value === null || value === undefined) {
        convertedRow[column.name] = null;
        continue;
      }

      // Convert based on data type
      switch (column.dataType.toLowerCase()) {
        case 'boolean':
          convertedRow[column.name] = this.convertBoolean(value);
          break;
        case 'timestamp':
        case 'timestamptz':
        case 'date':
          convertedRow[column.name] = this.convertDateTime(value);
          break;
        case 'integer':
        case 'bigint':
        case 'smallint':
          convertedRow[column.name] = this.convertInteger(value);
          break;
        case 'decimal':
        case 'numeric':
        case 'real':
        case 'money':
          convertedRow[column.name] = this.convertNumeric(value);
          break;
        case 'uuid':
          convertedRow[column.name] = this.convertUuid(value);
          break;
        case 'bytea':
          convertedRow[column.name] = this.convertBinary(value);
          break;
        default:
          convertedRow[column.name] = String(value);
      }
    }

    return convertedRow;
  }

  private convertBoolean(value: any): boolean | null {
    if (value === null || value === undefined) return null;
    if (typeof value === 'boolean') return value;
    if (typeof value === 'number') return value !== 0;
    if (typeof value === 'string') {
      const str = value.toLowerCase();
      return str === 'true' || str === '1' || str === 'yes';
    }
    return Boolean(value);
  }

  private convertDateTime(value: any): Date | null {
    if (value === null || value === undefined) return null;
    if (value instanceof Date) return value;
    
    try {
      return new Date(value);
    } catch {
      return null;
    }
  }

  private convertInteger(value: any): number | null {
    if (value === null || value === undefined) return null;
    if (typeof value === 'number') return Math.floor(value);
    if (typeof value === 'string') return parseInt(value, 10);
    return null;
  }

  private convertNumeric(value: any): number | null {
    if (value === null || value === undefined) return null;
    if (typeof value === 'number') return value;
    if (typeof value === 'string') return parseFloat(value);
    return null;
  }

  private convertUuid(value: any): string | null {
    if (value === null || value === undefined) return null;
    return String(value);
  }

  private convertBinary(value: any): Buffer | null {
    if (value === null || value === undefined) return null;
    if (Buffer.isBuffer(value)) return value;
    if (typeof value === 'string') return Buffer.from(value, 'hex');
    return null;
  }

  private async resetSequences(table: Table): Promise<void> {
    const sequenceSqls = this.sqlGenerator.generateSequenceResetSql(table);
    
    for (const sql of sequenceSqls) {
      try {
        await this.targetPool.query(sql);
      } catch (error) {
        console.warn(`Failed to reset sequence for table ${table.name}:`, error);
      }
    }
  }

  setBatchSize(size: number): void {
    this.batchSize = Math.max(1, size);
  }
}