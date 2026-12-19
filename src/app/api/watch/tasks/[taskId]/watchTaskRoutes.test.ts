import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Task } from '@/types';

const watchAuth = vi.hoisted(() => ({
    requireWatchUser: vi.fn<(req: Request) => Promise<string | null>>(),
}));
const watchDb = vi.hoisted(() => ({
    fetchWatchTask: vi.fn(),
    fetchWatchSections: vi.fn(),
    findWatchOccurrence: vi.fn(),
    startWatchTask: vi.fn(),
    completeWatchTask: vi.fn(),
    pauseWatchTask: vi.fn(),
    updateWatchChecklistItem: vi.fn(),
}));

vi.mock('@/lib/server/watchAuth', () => watchAuth);
vi.mock('@/lib/watch/db', () => watchDb);

import { GET as getDetail } from './route';
import { POST as postStart } from './start/route';
import { POST as postComplete } from './complete/route';
import { POST as postPause } from './pause/route';
import { PATCH as patchChecklist } from './checklist/route';

const USER = 'user-1';
const TASK_ID = '11111111-1111-4111-8111-111111111111';
const NEXT_ID = '22222222-2222-4222-8222-222222222222';
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function params(taskId = TASK_ID) {
    return { params: Promise.resolve({ taskId }) };
}

function post(path: string, body?: unknown) {
    return new Request(`http://localhost/api/watch/tasks/${TASK_ID}/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: body === undefined ? null : JSON.stringify(body),
    });
}

function task(overrides: Partial<Task> = {}): Task {
    return {
        id: TASK_ID,
        userId: USER,
        title: '資料作成',
        sectionId: 'section-1',
        date: '2026-12-19',
        status: 'open',
        estimatedMinutes: 30,
        actualMinutes: 0,
        order: 1,
        ...overrides,
    };
}

beforeEach(() => {
    Object.values(watchDb).forEach((fn) => fn.mockReset());
    watchAuth.requireWatchUser.mockReset();
    watchAuth.requireWatchUser.mockResolvedValue(USER);
});

describe('GET /api/watch/tasks/[taskId]', () => {
    it('401 / 不正IDは404', async () => {
        watchAuth.requireWatchUser.mockResolvedValue(null);
        expect((await getDetail(new Request('http://localhost/x'), params())).status).toBe(401);

        watchAuth.requireWatchUser.mockResolvedValue(USER);
        expect((await getDetail(new Request('http://localhost/x'), params('not-a-uuid'))).status).toBe(404);
    });

    it('実タスクの詳細をタスク JSON 直接で返す（checklist は text、memo は素の文字）', async () => {
        watchDb.fetchWatchTask.mockResolvedValue({
            task: task({
                memo: '**A社向け**の提案 3 枚',
                checklist: [{ id: 'item-1', name: '前回の議事録', checked: true }],
                scheduledStart: '10:31:00',
            }),
            rowUpdatedAt: '2026-12-19T00:00:00+00:00',
        });
        watchDb.fetchWatchSections.mockResolvedValue([
            { id: 'section-1', userId: USER, name: '午前', order: 0 },
        ]);

        const response = await getDetail(new Request('http://localhost/x'), params());
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({
            id: TASK_ID,
            title: '資料作成',
            scheduledStart: '10:31',
            memo: 'A社向けの提案 3 枚',
            checklist: [{ id: 'item-1', text: '前回の議事録', checked: true }],
            sectionName: '午前',
            isVirtual: false,
        });
    });

    it('仮想タスクは occurrenceDate で解決する（無ければ404）', async () => {
        watchDb.fetchWatchTask.mockResolvedValue(null);
        expect((await getDetail(new Request('http://localhost/x'), params())).status).toBe(404);

        watchDb.findWatchOccurrence.mockResolvedValue({
            task: task({ isVirtual: true, routineId: 'routine-1' }),
            sections: [],
        });
        const response = await getDetail(
            new Request('http://localhost/x?occurrenceDate=2026-12-19'),
            params()
        );
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({
            isVirtual: true,
            occurrenceDate: '2026-12-19',
            sectionName: null,
        });
        expect(watchDb.findWatchOccurrence).toHaveBeenCalledWith(USER, TASK_ID, '2026-12-19');
    });

    it('skipped の実タスクは404', async () => {
        watchDb.fetchWatchTask.mockResolvedValue({
            task: task({ status: 'skipped' }),
            rowUpdatedAt: 'x',
        });
        expect((await getDetail(new Request('http://localhost/x'), params())).status).toBe(404);
    });
});

describe('POST /api/watch/tasks/[taskId]/start', () => {
    it('開始成功は実体化後の id を直下に返す', async () => {
        watchDb.startWatchTask.mockResolvedValue({ outcome: 'started', id: TASK_ID, startedAt: 123 });
        const response = await postStart(post('start', { occurrenceDate: '2026-12-19' }), params());
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ id: TASK_ID, startedAt: 123 });
        expect(watchDb.startWatchTask).toHaveBeenCalledWith(USER, TASK_ID, '2026-12-19', expect.any(Number));
    });

    it('body 無しでも通る（実タスク）/ 既に実施中は冪等 200', async () => {
        watchDb.startWatchTask.mockResolvedValue({ outcome: 'already_running', id: TASK_ID });
        const response = await postStart(post('start'), params());
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ id: TASK_ID, startedAt: null });
    });

    it('開始できない状態は 409、見つからなければ 404', async () => {
        watchDb.startWatchTask.mockResolvedValue({ outcome: 'not_startable', id: TASK_ID, status: 'done' });
        expect((await postStart(post('start'), params())).status).toBe(409);
        watchDb.startWatchTask.mockResolvedValue({ outcome: 'not_found' });
        expect((await postStart(post('start'), params())).status).toBe(404);
    });
});

describe('POST /api/watch/tasks/[taskId]/complete', () => {
    it('完了して次へ: 1回の呼び出しで両方行い {id, nextId} を返す', async () => {
        watchDb.completeWatchTask.mockResolvedValue({ outcome: 'completed', id: TASK_ID });
        watchDb.startWatchTask.mockResolvedValue({ outcome: 'started', id: NEXT_ID, startedAt: 1 });

        const response = await postComplete(
            post('complete', { startNextId: NEXT_ID, startNextOccurrenceDate: '2026-12-19' }),
            params()
        );
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ id: TASK_ID, nextId: NEXT_ID });
        expect(watchDb.startWatchTask).toHaveBeenCalledWith(USER, NEXT_ID, '2026-12-19', expect.any(Number));
    });

    it('startNextId のみでも次の仮想タスクを今日の日付で解決する', async () => {
        watchDb.completeWatchTask.mockResolvedValue({ outcome: 'completed', id: TASK_ID });
        watchDb.startWatchTask.mockResolvedValue({ outcome: 'started', id: NEXT_ID, startedAt: 1 });

        await postComplete(post('complete', { startNextId: NEXT_ID }), params());
        const occurrenceArg = watchDb.startWatchTask.mock.calls[0][2];
        expect(occurrenceArg).toMatch(DATE_PATTERN);
    });

    it('再送（already_done）では次を開始しない（一時停止済みの次を勝手に再開しない）', async () => {
        watchDb.completeWatchTask.mockResolvedValue({ outcome: 'already_done', id: TASK_ID });
        const response = await postComplete(post('complete', { startNextId: NEXT_ID }), params());
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ id: TASK_ID, nextId: null });
        expect(watchDb.startWatchTask).not.toHaveBeenCalled();
    });

    it('次の開始に失敗しても完了は返す（nextId: null）', async () => {
        watchDb.completeWatchTask.mockResolvedValue({ outcome: 'completed', id: TASK_ID });
        watchDb.startWatchTask.mockResolvedValue({ outcome: 'not_startable', id: NEXT_ID, status: 'done' });
        const response = await postComplete(post('complete', { startNextId: NEXT_ID }), params());
        expect(await response.json()).toEqual({ id: TASK_ID, nextId: null });
    });

    it('完了対象が見つからなければ 404', async () => {
        watchDb.completeWatchTask.mockResolvedValue({ outcome: 'not_found' });
        expect((await postComplete(post('complete'), params())).status).toBe(404);
    });
});

describe('POST /api/watch/tasks/[taskId]/pause', () => {
    it('成功と already_open は 200 {id}', async () => {
        watchDb.pauseWatchTask.mockResolvedValue({ outcome: 'paused', id: TASK_ID });
        expect(await (await postPause(post('pause'), params())).json()).toEqual({ id: TASK_ID });

        watchDb.pauseWatchTask.mockResolvedValue({ outcome: 'already_open', id: TASK_ID });
        expect((await postPause(post('pause'), params())).status).toBe(200);
    });

    it('実施中でなければ 409', async () => {
        watchDb.pauseWatchTask.mockResolvedValue({ outcome: 'not_running', id: TASK_ID, status: 'done' });
        expect((await postPause(post('pause'), params())).status).toBe(409);
    });
});

describe('PATCH /api/watch/tasks/[taskId]/checklist', () => {
    function patch(body: unknown) {
        return new Request(`http://localhost/api/watch/tasks/${TASK_ID}/checklist`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
        });
    }

    it('更新後の checklist を {id, text, checked} で返す', async () => {
        watchDb.updateWatchChecklistItem.mockResolvedValue({
            outcome: 'ok',
            checklist: [{ id: 'item-1', name: '価格表', checked: true }],
        });
        const response = await patchChecklist(patch({ itemId: 'item-1', checked: true }), params());
        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({
            checklist: [{ id: 'item-1', text: '価格表', checked: true }],
        });
        expect(watchDb.updateWatchChecklistItem).toHaveBeenCalledWith(USER, TASK_ID, 'item-1', true, undefined);
    });

    it('仮想タスクは occurrenceDate を伝える', async () => {
        watchDb.updateWatchChecklistItem.mockResolvedValue({ outcome: 'ok', checklist: [] });
        await patchChecklist(patch({ itemId: 'item-1', checked: true, occurrenceDate: '2026-12-19' }), params());
        expect(watchDb.updateWatchChecklistItem).toHaveBeenCalledWith(USER, TASK_ID, 'item-1', true, '2026-12-19');
    });

    it('検証エラーは 400、項目・タスク不在は 404、競合は 409', async () => {
        expect((await patchChecklist(patch({ itemId: 'item-1' }), params())).status).toBe(400);

        watchDb.updateWatchChecklistItem.mockResolvedValue({ outcome: 'item_missing' });
        expect((await patchChecklist(patch({ itemId: 'x', checked: true }), params())).status).toBe(404);

        watchDb.updateWatchChecklistItem.mockResolvedValue({ outcome: 'task_missing' });
        expect((await patchChecklist(patch({ itemId: 'x', checked: true }), params())).status).toBe(404);

        watchDb.updateWatchChecklistItem.mockResolvedValue({ outcome: 'conflict' });
        expect((await patchChecklist(patch({ itemId: 'x', checked: true }), params())).status).toBe(409);
    });
});
