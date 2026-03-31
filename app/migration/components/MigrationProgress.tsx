'use client';

import { useState, useEffect, useRef } from 'react';
import { DatabaseConnection, Table, MigrationJob } from '@/lib/types';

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