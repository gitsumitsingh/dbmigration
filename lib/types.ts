export interface DatabaseConnection {
  host: string;
  port: number;
  username: string;
  password: string;
  database: string;
}

export interface Column {
  name: string;
  dataType: string;
  isNullable: boolean;
  defaultValue?: string;
  isPrimaryKey: boolean;
  isAutoIncrement: boolean;
}

export interface Table {
  name: string;
  schema: string;
  columns: Column[];
  primaryKeys: string[];
  indexes: Index[];
}

export interface Index {
  name: string;
  columns: string[];
  isUnique: boolean;
}

export interface Schema {
  name: string;
  tables: Table[];
}

export interface MigrationJob {
  id: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  sourceConnection: DatabaseConnection;
  targetConnection: DatabaseConnection;
  selectedTables: string[];
  progress: {
    currentTable?: string;
    tablesCompleted: number;
    totalTables: number;
    rowsProcessed: number;
    errors: string[];
  };
  createdAt: Date;
  completedAt?: Date;
}