import { NextResponse } from 'next/server';

import { handleApiError, jsonError } from '@/lib/api/errors';
import { requireWatchUser } from '@/lib/server/watchAuth';
import { WATCH_DATE_PATTERN, watchUuidSchema } from '@/lib/validations/watch';
import { fetchWatchSections, fetchWatchTask, findWatchOccurrence } from '@/lib/watch/db';
import { toWatchTaskDetail } from '@/lib/watch/payload';
import type { Section, Task } from '@/types';

function sectionNameOf(sections: Section[], task: Task): string | null {
    return sections.find((section) => section.id === task.sectionId)?.name ?? null;
}

/**
 * S-02 / S-03 タスク詳細（F-06）。レスポンスはタスク JSON を直接返す。
 * 未実体化の仮想タスクは ?occurrenceDate=YYYY-MM-DD を付けて引く。
 */
export async function GET(
    req: Request,
    { params }: { params: Promise<{ taskId: string }> }
) {
    try {
        const userId = await requireWatchUser(req);
        if (!userId) {
            return jsonError('Unauthorized', 401);
        }

        const { taskId } = await params;
        if (!watchUuidSchema.safeParse(taskId).success) {
            return jsonError('Task not found', 404);
        }

        const occurrenceDate = new URL(req.url).searchParams.get('occurrenceDate');
        if (occurrenceDate !== null && !WATCH_DATE_PATTERN.test(occurrenceDate)) {
            return jsonError('occurrenceDate must be YYYY-MM-DD', 400);
        }

        const existing = await fetchWatchTask(userId, taskId);
        if (existing) {
            if (existing.task.status === 'skipped') {
                return jsonError('Task not found', 404);
            }
            const sections = await fetchWatchSections(userId);
            return NextResponse.json(toWatchTaskDetail(existing.task, sectionNameOf(sections, existing.task)));
        }

        if (!occurrenceDate) {
            return jsonError('Task not found', 404);
        }
        const occurrence = await findWatchOccurrence(userId, taskId, occurrenceDate);
        if (!occurrence) {
            return jsonError('Task not found', 404);
        }
        return NextResponse.json(
            toWatchTaskDetail(occurrence.task, sectionNameOf(occurrence.sections, occurrence.task))
        );
    } catch (error) {
        return handleApiError('API Error in GET /api/watch/tasks/[taskId]', error);
    }
}
