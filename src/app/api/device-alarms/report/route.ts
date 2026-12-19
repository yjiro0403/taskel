import { NextResponse, after } from 'next/server';

import { decideDeviceReport, hashDeviceSecret, readDeviceSecretHeader } from '@/lib/alarms/deviceReport';
import { handleApiError, jsonError } from '@/lib/api/errors';
import { parseJsonBody } from '@/lib/api/request';
import { alarmUpsertPush, sendAlarmPushToUser, sendAlarmRingingToWatches } from '@/lib/server/fcm';
import { requireWatchUser } from '@/lib/server/watchAuth';
import { createAdminClient } from '@/lib/supabase/admin';
import { mapAlarm } from '@/lib/supabase/mappers';
import { deviceAlarmReportSchema } from '@/lib/validations/alarm';

/**
 * アプリの WebView が止まっていても、端末が鳴動・停止・スヌーズを報告する。
 * 認可はログインセッションではなく、登録済み端末秘密の SHA-256 で行う。
 * スマホは device_tokens、腕時計は watch_pairings（FCM 未登録でも可、解除済みは拒否）。
 */
export async function POST(req: Request) {
    try {
        const secret = readDeviceSecretHeader(req);
        if (!secret) {
            return jsonError('Unauthorized', 401);
        }

        const body = await parseJsonBody(req, deviceAlarmReportSchema);
        const admin = createAdminClient();
        const { data: device, error: deviceError } = await admin
            .from('device_tokens')
            .select('user_id, platform')
            .eq('device_secret_hash', hashDeviceSecret(secret))
            .maybeSingle();

        if (deviceError) {
            throw deviceError;
        }

        // 腕時計は device_tokens の行があっても watch_pairings の解除状態を優先する。
        // FCM 未登録（device_tokens に行がない）腕時計も watch_pairings で認可する。
        const userId =
            device && device.platform !== 'wear_os'
                ? device.user_id
                : await requireWatchUser(req);
        if (!userId) {
            return jsonError('Unauthorized', 401);
        }

        const { data: row, error: alarmError } = await admin
            .from('alarms')
            .select('*')
            .eq('id', body.alarmId)
            .eq('user_id', userId)
            .maybeSingle();

        if (alarmError) {
            throw alarmError;
        }
        if (!row) {
            return NextResponse.json({ outcome: 'stop' });
        }

        const decision = decideDeviceReport(
            { status: row.status, ringingAt: row.ringing_at },
            body.action,
            new Date(),
            body.fireAt
        );

        if (decision.kind === 'reject') {
            return jsonError('Invalid snooze time', 400);
        }

        if (decision.kind === 'ringing') {
            if (decision.changed) {
                const ringingAt = new Date();
                const { data: updated, error: updateError } = await admin
                    .from('alarms')
                    .update({ ringing_at: ringingAt.toISOString() })
                    .eq('id', row.id)
                    .eq('user_id', userId)
                    .eq('status', 'scheduled')
                    .is('ringing_at', null)
                    .select('id')
                    .maybeSingle();
                if (updateError) {
                    throw updateError;
                }
                if (updated) {
                    // 鳴動が新しく立ったときだけ、腕時計へ停止画面を出させる。
                    const alarm = { ...mapAlarm(row), ringingAt: ringingAt.getTime() };
                    after(() => sendAlarmRingingToWatches(admin, userId, alarm));
                } else {
                    const { data: again, error: againError } = await admin
                        .from('alarms')
                        .select('status, ringing_at')
                        .eq('id', row.id)
                        .eq('user_id', userId)
                        .maybeSingle();
                    if (againError) {
                        throw againError;
                    }
                    if (!(again?.status === 'scheduled' && again.ringing_at)) {
                        return NextResponse.json({ outcome: 'stop' });
                    }
                }
            }
            return NextResponse.json({ outcome: 'ringing' });
        }

        if (decision.kind === 'snooze') {
            const { data: updated, error: updateError } = await admin
                .from('alarms')
                .update({ fire_at: decision.fireAt, ringing_at: null })
                .eq('id', row.id)
                .eq('user_id', userId)
                .eq('status', 'scheduled')
                .select('*')
                .maybeSingle();
            if (updateError) {
                throw updateError;
            }
            if (!updated) {
                return NextResponse.json({ outcome: 'stop' });
            }
            const alarm = mapAlarm(updated);
            after(() => sendAlarmPushToUser(admin, userId, alarmUpsertPush(alarm)));
            return NextResponse.json({ outcome: 'snoozed' });
        }

        if (decision.changed) {
            const { data: updated, error: updateError } = await admin
                .from('alarms')
                .update({ status: 'dismissed', ringing_at: null })
                .eq('id', row.id)
                .eq('user_id', userId)
                .select('*')
                .maybeSingle();
            if (updateError) {
                throw updateError;
            }
            if (updated) {
                const alarm = mapAlarm(updated);
                after(() => sendAlarmPushToUser(admin, userId, alarmUpsertPush(alarm)));
            }
        } else if (row.status !== 'scheduled') {
            // 先に別の場所で止まっていても、鳴り続けている端末へもう一度届ける。
            after(() => sendAlarmPushToUser(admin, userId, alarmUpsertPush(mapAlarm(row))));
        }

        return NextResponse.json({ outcome: 'stop' });
    } catch (error) {
        return handleApiError('API Error in POST /api/device-alarms/report', error);
    }
}
