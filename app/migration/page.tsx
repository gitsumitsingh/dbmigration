import { MigrationWizard } from './components/MigrationWizard';

export default function MigrationPage() {
  return (
    <div className="px-4 py-6 sm:px-0">
      <div className="max-w-4xl mx-auto">
        <div className="mb-8">
          <h2 className="text-2xl font-bold text-gray-900 mb-2">Database Migration</h2>
          <p className="text-gray-600">
            Migrate your database from PostgreSQL or SQL Server to PostgreSQL.
          </p>
        </div>
        
        <MigrationWizard />
      </div>
    </div>
  );
}