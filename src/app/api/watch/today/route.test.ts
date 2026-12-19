import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Task } from '@/types';

const watchAuth = vi.hoisted(() => ({
    requireWatchUser: vi.fn<(req: Request) => Promise<string | null>>(),
}));
const watchDb = vi.hoisted(() => ({
    fetchWatchDayContext: vi.fn(),
}));

vi.mock('@/lib/server/watchAuth', () => watchAuth);
vi.mock('@/lib/watch/db', () => watchDb);

import { GET } from './route';

const USER = 'user-1';

function task(overrides: Partial<Task> = {}): Task {
    return {
        id: overrides.id ?? crypto.randomUUID(),
        userId: USER,
        title: 'タスク',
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
    watchAuth.requireWatchUser.mockReset();
    watchDb.fetchWatchDayContext.mockReset();
    watchAuth.requireWatchUser.mockResolvedValue(USER);
    watchDb.fetchWatchDayContext.mockResolvedValue({ tasks: [], routines: [], sections: [] });
});

describe('GET /api/watch/today', () => {
    it('端末秘密が無効なら 401', async () => {
        watchAuth.requireWatchUser.mockResolvedValue(null);
        const response = await GET(new Request('http://localhost/api/watch/today'));
        expect(response.status).toBe(401);
        expect(watchDb.fetchWatchDayContext).not.toHaveBeenCalled();
    });

    it('date 形式が不正なら 400', async () => {
        const response = await GET(new Request('http://localhost/api/watch/today?date=19-12-2026'));
        expect(response.status).toBe(400);
    });

    it('契約どおり {today, serverNow, running, open, done} を返す', async () => {
        const running = task({
            title: 'メール返信',
            status: 'in_progress',
            startedAt: 1_000,
            scheduledStart: '09:50:00',
        });
        const open = task({ title: '資料作成' });
        const done = task({ title: '朝会', status: 'done' });
        watchDb.fetchWatchDayContext.mockResolvedValue({
            tasks: [running, open, done],
            routines: [],
            sections: [{ id: 'section-1', userId: USER, name: '午前', startTime: '06:00', order: 0 }],
        });

        const before = Date.now();
        const response = await GET(new Request('http://localhost/api/watch/today?date=2026-12-19'));
        expect(response.status).toBe(200);
        const body = await response.json();

        expect(body.today).toBe('2026-12-19');
        expect(body.serverNow).toBeGreaterThanOrEqual(before);
        expect(watchDb.fetchWatchDayContext).toHaveBeenCalledWith(USER, '2026-12-19');

        expect(body.running).toEqual([
            {
                id: running.id,
                title: 'メール返信',
                status: 'in_progress',
                scheduledStart: '09:50',
                estimatedMinutes: 30,
                actualMinutes: 0,
                startedAt: 1_000,
                isVirtual: false,
                routineId: null,
            },
        ]);
        expect(body.open.map((entry: { title: string }) => entry.title)).toEqual(['資料作成']);
        expect(body.done.map((entry: { title: string }) => entry.title)).toEqual(['朝会']);
    });

    it('仮想タスクには occurrenceDate が付く', async () => {
        watchDb.fetchWatchDayContext.mockResolvedValue({
            tasks: [],
            routines: [
                {
                    id: 'a3a4a5a6-0000-4000-8000-00000000000a',
                    userId: USER,
                    title: '朝のストレッチ',
                    frequency: 'daily',
                    startDate: '2026-01-01',
                    nextRun: '2026-01-01',
                    sectionId: 'section-1',
                    estimatedMinutes: 15,
                    active: true,
                },
            ],
            sections: [{ id: 'section-1', userId: USER, name: '午前', startTime: '06:00', order: 0 }],
        });

        const response = await GET(new Request('http://localhost/api/watch/today?date=2026-12-19'));
        const body = await response.json();
        expect(body.open).toHaveLength(1);
        expect(body.open[0]).toMatchObject({ isVirtual: true, occurrenceDate: '2026-12-19' });
    });
});
