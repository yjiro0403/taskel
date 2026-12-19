import { describe, expect, it } from 'vitest';

import type { Task } from '@/types';
import { markdownToPlainText, toWatchChecklist, toWatchTaskDetail, toWatchTaskSummary } from './payload';

function task(overrides: Partial<Task> = {}): Task {
    return {
        id: 'task-1',
        userId: 'user-1',
        title: '資料作成',
        sectionId: 'section-1',
        date: '2026-12-19',
        status: 'open',
        estimatedMinutes: 30,
        actualMinutes: 5,
        order: 1,
        ...overrides,
    };
}

describe('toWatchTaskSummary', () => {
    it('契約どおりのフィールドを返す', () => {
        expect(toWatchTaskSummary(task({ startedAt: 123, routineId: 'routine-1', status: 'in_progress' }))).toEqual({
            id: 'task-1',
            title: '資料作成',
            status: 'in_progress',
            scheduledStart: null,
            estimatedMinutes: 30,
            actualMinutes: 5,
            startedAt: 123,
            isVirtual: false,
            routineId: 'routine-1',
        });
    });

    it('scheduledStart は Supabase の HH:mm:ss も HH:mm へ正規化する', () => {
        expect(toWatchTaskSummary(task({ scheduledStart: '18:30:00' })).scheduledStart).toBe('18:30');
        expect(toWatchTaskSummary(task({ scheduledStart: '8:05' })).scheduledStart).toBe('08:05');
    });

    it('仮想タスクには occurrenceDate を付加する', () => {
        const summary = toWatchTaskSummary(task({ isVirtual: true }));
        expect(summary.isVirtual).toBe(true);
        expect(summary.occurrenceDate).toBe('2026-12-19');
        expect(toWatchTaskSummary(task())).not.toHaveProperty('occurrenceDate');
    });
});

describe('toWatchChecklist / toWatchTaskDetail', () => {
    it('checklist は name を text に写し、memo は Markdown を外す', () => {
        const detail = toWatchTaskDetail(
            task({
                memo: '# 見出し\n**太字** と [リンク](https://example.com)',
                checklist: [{ id: 'item-1', name: '前回の議事録', checked: true }],
            }),
            '午前'
        );
        expect(detail.checklist).toEqual([{ id: 'item-1', text: '前回の議事録', checked: true }]);
        expect(detail.memo).toBe('見出し\n太字 と リンク');
        expect(detail.sectionName).toBe('午前');
    });

    it('memo・checklist が無ければ null / []', () => {
        const detail = toWatchTaskDetail(task(), null);
        expect(detail.memo).toBeNull();
        expect(detail.checklist).toEqual([]);
        expect(detail.sectionName).toBeNull();
    });

    it('toWatchChecklist は undefined を空配列にする', () => {
        expect(toWatchChecklist(undefined)).toEqual([]);
    });
});

describe('markdownToPlainText', () => {
    it('リスト・引用・コード・画像の記法を外して本文を残す', () => {
        const input = [
            '## 持ち物',
            '',
            '- [x] 価格表',
            '1. 提案書 3 枚',
            '> 注意: ~~旧版~~ `v2` を使う',
            '',
            '```ts',
            'const x = 1;',
            '```',
            '![図](https://example.com/a.png)',
            '---',
        ].join('\n');

        expect(markdownToPlainText(input)).toBe(
            ['持ち物', '', '価格表', '提案書 3 枚', '注意: 旧版 v2 を使う', '', 'const x = 1;', '図'].join('\n')
        );
    });

    it('記法のないテキストはそのまま', () => {
        expect(markdownToPlainText('バスに乗る 10:31')).toBe('バスに乗る 10:31');
    });
});
