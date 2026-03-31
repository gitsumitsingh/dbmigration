'use client';

import { useState, useEffect, useRef } from 'react';
import { DatabaseConnection, Table, MigrationJob } from '@/lib/types';

interface TableVerification {
  tableName: string;
  exists: boolean;
  rowCount: number | null;
  error?: string;
}

interface VerificationResult {
  success: boolean;
  totalTables: number;
  existingTables: number;
  totalRows: number;
  tables: TableVerification[];
  error?: string;
}

interface MigrationProgressProps {
  sourceConnection: DatabaseConnection;
  targetConnection: DatabaseConnection;
  sourceType: 'postgres' | 'mssql';
  selectedTables: Table[];
  onMigrationStart: (jobId: string) => void;
  onComplete: () => void;
  onBack: () => void;
}

export function MigrationProgress({
  sourceConnection,
  targetConnection,
  sourceType,
  selectedTables,
  onMigrationStart,
  onComplete,
  onBack,
}: MigrationProgressProps) {
  const [migrationJob, setMigrationJob] = useState<MigrationJob | null>(null);
  const [isStarted, setIsStarted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verificationResult, setVerificationResult] = useState<VerificationResult | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [verificationError, setVerificationError] = useState<string | null>(null);
  const [showSchema, setShowSchema] = useState(false);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);

  const startMigration = async () => {
    try {
      setError(null);
      console.log('Starting migration with:', {
        sourceType,
        selectedTables: selectedTables.map(table => table.name),
        sourceHost: sourceConnection.host,
        targetHost: targetConnection.host,
      });
      
      const response = await fetch('/api/start-migration', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sourceConnection,
          targetConnection,
          sourceType,
          selectedTables: selectedTables.map(table => table.name),
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        let errorMessage = 'Failed to start migration';
        
        try {
          const errorData = JSON.parse(errorText);
          errorMessage = errorData.error || errorMessage;
        } catch {
          errorMessage = errorText || `HTTP ${response.status}: ${response.statusText}`;
        }
        
        console.error('Failed to start migration:', errorMessage);
        throw new Error(errorMessage);
      }

      const { jobId } = await response.json();
      console.log('Migration started with job ID:', jobId);
      
      onMigrationStart(jobId);
      setIsStarted(true);

      // Start polling for updates
      intervalRef.current = setInterval(() => {
        pollMigrationStatus(jobId);
      }, 2000);

      // Initial status check
      pollMigrationStatus(jobId);
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to start migration';
      console.error('Start migration error:', errorMessage);
      setError(errorMessage);
    }
  };

  const pollMigrationStatus = async (jobId: string) => {
    try {
      const response = await fetch(`/api/migration-status/${jobId}`);
      
      if (!response.ok) {
        const errorText = await response.text();
        let errorMessage = 'Failed to get migration status';
        
        try {
          const errorData = JSON.parse(errorText);
          errorMessage = errorData.error || errorMessage;
        } catch {
          // If not JSON, use the raw text or status
          errorMessage = errorText || `HTTP ${response.status}: ${response.statusText}`;
        }

        // Handle specific error cases
        if (response.status === 404) {
          console.warn(`Job ${jobId} not found - it may have been cleaned up`);
          setError('Migration job not found. It may have completed or expired.');
          if (intervalRef.current) {
            clearInterval(intervalRef.current);
            intervalRef.current = null;
          }
          return;
        } else if (response.status >= 500) {
          console.error(`Server error polling migration status for job ${jobId}:`, errorMessage);
          // Don't stop polling for server errors, just log them
          return;
        } else {
          console.error(`Error polling migration status for job ${jobId}:`, errorMessage);
          throw new Error(errorMessage);
        }
      }

      const job = await response.json();
      console.log(`Job ${jobId} status:`, job.status, job.progress);
      setMigrationJob(job);

      if (job.status === 'completed' || job.status === 'failed') {
        if (intervalRef.current) {
          clearInterval(intervalRef.current);
          intervalRef.current = null;
        }

        if (job.status === 'completed') {
          setTimeout(() => {
            onComplete();
          }, 2000);
        } else if (job.status === 'failed') {
          setError('Migration failed. Check the error details above.');
        }
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Unknown error';
      console.error(`Failed to poll migration status for job ${jobId}:`, errorMessage);
      
      // Only set error state for client-side errors, not server errors
      // Server errors will be retried automatically by the polling interval
      if (!errorMessage.includes('HTTP 5')) {
        setError(`Unable to check migration status: ${errorMessage}`);
      }
    }
  };

  const verifyMigration = async () => {
    setIsVerifying(true);
    setVerificationError(null);
    
    try {
      console.log('Starting migration verification...');
      
      const response = await fetch('/api/verify-migration', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          targetConnection,
          migratedTables: selectedTables.map(table => table.name),
          schemaName: 'public',
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(`Verification failed (${response.status}): ${errorData.error || 'Unknown error'}`);
      }

      const result = await response.json();
      setVerificationResult(result);
      
      console.log('Verification completed:', result);
      
    } catch (err) {
      console.error('Verification error:', err);
      const errorMessage = err instanceof Error ? err.message : 'Failed to verify migration';
      setVerificationError(errorMessage);
    } finally {
      setIsVerifying(false);
    }
  };

  useEffect(() => {
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
  }, []);

  const getProgressPercentage = () => {
    if (!migrationJob?.progress) return 0;
    const { tablesCompleted = 0, totalTables = 0 } = migrationJob.progress;
    return totalTables > 0 ? Math.round((tablesCompleted / totalTables) * 100) : 0;
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'completed':
        return 'text-green-600';
      case 'failed':
        return 'text-red-600';
      case 'running':
        return 'text-blue-600';
      default:
        return 'text-gray-600';
    }
  };

  const getStatusText = (status: string) => {
    switch (status) {
      case 'pending':
        return 'Pending';
      case 'running':
        return 'Running';
      case 'completed':
        return 'Completed';
      case 'failed':
        return 'Failed';
      default:
        return 'Unknown';
    }
  };

  if (!isStarted) {
    return (
      <div className="space-y-6">
        <div>
          <h3 className="text-lg font-medium text-gray-900 mb-4">
            Migration Summary
          </h3>
          
          <div className="bg-gray-50 rounded-lg p-6 space-y-4">
            <div>
              <h4 className="text-sm font-medium text-gray-900">Source Database</h4>
              <p className="text-sm text-gray-600">
                {sourceType.toUpperCase()} - {sourceConnection.host}:{sourceConnection.port}/{sourceConnection.database}
              </p>
            </div>
            
            <div>
              <h4 className="text-sm font-medium text-gray-900">Target Database</h4>
              <p className="text-sm text-gray-600">
                PostgreSQL - {targetConnection.host}:{targetConnection.port}/{targetConnection.database}
              </p>
            </div>
            
            <div>
              <h4 className="text-sm font-medium text-gray-900">Tables to Migrate</h4>
              <div className="mt-2">
                {selectedTables.map((table, index) => (
                  <span
                    key={table.name}
                    className="inline-block bg-indigo-100 text-indigo-800 text-xs px-2 py-1 rounded-full mr-2 mb-1"
                  >
                    {table.name}
                  </span>
                ))}
              </div>
              <p className="text-sm text-gray-600 mt-2">
                {selectedTables.length} table(s) selected
              </p>
            </div>
          </div>
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 rounded-md p-4">
            <div className="text-sm text-red-700">{error}</div>
          </div>
        )}

        <div className="flex justify-between">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex justify-center py-2 px-4 border border-gray-300 shadow-sm text-sm font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500"
          >
            Back
          </button>

          <button
            type="button"
            onClick={startMigration}
            className="inline-flex justify-center py-2 px-4 border border-transparent shadow-sm text-sm font-medium rounded-md text-white bg-indigo-600 hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500"
          >
            Start Migration
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-medium text-gray-900 mb-4">
          Migration Progress
        </h3>

        {migrationJob && (
          <div className="space-y-4">
            {/* Overall Status */}
            <div className="bg-white border border-gray-200 rounded-lg p-4">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h4 className="text-sm font-medium text-gray-900">Migration Status</h4>
                  <p className={`text-sm font-medium ${getStatusColor(migrationJob.status)}`}>
                    {getStatusText(migrationJob.status)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm text-gray-600">Progress</p>
                  <p className="text-lg font-semibold text-gray-900">
                    {getProgressPercentage()}%
                  </p>
                </div>
              </div>

              {/* Progress Bar */}
              <div className="w-full bg-gray-200 rounded-full h-2 mb-4">
                <div
                  className="bg-indigo-600 h-2 rounded-full transition-all duration-300"
                  style={{ width: `${getProgressPercentage()}%` }}
                ></div>
              </div>

              {/* Current Status */}
              {migrationJob.progress && (
                <div className="text-sm text-gray-600">
                  {migrationJob.progress.currentTable && (
                    <p>Currently processing: <span className="font-medium">{migrationJob.progress.currentTable}</span></p>
                  )}
                  <p>
                    Tables: {migrationJob.progress.tablesCompleted || 0} of {migrationJob.progress.totalTables || 0} completed
                  </p>
                  <p>Rows processed: {(migrationJob.progress.rowsProcessed || 0).toLocaleString()}</p>
                </div>
              )}
            </div>

            {/* Errors */}
            {migrationJob.progress?.errors && migrationJob.progress.errors.length > 0 && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-4">
                <h4 className="text-sm font-medium text-red-900 mb-2">Errors</h4>
                <div className="space-y-1">
                  {migrationJob.progress.errors.slice(-5).map((error, errorIndex) => (
                    <p key={errorIndex} className="text-sm text-red-700">{error}</p>
                  ))}
                  {migrationJob.progress.errors.length > 5 && (
                    <p className="text-sm text-red-600">
                      ... and {migrationJob.progress.errors.length - 5} more errors
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Completion Message */}
            {migrationJob.status === 'completed' && (
              <div className="space-y-4">
                <div className="bg-green-50 border border-green-200 rounded-lg p-4">
                  <div className="flex items-center">
                    <div className="w-6 h-6 mr-3 text-green-600">
                      <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                    </div>
                    <div>
                      <h4 className="text-sm font-medium text-green-900">Migration Completed Successfully!</h4>
                      <p className="text-sm text-green-700">
                        {migrationJob.progress?.tablesCompleted || 0} tables with {(migrationJob.progress?.rowsProcessed || 0).toLocaleString()} rows have been migrated.
                      </p>
                    </div>
                  </div>
                </div>
                
                {/* Verification Section */}
                <div className="bg-white border border-gray-200 rounded-lg p-4">
                  <h4 className="text-sm font-medium text-gray-900 mb-3">Verify Migration Results</h4>
                  <p className="text-sm text-gray-600 mb-4">
                    Check if the data was successfully migrated to the PostgreSQL target database with correct row counts.
                  </p>
                  
                  {!verificationResult && !isVerifying && (
                    <button
                      onClick={verifyMigration}
                      className="w-full flex justify-center items-center py-3 px-4 border border-green-300 shadow-sm text-sm font-medium rounded-md text-green-700 bg-white hover:bg-green-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-green-500"
                    >
                      <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                      </svg>
                      Verify Migration in PostgreSQL
                    </button>
                  )}
                  
                  {isVerifying && (
                    <div className="flex items-center justify-center py-3">
                      <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-green-600"></div>
                      <span className="ml-3 text-sm text-gray-600">Verifying migration results...</span>
                    </div>
                  )}
                  
                  {verificationError && (
                    <div className="bg-red-50 border border-red-200 rounded-lg p-3 mb-4">
                      <div className="text-sm text-red-700">{verificationError}</div>
                      <button
                        onClick={verifyMigration}
                        className="mt-2 text-xs text-red-600 hover:text-red-700 underline"
                      >
                        Try Again
                      </button>
                    </div>
                  )}
                  
                  {verificationResult && (
                    <div className="space-y-4">
                      {/* Overall Status */}
                      <div className={`rounded-lg p-4 ${
                        verificationResult.success && verificationResult.existingTables === verificationResult.totalTables
                          ? 'bg-green-50 border border-green-200'
                          : 'bg-yellow-50 border border-yellow-200'
                      }`}>
                        <div className="flex items-center mb-2">
                          {verificationResult.success && verificationResult.existingTables === verificationResult.totalTables ? (
                            <svg className="w-5 h-5 text-green-600 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                            </svg>
                          ) : (
                            <svg className="w-5 h-5 text-yellow-600 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L3.098 16.5c-.77.833.192 2.5 1.732 2.5z" />
                            </svg>
                          )}
                          <h5 className={`text-sm font-medium ${
                            verificationResult.success && verificationResult.existingTables === verificationResult.totalTables
                              ? 'text-green-900'
                              : 'text-yellow-900'
                          }`}>
                            Verification Results
                          </h5>
                        </div>
                        <p className={`text-sm ${
                          verificationResult.success && verificationResult.existingTables === verificationResult.totalTables
                            ? 'text-green-700'
                            : 'text-yellow-700'
                        }`}>
                          {verificationResult.existingTables} of {verificationResult.totalTables} tables found in PostgreSQL with {verificationResult.totalRows.toLocaleString()} total rows
                        </p>
                      </div>
                      
                      {/* Table Details */}
                      <div className="max-h-48 overflow-y-auto border border-gray-200 rounded-lg">
                        <table className="min-w-full divide-y divide-gray-200">
                          <thead className="bg-gray-50 sticky top-0">
                            <tr>
                              <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Table</th>
                              <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Status</th>
                              <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Row Count</th>
                            </tr>
                          </thead>
                          <tbody className="bg-white divide-y divide-gray-200">
                            {verificationResult.tables.map((table, index) => (
                              <tr key={index} className="hover:bg-gray-50">
                                <td className="px-4 py-2 text-sm text-gray-900">{table.tableName}</td>
                                <td className="px-4 py-2">
                                  <span className={`inline-flex px-2 py-1 text-xs font-medium rounded-full ${
                                    table.exists && !table.error
                                      ? 'bg-green-100 text-green-800'
                                      : table.error
                                      ? 'bg-red-100 text-red-800'
                                      : 'bg-gray-100 text-gray-800'
                                  }`}>
                                    {table.exists && !table.error ? 'EXISTS' : table.error ? 'ERROR' : 'MISSING'}
                                  </span>
                                </td>
                                <td className="px-4 py-2 text-sm text-gray-900">
                                  {table.rowCount !== null ? table.rowCount.toLocaleString() : table.error ? '—' : '0'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      
                      <button
                        onClick={() => {
                          setVerificationResult(null);
                          setVerificationError(null);
                        }}
                        className="text-sm text-green-600 hover:text-green-700 underline"
                      >
                        Verify Again
                      </button>
                    </div>
                  )}
                </div>
                
                {/* Migrated Schema Display */}
                <div className="bg-white border border-gray-200 rounded-lg p-4">
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="text-sm font-medium text-gray-900">Migrated Database Schema</h4>
                    <button
                      onClick={() => setShowSchema(!showSchema)}
                      className="flex items-center text-sm text-indigo-600 hover:text-indigo-700"
                    >
                      <svg className={`w-4 h-4 mr-1 transform transition-transform ${showSchema ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                      </svg>
                      {showSchema ? 'Hide' : 'Show'} Schema Details ({selectedTables.length} tables)
                    </button>
                  </div>
                  
                  <p className="text-sm text-gray-600 mb-4">
                    View the complete schema structure of the {selectedTables.length} migrated tables with columns, data types, and constraints.
                  </p>
                  
                  {showSchema && (
                    <div className="space-y-4 max-h-96 overflow-y-auto">
                      {selectedTables.map((table, tableIndex) => (
                        <div key={tableIndex} className="border border-gray-200 rounded-lg overflow-hidden">
                          {/* Table Header */}
                          <div className="bg-gray-50 px-4 py-3 border-b border-gray-200">
                            <div className="flex items-center justify-between">
                              <div>
                                <h5 className="text-sm font-medium text-gray-900">{table.name}</h5>
                                <p className="text-xs text-gray-500">
                                  {table.columns.length} columns
                                  {table.primaryKeys.length > 0 && ` • Primary Key: ${table.primaryKeys.join(', ')}`}
                                  {table.indexes.length > 0 && ` • ${table.indexes.length} indexes`}
                                </p>
                              </div>
                              <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-green-100 text-green-800">
                                Migrated
                              </span>
                            </div>
                          </div>
                          
                          {/* Columns Table */}
                          <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-gray-200">
                              <thead className="bg-gray-50">
                                <tr>
                                  <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Column</th>
                                  <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Type</th>
                                  <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Nullable</th>
                                  <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Default</th>
                                  <th className="px-4 py-2 text-left text-xs font-medium text-gray-500 uppercase">Constraints</th>
                                </tr>
                              </thead>
                              <tbody className="bg-white divide-y divide-gray-200">
                                {table.columns.map((column, colIndex) => (
                                  <tr key={colIndex} className="hover:bg-gray-50">
                                    <td className="px-4 py-2">
                                      <div className="flex items-center">
                                        <span className="text-sm text-gray-900 font-medium">{column.name}</span>
                                        {column.isPrimaryKey && (
                                          <span className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800">
                                            PK
                                          </span>
                                        )}
                                      </div>
                                    </td>
                                    <td className="px-4 py-2 text-sm text-gray-900">
                                      <code className="text-xs bg-gray-100 px-1 py-0.5 rounded">{column.dataType}</code>
                                    </td>
                                    <td className="px-4 py-2">
                                      <span className={`inline-flex items-center px-2 py-1 rounded-full text-xs font-medium ${
                                        column.isNullable 
                                          ? 'bg-yellow-100 text-yellow-800' 
                                          : 'bg-red-100 text-red-800'
                                      }`}>
                                        {column.isNullable ? 'YES' : 'NO'}
                                      </span>
                                    </td>
                                    <td className="px-4 py-2 text-sm text-gray-500">
                                      {column.defaultValue ? (
                                        <code className="text-xs bg-gray-100 px-1 py-0.5 rounded">{column.defaultValue}</code>
                                      ) : (
                                        '—'
                                      )}
                                    </td>
                                    <td className="px-4 py-2">
                                      <div className="flex flex-wrap gap-1">
                                        {column.isPrimaryKey && (
                                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-medium bg-blue-100 text-blue-800">
                                            PRIMARY KEY
                                          </span>
                                        )}
                                        {column.isAutoIncrement && (
                                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-medium bg-green-100 text-green-800">
                                            AUTO INCREMENT
                                          </span>
                                        )}
                                        {!column.isNullable && !column.isPrimaryKey && (
                                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-medium bg-red-100 text-red-800">
                                            NOT NULL
                                          </span>
                                        )}
                                      </div>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          
                          {/* Indexes */}
                          {table.indexes.length > 0 && (
                            <div className="bg-gray-50 px-4 py-3 border-t border-gray-200">
                              <h6 className="text-xs font-medium text-gray-900 mb-2">Indexes</h6>
                              <div className="flex flex-wrap gap-2">
                                {table.indexes.map((index, indexIndex) => (
                                  <span key={indexIndex} className={`inline-flex items-center px-2 py-1 rounded text-xs font-medium ${
                                    index.isUnique 
                                      ? 'bg-purple-100 text-purple-800' 
                                      : 'bg-gray-100 text-gray-800'
                                  }`}>
                                    {index.name} ({index.columns.join(', ')})
                                    {index.isUnique && ' - UNIQUE'}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  
                  {!showSchema && (
                    <div className="text-center py-8 bg-gray-50 rounded-lg">
                      <svg className="mx-auto h-12 w-12 text-gray-400 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M9 11V9a2 2 0 112 0v2M9 11v6a2 2 0 11-2 0v-6M9 11h4" />
                      </svg>
                      <p className="text-sm text-gray-600 mb-1">Click &ldquo;Show Schema Details&rdquo; to view</p>
                      <p className="text-xs text-gray-500">
                        Complete table structures, column definitions, data types, and constraints
                      </p>
                    </div>
                  )}
                </div>
                
                {/* Next Actions */}
                <div className="bg-white border border-gray-200 rounded-lg p-4">
                  <h4 className="text-sm font-medium text-gray-900 mb-3">What would you like to do next?</h4>
                  <div className="space-y-3">
                    <button
                      onClick={onBack}
                      className="w-full flex justify-center items-center py-3 px-4 border border-indigo-300 shadow-sm text-sm font-medium rounded-md text-indigo-700 bg-white hover:bg-indigo-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500"
                    >
                      <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 7v10c0 2.21 1.79 4 4 4h8c0 2.21 1.79 4 4 4h8c2.21 0 4-1.79 4-4V7c0-2.21-1.79-4-4-4H8c-2.21 0-4 1.79-4 4z" />
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 21l4-7 4 7" />
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 21h8" />
                      </svg>
                      Go Back to Schema Selection
                    </button>
                    
                    <button
                      onClick={onComplete}
                      className="w-full flex justify-center items-center py-3 px-4 border border-transparent shadow-sm text-sm font-medium rounded-md text-white bg-indigo-600 hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500"
                    >
                      <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
                      </svg>
                      Start New Migration
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Failure Message */}
            {migrationJob.status === 'failed' && (
              <div className="space-y-4">
                <div className="bg-red-50 border border-red-200 rounded-lg p-4">
                  <div className="flex items-center">
                    <div className="w-6 h-6 mr-3 text-red-600">
                      <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </div>
                    <div>
                      <h4 className="text-sm font-medium text-red-900">Migration Failed</h4>
                      <p className="text-sm text-red-700">
                        The migration process encountered an error and could not complete.
                      </p>
                    </div>
                  </div>
                </div>
                
                {/* Retry Options */}
                <div className="bg-white border border-gray-200 rounded-lg p-4">
                  <h4 className="text-sm font-medium text-gray-900 mb-3">What would you like to do?</h4>
                  <div className="space-y-3">
                    <button
                      onClick={() => {
                        setMigrationJob(null);
                        setIsStarted(false);
                        setError(null);
                      }}
                      className="w-full flex justify-center items-center py-3 px-4 border border-yellow-300 shadow-sm text-sm font-medium rounded-md text-yellow-700 bg-white hover:bg-yellow-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-yellow-500"
                    >
                      <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                      </svg>
                      Retry Migration
                    </button>
                    
                    <button
                      onClick={onBack}
                      className="w-full flex justify-center items-center py-3 px-4 border border-indigo-300 shadow-sm text-sm font-medium rounded-md text-indigo-700 bg-white hover:bg-indigo-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500"
                    >
                      <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 17l-5-5m0 0l5-5m-5 5h12" />
                      </svg>
                      Go Back to Schema Selection
                    </button>
                    
                    <button
                      onClick={onComplete}
                      className="w-full flex justify-center items-center py-3 px-4 border border-transparent shadow-sm text-sm font-medium rounded-md text-white bg-indigo-600 hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500"
                    >
                      <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
                      </svg>
                      Start New Migration
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Loading State */}
        {!migrationJob && (
          <div className="text-center py-8">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600 mx-auto"></div>
            <p className="mt-4 text-gray-600">Starting migration...</p>
          </div>
        )}
      </div>
    </div>
  );
}