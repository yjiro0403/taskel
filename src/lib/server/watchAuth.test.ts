import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DEVICE_SECRET_HEADER, hashDeviceSecret } from '@/lib/alarms/deviceReport';

const adminModule = vi.hoisted(() => ({ createAdminClient: vi.fn() }));
vi.mock('@/lib/supabase/admin', () => adminModule);

import { authenticateWatchRequest, requireWatchUser } from './watchAuth';

const VALID_SECRET = 'a'.repeat(64);
const VALID_HASH = hashDeviceSecret(VALID_SECRET);
const USER_ID = '11111111-1111-4111-8111-111111111111';
const PAIRING_ID = '22222222-2222-4222-8222-222222222222';

function makeQueryMock(result: { data: unknown; error: unknown }) {
    const chain = {
        select: vi.fn(),
        eq: vi.fn(),
        not: vi.fn(),
        is: vi.fn(),
        maybeSingle: vi.fn(async () => result),
    };
    chain.select.mockReturnValue(chain);
    chain.eq.mockReturnValue(chain);
    chain.not.mockReturnValue(chain);
    chain.is.mockReturnValue(chain);
    const from = vi.fn(() => chain);
    return { client: { from }, from, chain };
}

function makeRequest(secret?: string): Request {
    const headers = new Headers();
    if (secret !== undefined) {
        headers.set(DEVICE_SECRET_HEADER, secret);
    }
    return new Request('http://localhost:3000/api/watch/today', { headers });
}

describe('watchAuth', () => {
    beforeEach(() => {
        adminModule.createAdminClient.mockReset();
    });

    it('returns null without querying DB when header is missing or malformed', async () => {
        expect(await requireWatchUser(makeRequest())).toBeNull();
        expect(await requireWatchUser(makeRequest(''))).toBeNull();
        expect(await requireWatchUser(makeRequest('short-secret'))).toBeNull();
        expect(await requireWatchUser(makeRequest('x'.repeat(201)))).toBeNull();
        expect(adminModule.createAdminClient).not.toHaveBeenCalled();
    });

    it('returns userId for an approved, unrevoked pairing even without an FCM token', async () => {
        const mock = makeQueryMock({
            data: {
                id: PAIRING_ID,
                user_id: USER_ID,
                device_name: 'Pixel Watch 3',
                secret_hash: VALID_HASH,
            },
            error: null,
        });
        adminModule.createAdminClient.mockReturnValue(mock.client);

        const userId = await requireWatchUser(makeRequest(VALID_SECRET));
        expect(userId).toBe(USER_ID);

        // Queries watch_pairings (not device_tokens), requiring approved_at and revoked_at is null.
        expect(mock.from).toHaveBeenCalledWith('watch_pairings');
        expect(mock.chain.eq).toHaveBeenCalledWith('secret_hash', VALID_HASH);
        expect(mock.chain.not).toHaveBeenCalledWith('user_id', 'is', null);
        expect(mock.chain.not).toHaveBeenCalledWith('approved_at', 'is', null);
        expect(mock.chain.is).toHaveBeenCalledWith('revoked_at', null);
    });

    it('returns full watch auth context from authenticateWatchRequest', async () => {
        const mock = makeQueryMock({
            data: {
                id: PAIRING_ID,
                user_id: USER_ID,
                device_name: 'Pixel Watch 3',
                secret_hash: VALID_HASH,
            },
            error: null,
        });
        adminModule.createAdminClient.mockReturnValue(mock.client);

        expect(await authenticateWatchRequest(makeRequest(VALID_SECRET))).toEqual({
            userId: USER_ID,
            pairingId: PAIRING_ID,
            secretHash: VALID_HASH,
            deviceName: 'Pixel Watch 3',
        });
    });

    it('returns null when pairing is pending, revoked, or unknown', async () => {
        const mock = makeQueryMock({ data: null, error: null });
        adminModule.createAdminClient.mockReturnValue(mock.client);

        expect(await requireWatchUser(makeRequest(VALID_SECRET))).toBeNull();
    });

    it('rethrows database errors instead of returning null', async () => {
        const mock = makeQueryMock({
            data: null,
            error: { code: '08006', message: 'connection failure' },
        });
        adminModule.createAdminClient.mockReturnValue(mock.client);

        await expect(requireWatchUser(makeRequest(VALID_SECRET))).rejects.toMatchObject({
            code: '08006',
        });
    });
});
