import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@/lib/api/errors';

const authModule = vi.hoisted(() => ({ requireAuth: vi.fn() }));
const adminModule = vi.hoisted(() => ({ createAdminClient: vi.fn() }));

vi.mock('@/lib/api/auth', () => authModule);
vi.mock('@/lib/supabase/admin', () => adminModule);

import { POST as startPairing } from './start/route';
import { POST as confirmPairing } from './confirm/route';
import { GET as getPairingStatus } from './status/route';
import { GET as listDevices } from '../devices/route';
import { DELETE as unlinkDevice } from '../devices/[id]/route';

const ORIGIN = 'https://taskel.vercel.app';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const PAIRING_ID = '22222222-2222-4222-8222-222222222222';
const SECRET_HASH = 'f'.repeat(64);

function jsonRequest(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {}
) {
    const h = new Headers({ host: 'taskel.vercel.app', ...headers });
    let rawBody: string | undefined;
    if (body !== undefined) {
        h.set('content-type', 'application/json');
        rawBody = typeof body === 'string' ? body : JSON.stringify(body);
    }
    return new Request(`${ORIGIN}${path}`, { method, headers: h, body: rawBody });
}

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    authModule.requireAuth.mockReset();
    authModule.requireAuth.mockResolvedValue({ id: USER_ID });
    adminModule.createAdminClient.mockReset();
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('POST /api/watch/pair/start', () => {
    it('creates a pending pairing and returns epoch ms expiresAt', async () => {
        const expiresAtIso = '2026-12-19T06:40:00.000Z';
        const selectChain = {
            select: vi.fn(),
            eq: vi.fn(),
            maybeSingle: vi.fn(async () => ({ data: null, error: null })),
        };
        selectChain.select.mockReturnValue(selectChain);
        selectChain.eq.mockReturnValue(selectChain);

        const insertChain = {
            insert: vi.fn(),
            select: vi.fn(),
            single: vi.fn(async () => ({
                data: { id: PAIRING_ID, user_code: 'K7P4QX', expires_at: expiresAtIso },
                error: null,
            })),
        };
        insertChain.insert.mockReturnValue(insertChain);
        insertChain.select.mockReturnValue(insertChain);

        let call = 0;
        adminModule.createAdminClient.mockReturnValue({
            from: vi.fn(() => {
                call += 1;
                return call === 1 ? selectChain : insertChain;
            }),
        });

        const res = await startPairing(
            jsonRequest('POST', '/api/watch/pair/start', {
                secretHash: SECRET_HASH.toUpperCase(),
                deviceName: 'Pixel Watch 3',
            })
        );

        expect(res.status).toBe(201);
        expect(res.headers.get('cache-control')).toBe('no-store');
        expect(await res.json()).toEqual({
            pairingId: PAIRING_ID,
            userCode: 'K7P4QX',
            expiresAt: new Date(expiresAtIso).getTime(),
        });
        expect(insertChain.insert).toHaveBeenCalledWith(
            expect.objectContaining({
                secret_hash: SECRET_HASH,
                device_name: 'Pixel Watch 3',
            })
        );
    });

    it('rejects reusing a revoked secretHash with 409 so unlink cannot be bypassed', async () => {
        const selectChain = {
            select: vi.fn(),
            eq: vi.fn(),
            maybeSingle: vi.fn(async () => ({
                data: {
                    id: PAIRING_ID,
                    approved_at: '2026-12-19T01:00:00.000Z',
                    revoked_at: '2026-12-19T02:00:00.000Z',
                    expires_at: '2026-12-19T01:10:00.000Z',
                },
                error: null,
            })),
        };
        selectChain.select.mockReturnValue(selectChain);
        selectChain.eq.mockReturnValue(selectChain);

        const from = vi.fn(() => selectChain);
        adminModule.createAdminClient.mockReturnValue({ from });

        const res = await startPairing(
            jsonRequest('POST', '/api/watch/pair/start', { secretHash: SECRET_HASH })
        );

        expect(res.status).toBe(409);
        expect(from).toHaveBeenCalledTimes(1);
    });

    it('rejects reusing an already approved secretHash with 409', async () => {
        const selectChain = {
            select: vi.fn(),
            eq: vi.fn(),
            maybeSingle: vi.fn(async () => ({
                data: {
                    id: PAIRING_ID,
                    approved_at: '2026-12-19T01:00:00.000Z',
                    revoked_at: null,
                    expires_at: '2026-12-19T01:10:00.000Z',
                },
                error: null,
            })),
        };
        selectChain.select.mockReturnValue(selectChain);
        selectChain.eq.mockReturnValue(selectChain);

        adminModule.createAdminClient.mockReturnValue({ from: vi.fn(() => selectChain) });

        const res = await startPairing(
            jsonRequest('POST', '/api/watch/pair/start', { secretHash: SECRET_HASH })
        );
        expect(res.status).toBe(409);
    });

    it('rejects invalid secretHash format with 400', async () => {
        const res = await startPairing(
            jsonRequest('POST', '/api/watch/pair/start', { secretHash: 'too-short' })
        );
        expect(res.status).toBe(400);
        expect(adminModule.createAdminClient).not.toHaveBeenCalled();
    });
});

describe('POST /api/watch/pair/confirm', () => {
    it('returns 401 without session and never calls DB', async () => {
        authModule.requireAuth.mockRejectedValue(new ApiError(401, 'Unauthorized'));
        const res = await confirmPairing(
            jsonRequest('POST', '/api/watch/pair/confirm', { userCode: 'K7P 4QX' })
        );
        expect(res.status).toBe(401);
        expect(adminModule.createAdminClient).not.toHaveBeenCalled();
    });

    it('returns 403 on cross-origin browser requests', async () => {
        const res = await confirmPairing(
            jsonRequest(
                'POST',
                '/api/watch/pair/confirm',
                { userCode: 'K7P 4QX' },
                { origin: 'https://evil.example' }
            )
        );
        expect(res.status).toBe(403);
        expect(authModule.requireAuth).not.toHaveBeenCalled();
    });

    it('approves a valid normalized code via persistent RPC and returns epoch ms approvedAt', async () => {
        const approvedAtIso = '2026-12-19T06:35:00.000Z';
        const rpc = vi.fn(async () => ({
            data: {
                status: 'approved',
                pairing_id: PAIRING_ID,
                device_name: 'Pixel Watch 3',
                approved_at: approvedAtIso,
            },
            error: null,
        }));
        adminModule.createAdminClient.mockReturnValue({ rpc });

        const res = await confirmPairing(
            jsonRequest(
                'POST',
                '/api/watch/pair/confirm',
                { userCode: 'k7p-4qx' },
                { origin: ORIGIN }
            )
        );

        expect(res.status).toBe(200);
        expect(res.headers.get('cache-control')).toBe('no-store');
        expect(rpc).toHaveBeenCalledWith('watch_pair_confirm', {
            p_user_id: USER_ID,
            p_user_code: 'K7P4QX',
        });
        expect(await res.json()).toEqual({
            pairingId: PAIRING_ID,
            deviceName: 'Pixel Watch 3',
            approvedAt: new Date(approvedAtIso).getTime(),
        });
    });

    it('returns 400 INVALID_CODE with remainingAttempts on wrong code', async () => {
        const rpc = vi.fn(async () => ({
            data: { status: 'invalid_code', remaining_attempts: 3 },
            error: null,
        }));
        adminModule.createAdminClient.mockReturnValue({ rpc });

        const res = await confirmPairing(
            jsonRequest('POST', '/api/watch/pair/confirm', { userCode: 'WRONG1' })
        );
        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({
            code: 'INVALID_CODE',
            remainingAttempts: 3,
        });
    });

    it('returns 429 RATE_LIMITED with Retry-After when persistent 1-min limit is hit', async () => {
        const rpc = vi.fn(async () => ({
            data: { status: 'rate_limited', retry_after_seconds: 42 },
            error: null,
        }));
        adminModule.createAdminClient.mockReturnValue({ rpc });

        const res = await confirmPairing(
            jsonRequest('POST', '/api/watch/pair/confirm', { userCode: 'K7P4QX' })
        );
        expect(res.status).toBe(429);
        expect(res.headers.get('retry-after')).toBe('42');
        expect(await res.json()).toMatchObject({
            code: 'RATE_LIMITED',
            retryAfterSeconds: 42,
        });
    });

    it('returns 429 LOCKED with lockedUntil epoch ms when persistent 10-min lockout is active', async () => {
        const lockedUntilIso = '2026-12-19T06:45:00.000Z';
        const rpc = vi.fn(async () => ({
            data: {
                status: 'locked',
                retry_after_seconds: 600,
                locked_until: lockedUntilIso,
            },
            error: null,
        }));
        adminModule.createAdminClient.mockReturnValue({ rpc });

        const res = await confirmPairing(
            jsonRequest('POST', '/api/watch/pair/confirm', { userCode: 'K7P4QX' })
        );
        expect(res.status).toBe(429);
        expect(res.headers.get('retry-after')).toBe('600');
        expect(await res.json()).toMatchObject({
            code: 'LOCKED',
            retryAfterSeconds: 600,
            lockedUntil: new Date(lockedUntilIso).getTime(),
        });
    });
});

describe('GET /api/watch/pair/status', () => {
    it('returns 400 for missing or malformed id', async () => {
        const res1 = await getPairingStatus(new Request(`${ORIGIN}/api/watch/pair/status`));
        expect(res1.status).toBe(400);
        const res2 = await getPairingStatus(new Request(`${ORIGIN}/api/watch/pair/status?id=bad`));
        expect(res2.status).toBe(400);
    });

    it('returns pending, approved, and expired (including revoked) states', async () => {
        const makeRow = (row: unknown) => {
            const chain = {
                select: vi.fn(),
                eq: vi.fn(),
                maybeSingle: vi.fn(async () => ({ data: row, error: null })),
            };
            chain.select.mockReturnValue(chain);
            chain.eq.mockReturnValue(chain);
            adminModule.createAdminClient.mockReturnValue({ from: vi.fn(() => chain) });
        };

        makeRow({
            approved_at: null,
            revoked_at: null,
            expires_at: new Date(Date.now() + 60_000).toISOString(),
        });
        expect(
            await (
                await getPairingStatus(new Request(`${ORIGIN}/api/watch/pair/status?id=${PAIRING_ID}`))
            ).json()
        ).toEqual({ state: 'pending' });

        makeRow({
            approved_at: '2026-12-19T06:00:00.000Z',
            revoked_at: null,
            expires_at: '2026-12-19T06:10:00.000Z',
        });
        expect(
            await (
                await getPairingStatus(new Request(`${ORIGIN}/api/watch/pair/status?id=${PAIRING_ID}`))
            ).json()
        ).toEqual({ state: 'approved' });

        // Revoked pairing must NEVER report approved.
        makeRow({
            approved_at: '2026-12-19T06:00:00.000Z',
            revoked_at: '2026-12-19T06:05:00.000Z',
            expires_at: '2026-12-19T06:10:00.000Z',
        });
        expect(
            await (
                await getPairingStatus(new Request(`${ORIGIN}/api/watch/pair/status?id=${PAIRING_ID}`))
            ).json()
        ).toEqual({ state: 'expired' });
    });
});

describe('GET /api/watch/devices and DELETE /api/watch/devices/[id]', () => {
    it('lists paired watches including ones without FCM tokens yet, without leaking secret_hash', async () => {
        const approvedIso = '2026-12-19T06:00:00.000Z';
        const pairingsChain = {
            select: vi.fn(),
            eq: vi.fn(),
            not: vi.fn(),
            is: vi.fn(),
            order: vi.fn(async () => ({
                data: [
                    {
                        id: PAIRING_ID,
                        device_name: 'Pixel Watch 3',
                        approved_at: approvedIso,
                        secret_hash: SECRET_HASH,
                    },
                ],
                error: null,
            })),
        };
        pairingsChain.select.mockReturnValue(pairingsChain);
        pairingsChain.eq.mockReturnValue(pairingsChain);
        pairingsChain.not.mockReturnValue(pairingsChain);
        pairingsChain.is.mockReturnValue(pairingsChain);

        const tokensChain = {
            select: vi.fn(),
            eq: vi.fn(),
        };
        tokensChain.select.mockReturnValue(tokensChain);
        let eqCalls = 0;
        tokensChain.eq.mockImplementation(() => {
            eqCalls += 1;
            if (eqCalls < 2) return tokensChain;
            return Promise.resolve({ data: [], error: null });
        });

        adminModule.createAdminClient.mockReturnValue({
            from: vi.fn((table: string) =>
                table === 'watch_pairings' ? pairingsChain : tokensChain
            ),
        });

        const res = await listDevices();
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body).toEqual({
            ready: true,
            devices: [
                {
                    id: PAIRING_ID,
                    deviceName: 'Pixel Watch 3',
                    approvedAt: new Date(approvedIso).getTime(),
                    fcmRegistered: false,
                    fcmUpdatedAt: null,
                },
            ],
        });
        expect(JSON.stringify(body)).not.toContain(SECRET_HASH);
    });

    it('unlinks a watch by revoking watch_pairings and deleting its device_tokens rows', async () => {
        const updateChain = {
            update: vi.fn(),
            eq: vi.fn(),
            not: vi.fn(),
            is: vi.fn(),
            select: vi.fn(),
            maybeSingle: vi.fn(async () => ({
                data: { id: PAIRING_ID, secret_hash: SECRET_HASH },
                error: null,
            })),
        };
        updateChain.update.mockReturnValue(updateChain);
        updateChain.eq.mockReturnValue(updateChain);
        updateChain.not.mockReturnValue(updateChain);
        updateChain.is.mockReturnValue(updateChain);
        updateChain.select.mockReturnValue(updateChain);

        const deleteChain = {
            delete: vi.fn(),
            eq: vi.fn(),
        };
        deleteChain.delete.mockReturnValue(deleteChain);
        let deleteEqCalls = 0;
        deleteChain.eq.mockImplementation(() => {
            deleteEqCalls += 1;
            if (deleteEqCalls < 2) return deleteChain;
            return Promise.resolve({ error: null });
        });

        adminModule.createAdminClient.mockReturnValue({
            from: vi.fn((table: string) =>
                table === 'watch_pairings' ? updateChain : deleteChain
            ),
        });

        const res = await unlinkDevice(
            jsonRequest('DELETE', `/api/watch/devices/${PAIRING_ID}`, undefined, {
                origin: ORIGIN,
            }),
            { params: Promise.resolve({ id: PAIRING_ID }) }
        );

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({ ok: true, id: PAIRING_ID });
        expect(updateChain.eq).toHaveBeenCalledWith('id', PAIRING_ID);
        expect(updateChain.eq).toHaveBeenCalledWith('user_id', USER_ID);
        expect(deleteChain.eq).toHaveBeenCalledWith('user_id', USER_ID);
        expect(deleteChain.eq).toHaveBeenCalledWith('device_secret_hash', SECRET_HASH);
    });

    it('returns 404 when unlinking a missing or already-revoked watch', async () => {
        const updateChain = {
            update: vi.fn(),
            eq: vi.fn(),
            not: vi.fn(),
            is: vi.fn(),
            select: vi.fn(),
            maybeSingle: vi.fn(async () => ({ data: null, error: null })),
        };
        updateChain.update.mockReturnValue(updateChain);
        updateChain.eq.mockReturnValue(updateChain);
        updateChain.not.mockReturnValue(updateChain);
        updateChain.is.mockReturnValue(updateChain);
        updateChain.select.mockReturnValue(updateChain);

        adminModule.createAdminClient.mockReturnValue({
            from: vi.fn(() => updateChain),
        });

        const res = await unlinkDevice(
            jsonRequest('DELETE', `/api/watch/devices/${PAIRING_ID}`),
            { params: Promise.resolve({ id: PAIRING_ID }) }
        );
        expect(res.status).toBe(404);
    });
});
