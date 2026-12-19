import {
    DEVICE_SECRET_HEADER,
    hashDeviceSecret,
    readDeviceSecretHeader,
} from '@/lib/alarms/deviceReport';
import { createAdminClient } from '@/lib/supabase/admin';

export interface WatchAuthContext {
    userId: string;
    pairingId: string;
    secretHash: string;
    deviceName: string | null;
}

export function hasWatchSecretHeader(req: Request): boolean {
    return req.headers.has(DEVICE_SECRET_HEADER);
}

/**
 * Authenticates a Wear OS watch request using X-Taskel-Device-Secret.
 *
 * Authorization is backed by watch_pairings (approved_at IS NOT NULL and
 * revoked_at IS NULL), so a watch is usable immediately after pairing approval
 * even before an FCM token is registered in device_tokens, and becomes
 * unauthorized immediately upon unlinking.
 */
export async function authenticateWatchRequest(req: Request): Promise<WatchAuthContext | null> {
    const secret = readDeviceSecretHeader(req);
    if (!secret) {
        return null;
    }

    const secretHash = hashDeviceSecret(secret);
    const admin = createAdminClient();
    const { data, error } = await admin
        .from('watch_pairings')
        .select('id, user_id, device_name, secret_hash')
        .eq('secret_hash', secretHash)
        .not('user_id', 'is', null)
        .not('approved_at', 'is', null)
        .is('revoked_at', null)
        .maybeSingle();

    if (error) {
        throw error;
    }
    if (!data || !data.user_id) {
        return null;
    }

    return {
        userId: data.user_id,
        pairingId: data.id,
        secretHash: data.secret_hash,
        deviceName: data.device_name,
    };
}

/**
 * Resolves the authenticated watch's owner userId from X-Taskel-Device-Secret,
 * or returns null when the header is absent, malformed, pending, or revoked.
 */
export async function requireWatchUser(req: Request): Promise<string | null> {
    const auth = await authenticateWatchRequest(req);
    return auth ? auth.userId : null;
}

/**
 * Verifies that a pairing is still approved and unrevoked (used to guard
 * against concurrent unlink races during device-token registration).
 */
export async function isWatchPairingActive(pairingId: string): Promise<boolean> {
    const admin = createAdminClient();
    const { data, error } = await admin
        .from('watch_pairings')
        .select('id')
        .eq('id', pairingId)
        .not('user_id', 'is', null)
        .not('approved_at', 'is', null)
        .is('revoked_at', null)
        .maybeSingle();

    if (error) {
        throw error;
    }
    return Boolean(data);
}
