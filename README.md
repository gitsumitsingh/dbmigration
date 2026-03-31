# Database Migration Tool

A production-ready web application for migrating databases from PostgreSQL or SQL Server to PostgreSQL with Next.js, featuring schema comparison, data migration with UPSERT operations, and background job processing.

## Features

- **Database Support**: Migrate from PostgreSQL or SQL Server to PostgreSQL
- **Schema Migration**: Automatically creates tables and alters existing ones
- **Data Migration**: Uses UPSERT operations to handle conflicts gracefully
- **Background Processing**: Non-blocking migrations using BullMQ and Redis
- **Real-time Progress**: Track migration progress and view errors in real-time
- **Type Safety**: Full TypeScript implementation
- **Production Ready**: Optimized for large datasets with batching and streaming

## Tech Stack

- **Frontend**: Next.js 15 with App Router, React, TypeScript, Tailwind CSS
- **Backend**: Node.js API routes and server actions
- **Databases**: PostgreSQL (target), supports PostgreSQL and SQL Server as source
- **Queue System**: BullMQ with Redis for background job processing
- **Database Connectors**: `pg` for PostgreSQL, `mssql` for SQL Server

## Prerequisites

- Node.js 18+ 
- PostgreSQL database (target)
- **Redis server 6.2.0+ (recommended)** - for background jobs
- Source database (PostgreSQL or SQL Server)

## Installation

1. **Clone the repository**:
   ```bash
   git clone <repository-url>
   cd database-migration-tool
   ```

2. **Install dependencies**:
   ```bash
   npm install
   ```

3. **Set up environment variables** (create `.env.local`):
   ```env
   # Redis Configuration (optional - defaults to localhost)
   REDIS_HOST=localhost
   REDIS_PORT=6379
   REDIS_PASSWORD=
   ```

4. **Start Redis server** (if running locally):
   ```bash
   redis-server
   ```

## Usage

1. **Start the development server**:
   ```bash
   npm run dev
   ```

2. **Open your browser**: Navigate to `http://localhost:3000`

3. **Follow the migration wizard**:
   - Enter source and target database connections
   - Test connections to ensure connectivity
   - Select tables to migrate
   - Monitor progress in real-time

## Project Structure

```
├── app/                      # Next.js app directory
│   ├── api/                  # API routes
│   │   ├── test-connection/  # Database connection testing
│   │   ├── fetch-schema/     # Schema fetching
│   │   ├── compare-schema/   # Schema comparison
│   │   ├── start-migration/  # Migration job creation
│   │   └── migration-status/ # Job status polling
│   ├── migration/            # Migration UI pages and components
│   └── globals.css           # Global styles
├── lib/                      # Core business logic
│   ├── connectors/           # Database connectors
│   │   ├── postgres.ts       # PostgreSQL connector
│   │   └── mssql.ts          # SQL Server connector
│   ├── db/                   # Connection management
│   ├── schema/               # Schema operations
│   │   ├── fetchSchema.ts    # Schema fetching logic
│   │   └── compareSchema.ts  # Schema comparison engine
│   ├── migration/            # Migration logic
│   │   ├── generateSQL.ts    # SQL generation
│   │   └── migrateData.ts    # Data migration engine
│   ├── types.ts              # TypeScript types
│   └── queue.ts              # BullMQ queue configuration
└── workers/                  # Background job processors
    └── migrationWorker.ts    # Migration worker
```

## Database Migration Process

### 1. Schema Migration
- **Detection**: Compares source and target schemas
- **Analysis**: Identifies missing tables and columns
- **Creation**: Generates and executes CREATE TABLE statements
- **Modification**: Adds missing columns with ALTER TABLE statements
- **Indexes**: Recreates indexes and constraints

### 2. Data Migration
- **Batching**: Processes data in configurable batches (default: 1000 rows)
- **UPSERT**: Uses `INSERT ... ON CONFLICT DO UPDATE` for conflict resolution
- **Primary Keys**: Automatically detects and uses primary keys for conflict resolution
- **Type Mapping**: Converts SQL Server data types to PostgreSQL equivalents
- **Sequences**: Resets auto-increment sequences after migration

### 3. Data Type Mapping

| SQL Server | PostgreSQL |
|------------|------------|
| nvarchar   | text       |
| varchar    | varchar    |
| int        | integer    |
| bigint     | bigint     |
| bit        | boolean    |
| datetime   | timestamp  |
| uniqueidentifier | uuid |
| varbinary  | bytea      |

## Background Jobs

The application uses BullMQ with Redis for processing migrations in the background:

- **Non-blocking**: API responds immediately with job ID
- **Progress Tracking**: Real-time updates via polling
- **Error Handling**: Continues processing other tables if one fails
- **Concurrency**: Configurable worker concurrency (default: 1)

## Configuration

### Batch Size
Modify batch size in the DataMigrator class:
```typescript
dataMigrator.setBatchSize(500); // Default: 1000
```

### Redis Connection
Configure Redis in `lib/queue.ts`:
```typescript
const redis = new Redis({
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379'),
  password: process.env.REDIS_PASSWORD,
});
```

## Production Deployment

### 1. Database Persistence
Replace the in-memory job store with a persistent database:
```typescript
// In workers/migrationWorker.ts
// Replace MigrationJobMemoryStore with database operations
```

### 2. Environment Variables
Set production environment variables:
```env
REDIS_HOST=your-redis-host
REDIS_PORT=6379
REDIS_PASSWORD=your-redis-password
DATABASE_URL=your-postgres-connection-string
```

### 3. Worker Process
Run the migration worker as a separate process:
```bash
node workers/migrationWorker.js
```

### 4. Error Monitoring
Implement proper error monitoring and logging:
```typescript
migrationWorker.on('failed', (job, err) => {
  // Send to error tracking service
  console.error(`Job ${job?.id} failed:`, err);
});
```

## API Endpoints

### `POST /api/test-connection`
Test database connection
```json
{
  "connection": { "host": "...", "port": 5432, ... },
  "type": "postgres" | "mssql"
}
```

### `POST /api/fetch-schema`
Fetch database schema
```json
{
  "connection": {...},
  "type": "postgres" | "mssql"
}
```

### `POST /api/compare-schema`
Compare two schemas
```json
{
  "sourceSchema": {...},
  "targetSchema": {...}
}
```

### `POST /api/start-migration`
Start migration job
```json
{
  "sourceConnection": {...},
  "targetConnection": {...},
  "sourceType": "postgres" | "mssql",
  "selectedTables": ["table1", "table2"]
}
```

### `GET /api/migration-status/[jobId]`
Get migration job status

## Development

### Start Worker (Development)
```bash
npm run dev
# In another terminal:
npx tsx workers/migrationWorker.ts
```

### Type Checking
```bash
npm run type-check
```

### Linting
```bash
npm run lint
```

### Build
```bash
npm run build
```

## Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/amazing-feature`
3. Commit changes: `git commit -m 'Add amazing feature'`
4. Push to branch: `git push origin feature/amazing-feature`
5. Open a Pull Request

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## Troubleshooting

### Common Issues

1. **Connection Timeout**: Increase connection timeout in database configurations
2. **Memory Issues**: Reduce batch size for large tables
3. **Redis Connection**: Ensure Redis server is running and accessible
4. **Type Errors**: Check data type mappings for unsupported types
5. **Redis Version Warning**: Update Redis to 6.2.0+ for optimal BullMQ compatibility
   ```bash
   # For Windows (using Chocolatey)
   choco install redis-64 --version=6.2.0
   
   # For macOS (using Homebrew)  
   brew install redis
   
   # For Linux (Ubuntu/Debian)
   sudo apt update && sudo apt install redis-server
   ```

### Performance Tips

1. **Indexes**: Disable indexes during migration, recreate after
2. **Batch Size**: Optimize batch size based on available memory
3. **Parallel Processing**: Consider table-level parallelization for large migrations
4. **Network**: Ensure good network connectivity between databases