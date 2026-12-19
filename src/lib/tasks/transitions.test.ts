import { describe, expect, it } from 'vitest';

import type { Task } from '@/types';
import {
    buildCompleteTransition,
    buildPauseTransition,
    buildStartTransition,
    elapsedWholeMinutes,
} from './transitions';

const MINUTE = 60_000;

function runningTask(overrides: Partial<Task> = {}): Task {
    return {
        id: 'task-1',
        userId: 'user-1',
        title: 'メール返信',
        sectionId: 'section-1',
        date: '2026-12-19',
        status: 'in_progress',
        estimatedMinutes: 30,
        actualMinutes: 10,
        startedAt: 1_000_000_000,
        order: 1,
        ...overrides,
    };
}

describe('elapsedWholeMinutes', () => {
    it('Web の停止処理と同じ四捨五入をする', () => {
        const start = 1_000_000_000;
        expect(elapsedWholeMinutes(start, start + 12 * MINUTE + 29_000)).toBe(12);
        expect(elapsedWholeMinutes(start, start + 12 * MINUTE + 31_000)).toBe(13);
    });

    it('時計ずれで負になっても 0 に切り上げる', () => {
        expect(elapsedWholeMinutes(1_000_000_000, 999_000_000)).toBe(0);
    });
});

describe('buildStartTransition', () => {
    it('open のタスクを in_progress にしてランを開始する', () => {
        const now = 1_000_000_000;
        expect(buildStartTransition({ status: 'open' }, now)).toEqual({
            status: 'in_progress',
            startedAt: now,
            actorSince: now,
            segmentAiMinutes: 0,
        });
    });

    it('既に実施中なら null（何もしない）', () => {
        expect(buildStartTransition({ status: 'in_progress' }, 1)).toBeNull();
    });
});

describe('buildCompleteTransition', () => {
    it('実施中タスクは経過分を actualMinutes に畳み込んで done にする', () => {
        const start = 1_000_000_000;
        const now = start + 12 * MINUTE;
        const update = buildCompleteTransition(runningTask({ startedAt: start, actualMinutes: 10 }), now);
        expect(update).toMatchObject({
            status: 'done',
            startedAt: undefined,
            actualMinutes: 22,
            completedAt: now,
            segmentAiMinutes: 0,
            actorSince: undefined,
        });
    });

    it('実施中でないタスクは completedAt だけ付けて done にする', () => {
        const now = 1_000_000_000;
        expect(buildCompleteTransition(runningTask({ status: 'open', startedAt: undefined }), now)).toEqual({
            status: 'done',
            completedAt: now,
        });
    });

    it('AI ランの分は aiMinutes に分配される（closedRunFields 連携）', () => {
        const start = 1_000_000_000;
        const now = start + 5 * MINUTE;
        const update = buildCompleteTransition(
            runningTask({ startedAt: start, actualMinutes: 0, workActor: 'ai', actorSince: start }),
            now
        );
        expect(update.actualMinutes).toBe(5);
        expect(update.aiMinutes).toBe(5);
    });
});

describe('buildPauseTransition', () => {
    it('実施中タスクを open に戻して経過分を足す', () => {
        const start = 1_000_000_000;
        const now = start + 8 * MINUTE;
        const update = buildPauseTransition(runningTask({ startedAt: start, actualMinutes: 2 }), now);
        expect(update).toMatchObject({
            status: 'open',
            startedAt: undefined,
            actualMinutes: 10,
            segmentAiMinutes: 0,
            actorSince: undefined,
        });
        expect(update).not.toHaveProperty('completedAt');
    });

    it('実施中でなければ null', () => {
        expect(buildPauseTransition(runningTask({ status: 'open', startedAt: undefined }), 1)).toBeNull();
        expect(buildPauseTransition(runningTask({ startedAt: undefined }), 1)).toBeNull();
    });
});
