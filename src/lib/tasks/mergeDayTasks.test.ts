import { describe, expect, it } from 'vitest';

import type { Routine, Task } from '@/types';
import { mergeDayTasks } from './mergeDayTasks';
import { createVirtualRoutineTaskId } from './virtualTask';

const DATE = '2026-12-19'; // 土曜日

function task(overrides: Partial<Task> = {}): Task {
    return {
        id: overrides.id ?? crypto.randomUUID(),
        userId: 'user-1',
        title: 'タスク',
        sectionId: 'section-1',
        date: DATE,
        status: 'open',
        estimatedMinutes: 10,
        actualMinutes: 0,
        order: 1,
        ...overrides,
    };
}

function routine(overrides: Partial<Routine> = {}): Routine {
    return {
        id: overrides.id ?? crypto.randomUUID(),
        userId: 'user-1',
        title: '朝のストレッチ',
        frequency: 'daily',
        startDate: '2026-01-01',
        nextRun: '2026-01-01',
        sectionId: 'section-1',
        estimatedMinutes: 15,
        active: true,
        ...overrides,
    };
}

describe('mergeDayTasks', () => {
    it('その日に出現するルーチンを決定的IDの仮想タスクとして合成する', () => {
        const r = routine({ startTime: '07:00', memo: 'メモ', tags: ['health'] });
        const merged = mergeDayTasks({ tasks: [], routines: [r], date: DATE });

        expect(merged).toHaveLength(1);
        expect(merged[0]).toMatchObject({
            id: createVirtualRoutineTaskId(r.id, DATE),
            title: '朝のストレッチ',
            status: 'open',
            isVirtual: true,
            routineId: r.id,
            date: DATE,
            scheduledStart: '07:00',
            estimatedMinutes: 15,
            memo: 'メモ',
        });
    });

    it('実体化済み（決定的ID or routineId+date 一致）のルーチンは合成しない', () => {
        const r1 = routine();
        const r2 = routine();
        const materialized = task({ id: createVirtualRoutineTaskId(r1.id, DATE), routineId: r1.id, status: 'done' });
        const legacyTwin = task({ routineId: r2.id });
        const merged = mergeDayTasks({ tasks: [materialized, legacyTwin], routines: [r1, r2], date: DATE });

        expect(merged.filter((entry) => entry.isVirtual)).toHaveLength(0);
        expect(merged).toHaveLength(2);
    });

    it('skipped の実体行は再生成を抑止しつつ結果からも除く', () => {
        const r = routine();
        const skipped = task({ id: createVirtualRoutineTaskId(r.id, DATE), routineId: r.id, status: 'skipped' });
        const merged = mergeDayTasks({ tasks: [skipped], routines: [r], date: DATE });
        expect(merged).toHaveLength(0);
    });

    it('非 active・出現しない日付のルーチンは合成しない', () => {
        const inactive = routine({ active: false });
        const future = routine({ startDate: '2027-01-01', nextRun: '2027-01-01' });
        const merged = mergeDayTasks({ tasks: [], routines: [inactive, future], date: DATE });
        expect(merged).toHaveLength(0);
    });

    it('order は同セクション内の最大 order + 1 を振る', () => {
        const peer = task({ sectionId: 'section-1', order: 7 });
        const r = routine({ sectionId: 'section-1' });
        const merged = mergeDayTasks({ tasks: [peer], routines: [r], date: DATE });
        const virtual = merged.find((entry) => entry.isVirtual);
        expect(virtual?.order).toBe(8);
    });

    it('別日付のタスクは対象外（実施中でも date で絞る）', () => {
        const otherDay = task({ date: '2026-12-18', status: 'in_progress' });
        const merged = mergeDayTasks({ tasks: [otherDay], routines: [], date: DATE });
        expect(merged).toHaveLength(0);
    });
});
