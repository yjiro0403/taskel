import { NextResponse } from 'next/server';

import { handleApiError, jsonError } from '@/lib/api/errors';
import { todayInTimeZone } from '@/lib/mcp/dates';
import { requireWatchUser } from '@/lib/server/watchAuth';
import { WATCH_DATE_PATTERN } from '@/lib/validations/watch';
import { fetchWatchDayContext } from '@/lib/watch/db';
import { toWatchTaskSummary } from '@/lib/watch/payload';
import { buildWatchTodayBuckets, DEFAULT_WATCH_TIME_ZONE } from '@/lib/watch/today';

/**
 * S-01 今日のタスク一覧（F-01 / F-02）。
 * running は別日付の実施中も含む。open / done は Web の一覧と同じ並び。
 */
export async function GET(req: Request) {
    try {
        const userId = await requireWatchUser(req);
        if (!userId) {
            return jsonError('Unauthorized', 401);
        }

        const dateParam = new URL(req.url).searchParams.get('date');
        if (dateParam !== null && !WATCH_DATE_PATTERN.test(dateParam)) {
            return jsonError('date must be YYYY-MM-DD', 400);
        }
        const today = dateParam ?? todayInTimeZone(DEFAULT_WATCH_TIME_ZONE);

        const context = await fetchWatchDayContext(userId, today);
        const buckets = buildWatchTodayBuckets({ ...context, today });

        return NextResponse.json({
            today,
            serverNow: Date.now(),
            running: buckets.running.map(toWatchTaskSummary),
            open: buckets.open.map(toWatchTaskSummary),
            done: buckets.done.map(toWatchTaskSummary),
        });
    } catch (error) {
        return handleApiError('API Error in GET /api/watch/today', error);
    }
}
