import { describe, expect, it } from 'vitest';

import type { Routine, Section, Task } from '@/types';
import { buildWatchTodayBuckets } from './today';

const TODAY = '2026-12-19';

function task(overrides: Partial<Task> = {}): Task {
    return {
        id: overrides.id ?? crypto.randomUUID(),
        userId: 'user-1',
        title: 'タスク',
        sectionId: 'section-am',
        date: TODAY,
        status: 'open',
        estimatedMinutes: 10,
        actualMinutes: 0,
        order: 1,
        ...overrides,
    };
}

const sections: Section[] = [
    { id: 'section-am', userId: 'user-1', name: '午前', startTime: '06:00', order: 0 },
    { id: 'section-pm', userId: 'user-1', name: '午後', startTime: '13:00', order: 1 },
];

describe('buildWatchTodayBuckets', () => {
    it('実施中は別日付も含めて開始が古い順に返す', () => {
        const todayRunning = task({ title: '今日の実施中', status: 'in_progress', startedAt: 2_000 });
        const otherDayRunning = task({ title: '昨日から実施中', date: '2026-12-18', status: 'in_progress', startedAt: 1_000 });
        const buckets = buildWatchTodayBuckets({
            tasks: [todayRunning, otherDayRunning],
            routines: [],
            sections,
            today: TODAY,
        });

        expect(buckets.running.map((entry) => entry.title)).toEqual(['昨日から実施中', '今日の実施中']);
        expect(buckets.open).toEqual([]);
        expect(buckets.done).toEqual([]);
    });

    it('open / done は Web と同じ並び（セクション順 → 予定時刻 → order）', () => {
        const bus = task({ title: 'バスに乗る', sectionId: 'section-am', scheduledStart: '10:31' });
        const mail = task({ title: 'メール返信', sectionId: 'section-am', scheduledStart: '09:00' });
        const docs = task({ title: '資料作成', sectionId: 'section-pm', order: 1 });
        const doneTask = task({ title: '朝のストレッチ', sectionId: 'section-am', status: 'done' });
        const buckets = buildWatchTodayBuckets({
            tasks: [docs, bus, doneTask, mail],
            routines: [],
            sections,
            today: TODAY,
        });

        expect(buckets.open.map((entry) => entry.title)).toEqual(['メール返信', 'バスに乗る', '資料作成']);
        expect(buckets.done.map((entry) => entry.title)).toEqual(['朝のストレッチ']);
    });

    it('ルーチンの仮想タスクも open に含める', () => {
        const routine: Routine = {
            id: 'routine-1',
            userId: 'user-1',
            title: '朝のストレッチ',
            frequency: 'daily',
            startDate: '2026-01-01',
            nextRun: '2026-01-01',
            sectionId: 'section-am',
            estimatedMinutes: 15,
            active: true,
        };
        const buckets = buildWatchTodayBuckets({ tasks: [], routines: [routine], sections, today: TODAY });
        expect(buckets.open).toHaveLength(1);
        expect(buckets.open[0]).toMatchObject({ title: '朝のストレッチ', isVirtual: true });
    });

    it('セクション未解決のタスクも末尾に補完して落とさない', () => {
        const orphan = task({ title: 'セクション無し', sectionId: '' });
        const normal = task({ title: '午前のタスク', sectionId: 'section-am' });
        const buckets = buildWatchTodayBuckets({ tasks: [orphan, normal], routines: [], sections, today: TODAY });
        expect(buckets.open.map((entry) => entry.title)).toEqual(['午前のタスク', 'セクション無し']);
    });

    it('skipped は出さない', () => {
        const skipped = task({ status: 'skipped' });
        const buckets = buildWatchTodayBuckets({ tasks: [skipped], routines: [], sections, today: TODAY });
        expect(buckets.open).toEqual([]);
        expect(buckets.done).toEqual([]);
    });
});
