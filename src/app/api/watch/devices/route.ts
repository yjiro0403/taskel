import { NextResponse } from 'next/server';

import { requireAuth } from '@/lib/api/auth';
import { handleApiError } from '@/lib/api/errors';
import { listPairedWatches } from '@/lib/server/watchPairing';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

export async function GET() {
    try {
        const user = await requireAuth();
        const result = await listPairedWatches(user.id);
        return NextResponse.json(result, { status: 200, headers: NO_STORE });
    } catch (error) {
        return handleApiError('API Error in GET /api/watch/devices', error);
    }
}
