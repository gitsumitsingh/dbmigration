'use client';

import { useState, useEffect, useCallback } from 'react';
import { DatabaseConnection, Table, Schema } from '@/lib/types';

interface SchemaSelectionProps {
  sourceConnection: DatabaseConnection;
  targetConnection: DatabaseConnection;
  sourceType: 'postgres' | 'mssql';
  onSubmit: (tables: Table[], sourceSchema: Schema, comparison: any) => void;
  onBack: () => void;
  cachedSourceSchema?: Schema | null;
  cachedComparison?: any | null;
}

export function SchemaSelection({
  sourceConnection,
  targetConnection,
  sourceType,
  onSubmit,
  onBack,
  cachedSourceSchema,
  cachedComparison,
}: SchemaSelectionProps) {
  const [sourceSchema, setSourceSchema] = useState<Schema | null>(null);
  const [selectedTables, setSelectedTables] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [comparison, setComparison] = useState<any>(null);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [retryCount, setRetryCount] = useState(0);
  const [currentStep, setCurrentStep] = useState<'fetching-source' | 'fetching-target' | 'comparing' | 'complete'>('fetching-source');

  const fetchSchemas = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    setRetryCount(prev => prev + 1);

    try {
      // Step 1: Fetch source schema
      setCurrentStep('fetching-source');
      console.log('Fetching source schema...');
      
      const sourceResponse = await fetch('/api/fetch-schema', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          connection: sourceConnection,
          type: sourceType,
        }),
      });

      if (!sourceResponse.ok) {
        const errorData = await sourceResponse.json().catch(() => ({}));
        throw new Error(`Failed to fetch source schema (${sourceResponse.status}): ${errorData.error || 'Unknown error'}`);
      }

      const sourceData = await sourceResponse.json();
      setSourceSchema(sourceData.schema);
      console.log(`Source schema fetched: ${sourceData.schema.tables.length} tables found`);

      // Step 2: Fetch target schema
      setCurrentStep('fetching-target');
      console.log('Fetching target schema...');
      
      const targetResponse = await fetch('/api/fetch-schema', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          connection: targetConnection,
          type: 'postgres',
        }),
      });

      if (!targetResponse.ok) {
        const errorData = await targetResponse.json().catch(() => ({}));
        throw new Error(`Failed to fetch target schema (${targetResponse.status}): ${errorData.error || 'Unknown error'}`);
      }

      const targetData = await targetResponse.json();
      console.log(`Target schema fetched: ${targetData.schema.tables.length} tables found`);

      // Step 3: Compare schemas
      setCurrentStep('comparing');
      console.log('Comparing schemas...');
      
      const comparisonResponse = await fetch('/api/compare-schema', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sourceSchema: sourceData.schema,
          targetSchema: targetData.schema,
        }),
      });

      if (!comparisonResponse.ok) {
        const errorData = await comparisonResponse.json().catch(() => ({}));
        throw new Error(`Failed to compare schemas (${comparisonResponse.status}): ${errorData.error || 'Unknown error'}`);
      }

      const comparisonData = await comparisonResponse.json();
      setComparison(comparisonData.comparison);
      setCurrentStep('complete');
      console.log('Schema comparison completed successfully');
      
    } catch (err) {
      console.error('Schema fetch error:', err);
      const errorMessage = err instanceof Error ? err.message : 'An unexpected error occurred';
      setError(errorMessage);
      setCurrentStep('fetching-source'); // Reset to initial step on error
    } finally {
      setIsLoading(false);
    }
  }, [sourceConnection, targetConnection, sourceType]);

  useEffect(() => {
    // Use cached data if available, otherwise fetch schemas
    if (cachedSourceSchema && cachedComparison) {
      console.log('Using cached schema data instead of re-fetching');
      setSourceSchema(cachedSourceSchema);
      setComparison(cachedComparison);
      setIsLoading(false);
      setCurrentStep('complete');
    } else {
      fetchSchemas();
    }
  }, [cachedSourceSchema, cachedComparison, fetchSchemas]);

  const handleTableToggle = (tableName: string) => {
    setSelectedTables(prev =>
      prev.includes(tableName)
        ? prev.filter(name => name !== tableName)
        : [...prev, tableName]
    );
  };

  const filteredTables = sourceSchema?.tables.filter(table => 
    table.name.toLowerCase().includes(searchTerm.toLowerCase())
  ) || [];

  const handleSelectAll = () => {
    if (sourceSchema) {
      setSelectedTables(filteredTables.map(table => table.name));
    }
  };

  const handleDeselectAll = () => {
    setSelectedTables([]);
  };

  const handleSelectAllFiltered = () => {
    setSelectedTables(prev => [
      ...prev.filter(name => !filteredTables.some(table => table.name === name)),
      ...filteredTables.map(table => table.name)
    ]);
  };

  const handleDeselectAllFiltered = () => {
    setSelectedTables(prev => 
      prev.filter(name => !filteredTables.some(table => table.name === name))
    );
  };

  const handleSubmit = () => {
    if (sourceSchema) {
      const tables = sourceSchema.tables.filter(table =>
        selectedTables.includes(table.name)
      );
      onSubmit(tables, sourceSchema, comparison);
    }
  };

  const getTableStatus = (tableName: string) => {
    if (!comparison) return 'unknown';
    
    if (comparison.missingTables.some((t: Table) => t.name === tableName)) {
      return 'missing';
    }
    
    if (comparison.existingTables.some((et: any) => et.table.name === tableName)) {
      return 'different';
    }
    
    return 'identical';
  };

  const getTableStatusColor = (status: string) => {
    switch (status) {
      case 'missing':
        return 'bg-red-100 text-red-800';
      case 'different':
        return 'bg-yellow-100 text-yellow-800';
      case 'identical':
        return 'bg-green-100 text-green-800';
      default:
        return 'bg-gray-100 text-gray-800';
    }
  };

  const getTableStatusText = (status: string) => {
    switch (status) {
      case 'missing':
        return 'Will be created';
      case 'different':
        return 'Has differences';
      case 'identical':
        return 'Already exists';
      default:
        return 'Unknown';
    }
  };

  if (isLoading) {
    const getLoadingMessage = () => {
      switch (currentStep) {
        case 'fetching-source':
          return `Loading ${sourceType === 'postgres' ? 'PostgreSQL' : 'SQL Server'} source schema...`;
        case 'fetching-target':
          return 'Loading PostgreSQL target schema...';
        case 'comparing':
          return 'Comparing schemas...';
        default:
          return 'Preparing schema information...';
      }
    };

    return (
      <div className="space-y-6">
        <div className="text-center py-8">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600 mx-auto"></div>
          <p className="mt-4 text-gray-600">{getLoadingMessage()}</p>
          <p className="mt-2 text-sm text-gray-500">
            This may take a moment for large databases...
            {retryCount > 1 && ` (Attempt ${retryCount})`}
          </p>
        </div>
        
        {/* Back button available even during loading */}
        <div className="flex justify-start">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex justify-center py-2 px-4 border border-gray-300 shadow-sm text-sm font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500"
          >
            ← Back to Connections
          </button>
        </div>
      </div>
    );
  }

  if (error) {
    const getErrorDetails = () => {
      if (error.includes('connection failed') || error.includes('connect ECONNREFUSED')) {
        return {
          title: 'Connection Error',
          details: 'Unable to connect to the database. Please check your connection settings.',
          suggestions: [
            'Verify host and port are correct',
            'Check if the database service is running', 
            'Confirm network connectivity',
            'Validate username and password'
          ]
        };
      } else if (error.includes('authentication') || error.includes('password')) {
        return {
          title: 'Authentication Error',
          details: 'Failed to authenticate with the database.',
          suggestions: [
            'Double-check username and password',
            'Verify user permissions',
            'Check if account is locked or expired'
          ]
        };
      } else if (error.includes('timeout')) {
        return {
          title: 'Timeout Error', 
          details: 'The database took too long to respond.',
          suggestions: [
            'Check database performance',
            'Try again in a few moments',
            'Consider using a smaller database for testing'
          ]
        };
      } else {
        return {
          title: 'Schema Fetch Error',
          details: error,
          suggestions: [
            'Check database permissions',
            'Verify the database contains tables',
            'Try connecting with a database administration tool'
          ]
        };
      }
    };

    const errorInfo = getErrorDetails();

    return (
      <div className="space-y-6">
        <div className="bg-red-50 border border-red-200 rounded-lg p-6">
          <div className="flex">
            <div className="flex-shrink-0">
              <svg className="h-5 w-5 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} 
                      d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L3.098 16.5c-.77.833.192 2.5 1.732 2.5z" />
              </svg>
            </div>
            <div className="ml-3 flex-1">
              <h3 className="text-sm font-medium text-red-800">{errorInfo.title}</h3>
              <div className="mt-2 text-sm text-red-700">
                <p className="mb-3">{errorInfo.details}</p>
                
                <div className="mb-4">
                  <p className="font-medium mb-2">Troubleshooting suggestions:</p>
                  <ul className="list-disc list-inside space-y-1">
                    {errorInfo.suggestions.map((suggestion, index) => (
                      <li key={index}>{suggestion}</li>
                    ))}
                  </ul>
                </div>

                {retryCount > 1 && (
                  <p className="text-xs text-red-600 bg-red-100 p-2 rounded">
                    Failed after {retryCount} attempts. Please check your connection settings.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
        
        <div className="flex justify-between">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center px-4 py-2 border border-gray-300 shadow-sm text-sm font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500"
          >
            ← Back to Connections
          </button>
          
          <button
            onClick={fetchSchemas}
            className="inline-flex items-center px-4 py-2 border border-transparent shadow-sm text-sm font-medium rounded-md text-white bg-red-600 hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-red-500"
          >
            <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
            Try Again
          </button>
        </div>
      </div>
    );
  }

  if (!sourceSchema) {
    return (
      <div className="text-center py-8">
        <p className="text-gray-600">No schema information available.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-medium text-gray-900 mb-4">
          Select Tables to Migration
        </h3>
        <p className="text-gray-600 mb-6">
          Choose which tables from your source database you want to migrate to the target PostgreSQL database.
        </p>

        {/* Summary */}
        {comparison && (
          <div className="bg-gray-50 rounded-lg p-4 mb-6">
            <h4 className="font-medium text-gray-900 mb-2">Schema Analysis</h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
              <div className="flex items-center space-x-2">
                <div className="w-3 h-3 bg-red-100 rounded-full"></div>
                <span>{comparison.missingTables.length} tables will be created</span>
              </div>
              <div className="flex items-center space-x-2">
                <div className="w-3 h-3 bg-yellow-100 rounded-full"></div>
                <span>{comparison.existingTables.length} tables have differences</span>
              </div>
              <div className="flex items-center space-x-2">
                <div className="w-3 h-3 bg-green-100 rounded-full"></div>
                <span>
                  {sourceSchema.tables.length - comparison.missingTables.length - comparison.existingTables.length} tables are identical
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Search input */}
        <div className="mb-4">
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
              <svg className="h-5 w-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
            </div>
            <input
              type="text"
              placeholder="Search tables..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="block w-full pl-10 pr-3 py-2 border border-gray-300 rounded-md leading-5 bg-white placeholder-gray-500 focus:outline-none focus:placeholder-gray-400 focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
            />
          </div>
        </div>

        {/* Table selection controls */}
        <div className="flex justify-between items-center mb-4">
          <div className="text-sm text-gray-600">
            {searchTerm ? (
              <>
                {selectedTables.filter(name => filteredTables.some(table => table.name === name)).length} of {filteredTables.length} filtered tables selected
                <span className="text-gray-400 ml-2">({selectedTables.length} total selected)</span>
              </>
            ) : (
              <>{selectedTables.length} of {sourceSchema.tables.length} tables selected</>
            )}
          </div>
          <div className="flex space-x-2">
            {searchTerm ? (
              <>
                <button
                  type="button"
                  onClick={handleSelectAllFiltered}
                  className="text-sm text-indigo-600 hover:text-indigo-700"
                >
                  Select Filtered
                </button>
                <button
                  type="button"
                  onClick={handleDeselectAllFiltered}
                  className="text-sm text-gray-600 hover:text-gray-700"
                >
                  Deselect Filtered
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleSelectAll}
                  className="text-sm text-indigo-600 hover:text-indigo-700"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={handleDeselectAll}
                  className="text-sm text-gray-600 hover:text-gray-700"
                >
                  Deselect All
                </button>
              </>
            )}
          </div>
        </div>

        {/* Table list */}
        <div className="border border-gray-200 rounded-lg divide-y divide-gray-200 max-h-96 overflow-y-auto">
          {filteredTables.length === 0 && searchTerm ? (
            <div className="p-8 text-center text-gray-500">
              <svg className="mx-auto h-12 w-12 text-gray-400 mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
              <p className="text-lg font-medium mb-2">No tables found</p>
              <p className="text-sm">Try adjusting your search term or clear the search to see all tables.</p>
            </div>
          ) : (
            filteredTables.map((table) => {
            const status = getTableStatus(table.name);
            const isSelected = selectedTables.includes(table.name);

            return (
              <div key={table.name} className="p-4 hover:bg-gray-50">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-3">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => handleTableToggle(table.name)}
                      className="h-4 w-4 text-indigo-600 focus:ring-indigo-500 border-gray-300 rounded"
                    />
                    <div>
                      <div className="text-sm font-medium text-gray-900">
                        {table.name}
                      </div>
                      <div className="text-sm text-gray-500">
                        {table.columns.length} columns
                        {table.primaryKeys.length > 0 && ` • Primary key: ${table.primaryKeys.join(', ')}`}
                      </div>
                    </div>
                  </div>
                  <div className={`inline-flex items-center px-2 py-1 rounded-full text-xs font-medium ${getTableStatusColor(status)}`}>
                    {getTableStatusText(status)}
                  </div>
                </div>
              </div>
            );
          }))}
        </div>
      </div>

      {/* Navigation buttons */}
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
          onClick={handleSubmit}
          disabled={selectedTables.length === 0}
          className={`inline-flex justify-center py-2 px-4 border border-transparent shadow-sm text-sm font-medium rounded-md text-white ${
            selectedTables.length > 0
              ? 'bg-indigo-600 hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500'
              : 'bg-gray-300 cursor-not-allowed'
          }`}
        >
          Start Migration ({selectedTables.length} tables)
        </button>
      </div>
    </div>
  );
}