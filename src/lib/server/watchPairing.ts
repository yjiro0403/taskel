import { randomInt } from 'crypto';
import { z } from 'zod';

import { ApiError } from '@/lib/api/errors';
import { createAdminClient } from '@/lib/supabase/admin';

export const WATCH_PAIRING_TTL_MS = 10 * 60 * 1000;
const WATCH_USER_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const WATCH_USER_CODE_LENGTH = 6;
const MAX_CODE_GENERATION_ATTEMPTS = 5;

export type WatchPairingState = 'pending' | 'approved' | 'expired';

export interface WatchPairStartResult {
    pairingId: string;
    userCode: string;
    expiresAt: number;
}

export type WatchPairConfirmResult =
    | {
          status: 'approved';
          pairingId: string;
          deviceName: string | null;
          approvedAt: number;
      }
    | {
          status: 'invalid_code';
          remainingAttempts: number;
      }
    | {
          status: 'rate_limited';
          retryAfterSeconds: number;
      }
    | {
          status: 'locked';
          retryAfterSeconds: number;
          lockedUntil: number;
      };

export interface PairedWatchDevice {
    id: string;
    deviceName: string | null;
    approvedAt: number;
    fcmRegistered: boolean;
    fcmUpdatedAt: number | null;
}

export interface PairedWatchListResult {
    ready: boolean;
    devices: PairedWatchDevice[];
}

const confirmRpcResultSchema = z.discriminatedUnion('status', [
    z.object({
        status: z.literal('approved'),
        pairing_id: z.string().uuid(),
        device_name: z.string().nullable(),
        approved_at: z.string(),
    }),
    z.object({
        status: z.literal('invalid_code'),
        remaining_attempts: z.number().int().min(0),
    }),
    z.object({
        status: z.literal('rate_limited'),
        retry_after_seconds: z.number().int().min(1),
    }),
    z.object({
        status: z.literal('locked'),
        retry_after_seconds: z.number().int().min(1),
        locked_until: z.string(),
    }),
]);

export function generateWatchUserCode(): string {
    let code = '';
    for (let i = 0; i < WATCH_USER_CODE_LENGTH; i += 1) {
        code += WATCH_USER_CODE_ALPHABET[randomInt(0, WATCH_USER_CODE_ALPHABET.length)];
    }
    return code;
}

export function isWatchSchemaMissingError(error: unknown): boolean {
    if (!error || typeof error !== 'object') {
        return false;
    }
    const code = (error as { code?: string }).code;
    return code === '42P01' || code === '42883' || code === 'PGRST202' || code === 'PGRST205';
}

function isUniqueViolation(error: unknown): boolean {
    if (!error || typeof error !== 'object') {
        return false;
    }
    return (error as { code?: string }).code === '23505';
}

function isSecretHashViolation(error: unknown): boolean {
    if (!error || typeof error !== 'object') {
        return false;
    }
    const record = error as { message?: string; details?: string };
    const combined = `${record.message ?? ''} ${record.details ?? ''}`;
    return combined.includes('secret_hash');
}

function firstHeaderValue(request: Request, name: string): string | null {
    const value = request.headers.get(name)?.split(',')[0]?.trim();
    return value ? value : null;
}

function browserOrigin(request: Request): string {
    const url = new URL(request.url);
    const host = firstHeaderValue(request, 'x-forwarded-host') ?? firstHeaderValue(request, 'host') ?? url.host;
    const proto = firstHeaderValue(request, 'x-forwarded-proto') ?? url.protocol.replace(/:$/, '');
    return new URL(`${proto}://${host}`).origin;
}

/**
 * Returns true when a browser request carries a cross-site Origin header.
 * Requests without Origin (non-browser or same-site without Origin) are allowed
 * through to the session authentication check.
 */
export function isCrossOriginRequest(request: Request): boolean {
    const origin = request.headers.get('origin');
    if (origin === null) {
        return false;
    }
    try {
        return new URL(origin).origin !== browserOrigin(request);
    } catch {
        return true;
    }
}

export async function startWatchPairing(input: {
    secretHash: string;
    deviceName?: string | null;
}): Promise<WatchPairStartResult> {
    const admin = createAdminClient();
    const nowMs = Date.now();

    const { data: existing, error: existingError } = await admin
        .from('watch_pairings')
        .select('id, approved_at, revoked_at, expires_at')
        .eq('secret_hash', input.secretHash)
        .maybeSingle();

    if (existingError) {
        throw existingError;
    }

    if (existing) {
        if (existing.approved_at !== null || existing.revoked_at !== null) {
            throw new ApiError(409, 'Device secret cannot be reused');
        }
        if (new Date(existing.expires_at).getTime() > nowMs) {
            throw new ApiError(409, 'Pairing is already in progress for this device secret');
        }
        // Only delete a never-approved, never-revoked expired row.
        const { error: cleanupError } = await admin
            .from('watch_pairings')
            .delete()
            .eq('id', existing.id)
            .is('approved_at', null)
            .is('revoked_at', null);
        if (cleanupError) {
            throw cleanupError;
        }
    }

    const expiresAtMs = nowMs + WATCH_PAIRING_TTL_MS;
    const expiresAtIso = new Date(expiresAtMs).toISOString();

    for (let attempt = 0; attempt < MAX_CODE_GENERATION_ATTEMPTS; attempt += 1) {
        const userCode = generateWatchUserCode();
        const { data: inserted, error: insertError } = await admin
            .from('watch_pairings')
            .insert({
                user_code: userCode,
                secret_hash: input.secretHash,
                device_name: input.deviceName ?? null,
                expires_at: expiresAtIso,
            })
            .select('id, user_code, expires_at')
            .single();

        if (!insertError && inserted) {
            return {
                pairingId: inserted.id,
                userCode: inserted.user_code,
                expiresAt: new Date(inserted.expires_at).getTime(),
            };
        }

        if (isUniqueViolation(insertError)) {
            if (isSecretHashViolation(insertError)) {
                throw new ApiError(409, 'Device secret cannot be reused');
            }
            // Active user_code collision: retry with a freshly generated code.
            continue;
        }

        throw insertError ?? new Error('Failed to create watch pairing');
    }

    throw new ApiError(503, 'Could not allocate a pairing code. Please try again.');
}

export async function confirmWatchPairing(
    userId: string,
    userCode: string
): Promise<WatchPairConfirmResult> {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc('watch_pair_confirm', {
        p_user_id: userId,
        p_user_code: userCode,
    });

    if (error) {
        throw error;
    }

    const parsed = confirmRpcResultSchema.parse(data);
    switch (parsed.status) {
        case 'approved':
            return {
                status: 'approved',
                pairingId: parsed.pairing_id,
                deviceName: parsed.device_name,
                approvedAt: new Date(parsed.approved_at).getTime(),
            };
        case 'invalid_code':
            return {
                status: 'invalid_code',
                remainingAttempts: parsed.remaining_attempts,
            };
        case 'rate_limited':
            return {
                status: 'rate_limited',
                retryAfterSeconds: parsed.retry_after_seconds,
            };
        case 'locked':
            return {
                status: 'locked',
                retryAfterSeconds: parsed.retry_after_seconds,
                lockedUntil: new Date(parsed.locked_until).getTime(),
            };
    }
}

export async function getWatchPairingStatus(pairingId: string): Promise<WatchPairingState> {
    const admin = createAdminClient();
    const { data, error } = await admin
        .from('watch_pairings')
        .select('approved_at, revoked_at, expires_at')
        .eq('id', pairingId)
        .maybeSingle();

    if (error) {
        throw error;
    }
    if (!data || data.revoked_at !== null) {
        return 'expired';
    }
    if (data.approved_at !== null) {
        return 'approved';
    }
    if (new Date(data.expires_at).getTime() <= Date.now()) {
        return 'expired';
    }
    return 'pending';
}

export async function listPairedWatches(userId: string): Promise<PairedWatchListResult> {
    const admin = createAdminClient();
    const { data: pairings, error: pairingsError } = await admin
        .from('watch_pairings')
        .select('id, device_name, approved_at, secret_hash')
        .eq('user_id', userId)
        .not('approved_at', 'is', null)
        .is('revoked_at', null)
        .order('approved_at', { ascending: false });

    if (pairingsError) {
        if (isWatchSchemaMissingError(pairingsError)) {
            return { ready: false, devices: [] };
        }
        throw pairingsError;
    }

    if (!pairings || pairings.length === 0) {
        return { ready: true, devices: [] };
    }

    const { data: tokens, error: tokensError } = await admin
        .from('device_tokens')
        .select('device_secret_hash, updated_at')
        .eq('user_id', userId)
        .eq('platform', 'wear_os');

    if (tokensError && !isWatchSchemaMissingError(tokensError)) {
        throw tokensError;
    }

    const tokenUpdatedAtByHash = new Map<string, number>();
    for (const token of tokens ?? []) {
        if (!token.device_secret_hash) continue;
        const updatedAt = new Date(token.updated_at).getTime();
        const prev = tokenUpdatedAtByHash.get(token.device_secret_hash);
        if (prev === undefined || updatedAt > prev) {
            tokenUpdatedAtByHash.set(token.device_secret_hash, updatedAt);
        }
    }

    return {
        ready: true,
        devices: pairings.map((pairing) => {
            const fcmUpdatedAt = tokenUpdatedAtByHash.get(pairing.secret_hash) ?? null;
            return {
                id: pairing.id,
                deviceName: pairing.device_name,
                approvedAt: new Date(pairing.approved_at as string).getTime(),
                fcmRegistered: fcmUpdatedAt !== null,
                fcmUpdatedAt,
            };
        }),
    };
}

export async function unlinkPairedWatch(
    userId: string,
    pairingId: string
): Promise<{ id: string } | null> {
    const admin = createAdminClient();
    const { data: revoked, error: revokeError } = await admin
        .from('watch_pairings')
        .update({ revoked_at: new Date().toISOString() })
        .eq('id', pairingId)
        .eq('user_id', userId)
        .not('approved_at', 'is', null)
        .is('revoked_at', null)
        .select('id, secret_hash')
        .maybeSingle();

    if (revokeError) {
        throw revokeError;
    }
    if (!revoked) {
        return null;
    }

    const { error: deleteTokenError } = await admin
        .from('device_tokens')
        .delete()
        .eq('user_id', userId)
        .eq('device_secret_hash', revoked.secret_hash);

    if (deleteTokenError) {
        throw deleteTokenError;
    }

    return { id: revoked.id };
}

/**
 * Checks whether a secret hash belongs to any watch_pairings record (pending,
 * approved, or revoked) so the Android/session device-tokens endpoint cannot
 * register or re-register a watch secret to bypass unlinking.
 */
export async function isWatchSecretRegistered(secretHash: string): Promise<boolean> {
    const admin = createAdminClient();
    const { data, error } = await admin
        .from('watch_pairings')
        .select('id')
        .eq('secret_hash', secretHash)
        .maybeSingle();

    if (error) {
        if (isWatchSchemaMissingError(error)) {
            return false;
        }
        throw error;
    }
    return Boolean(data);
}
