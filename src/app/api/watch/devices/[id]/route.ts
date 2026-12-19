import { NextResponse } from 'next/server';

import { requireAuth } from '@/lib/api/auth';
import { handleApiError, jsonError } from '@/lib/api/errors';
import {
    isCrossOriginRequest,
    isWatchSchemaMissingError,
    unlinkPairedWatch,
} from '@/lib/server/watchPairing';
import { watchUuidSchema } from '@/lib/validations/watch';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

export async function DELETE(
    req: Request,
    context: { params: Promise<{ id: string }> }
) {
    try {
        if (isCrossOriginRequest(req)) {
            return NextResponse.json({ error: 'Forbidden', code: 'FORBIDDEN' }, { status: 403, headers: NO_STORE });
        }

        const user = await requireAuth();
        const { id } = await context.params;
        const parsedId = watchUuidSchema.safeParse(id);
        if (!parsedId.success) {
            return NextResponse.json({ error: 'Invalid watch device id' }, { status: 400, headers: NO_STORE });
        }

        const removed = await unlinkPairedWatch(user.id, parsedId.data);
        if (!removed) {
            return NextResponse.json({ error: 'Watch device not found' }, { status: 404, headers: NO_STORE });
        }

        return NextResponse.json({ ok: true, id: removed.id }, { status: 200, headers: NO_STORE });
    } catch (error) {
        if (isWatchSchemaMissingError(error)) {
            return jsonError('Watch pairing is not ready yet', 503);
        }
        return handleApiError('API Error in DELETE /api/watch/devices/[id]', error);
    }
}
