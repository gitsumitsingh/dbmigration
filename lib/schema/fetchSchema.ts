import { PostgresConnector } from '../connectors/postgres';
import { MssqlConnector } from '../connectors/mssql';
import { Schema, Table } from '../types';

export class SchemaFetcher {
  async fetchSchema(
    connector: PostgresConnector | MssqlConnector, 
    schemaName?: string
  ): Promise<Schema> {
    const schemas = await connector.getSchemas();
    const targetSchema = schemaName || (schemas.includes('public') ? 'public' : schemas[0]);
    
    if (!schemas.includes(targetSchema)) {
      throw new Error(`Schema '${targetSchema}' not found`);
    }

    const tables = await connector.getTables(targetSchema);

    return {
      name: targetSchema,
      tables,
    };
  }

  async fetchAllSchemas(connector: PostgresConnector | MssqlConnector): Promise<Schema[]> {
    const schemaNames = await connector.getSchemas();
    const schemas: Schema[] = [];

    for (const schemaName of schemaNames) {
      const schema = await this.fetchSchema(connector, schemaName);
      schemas.push(schema);
    }

    return schemas;
  }

  async getTableNames(
    connector: PostgresConnector | MssqlConnector, 
    schemaName?: string
  ): Promise<string[]> {
    const schema = await this.fetchSchema(connector, schemaName);
    return schema.tables.map(table => table.name);
  }

  async getTableDetails(
    connector: PostgresConnector | MssqlConnector,
    tableName: string,
    schemaName?: string
  ): Promise<Table | null> {
    const schema = await this.fetchSchema(connector, schemaName);
    return schema.tables.find(table => table.name === tableName) || null;
  }
}