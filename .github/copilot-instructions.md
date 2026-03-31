# Copilot Instructions for Database Migration Tool

This is a production-ready database migration web application built with Next.js App Router.

## Project Overview
- **Purpose**: Migrate databases from PostgreSQL/MSSQL to PostgreSQL
- **Tech Stack**: Next.js (App Router), TypeScript, Node.js, PostgreSQL, Redis, BullMQ
- **Features**: Schema comparison, data migration with UPSERT, background jobs, progress tracking

## Development Guidelines
- Use TypeScript for all code
- Follow Next.js App Router patterns
- Implement proper error handling
- Use async/await patterns
- Keep functions small and reusable
- Handle large datasets with batching/streaming

## Code Structure
- `/app` - Next.js UI components and pages
- `/lib/db` - Database connection logic
- `/lib/connectors` - Database-specific connectors (postgres.ts, mssql.ts)
- `/lib/schema` - Schema fetching and comparison logic
- `/lib/migration` - SQL generation and data migration
- `/workers` - Background job processing

## Database Migration Features
1. Connection validation for source and target databases
2. Schema fetching and comparison
3. Automated schema migration (CREATE TABLE, ALTER TABLE)
4. Data migration with UPSERT operations
5. Primary key and sequence handling
6. Background job processing with progress tracking