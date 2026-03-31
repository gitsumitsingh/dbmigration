import { Worker } from 'bullmq';
import { redis } from '../lib/queue';
import { DatabaseConnectionManager } from '../lib/db/connections';
import { PostgresConnector } from '../lib/connectors/postgres';
import { MssqlConnector } from '../lib/connectors/mssql';
import { SchemaFetcher } from '../lib/schema/fetchSchema';
import { SchemaComparer } from '../lib/schema/compareSchema';
import { SqlGenerator } from '../lib/migration/generateSQL';
import { DataMigrator } from '../lib/migration/migrateData';
import { DatabaseConnection, Table } from '../lib/types';

interface MigrationJobData {
  jobId: string;
  sourceConnection: DatabaseConnection;
  targetConnection: DatabaseConnection;
  sourceType: 'postgres' | 'mssql';
  selectedTables: string[];
}

// Only create worker when not in build mode
let migrationWorker: Worker | null = null;

function createMigrationWorker() {
  if (migrationWorker) return migrationWorker;
  
  // Don't start worker during build or if Redis is not available
  if (process.env.NODE_ENV !== 'production' && process.env.NEXT_PHASE === 'phase-production-build') {
    console.log('Skipping worker creation during build phase');
    return null;
  }

  migrationWorker = new Worker(
    'migration',
    async (job) => {
      const data: MigrationJobData = job.data;
      const { jobId, sourceConnection, targetConnection, sourceType, selectedTables } = data;

    try {
    console.log(`Processing migration job ${jobId} with ${selectedTables.length} tables`);

      await job.updateProgress({ 
        status: 'running', 
        step: 'connecting',
        progress: {
          currentTable: undefined,
          tablesCompleted: 0,
          totalTables: selectedTables.length,
          rowsProcessed: 0,
          errors: [],
        }
      });

      // Establish database connections
      const connectionManager = new DatabaseConnectionManager();
      const targetPool = await connectionManager.connectPostgres(targetConnection);
      const targetConnector = new PostgresConnector(targetPool);

      let sourceConnector: PostgresConnector | MssqlConnector;
      if (sourceType === 'postgres') {
        const sourcePool = await connectionManager.connectPostgres(sourceConnection);
        sourceConnector = new PostgresConnector(sourcePool);
      } else {
        const sourcePool = await connectionManager.connectMssql(sourceConnection);
        sourceConnector = new MssqlConnector(sourcePool);
      }

      await job.updateProgress({ status: 'running', step: 'fetching_schema' });

      // Fetch schemas
      const schemaFetcher = new SchemaFetcher();
      const sourceSchema = await schemaFetcher.fetchSchema(sourceConnector);
      const targetSchema = await schemaFetcher.fetchSchema(targetConnector);

      // Filter selected tables and ensure schema exists in target
      const tablesToMigrate = sourceSchema.tables.filter(table => 
        selectedTables.includes(table.name)
      );

      // Create target schemas if they don't exist
      const schemasToCreate = new Set(tablesToMigrate.map(table => table.schema));
      for (const schemaName of Array.from(schemasToCreate)) {
        if (schemaName && schemaName !== 'public') {
          try {
            console.log(`Creating schema: ${schemaName}`);
            await targetConnector.executeQuery(`CREATE SCHEMA IF NOT EXISTS \"${schemaName}\";`);
            console.log(`Successfully created/verified schema: ${schemaName}`);
          } catch (err) {
            console.warn(`Could not create schema ${schemaName}:`, err);
            // Map common MSSQL schemas to PostgreSQL public schema
            if (schemaName === 'dbo' || schemaName === 'guest' || schemaName === 'INFORMATION_SCHEMA') {
              console.log(`Mapping ${schemaName} schema to public schema`);
              tablesToMigrate.forEach(table => {
                if (table.schema === schemaName) {
                  console.log(`  Remapping table ${table.name} from ${schemaName} to public`);
                  table.schema = 'public';
                }
              });
            } else {
              // For custom schemas we couldn't create, this might be a real error
              throw new Error(`Failed to create required schema: ${schemaName}`);
            }
          }
        }
      }

      // Compare schemas and generate migration SQL
      const comparer = new SchemaComparer();
      const comparison = comparer.compare(
        { ...sourceSchema, tables: tablesToMigrate },
        targetSchema
      );

      await job.updateProgress({ status: 'running', step: 'creating_schema' });

      // Execute schema migration with parallel index creation
      const sqlGenerator = new SqlGenerator();
      
      // Create missing tables first
      const tableCreationPromises = comparison.missingTables.map(async (table) => {
        await job.updateProgress({
          status: 'running',
          step: 'creating_tables',
          progress: {
            currentTable: `Creating ${table.name}`,
            tablesCompleted: 0,
            totalTables: selectedTables.length,
            rowsProcessed: 0,
            errors: [],
          },
        });

        const createTableSql = sqlGenerator.generateCreateTableSql(table);
        await targetConnector.executeQuery(createTableSql);
        return table;
      });
      
      const createdTables = await Promise.all(tableCreationPromises);
      
      // Create indexes in parallel for better performance
      const indexCreationPromises = createdTables.flatMap(table => {
        const indexSqls = sqlGenerator.generateIndexSql(table);
        return indexSqls.map(indexSql => 
          targetConnector.executeQuery(indexSql).catch(err => 
            console.warn(`Failed to create index for ${table.name}:`, err)
          )
        );
      });
      
      if (indexCreationPromises.length > 0) {
        await Promise.all(indexCreationPromises);
      }

      // Alter existing tables (add missing columns)
      for (const tableInfo of comparison.existingTables) {
        if (tableInfo.missingColumns.length > 0) {
          const alterSql = sqlGenerator.generateAlterTableSql(
            tableInfo.table.name,
            tableInfo.table.schema,
            tableInfo.missingColumns
          );
          if (alterSql) {
            await targetConnector.executeQuery(alterSql);
          }
        }
      }

      await job.updateProgress({ status: 'running', step: 'migrating_data' });

      // Migrate data with optimized batch processing
      const dataMigrator = new DataMigrator(sourceConnector, targetConnector, targetPool);
      
      // Set larger batch size for better performance
      dataMigrator.setBatchSize(10000);
      
      // Note: Foreign key constraints remain active during migration to ensure data integrity
      // UPSERT operations will handle constraint conflicts gracefully
      console.log('Starting data migration with foreign key constraints active...');
      console.log('Using UPSERT strategy to handle any constraint conflicts gracefully');

      // Sort tables to minimize foreign key constraint violations
      // Tables with fewer foreign keys are migrated first
      const sortedTables = [...tablesToMigrate].sort((a, b) => {
        const aFkCount = a.columns.filter(col => col.name.toLowerCase().includes('_id') || 
                                                  col.name.toLowerCase().endsWith('id')).length;
        const bFkCount = b.columns.filter(col => col.name.toLowerCase().includes('_id') || 
                                                  col.name.toLowerCase().endsWith('id')).length;
        return aFkCount - bFkCount;
      });
      
      console.log(`Migration order: ${sortedTables.map(t => t.name).join(' → ')}`);

      let tablesCompleted = 0;
      let totalRowsProcessed = 0;

      for (const table of sortedTables) {
        await job.updateProgress({
          status: 'running',
          step: 'migrating_data',
          progress: {
            currentTable: table.name,
            tablesCompleted,
            totalTables: selectedTables.length,
            rowsProcessed: totalRowsProcessed,
            errors: [],
          },
        });

        try {
          await dataMigrator.migrateTable(table, async (progress) => {
            totalRowsProcessed += progress.rowsProcessed - totalRowsProcessed;
            await job.updateProgress({
              status: 'running',
              step: 'migrating_data', 
              progress: {
                currentTable: table.name,
                tablesCompleted,
                totalTables: selectedTables.length,
                rowsProcessed: totalRowsProcessed,
                errors: progress.errors,
              },
            });
          });

          tablesCompleted++;
          
          await job.updateProgress({
            status: 'running',
            step: 'migrating_data',
            progress: {
              currentTable: undefined,
              tablesCompleted,
              totalTables: selectedTables.length,
              rowsProcessed: totalRowsProcessed,
              errors: [],
            },
          });

        } catch (error) {
          const errorMsg = `Failed to migrate table ${table.name}: ${error}`;
          console.error(errorMsg);
          
          // Update error list but continue with other tables
          await job.updateProgress({
            status: 'running',
            step: 'migrating_data',
            error: errorMsg,
            progress: {
              currentTable: table.name,
              tablesCompleted,
              totalTables: selectedTables.length,
              rowsProcessed: totalRowsProcessed,
              errors: [errorMsg],
            },
          });
        }
      }

      // Close connections
      await connectionManager.closeConnections();

      await job.updateProgress({ status: 'completed' });

      return { success: true, tablesProcessed: tablesCompleted, rowsProcessed: totalRowsProcessed };

    } catch (error) {
      console.error('Migration job failed:', error);
      
      const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
      
      await job.updateProgress({ status: 'failed', error: errorMessage });
      throw error;
    }
    },
    {
      connection: redis,
      concurrency: 1, // Process one migration at a time
    }
  );

  migrationWorker.on('completed', (job) => {
    console.log(`Migration job ${job.id} completed successfully`);
  });

  migrationWorker.on('failed', (job, err) => {
    console.error(`Migration job ${job?.id} failed:`, err);
  });

  console.log('Migration worker started');
  
  return migrationWorker;
}

// Export function to get or create worker
export function getMigrationWorker() {
  return createMigrationWorker();
}

// Auto-start worker only in production or when explicitly needed
if (typeof window === 'undefined' && process.env.NODE_ENV === 'production') {
  createMigrationWorker();
}

export default createMigrationWorker;