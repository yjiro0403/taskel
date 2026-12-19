import { NextResponse } from 'next/server';

import { handleApiError, jsonError } from '@/lib/api/errors';
import { getWatchPairingStatus, isWatchSchemaMissingError } from '@/lib/server/watchPairing';
import { watchUuidSchema } from '@/lib/validations/watch';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

export async function GET(req: Request) {
    try {
        const rawId = new URL(req.url).searchParams.get('id');
        const parsedId = watchUuidSchema.safeParse(rawId);
        if (!parsedId.success) {
            return NextResponse.json({ error: 'Invalid pairing id' }, { status: 400, headers: NO_STORE });
        }

        const state = await getWatchPairingStatus(parsedId.data);
        return NextResponse.json({ state }, { status: 200, headers: NO_STORE });
    } catch (error) {
        if (isWatchSchemaMissingError(error)) {
            return jsonError('Watch pairing is not ready yet', 503);
        }
        return handleApiError('API Error in GET /api/watch/pair/status', error);
    }
}
