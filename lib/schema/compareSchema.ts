import { Schema, Table, Column } from '../types';

export interface SchemaComparison {
  missingTables: Table[];
  existingTables: {
    table: Table;
    missingColumns: Column[];
    differentColumns: {
      source: Column;
      target: Column;
      differences: string[];
    }[];
  }[];
}

export class SchemaComparer {
  compare(sourceSchema: Schema, targetSchema: Schema): SchemaComparison {
    const missingTables: Table[] = [];
    const existingTables: SchemaComparison['existingTables'] = [];

    for (const sourceTable of sourceSchema.tables) {
      const targetTable = targetSchema.tables.find(
        table => table.name === sourceTable.name
      );

      if (!targetTable) {
        missingTables.push(sourceTable);
      } else {
        const tableComparison = this.compareTables(sourceTable, targetTable);
        if (tableComparison.missingColumns.length > 0 || tableComparison.differentColumns.length > 0) {
          existingTables.push(tableComparison);
        }
      }
    }

    return {
      missingTables,
      existingTables,
    };
  }

  private compareTables(sourceTable: Table, targetTable: Table): {
    table: Table;
    missingColumns: Column[];
    differentColumns: {
      source: Column;
      target: Column;
      differences: string[];
    }[];
  } {
    const missingColumns: Column[] = [];
    const differentColumns: {
      source: Column;
      target: Column;
      differences: string[];
    }[] = [];

    for (const sourceColumn of sourceTable.columns) {
      const targetColumn = targetTable.columns.find(
        col => col.name === sourceColumn.name
      );

      if (!targetColumn) {
        missingColumns.push(sourceColumn);
      } else {
        const differences = this.compareColumns(sourceColumn, targetColumn);
        if (differences.length > 0) {
          differentColumns.push({
            source: sourceColumn,
            target: targetColumn,
            differences,
          });
        }
      }
    }

    return {
      table: sourceTable,
      missingColumns,
      differentColumns,
    };
  }

  private compareColumns(sourceColumn: Column, targetColumn: Column): string[] {
    const differences: string[] = [];

    if (sourceColumn.dataType !== targetColumn.dataType) {
      differences.push(`Data type: ${sourceColumn.dataType} vs ${targetColumn.dataType}`);
    }

    if (sourceColumn.isNullable !== targetColumn.isNullable) {
      differences.push(`Nullable: ${sourceColumn.isNullable} vs ${targetColumn.isNullable}`);
    }

    if (sourceColumn.isPrimaryKey !== targetColumn.isPrimaryKey) {
      differences.push(`Primary key: ${sourceColumn.isPrimaryKey} vs ${targetColumn.isPrimaryKey}`);
    }

    if (sourceColumn.isAutoIncrement !== targetColumn.isAutoIncrement) {
      differences.push(`Auto increment: ${sourceColumn.isAutoIncrement} vs ${targetColumn.isAutoIncrement}`);
    }

    return differences;
  }

  hasChanges(comparison: SchemaComparison): boolean {
    return comparison.missingTables.length > 0 || comparison.existingTables.length > 0;
  }

  getSummary(comparison: SchemaComparison): string {
    const parts: string[] = [];

    if (comparison.missingTables.length > 0) {
      parts.push(`${comparison.missingTables.length} missing table(s)`);
    }

    if (comparison.existingTables.length > 0) {
      const missingColumns = comparison.existingTables.reduce(
        (total, table) => total + table.missingColumns.length,
        0
      );
      const differentColumns = comparison.existingTables.reduce(
        (total, table) => total + table.differentColumns.length,
        0
      );

      if (missingColumns > 0) {
        parts.push(`${missingColumns} missing column(s)`);
      }
      if (differentColumns > 0) {
        parts.push(`${differentColumns} different column(s)`);
      }
    }

    return parts.length > 0 ? parts.join(', ') : 'No differences found';
  }
}