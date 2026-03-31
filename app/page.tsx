import Link from 'next/link';

export default function HomePage() {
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
            <Link
              href="/migration"
              className="inline-flex items-center px-6 py-3 border border-transparent text-base font-medium rounded-md text-white bg-indigo-600 hover:bg-indigo-700 transition-colors"
            >
              Start New Migration
            </Link>
            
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