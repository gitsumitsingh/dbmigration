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
  private batchSize = 1000;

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

      // Get total row count
      const totalRows = await this.getRowCount(table);
      const totalBatches = Math.ceil(totalRows / this.batchSize);
      
      let rowsProcessed = 0;
      const errors: string[] = [];

      for (let batch = 0; batch < totalBatches; batch++) {
        try {
          const offset = batch * this.batchSize;
          const data = await this.fetchDataBatch(table, offset, this.batchSize);

          if (data.length > 0) {
            await this.insertDataBatch(table, data);
            rowsProcessed += data.length;
          }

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
        } catch (error) {
          const errorMsg = `Batch ${batch + 1} failed: ${error}`;
          errors.push(errorMsg);
          console.error(errorMsg);
        }
      }

      // Reset sequences for auto-increment columns
      await this.resetSequences(table);

      console.log(`Completed migration for table: ${table.name} (${rowsProcessed}/${totalRows} rows)`);
    } catch (error) {
      console.error(`Failed to migrate table ${table.name}:`, error);
      throw error;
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
      if (this.sourceConnector instanceof PostgresConnector) {
        const result = await this.sourceConnector.executeQuery(
          `SELECT COUNT(*) as count FROM "${table.schema}"."${table.name}"`
        );
        return parseInt(result.rows[0].count);
      } else {
        const result = await this.sourceConnector.executeQuery(
          `SELECT COUNT(*) as count FROM [${table.schema}].[${table.name}]`
        );
        return parseInt(result.recordset[0].count);
      }
    } catch (error) {
      console.error(`Failed to get row count for ${table.name}:`, error);
      return 0;
    }
  }

  private async fetchDataBatch(table: Table, offset: number, limit: number): Promise<Record<string, any>[]> {
    try {
      if (this.sourceConnector instanceof PostgresConnector) {
        const result = await this.sourceConnector.executeQuery(
          `SELECT * FROM "${table.schema}"."${table.name}" ORDER BY "${table.primaryKeys[0] || table.columns[0].name}" LIMIT $1 OFFSET $2`,
          [limit, offset]
        );
        return result.rows;
      } else {
        const result = await this.sourceConnector.executeQuery(
          `SELECT * FROM [${table.schema}].[${table.name}] ORDER BY [${table.primaryKeys[0] || table.columns[0].name}] OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY`
        );
        return result.recordset;
      }
    } catch (error) {
      console.error(`Failed to fetch data batch for ${table.name}:`, error);
      return [];
    }
  }

  private async insertDataBatch(table: Table, data: Record<string, any>[]): Promise<void> {
    if (data.length === 0) return;

    // Convert MSSQL data types to PostgreSQL compatible values
    const convertedData = data.map(row => this.convertRowData(row, table));

    // Generate flat array of values for parameterized query
    const values: any[] = [];
    for (const row of convertedData) {
      for (const column of table.columns) {
        values.push(row[column.name] !== undefined ? row[column.name] : null);
      }
    }

    const upsertSql = this.sqlGenerator.generateUpsertSql(table, convertedData);
    
    try {
      await this.targetPool.query(upsertSql, values);
    } catch (error) {
      console.error(`Failed to insert batch for table ${table.name}:`, error);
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