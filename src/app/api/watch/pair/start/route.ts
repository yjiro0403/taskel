import { NextResponse } from 'next/server';

import { handleApiError, jsonError } from '@/lib/api/errors';
import { parseJsonBody } from '@/lib/api/request';
import { isWatchSchemaMissingError, startWatchPairing } from '@/lib/server/watchPairing';
import { watchPairStartSchema } from '@/lib/validations/watch';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

export async function POST(req: Request) {
    try {
        const body = await parseJsonBody(req, watchPairStartSchema);
        const result = await startWatchPairing(body);
        return NextResponse.json(result, { status: 201, headers: NO_STORE });
    } catch (error) {
        if (isWatchSchemaMissingError(error)) {
            return jsonError('Watch pairing is not ready yet', 503);
        }
        return handleApiError('API Error in POST /api/watch/pair/start', error);
    }
}
