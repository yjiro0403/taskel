import { NextResponse } from 'next/server';

import { fetchWatchRingingAlarms } from '@/lib/alarms/watchRinging';
import { handleApiError, jsonError } from '@/lib/api/errors';
import { requireWatchUser } from '@/lib/server/watchAuth';
import { isWatchSchemaMissingError } from '@/lib/server/watchPairing';
import { createAdminClient } from '@/lib/supabase/admin';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

/**
 * 腕時計が起動・復帰したときに鳴動中アラームを取り直す（FCM 取りこぼし対策）。
 * 認証は X-Taskel-Device-Secret（watch_pairings、解除済みは 401）。
 */
export async function GET(req: Request) {
    try {
        const userId = await requireWatchUser(req);
        if (!userId) {
            return jsonError('Unauthorized', 401);
        }

        const admin = createAdminClient();
        const alarms = await fetchWatchRingingAlarms(admin, userId);
        return NextResponse.json({ alarms }, { status: 200, headers: NO_STORE });
    } catch (error) {
        if (isWatchSchemaMissingError(error)) {
            return jsonError('Watch pairing is not ready yet', 503);
        }
        return handleApiError('API Error in GET /api/watch/alarms/ringing', error);
    }
}
