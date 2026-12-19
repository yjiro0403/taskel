import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEVICE_SECRET_HEADER, hashDeviceSecret } from '@/lib/alarms/deviceReport';
import { ApiError } from '@/lib/api/errors';

const authModule = vi.hoisted(() => ({ requireAuth: vi.fn() }));
const watchAuthModule = vi.hoisted(() => ({
    authenticateWatchRequest: vi.fn(),
    hasWatchSecretHeader: vi.fn(),
    isWatchPairingActive: vi.fn(),
}));
const watchPairingModule = vi.hoisted(() => ({
    isWatchSchemaMissingError: vi.fn(() => false),
    isWatchSecretRegistered: vi.fn(),
}));
const adminModule = vi.hoisted(() => ({ createAdminClient: vi.fn() }));
const serverClientModule = vi.hoisted(() => ({ createClient: vi.fn() }));

vi.mock('@/lib/api/auth', () => authModule);
vi.mock('@/lib/server/watchAuth', () => watchAuthModule);
vi.mock('@/lib/server/watchPairing', () => watchPairingModule);
vi.mock('@/lib/supabase/admin', () => adminModule);
vi.mock('@/lib/supabase/server', () => serverClientModule);

import { POST } from './route';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_USER_ID = '99999999-9999-4999-8999-999999999999';
const PAIRING_ID = '22222222-2222-4222-8222-222222222222';
const TOKEN_ID = '33333333-3333-4333-8333-333333333333';
const WATCH_SECRET = 'b'.repeat(64);
const WATCH_SECRET_HASH = hashDeviceSecret(WATCH_SECRET);
const UPDATED_AT = '2026-12-19T06:30:00.000Z';

function makeRequest(body: unknown, headers: Record<string, string> = {}) {
    return new Request('https://taskel.vercel.app/api/device-tokens', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
    });
}

beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    authModule.requireAuth.mockReset();
    authModule.requireAuth.mockResolvedValue({ id: USER_ID });
    watchAuthModule.authenticateWatchRequest.mockReset();
    watchAuthModule.hasWatchSecretHeader.mockReset();
    watchAuthModule.isWatchPairingActive.mockReset();
    watchAuthModule.isWatchPairingActive.mockResolvedValue(true);
    watchPairingModule.isWatchSchemaMissingError.mockReset();
    watchPairingModule.isWatchSchemaMissingError.mockReturnValue(false);
    watchPairingModule.isWatchSecretRegistered.mockReset();
    watchPairingModule.isWatchSecretRegistered.mockResolvedValue(false);
    adminModule.createAdminClient.mockReset();
    serverClientModule.createClient.mockReset();
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe('POST /api/device-tokens (Wear OS header auth)', () => {
    beforeEach(() => {
        watchAuthModule.hasWatchSecretHeader.mockReturnValue(true);
        watchAuthModule.authenticateWatchRequest.mockResolvedValue({
            userId: USER_ID,
            pairingId: PAIRING_ID,
            secretHash: WATCH_SECRET_HASH,
            deviceName: 'Pixel Watch 3',
        });
    });

    it('registers a wear_os FCM token using X-Taskel-Device-Secret header auth', async () => {
        const existingChain = {
            select: vi.fn(),
            eq: vi.fn(),
            maybeSingle: vi.fn(async () => ({ data: null, error: null })),
        };
        existingChain.select.mockReturnValue(existingChain);
        existingChain.eq.mockReturnValue(existingChain);

        const rotateChain = {
            delete: vi.fn(),
            eq: vi.fn(),
            neq: vi.fn(async () => ({ error: null })),
        };
        rotateChain.delete.mockReturnValue(rotateChain);
        rotateChain.eq.mockReturnValue(rotateChain);

        const upsertChain = {
            upsert: vi.fn(),
            select: vi.fn(),
            single: vi.fn(async () => ({
                data: {
                    id: TOKEN_ID,
                    user_id: USER_ID,
                    fcm_token: 'fcm-watch-token-1',
                    device_name: 'Pixel Watch 3',
                    device_secret_hash: WATCH_SECRET_HASH,
                    platform: 'wear_os',
                    updated_at: UPDATED_AT,
                },
                error: null,
            })),
        };
        upsertChain.upsert.mockReturnValue(upsertChain);
        upsertChain.select.mockReturnValue(upsertChain);

        let call = 0;
        adminModule.createAdminClient.mockReturnValue({
            from: vi.fn(() => {
                call += 1;
                if (call === 1) return existingChain;
                if (call === 2) return rotateChain;
                return upsertChain;
            }),
        });

        const res = await POST(
            makeRequest(
                { fcmToken: 'fcm-watch-token-1', platform: 'wear_os' },
                { [DEVICE_SECRET_HEADER]: WATCH_SECRET }
            )
        );

        expect(res.status).toBe(200);
        expect(authModule.requireAuth).not.toHaveBeenCalled();
        expect(await res.json()).toEqual({
            deviceToken: {
                id: TOKEN_ID,
                userId: USER_ID,
                fcmToken: 'fcm-watch-token-1',
                deviceName: 'Pixel Watch 3',
                platform: 'wear_os',
                updatedAt: new Date(UPDATED_AT).getTime(),
            },
        });
        expect(upsertChain.upsert).toHaveBeenCalledWith(
            expect.objectContaining({
                user_id: USER_ID,
                fcm_token: 'fcm-watch-token-1',
                device_secret_hash: WATCH_SECRET_HASH,
                platform: 'wear_os',
            }),
            { onConflict: 'fcm_token' }
        );
    });

    it('returns 401 when watch secret is revoked or unapproved (cannot bypass unlink)', async () => {
        watchAuthModule.authenticateWatchRequest.mockResolvedValue(null);

        const res = await POST(
            makeRequest(
                { fcmToken: 'fcm-watch-token-1', platform: 'wear_os' },
                { [DEVICE_SECRET_HEADER]: WATCH_SECRET }
            )
        );

        expect(res.status).toBe(401);
        expect(authModule.requireAuth).not.toHaveBeenCalled();
        expect(adminModule.createAdminClient).not.toHaveBeenCalled();
    });

    it('rolls back and returns 401 if watch was unlinked concurrently during upsert (TOCTOU)', async () => {
        watchAuthModule.isWatchPairingActive.mockResolvedValue(false);

        const existingChain = {
            select: vi.fn(),
            eq: vi.fn(),
            maybeSingle: vi.fn(async () => ({ data: null, error: null })),
        };
        existingChain.select.mockReturnValue(existingChain);
        existingChain.eq.mockReturnValue(existingChain);

        const rotateChain = {
            delete: vi.fn(),
            eq: vi.fn(),
            neq: vi.fn(async () => ({ error: null })),
        };
        rotateChain.delete.mockReturnValue(rotateChain);
        rotateChain.eq.mockReturnValue(rotateChain);

        const upsertChain = {
            upsert: vi.fn(),
            select: vi.fn(),
            single: vi.fn(async () => ({
                data: {
                    id: TOKEN_ID,
                    user_id: USER_ID,
                    fcm_token: 'fcm-watch-token-1',
                    device_name: 'Pixel Watch 3',
                    device_secret_hash: WATCH_SECRET_HASH,
                    platform: 'wear_os',
                    updated_at: UPDATED_AT,
                },
                error: null,
            })),
        };
        upsertChain.upsert.mockReturnValue(upsertChain);
        upsertChain.select.mockReturnValue(upsertChain);

        const rollbackChain = {
            delete: vi.fn(),
            eq: vi.fn(),
        };
        rollbackChain.delete.mockReturnValue(rollbackChain);
        let rollbackEqCalls = 0;
        rollbackChain.eq.mockImplementation(() => {
            rollbackEqCalls += 1;
            if (rollbackEqCalls < 2) return rollbackChain;
            return Promise.resolve({ error: null });
        });

        let call = 0;
        adminModule.createAdminClient.mockReturnValue({
            from: vi.fn(() => {
                call += 1;
                if (call === 1) return existingChain;
                if (call === 2) return rotateChain;
                if (call === 3) return upsertChain;
                return rollbackChain;
            }),
        });

        const res = await POST(
            makeRequest(
                { fcmToken: 'fcm-watch-token-1', platform: 'wear_os' },
                { [DEVICE_SECRET_HEADER]: WATCH_SECRET }
            )
        );

        expect(res.status).toBe(401);
        expect(rollbackChain.eq).toHaveBeenCalledWith('id', TOKEN_ID);
        expect(rollbackChain.eq).toHaveBeenCalledWith('user_id', USER_ID);
    });

    it('returns 400 when platform is not wear_os', async () => {
        const res = await POST(
            makeRequest(
                { fcmToken: 'fcm-watch-token-1', platform: 'android' },
                { [DEVICE_SECRET_HEADER]: WATCH_SECRET }
            )
        );
        expect(res.status).toBe(400);
        expect(adminModule.createAdminClient).not.toHaveBeenCalled();
    });

    it('returns 409 if fcmToken belongs to another user', async () => {
        const existingChain = {
            select: vi.fn(),
            eq: vi.fn(),
            maybeSingle: vi.fn(async () => ({
                data: {
                    id: TOKEN_ID,
                    user_id: OTHER_USER_ID,
                    device_secret_hash: 'e'.repeat(64),
                },
                error: null,
            })),
        };
        existingChain.select.mockReturnValue(existingChain);
        existingChain.eq.mockReturnValue(existingChain);
        adminModule.createAdminClient.mockReturnValue({ from: vi.fn(() => existingChain) });

        const res = await POST(
            makeRequest(
                { fcmToken: 'fcm-watch-token-1', platform: 'wear_os' },
                { [DEVICE_SECRET_HEADER]: WATCH_SECRET }
            )
        );
        expect(res.status).toBe(409);
    });
});

describe('POST /api/device-tokens (Android session auth)', () => {
    beforeEach(() => {
        watchAuthModule.hasWatchSecretHeader.mockReturnValue(false);
    });

    it('rejects wear_os platform via session auth with 400', async () => {
        const res = await POST(makeRequest({ fcmToken: 'fcm-1', platform: 'wear_os' }));
        expect(res.status).toBe(400);
        expect(serverClientModule.createClient).not.toHaveBeenCalled();
    });

    it('rejects re-registering a watch secret via Android session auth with 409', async () => {
        watchPairingModule.isWatchSecretRegistered.mockResolvedValue(true);

        const res = await POST(
            makeRequest({
                fcmToken: 'fcm-android-1',
                deviceSecret: WATCH_SECRET,
            })
        );

        expect(res.status).toBe(409);
        expect(watchPairingModule.isWatchSecretRegistered).toHaveBeenCalledWith(WATCH_SECRET_HASH);
        expect(serverClientModule.createClient).not.toHaveBeenCalled();
    });

    it('preserves Android session registration with platform android', async () => {
        const upsertChain = {
            upsert: vi.fn(),
            select: vi.fn(),
            single: vi.fn(async () => ({
                data: {
                    id: TOKEN_ID,
                    user_id: USER_ID,
                    fcm_token: 'fcm-android-1',
                    device_name: 'Pixel 9',
                    device_secret_hash: null,
                    platform: 'android',
                    updated_at: UPDATED_AT,
                },
                error: null,
            })),
        };
        upsertChain.upsert.mockReturnValue(upsertChain);
        upsertChain.select.mockReturnValue(upsertChain);
        serverClientModule.createClient.mockResolvedValue({ from: vi.fn(() => upsertChain) });

        const res = await POST(
            makeRequest({ fcmToken: 'fcm-android-1', deviceName: 'Pixel 9' })
        );

        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
            deviceToken: {
                id: TOKEN_ID,
                userId: USER_ID,
                fcmToken: 'fcm-android-1',
                deviceName: 'Pixel 9',
                platform: 'android',
                updatedAt: new Date(UPDATED_AT).getTime(),
            },
        });
    });

    it('returns 401 without session', async () => {
        authModule.requireAuth.mockRejectedValue(new ApiError(401, 'Unauthorized'));
        const res = await POST(makeRequest({ fcmToken: 'fcm-android-1' }));
        expect(res.status).toBe(401);
    });
});
