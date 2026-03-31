import { Table, Column } from '../types';
import { SchemaComparison } from '../schema/compareSchema';

export class SqlGenerator {
  generateCreateTableSql(table: Table): string {
    const columns = table.columns.map(column => this.generateColumnSql(column));
    const primaryKeyColumns = table.columns
      .filter(col => col.isPrimaryKey)
      .map(col => `"${col.name}"`);

    let sql = `CREATE TABLE IF NOT EXISTS "${table.schema}"."${table.name}" (\n`;
    sql += '  ' + columns.join(',\n  ');

    if (primaryKeyColumns.length > 0) {
      sql += `,\n  PRIMARY KEY (${primaryKeyColumns.join(', ')})`;
    }

    sql += '\n);';

    // Add sequences for auto-increment columns
    const autoIncrementColumns = table.columns.filter(col => col.isAutoIncrement);
    for (const column of autoIncrementColumns) {
      sql += `\n\nDO $$\nBEGIN\n`;
      sql += `  IF NOT EXISTS (SELECT 1 FROM pg_sequences WHERE sequencename = '${table.name}_${column.name}_seq') THEN\n`;
      sql += `    CREATE SEQUENCE "${table.schema}"."${table.name}_${column.name}_seq";\n`;
      sql += `    ALTER TABLE "${table.schema}"."${table.name}" ALTER COLUMN "${column.name}" SET DEFAULT nextval('"${table.schema}"."${table.name}_${column.name}_seq"');\n`;
      sql += `    ALTER SEQUENCE "${table.schema}"."${table.name}_${column.name}_seq" OWNED BY "${table.schema}"."${table.name}"."${column.name}";\n`;
      sql += `  END IF;\n`;
      sql += `END $$;`;
    }

    return sql;
  }

  generateAlterTableSql(tableName: string, schemaName: string, missingColumns: Column[]): string {
    if (missingColumns.length === 0) return '';

    let sql = '';
    for (const column of missingColumns) {
      sql += `ALTER TABLE "${schemaName}"."${tableName}" ADD COLUMN IF NOT EXISTS ${this.generateColumnSql(column)};\n`;
      
      // Handle auto-increment for new columns
      if (column.isAutoIncrement) {
        sql += `DO $$\nBEGIN\n`;
        sql += `  IF NOT EXISTS (SELECT 1 FROM pg_sequences WHERE sequencename = '${tableName}_${column.name}_seq') THEN\n`;
        sql += `    CREATE SEQUENCE "${schemaName}"."${tableName}_${column.name}_seq";\n`;
        sql += `    ALTER TABLE "${schemaName}"."${tableName}" ALTER COLUMN "${column.name}" SET DEFAULT nextval('"${schemaName}"."${tableName}_${column.name}_seq"');\n`;
        sql += `    ALTER SEQUENCE "${schemaName}"."${tableName}_${column.name}_seq" OWNED BY "${schemaName}"."${tableName}"."${column.name}";\n`;
        sql += `  END IF;\n`;
        sql += `END $$;\n`;
      }
    }

    return sql.trim();
  }

  generateIndexSql(table: Table): string[] {
    const sqls: string[] = [];

    for (const index of table.indexes) {
      const columns = index.columns.map(col => `"${col}"`).join(', ');
      const uniqueClause = index.isUnique ? 'UNIQUE ' : '';
      
      sqls.push(
        `CREATE ${uniqueClause}INDEX IF NOT EXISTS "${index.name}" ON "${table.schema}"."${table.name}" (${columns});`
      );
    }

    return sqls;
  }

  generateUpsertSql(table: Table, data: Record<string, any>[]): string {
    if (data.length === 0) return '';

    const columns = table.columns.map(col => `"${col.name}"`);
    const primaryKeyColumns = table.columns
      .filter(col => col.isPrimaryKey)
      .map(col => `"${col.name}"`);

    if (primaryKeyColumns.length === 0) {
      // If no primary key, use simple INSERT
      return this.generateInsertSql(table, data);
    }

    const placeholders = data.map((_, index) => {
      const rowPlaceholders = columns.map((_, colIndex) => `$${index * columns.length + colIndex + 1}`);
      return `(${rowPlaceholders.join(', ')})`;
    }).join(', ');

    const updateColumns = columns
      .filter(col => !primaryKeyColumns.includes(col))
      .map(col => `${col} = EXCLUDED.${col}`)
      .join(', ');

    let sql = `INSERT INTO "${table.schema}"."${table.name}" (${columns.join(', ')}) VALUES ${placeholders}`;
    
    if (updateColumns) {
      sql += ` ON CONFLICT (${primaryKeyColumns.join(', ')}) DO UPDATE SET ${updateColumns}`;
    } else {
      sql += ` ON CONFLICT (${primaryKeyColumns.join(', ')}) DO NOTHING`;
    }

    return sql;
  }

  generateInsertSql(table: Table, data: Record<string, any>[]): string {
    if (data.length === 0) return '';

    const columns = table.columns.map(col => `"${col.name}"`);
    const placeholders = data.map((_, index) => {
      const rowPlaceholders = columns.map((_, colIndex) => `$${index * columns.length + colIndex + 1}`);
      return `(${rowPlaceholders.join(', ')})`;
    }).join(', ');

    return `INSERT INTO "${table.schema}"."${table.name}" (${columns.join(', ')}) VALUES ${placeholders}`;
  }

  generateSequenceResetSql(table: Table): string[] {
    const sqls: string[] = [];
    const autoIncrementColumns = table.columns.filter(col => col.isAutoIncrement);

    for (const column of autoIncrementColumns) {
      sqls.push(`
        DO $$
        DECLARE
          max_val INTEGER;
        BEGIN
          SELECT COALESCE(MAX("${column.name}"), 0) INTO max_val FROM "${table.schema}"."${table.name}";
          PERFORM setval(pg_get_serial_sequence('"${table.schema}"."${table.name}"', '${column.name}'), max_val + 1, false);
        END $$;
      `.trim());
    }

    return sqls;
  }

  private generateColumnSql(column: Column): string {
    let sql = `"${column.name}" ${this.getPostgresDataType(column.dataType)}`;

    if (!column.isNullable) {
      sql += ' NOT NULL';
    }

    if (column.defaultValue && !column.isAutoIncrement) {
      sql += ` DEFAULT ${this.translateDefaultValue(column.defaultValue)}`;
    }

    return sql;
  }

  private getPostgresDataType(dataType: string): string {
    const typeMap: Record<string, string> = {
      'text': 'TEXT',
      'varchar': 'VARCHAR',
      'char': 'CHAR',
      'integer': 'INTEGER',
      'int': 'INTEGER',
      'bigint': 'BIGINT',
      'smallint': 'SMALLINT',
      'boolean': 'BOOLEAN',
      'decimal': 'DECIMAL',
      'numeric': 'NUMERIC',
      'real': 'REAL',
      'money': 'MONEY',
      'timestamp': 'TIMESTAMP',
      'timestamptz': 'TIMESTAMPTZ',
      'date': 'DATE',
      'time': 'TIME',
      'uuid': 'UUID',
      'bytea': 'BYTEA',
    };

    return typeMap[dataType.toLowerCase()] || 'TEXT';
  }

  private translateDefaultValue(defaultValue: string): string {
    if (!defaultValue) return defaultValue;

    // Remove surrounding parentheses that MSSQL often adds to default values
    let cleanValue = defaultValue.trim();
    if (cleanValue.startsWith('(') && cleanValue.endsWith(')')) {
      cleanValue = cleanValue.slice(1, -1).trim();
    }

    // Convert MSSQL functions to PostgreSQL equivalents
    const translations: Record<string, string> = {
      'GETDATE()': 'NOW()',
      'getdate()': 'NOW()',
      'GETUTCDATE()': 'CURRENT_TIMESTAMP',
      'getutcdate()': 'CURRENT_TIMESTAMP',
      'SYSDATETIME()': 'NOW()',
      'sysdatetime()': 'NOW()',
      'SYSUTCDATETIME()': 'CURRENT_TIMESTAMP',
      'sysutcdatetime()': 'CURRENT_TIMESTAMP',
      'NEWID()': 'gen_random_uuid()',
      'newid()': 'gen_random_uuid()',
      'RAND()': 'RANDOM()',
      'rand()': 'RANDOM()',
      'USER_ID()': 'NULL', // No direct equivalent
      'user_id()': 'NULL',
      'USER_NAME()': 'USER',
      'user_name()': 'USER',
    };

    // Check for exact matches first
    if (translations[cleanValue]) {
      return translations[cleanValue];
    }

    // Handle parameterized functions and more complex cases
    let translatedValue = cleanValue;

    // Replace MSSQL date functions with PostgreSQL equivalents (case-insensitive)
    translatedValue = translatedValue.replace(/\bGETDATE\(\s*\)/gi, 'NOW()');
    translatedValue = translatedValue.replace(/\bGETUTCDATE\(\s*\)/gi, 'CURRENT_TIMESTAMP');
    translatedValue = translatedValue.replace(/\bSYSDATETIME\(\s*\)/gi, 'NOW()');
    translatedValue = translatedValue.replace(/\bSYSUTCDATETIME\(\s*\)/gi, 'CURRENT_TIMESTAMP');
    translatedValue = translatedValue.replace(/\bNEWID\(\s*\)/gi, 'gen_random_uuid()');
    translatedValue = translatedValue.replace(/\bRAND\(\s*\)/gi, 'RANDOM()');

    // Handle DATEPART, DATENAME, DATEADD, DATEDIFF functions
    translatedValue = translatedValue.replace(/\bDATEPART\s*\(\s*([^,]+),\s*([^)]+)\)/gi, 'EXTRACT($1 FROM $2)');
    translatedValue = translatedValue.replace(/\bYEAR\s*\(\s*([^)]+)\s*\)/gi, 'EXTRACT(YEAR FROM $1)');
    translatedValue = translatedValue.replace(/\bMONTH\s*\(\s*([^)]+)\s*\)/gi, 'EXTRACT(MONTH FROM $1)');
    translatedValue = translatedValue.replace(/\bDAY\s*\(\s*([^)]+)\s*\)/gi, 'EXTRACT(DAY FROM $1)');

    // Handle string functions
    translatedValue = translatedValue.replace(/\bLEN\s*\(\s*([^)]+)\s*\)/gi, 'LENGTH($1)');
    translatedValue = translatedValue.replace(/\bLTRIM\s*\(\s*([^)]+)\s*\)/gi, 'LTRIM($1)');
    translatedValue = translatedValue.replace(/\bRTRIM\s*\(\s*([^)]+)\s*\)/gi, 'RTRIM($1)');
    translatedValue = translatedValue.replace(/\bISNULL\s*\(\s*([^,]+),\s*([^)]+)\s*\)/gi, 'COALESCE($1, $2)');

    // Handle quoted strings - make sure they use single quotes for PostgreSQL
    if (translatedValue.startsWith("'") && translatedValue.endsWith("'")) {
      return translatedValue; // Already properly quoted
    }

    // If it looks like a string literal with double quotes, convert to single quotes
    if (translatedValue.match(/^["'].+["']$/)) {
      return `'${translatedValue.slice(1, -1).replace(/'/g, "''")}'`;
    }

    return translatedValue;
  }

  generateMigrationScript(comparison: SchemaComparison): string {
    let script = '-- Database Migration Script\n';
    script += `-- Generated on ${new Date().toISOString()}\n\n`;

    script += '-- Begin transaction\nBEGIN;\n\n';

    // Create missing tables
    for (const table of comparison.missingTables) {
      script += `-- Create table ${table.name}\n`;
      script += this.generateCreateTableSql(table) + '\n\n';

      // Create indexes
      const indexSqls = this.generateIndexSql(table);
      for (const indexSql of indexSqls) {
        script += indexSql + '\n';
      }
      if (indexSqls.length > 0) script += '\n';
    }

    // Alter existing tables
    for (const tableInfo of comparison.existingTables) {
      if (tableInfo.missingColumns.length > 0) {
        script += `-- Add missing columns to ${tableInfo.table.name}\n`;
        script += this.generateAlterTableSql(
          tableInfo.table.name, 
          tableInfo.table.schema, 
          tableInfo.missingColumns
        ) + '\n\n';
      }
    }

    script += '-- Commit transaction\nCOMMIT;\n';

    return script;
  }
}