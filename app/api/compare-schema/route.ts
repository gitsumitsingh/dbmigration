import { NextRequest, NextResponse } from 'next/server';
import { SchemaComparer } from '@/lib/schema/compareSchema';
import { Schema } from '@/lib/types';

export async function POST(request: NextRequest) {
  try {
    const { sourceSchema, targetSchema }: { sourceSchema: Schema; targetSchema: Schema } = await request.json();

    const comparer = new SchemaComparer();
    const comparison = comparer.compare(sourceSchema, targetSchema);

    return NextResponse.json({ 
      comparison,
      summary: comparer.getSummary(comparison),
      hasChanges: comparer.hasChanges(comparison)
    });
  } catch (error) {
    console.error('Schema comparison error:', error);
    return NextResponse.json(
      { error: 'Failed to compare schemas' },
      { status: 500 }
    );
  }
}