'use client';

import { useState, useEffect } from 'react';
import { DatabaseConnection, Table, Schema } from '@/lib/types';

interface SchemaSelectionProps {
  sourceConnection: DatabaseConnection;
  targetConnection: DatabaseConnection;
  sourceType: 'postgres' | 'mssql';
  onSubmit: (tables: Table[]) => void;
  onBack: () => void;
}

export function SchemaSelection({
  sourceConnection,
  targetConnection,
  sourceType,
  onSubmit,
  onBack,
}: SchemaSelectionProps) {
  const [sourceSchema, setSourceSchema] = useState<Schema | null>(null);
  const [selectedTables, setSelectedTables] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [comparison, setComparison] = useState<any>(null);

  useEffect(() => {
    fetchSchemas();
  }, []);

  const fetchSchemas = async () => {
    setIsLoading(true);
    setError(null);

    try {
      // Fetch source schema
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
        throw new Error('Failed to fetch source schema');
      }

      const sourceData = await sourceResponse.json();
      setSourceSchema(sourceData.schema);

      // Fetch target schema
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
        throw new Error('Failed to fetch target schema');
      }

      const targetData = await targetResponse.json();

      // Compare schemas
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
        throw new Error('Failed to compare schemas');
      }

      const comparisonData = await comparisonResponse.json();
      setComparison(comparisonData.comparison);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred');
    } finally {
      setIsLoading(false);
    }
  };

  const handleTableToggle = (tableName: string) => {
    setSelectedTables(prev =>
      prev.includes(tableName)
        ? prev.filter(name => name !== tableName)
        : [...prev, tableName]
    );
  };

  const handleSelectAll = () => {
    if (sourceSchema) {
      setSelectedTables(sourceSchema.tables.map(table => table.name));
    }
  };

  const handleDeselectAll = () => {
    setSelectedTables([]);
  };

  const handleSubmit = () => {
    if (sourceSchema) {
      const tables = sourceSchema.tables.filter(table =>
        selectedTables.includes(table.name)
      );
      onSubmit(tables);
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
    return (
      <div className="text-center py-8">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600 mx-auto"></div>
        <p className="mt-4 text-gray-600">Loading schema information...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="text-center py-8">
        <div className="text-red-600 mb-4">{error}</div>
        <button
          onClick={fetchSchemas}
          className="inline-flex items-center px-4 py-2 border border-gray-300 shadow-sm text-sm font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50"
        >
          Retry
        </button>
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

        {/* Table selection controls */}
        <div className="flex justify-between items-center mb-4">
          <div className="text-sm text-gray-600">
            {selectedTables.length} of {sourceSchema.tables.length} tables selected
          </div>
          <div className="flex space-x-2">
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
          </div>
        </div>

        {/* Table list */}
        <div className="border border-gray-200 rounded-lg divide-y divide-gray-200 max-h-96 overflow-y-auto">
          {sourceSchema.tables.map((table) => {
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
          })}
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