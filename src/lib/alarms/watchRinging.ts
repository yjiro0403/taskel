import type { SupabaseClient } from '@supabase/supabase-js';

import { listRingingAlarms } from '@/lib/alarms/ringing';
import { mapAlarm } from '@/lib/supabase/mappers';
import type { Alarm } from '@/types';
import type { Database } from '@/types/supabase';

/** GET /api/watch/alarms/ringing が返す 1 件分。時刻は epoch ms。 */
export interface WatchRingingAlarm {
    id: string;
    label: string;
    taskTitle: string;
    fireAt: number;
    ringingAt: number;
    /** スヌーズの分数。時計はこれで snooze の fireAt を計算する（既定 5）。 */
    snoozeMinutes: number;
}

export function toWatchRingingAlarm(alarm: Alarm, titles: Map<string, string>): WatchRingingAlarm {
    return {
        id: alarm.id,
        label: alarm.label ?? '',
        taskTitle: (alarm.taskId ? titles.get(alarm.taskId) : undefined) ?? '',
        fireAt: alarm.fireAt,
        ringingAt: alarm.ringingAt ?? 0,
        snoozeMinutes: alarm.snoozeMinutes,
    };
}

/**
 * 腕時計の「鳴動中の取り直し」用に、鳴動中アラームをタスク名付きで返す。
 * service_role で読むため、必ず認証済みの userId で絞る。
 */
export async function fetchWatchRingingAlarms(
    admin: SupabaseClient<Database>,
    userId: string
): Promise<WatchRingingAlarm[]> {
    const { data, error } = await admin
        .from('alarms')
        .select('*')
        .eq('user_id', userId)
        .eq('status', 'scheduled')
        .not('ringing_at', 'is', null);
    if (error) {
        throw error;
    }

    const ringing = listRingingAlarms((data ?? []).map(mapAlarm));

    const taskIds = [
        ...new Set(ringing.map((alarm) => alarm.taskId).filter((id): id is string => Boolean(id))),
    ];
    const titles = new Map<string, string>();
    if (taskIds.length > 0) {
        const { data: tasks, error: taskError } = await admin
            .from('tasks')
            .select('id, title')
            .in('id', taskIds);
        if (taskError) {
            throw taskError;
        }
        for (const task of tasks ?? []) {
            titles.set(task.id, task.title);
        }
    }

    return ringing.map((alarm) => toWatchRingingAlarm(alarm, titles));
}
