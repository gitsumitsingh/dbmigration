'use client';

import Link from 'next/link';
import { useState } from 'react';

export default function HomePage() {
  const [healthStatus, setHealthStatus] = useState<any>(null);
  const [isCheckingHealth, setIsCheckingHealth] = useState(false);

  const checkHealth = async () => {
    setIsCheckingHealth(true);
    setHealthStatus(null);
    
    try {
      const response = await fetch('/api/health');
      const data = await response.json();
      setHealthStatus(data);
    } catch (error) {
      setHealthStatus({
        status: 'error',
        message: 'Failed to connect to health endpoint',
        error: error instanceof Error ? error.message : 'Unknown error'
      });
    } finally {
      setIsCheckingHealth(false);
    }
  };

  return (
    <div className="px-4 py-6 sm:px-0">
      <div className="border-4 border-dashed border-gray-200 rounded-lg p-8">
        <div className="text-center">
          <h2 className="text-2xl font-bold text-gray-900 mb-4">
            Welcome to Database Migration Tool
          </h2>
          <p className="text-gray-600 mb-8">
            Migrate your databases from PostgreSQL or MSSQL to PostgreSQL with ease.
          </p>
          
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-4 justify-center items-center">
              <Link
                href="/migration"
                className="inline-flex items-center px-6 py-3 border border-transparent text-base font-medium rounded-md text-white bg-indigo-600 hover:bg-indigo-700 transition-colors"
              >
                Start New Migration
              </Link>
              
              <button
                onClick={checkHealth}
                disabled={isCheckingHealth}
                className="inline-flex items-center px-4 py-2 border border-gray-300 text-sm font-medium rounded-md text-gray-700 bg-white hover:bg-gray-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isCheckingHealth ? (
                  <>
                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-gray-600 mr-2"></div>
                    Checking...
                  </>
                ) : (
                  <>
                    <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    System Health Check
                  </>
                )}
              </button>
            </div>
            
            {healthStatus && (
              <div className={`max-w-md mx-auto mt-4 p-4 rounded-lg border ${
                healthStatus.status === 'healthy' 
                  ? 'bg-green-50 border-green-200' 
                  : 'bg-red-50 border-red-200'
              }`}>
                <div className="flex items-center">
                  {healthStatus.status === 'healthy' ? (
                    <svg className="w-5 h-5 text-green-600 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  ) : (
                    <svg className="w-5 h-5 text-red-600 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  )}
                  <div>
                    <h4 className={`text-sm font-medium ${
                      healthStatus.status === 'healthy' ? 'text-green-900' : 'text-red-900'
                    }`}>
                      {healthStatus.status === 'healthy' ? 'System Healthy' : 'System Issues Detected'}
                    </h4>
                    <p className={`text-xs ${
                      healthStatus.status === 'healthy' ? 'text-green-700' : 'text-red-700'
                    }`}>
                      {healthStatus.message}
                    </p>
                    {healthStatus.endpoints && (
                      <div className="mt-2">
                        <p className="text-xs text-gray-600">Available endpoints:</p>
                        <ul className="text-xs text-gray-500">
                          {Object.entries(healthStatus.endpoints).map(([endpoint, description]) => (
                            <li key={endpoint}>{endpoint}: {description as string}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {healthStatus.features && (
                      <div className="mt-2">
                        <p className="text-xs text-gray-600">System features:</p>
                        <ul className="text-xs text-gray-500">
                          {Object.entries(healthStatus.features).map(([feature, status]) => (
                            <li key={feature} className="flex items-center">
                              <span className="w-2 h-2 bg-green-500 rounded-full mr-1"></span>
                              {feature}: {status as string}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
            
            <div className="mt-8">
              <h3 className="text-lg font-medium text-gray-900 mb-4">Features</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                <div className="bg-white p-4 rounded-lg shadow">
                  <h4 className="font-medium text-gray-900">Schema Migration</h4>
                  <p className="text-sm text-gray-600">
                    Automatically migrate table structures and relationships
                  </p>
                </div>
                <div className="bg-white p-4 rounded-lg shadow">
                  <h4 className="font-medium text-gray-900">Data Migration</h4>
                  <p className="text-sm text-gray-600">
                    UPSERT-based data transfer with conflict resolution
                  </p>
                </div>
                <div className="bg-white p-4 rounded-lg shadow">
                  <h4 className="font-medium text-gray-900">Progress Tracking</h4>
                  <p className="text-sm text-gray-600">
                    Real-time progress updates and error handling
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}