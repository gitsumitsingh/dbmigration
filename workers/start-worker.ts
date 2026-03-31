// Worker starter for production and development
// This file explicitly starts the migration worker
import { getMigrationWorker } from './migrationWorker';

console.log('Starting migration worker...');

try {
  const worker = getMigrationWorker();
  if (worker) {
    console.log('Migration worker started successfully');
    
    // Keep the process alive
    process.on('SIGINT', async () => {
      console.log('Shutting down worker...');
      await worker.close();
      process.exit(0);
    });

    process.on('SIGTERM', async () => {
      console.log('Shutting down worker...');
      await worker.close();
      process.exit(0);
    });
  } else {
    console.log('Worker not started (build mode or other condition)');
  }
} catch (error) {
  console.error('Failed to start migration worker:', error);
  process.exit(1);
}