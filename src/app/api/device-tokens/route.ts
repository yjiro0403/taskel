import { NextResponse } from 'next/server';

import { hashDeviceSecret } from '@/lib/alarms/deviceReport';
import { requireAuth } from '@/lib/api/auth';
import { handleApiError, jsonError } from '@/lib/api/errors';
import { parseJsonBody } from '@/lib/api/request';
import {
    authenticateWatchRequest,
    hasWatchSecretHeader,
    isWatchPairingActive,
} from '@/lib/server/watchAuth';
import { isWatchSchemaMissingError, isWatchSecretRegistered } from '@/lib/server/watchPairing';
import { createAdminClient } from '@/lib/supabase/admin';
import { mapDeviceToken } from '@/lib/supabase/mappers';
import { createClient } from '@/lib/supabase/server';
import { deviceTokenUpsertSchema } from '@/lib/validations/alarm';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

// POST: FCM トークンの upsert。
// - X-Taskel-Device-Secret ヘッダーがある場合: Wear OS 端末（watch_pairings で承認済み・未解除のみ）。
//   body には { fcmToken, platform: "wear_os" } を必須とする。
// - ヘッダーがない場合: 従来の Supabase セッション認証（Android Capacitor アプリ用、platform: "android"）。
//   解除済み/登録済みの watch secret をセッション経由で再登録して解除を迂回することは禁止する。
export async function POST(req: Request) {
    try {
        if (hasWatchSecretHeader(req)) {
            const watchAuth = await authenticateWatchRequest(req);
            if (!watchAuth) {
                return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
            }

            const { fcmToken, deviceName, deviceSecret, platform } = await parseJsonBody(
                req,
                deviceTokenUpsertSchema
            );

            if (platform !== 'wear_os') {
                return NextResponse.json(
                    { error: 'platform must be "wear_os" for watch token registration' },
                    { status: 400, headers: NO_STORE }
                );
            }

            if (deviceSecret && hashDeviceSecret(deviceSecret) !== watchAuth.secretHash) {
                return NextResponse.json(
                    { error: 'Device secret mismatch' },
                    { status: 400, headers: NO_STORE }
                );
            }

            const admin = createAdminClient();

            // service_role は RLS をバイパスするため、別ユーザー・別端末のトークン上書きを防ぐ。
            const { data: existingToken, error: existingError } = await admin
                .from('device_tokens')
                .select('id, user_id, device_secret_hash')
                .eq('fcm_token', fcmToken)
                .maybeSingle();

            if (existingError) {
                throw existingError;
            }
            if (existingToken) {
                if (existingToken.user_id !== watchAuth.userId) {
                    return NextResponse.json(
                        { error: 'FCM token belongs to another user' },
                        { status: 409, headers: NO_STORE }
                    );
                }
                if (
                    existingToken.device_secret_hash &&
                    existingToken.device_secret_hash !== watchAuth.secretHash
                ) {
                    return NextResponse.json(
                        { error: 'FCM token belongs to another device' },
                        { status: 409, headers: NO_STORE }
                    );
                }
            }

            const { error: rotateError } = await admin
                .from('device_tokens')
                .delete()
                .eq('user_id', watchAuth.userId)
                .eq('device_secret_hash', watchAuth.secretHash)
                .neq('fcm_token', fcmToken);
            if (rotateError) {
                throw rotateError;
            }

            const { data: upsertedToken, error: upsertError } = await admin
                .from('device_tokens')
                .upsert(
                    {
                        user_id: watchAuth.userId,
                        fcm_token: fcmToken,
                        device_name: deviceName ?? watchAuth.deviceName ?? null,
                        device_secret_hash: watchAuth.secretHash,
                        platform: 'wear_os',
                    },
                    { onConflict: 'fcm_token' }
                )
                .select('*')
                .single();

            if (upsertError) {
                throw upsertError;
            }

            // 解除と並行した場合の TOCTOU 対策: 書き込み直後に未解除を再確認し、解除済みなら即削除。
            const stillActive = await isWatchPairingActive(watchAuth.pairingId);
            if (!stillActive) {
                await admin
                    .from('device_tokens')
                    .delete()
                    .eq('id', upsertedToken.id)
                    .eq('user_id', watchAuth.userId);
                return NextResponse.json({ error: 'Unauthorized' }, { status: 401, headers: NO_STORE });
            }

            return NextResponse.json(
                { deviceToken: mapDeviceToken(upsertedToken) },
                { status: 200, headers: NO_STORE }
            );
        }

        const user = await requireAuth();
        const { fcmToken, deviceName, deviceSecret, platform } = await parseJsonBody(
            req,
            deviceTokenUpsertSchema
        );

        if (platform === 'wear_os') {
            return NextResponse.json(
                { error: 'wear_os tokens must be registered with X-Taskel-Device-Secret' },
                { status: 400, headers: NO_STORE }
            );
        }

        const deviceSecretHash = deviceSecret ? hashDeviceSecret(deviceSecret) : null;
        if (deviceSecretHash) {
            // 腕時計の連携 secret（解除済み含む）を Android 経路から再登録できないようにする。
            const isWatchSecret = await isWatchSecretRegistered(deviceSecretHash);
            if (isWatchSecret) {
                return NextResponse.json(
                    { error: 'Device secret is reserved for a watch pairing' },
                    { status: 409, headers: NO_STORE }
                );
            }
        }

        const supabase = await createClient();
        if (deviceSecretHash) {
            // トークンがローテーションしても、同じ端末秘密は1行に保つ。
            const { error: rotateError } = await supabase
                .from('device_tokens')
                .delete()
                .eq('user_id', user.id)
                .eq('device_secret_hash', deviceSecretHash)
                .neq('fcm_token', fcmToken);
            if (rotateError) {
                throw rotateError;
            }
        }

        const { data: upsertedToken, error: upsertError } = await supabase
            .from('device_tokens')
            .upsert(
                {
                    user_id: user.id,
                    fcm_token: fcmToken,
                    device_name: deviceName ?? null,
                    platform: 'android',
                    ...(deviceSecretHash ? { device_secret_hash: deviceSecretHash } : {}),
                },
                { onConflict: 'fcm_token' }
            )
            .select('*')
            .single();

        if (upsertError) {
            throw upsertError;
        }

        return NextResponse.json(
            { deviceToken: mapDeviceToken(upsertedToken) },
            { status: 200, headers: NO_STORE }
        );
    } catch (error) {
        if (isWatchSchemaMissingError(error)) {
            return jsonError('Watch pairing is not ready yet', 503);
        }
        return handleApiError('API Error in POST /api/device-tokens', error);
    }
}
