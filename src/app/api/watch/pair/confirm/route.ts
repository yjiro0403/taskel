import { NextResponse } from 'next/server';

import { requireAuth } from '@/lib/api/auth';
import { handleApiError, jsonError } from '@/lib/api/errors';
import { parseJsonBody } from '@/lib/api/request';
import {
    confirmWatchPairing,
    isCrossOriginRequest,
    isWatchSchemaMissingError,
} from '@/lib/server/watchPairing';
import { watchPairConfirmSchema } from '@/lib/validations/watch';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

export async function POST(req: Request) {
    try {
        if (isCrossOriginRequest(req)) {
            return NextResponse.json({ error: 'Forbidden', code: 'FORBIDDEN' }, { status: 403, headers: NO_STORE });
        }

        const user = await requireAuth();
        const { userCode } = await parseJsonBody(req, watchPairConfirmSchema);
        const result = await confirmWatchPairing(user.id, userCode);

        if (result.status === 'approved') {
            return NextResponse.json(
                {
                    pairingId: result.pairingId,
                    deviceName: result.deviceName,
                    approvedAt: result.approvedAt,
                },
                { status: 200, headers: NO_STORE }
            );
        }

        if (result.status === 'invalid_code') {
            return NextResponse.json(
                {
                    error: 'Invalid or expired pairing code',
                    code: 'INVALID_CODE',
                    remainingAttempts: result.remainingAttempts,
                },
                { status: 400, headers: NO_STORE }
            );
        }

        if (result.status === 'rate_limited') {
            return NextResponse.json(
                {
                    error: 'Too many attempts. Please wait a minute and try again.',
                    code: 'RATE_LIMITED',
                    retryAfterSeconds: result.retryAfterSeconds,
                },
                {
                    status: 429,
                    headers: {
                        ...NO_STORE,
                        'Retry-After': String(result.retryAfterSeconds),
                    },
                }
            );
        }

        return NextResponse.json(
            {
                error: 'Too many failed attempts. Please try again later.',
                code: 'LOCKED',
                retryAfterSeconds: result.retryAfterSeconds,
                lockedUntil: result.lockedUntil,
            },
            {
                status: 429,
                headers: {
                    ...NO_STORE,
                    'Retry-After': String(result.retryAfterSeconds),
                },
            }
        );
    } catch (error) {
        if (isWatchSchemaMissingError(error)) {
            return jsonError('Watch pairing is not ready yet', 503);
        }
        return handleApiError('API Error in POST /api/watch/pair/confirm', error);
    }
}
