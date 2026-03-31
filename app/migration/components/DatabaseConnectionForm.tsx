'use client';

import { useState } from 'react';
import { DatabaseConnection } from '@/lib/types';

interface DatabaseConnectionFormProps {
  onSubmit: (source: DatabaseConnection, target: DatabaseConnection, sourceType: 'postgres' | 'mssql') => void;
  sourceConnection?: DatabaseConnection | null;
  targetConnection?: DatabaseConnection | null;
  sourceType?: 'postgres' | 'mssql';
}

export function DatabaseConnectionForm({
  onSubmit,
  sourceConnection,
  targetConnection,
  sourceType: initialSourceType = 'postgres',
}: DatabaseConnectionFormProps) {
  const [sourceType, setSourceType] = useState<'postgres' | 'mssql'>(initialSourceType);
  const [source, setSource] = useState<DatabaseConnection>(
    sourceConnection || {
      host: '',
      port: sourceType === 'postgres' ? 5432 : 1433,
      username: '',
      password: '',
      database: '',
    }
  );
  const [target, setTarget] = useState<DatabaseConnection>(
    targetConnection || {
      host: '',
      port: 5432,
      username: '',
      password: '',
      database: '',
    }
  );
  const [isTestingSource, setIsTestingSource] = useState(false);
  const [isTestingTarget, setIsTestingTarget] = useState(false);
  const [sourceStatus, setSourceStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [targetStatus, setTargetStatus] = useState<'idle' | 'success' | 'error'>('idle');

  const handleSourceTypeChange = (type: 'postgres' | 'mssql') => {
    setSourceType(type);
    setSource(prev => ({
      ...prev,
      port: type === 'postgres' ? 5432 : 1433,
    }));
    setSourceStatus('idle');
  };

  const testConnection = async (connection: DatabaseConnection, type: 'postgres' | 'mssql', isSource: boolean) => {
    if (isSource) {
      setIsTestingSource(true);
    } else {
      setIsTestingTarget(true);
    }

    try {
      const response = await fetch('/api/test-connection', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          connection,
          type: isSource ? type : 'postgres',
        }),
      });

      const result = await response.json();

      if (result.success) {
        if (isSource) {
          setSourceStatus('success');
        } else {
          setTargetStatus('success');
        }
      } else {
        if (isSource) {
          setSourceStatus('error');
        } else {
          setTargetStatus('error');
        }
      }
    } catch {
      if (isSource) {
        setSourceStatus('error');
      } else {
        setTargetStatus('error');
      }
    } finally {
      if (isSource) {
        setIsTestingSource(false);
      } else {
        setIsTestingTarget(false);
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit(source, target, sourceType);
  };

  const isFormValid = sourceStatus === 'success' && targetStatus === 'success';

  return (
    <form onSubmit={handleSubmit} className="space-y-8">
      {/* Source Database */}
      <div>
        <h3 className="text-lg font-medium text-gray-900 mb-4">Source Database</h3>
        
        {/* Database Type Selection */}
        <div className="mb-6">
          <label className="block text-sm font-medium text-gray-700 mb-2">
            Database Type
          </label>
          <div className="flex space-x-4">
            <label className="flex items-center">
              <input
                type="radio"
                value="postgres"
                checked={sourceType === 'postgres'}
                onChange={(e) => handleSourceTypeChange(e.target.value as 'postgres' | 'mssql')}
                className="mr-2"
              />
              PostgreSQL
            </label>
            <label className="flex items-center">
              <input
                type="radio"
                value="mssql"
                checked={sourceType === 'mssql'}
                onChange={(e) => handleSourceTypeChange(e.target.value as 'postgres' | 'mssql')}
                className="mr-2"
              />
              SQL Server
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="source-host" className="block text-sm font-medium text-gray-700">
              Host
            </label>
            <input
              type="text"
              id="source-host"
              value={source.host}
              onChange={(e) => {
                setSource(prev => ({ ...prev, host: e.target.value }));
                setSourceStatus('idle');
              }}
              className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
              placeholder="localhost"
              required
            />
          </div>
          
          <div>
            <label htmlFor="source-port" className="block text-sm font-medium text-gray-700">
              Port
            </label>
            <input
              type="number"
              id="source-port"
              value={source.port}
              onChange={(e) => {
                setSource(prev => ({ ...prev, port: parseInt(e.target.value) }));
                setSourceStatus('idle');
              }}
              className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
              required
            />
          </div>
          
          <div>
            <label htmlFor="source-username" className="block text-sm font-medium text-gray-700">
              Username
            </label>
            <input
              type="text"
              id="source-username"
              value={source.username}
              onChange={(e) => {
                setSource(prev => ({ ...prev, username: e.target.value }));
                setSourceStatus('idle');
              }}
              className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
              required
            />
          </div>
          
          <div>
            <label htmlFor="source-password" className="block text-sm font-medium text-gray-700">
              Password
            </label>
            <input
              type="password"
              id="source-password"
              value={source.password}
              onChange={(e) => {
                setSource(prev => ({ ...prev, password: e.target.value }));
                setSourceStatus('idle');
              }}
              className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
              required
            />
          </div>
          
          <div className="md:col-span-2">
            <label htmlFor="source-database" className="block text-sm font-medium text-gray-700">
              Database Name
            </label>
            <input
              type="text"
              id="source-database"
              value={source.database}
              onChange={(e) => {
                setSource(prev => ({ ...prev, database: e.target.value }));
                setSourceStatus('idle');
              }}
              className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
              required
            />
          </div>
        </div>

        <div className="mt-4 flex items-center space-x-4">
          <button
            type="button"
            onClick={() => testConnection(source, sourceType, true)}
            disabled={isTestingSource}
            className="inline-flex items-center px-3 py-2 border border-gray-300 shadow-sm text-sm leading-4 font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500"
          >
            {isTestingSource ? 'Testing...' : 'Test Connection'}
          </button>
          
          {sourceStatus === 'success' && (
            <span className="text-sm text-green-600">✓ Connection successful</span>
          )}
          {sourceStatus === 'error' && (
            <span className="text-sm text-red-600">✗ Connection failed</span>
          )}
        </div>
      </div>

      {/* Target Database */}
      <div>
        <h3 className="text-lg font-medium text-gray-900 mb-4">Target PostgreSQL Database</h3>
        
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="target-host" className="block text-sm font-medium text-gray-700">
              Host
            </label>
            <input
              type="text"
              id="target-host"
              value={target.host}
              onChange={(e) => {
                setTarget(prev => ({ ...prev, host: e.target.value }));
                setTargetStatus('idle');
              }}
              className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
              placeholder="localhost"
              required
            />
          </div>
          
          <div>
            <label htmlFor="target-port" className="block text-sm font-medium text-gray-700">
              Port
            </label>
            <input
              type="number"
              id="target-port"
              value={target.port}
              onChange={(e) => {
                setTarget(prev => ({ ...prev, port: parseInt(e.target.value) }));
                setTargetStatus('idle');
              }}
              className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
              required
            />
          </div>
          
          <div>
            <label htmlFor="target-username" className="block text-sm font-medium text-gray-700">
              Username
            </label>
            <input
              type="text"
              id="target-username"
              value={target.username}
              onChange={(e) => {
                setTarget(prev => ({ ...prev, username: e.target.value }));
                setTargetStatus('idle');
              }}
              className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
              required
            />
          </div>
          
          <div>
            <label htmlFor="target-password" className="block text-sm font-medium text-gray-700">
              Password
            </label>
            <input
              type="password"
              id="target-password"
              value={target.password}
              onChange={(e) => {
                setTarget(prev => ({ ...prev, password: e.target.value }));
                setTargetStatus('idle');
              }}
              className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
              required
            />
          </div>
          
          <div className="md:col-span-2">
            <label htmlFor="target-database" className="block text-sm font-medium text-gray-700">
              Database Name
            </label>
            <input
              type="text"
              id="target-database"
              value={target.database}
              onChange={(e) => {
                setTarget(prev => ({ ...prev, database: e.target.value }));
                setTargetStatus('idle');
              }}
              className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-indigo-500 focus:ring-indigo-500"
              required
            />
          </div>
        </div>

        <div className="mt-4 flex items-center space-x-4">
          <button
            type="button"
            onClick={() => testConnection(target, 'postgres', false)}
            disabled={isTestingTarget}
            className="inline-flex items-center px-3 py-2 border border-gray-300 shadow-sm text-sm leading-4 font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500"
          >
            {isTestingTarget ? 'Testing...' : 'Test Connection'}
          </button>
          
          {targetStatus === 'success' && (
            <span className="text-sm text-green-600">✓ Connection successful</span>
          )}
          {targetStatus === 'error' && (
            <span className="text-sm text-red-600">✗ Connection failed</span>
          )}
        </div>
      </div>

      {/* Submit Button */}
      <div className="flex justify-between">
        <button
          type="button"
          onClick={() => window.location.href = '/'}
          className="inline-flex items-center px-4 py-2 border border-gray-300 shadow-sm text-sm font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500"
        >
          ← Back to Home
        </button>
        
        <button
          type="submit"
          disabled={!isFormValid}
          className={`inline-flex justify-center py-2 px-4 border border-transparent shadow-sm text-sm font-medium rounded-md text-white ${
            isFormValid
              ? 'bg-indigo-600 hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500'
              : 'bg-gray-300 cursor-not-allowed'
          }`}
        >
          Next: Select Schema →
        </button>
      </div>
    </form>
  );
}