'use client';

import { useState } from 'react';
import { DatabaseConnectionForm } from './DatabaseConnectionForm';
import { SchemaSelection } from './SchemaSelection';
import { MigrationProgress } from './MigrationProgress';
import { DatabaseConnection, Table } from '@/lib/types';

type Step = 'connections' | 'schema' | 'migration' | 'complete';

export function MigrationWizard() {
  const [currentStep, setCurrentStep] = useState<Step>('connections');
  const [sourceConnection, setSourceConnection] = useState<DatabaseConnection | null>(null);
  const [targetConnection, setTargetConnection] = useState<DatabaseConnection | null>(null);
  const [sourceType, setSourceType] = useState<'postgres' | 'mssql'>('postgres');
  const [selectedTables, setSelectedTables] = useState<Table[]>([]);

  const handleConnectionsSubmit = (
    source: DatabaseConnection,
    target: DatabaseConnection,
    type: 'postgres' | 'mssql'
  ) => {
    setSourceConnection(source);
    setTargetConnection(target);
    setSourceType(type);
    setCurrentStep('schema');
  };

  const handleSchemaSubmit = (tables: Table[]) => {
    setSelectedTables(tables);
    setCurrentStep('migration');
  };

  const handleMigrationStart = () => {
    // Handle migration start
  };

  const handleMigrationComplete = () => {
    setCurrentStep('complete');
  };

  const handleStartOver = () => {
    setCurrentStep('connections');
    setSourceConnection(null);
    setTargetConnection(null);
    setSelectedTables([]);
  };

  const steps = [
    { key: 'connections', name: 'Database Connections', status: getStepStatus('connections') },
    { key: 'schema', name: 'Schema Selection', status: getStepStatus('schema') },
    { key: 'migration', name: 'Migration Progress', status: getStepStatus('migration') },
    { key: 'complete', name: 'Complete', status: getStepStatus('complete') },
  ];

  function getStepStatus(step: string) {
    const stepOrder = ['connections', 'schema', 'migration', 'complete'];
    const currentIndex = stepOrder.indexOf(currentStep);
    const stepIndex = stepOrder.indexOf(step);

    if (stepIndex < currentIndex) return 'completed';
    if (stepIndex === currentIndex) return 'current';
    return 'upcoming';
  }

  return (
    <div className="bg-white shadow rounded-lg">
      {/* Step indicator */}
      <div className="px-6 py-4 border-b border-gray-200">
        <nav className="flex space-x-8">
          {steps.map((step, stepIndex) => (
            <div
              key={step.key}
              className={`flex items-center space-x-2 ${
                step.status === 'current'
                  ? 'text-indigo-600'
                  : step.status === 'completed'
                  ? 'text-green-600'
                  : 'text-gray-400'
              }`}
            >
              <div
                className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-medium ${
                  step.status === 'current'
                    ? 'bg-indigo-600 text-white'
                    : step.status === 'completed'
                    ? 'bg-green-600 text-white'
                    : 'bg-gray-200 text-gray-600'
                }`}
              >
                {step.status === 'completed' ? '✓' : stepIndex + 1}
              </div>
              <span className="text-sm font-medium">{step.name}</span>
            </div>
          ))}
        </nav>
      </div>

      {/* Step content */}
      <div className="px-6 py-8">
        {currentStep === 'connections' && (
          <DatabaseConnectionForm
            onSubmit={handleConnectionsSubmit}
            sourceConnection={sourceConnection}
            targetConnection={targetConnection}
            sourceType={sourceType}
          />
        )}

        {currentStep === 'schema' && sourceConnection && targetConnection && (
          <SchemaSelection
            sourceConnection={sourceConnection}
            targetConnection={targetConnection}
            sourceType={sourceType}
            onSubmit={handleSchemaSubmit}
            onBack={() => setCurrentStep('connections')}
          />
        )}

        {currentStep === 'migration' && sourceConnection && targetConnection && (
          <MigrationProgress
            sourceConnection={sourceConnection}
            targetConnection={targetConnection}
            sourceType={sourceType}
            selectedTables={selectedTables}
            onMigrationStart={handleMigrationStart}
            onComplete={handleMigrationComplete}
            onBack={() => setCurrentStep('schema')}
          />
        )}

        {currentStep === 'complete' && (
          <div className="text-center py-8">
            <div className="w-16 h-16 mx-auto mb-4 bg-green-100 rounded-full flex items-center justify-center">
              <svg className="w-8 h-8 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
            </div>
            <h3 className="text-lg font-medium text-gray-900 mb-2">Migration Complete!</h3>
            <p className="text-gray-600 mb-6">Your database migration has been completed successfully.</p>
            <button
              onClick={handleStartOver}
              className="inline-flex items-center px-4 py-2 border border-transparent text-sm font-medium rounded-md text-white bg-indigo-600 hover:bg-indigo-700"
            >
              Start New Migration
            </button>
          </div>
        )}
      </div>
    </div>
  );
}