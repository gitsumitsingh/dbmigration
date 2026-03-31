import { Worker } from 'bullmq';
import { redis } from '../lib/queue';
import { DatabaseConnectionManager } from '../lib/db/connections';
import { PostgresConnector } from '../lib/connectors/postgres';
import { MssqlConnector } from '../lib/connectors/mssql';
import { SchemaFetcher } from '../lib/schema/fetchSchema';
import { SchemaComparer } from '../lib/schema/compareSchema';
import { SqlGenerator } from '../lib/migration/generateSQL';
import { DataMigrator } from '../lib/migration/migrateData';
import { DatabaseConnection, Table, MigrationJob } from '../lib/types';

interface MigrationJobData {
  jobId: string;
  sourceConnection: DatabaseConnection;
  targetConnection: DatabaseConnection;
  sourceType: 'postgres' | 'mssql';
  selectedTables: string[];
}

class MigrationJobMemoryStore {
  private static jobs = new Map<string, MigrationJob>();

  static setJob(jobId: string, job: MigrationJob) {
    this.jobs.set(jobId, job);
  }

  static getJob(jobId: string): MigrationJob | undefined {
    return this.jobs.get(jobId);
  }

  static updateJob(jobId: string, updates: Partial<MigrationJob>) {
    const job = this.jobs.get(jobId);
    if (job) {
      Object.assign(job, updates);
      this.jobs.set(jobId, job);
    }
  }

  static deleteJob(jobId: string) {
    this.jobs.delete(jobId);
  }
}

export { MigrationJobMemoryStore };

export const migrationWorker = new Worker(
  'migration',
  async (job) => {
    const data: MigrationJobData = job.data;
    const { jobId, sourceConnection, targetConnection, sourceType, selectedTables } = data;

    try {
      // Update job status to running
      MigrationJobMemoryStore.updateJob(jobId, {
        status: 'running',
        progress: {
          currentTable: undefined,
          tablesCompleted: 0,
          totalTables: selectedTables.length,
          rowsProcessed: 0,
          errors: [],
        },
      });

      await job.updateProgress({ status: 'running', step: 'connecting' });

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

      // Filter selected tables
      const tablesToMigrate = sourceSchema.tables.filter(table => 
        selectedTables.includes(table.name)
      );

      // Compare schemas and generate migration SQL
      const comparer = new SchemaComparer();
      const comparison = comparer.compare(
        { ...sourceSchema, tables: tablesToMigrate },
        targetSchema
      );

      await job.updateProgress({ status: 'running', step: 'creating_schema' });

      // Execute schema migration
      const sqlGenerator = new SqlGenerator();
      
      // Create missing tables
      for (const table of comparison.missingTables) {
        MigrationJobMemoryStore.updateJob(jobId, {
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

        // Create indexes
        const indexSqls = sqlGenerator.generateIndexSql(table);
        for (const indexSql of indexSqls) {
          await targetConnector.executeQuery(indexSql);
        }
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

      // Migrate data
      const dataMigrator = new DataMigrator(sourceConnector, targetConnector, targetPool);

      let tablesCompleted = 0;
      let totalRowsProcessed = 0;

      for (const table of tablesToMigrate) {
        MigrationJobMemoryStore.updateJob(jobId, {
          progress: {
            currentTable: table.name,
            tablesCompleted,
            totalTables: selectedTables.length,
            rowsProcessed: totalRowsProcessed,
            errors: [],
          },
        });

        try {
          await dataMigrator.migrateTable(table, (progress) => {
            totalRowsProcessed += progress.rowsProcessed - totalRowsProcessed;
            MigrationJobMemoryStore.updateJob(jobId, {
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
          
          MigrationJobMemoryStore.updateJob(jobId, {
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
          const currentJob = MigrationJobMemoryStore.getJob(jobId);
          if (currentJob?.progress) {
            currentJob.progress.errors.push(errorMsg);
            MigrationJobMemoryStore.updateJob(jobId, currentJob);
          }
        }
      }

      // Close connections
      await connectionManager.closeConnections();

      // Mark as completed
      MigrationJobMemoryStore.updateJob(jobId, {
        status: 'completed',
        completedAt: new Date(),
      });

      await job.updateProgress({ status: 'completed' });

      return { success: true, tablesProcessed: tablesCompleted, rowsProcessed: totalRowsProcessed };

    } catch (error) {
      console.error('Migration job failed:', error);
      
      const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
      
      MigrationJobMemoryStore.updateJob(jobId, {
        status: 'failed',
        completedAt: new Date(),
      });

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

export default migrationWorker;