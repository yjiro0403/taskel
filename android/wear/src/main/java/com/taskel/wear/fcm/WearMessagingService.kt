package com.taskel.wear.fcm

import android.util.Log
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import com.taskel.wear.alarm.AlarmNotifier
import com.taskel.wear.alarm.RingingStore
import com.taskel.wear.data.DeviceStore
import com.taskel.wear.data.RingingAlarm
import com.taskel.wear.data.WatchApi
import kotlin.concurrent.thread

/**
 * サーバーからの FCM data メッセージ受信。
 * - alarm_ringing: どこかの端末でアラームが鳴り始めた → 連携済みなら S-04 を全画面で出す（未連携時は無視）。
 *   payload: {type:'alarm_ringing', id, label, taskTitle, fireAt(ms文字列), snoozeMinutes?}
 * - alarm_upsert: status が scheduled 以外、fireAt が未来（スヌーズ）、または ringingAt キーがあり空文字（鳴動解除）なら S-04 を閉じる。
 * - alarm_delete: S-04 を閉じる。
 * google-services.json 無しのビルドでは FirebaseApp が初期化されず、このサービスは動かない。
 */
class WearMessagingService : FirebaseMessagingService() {

    override fun onMessageReceived(message: RemoteMessage) {
        val data = message.data
        val type = data["type"] ?: return
        val id = data["id"]
        if (id.isNullOrBlank()) {
            Log.w(TAG, "FCM message without alarm id (type=$type)")
            return
        }

        when (type) {
            "alarm_ringing" -> {
                if (!DeviceStore.isPaired(this)) {
                    Log.i(TAG, "Ignored FCM alarm_ringing $id (unpaired)")
                    return
                }
                val alarm = RingingAlarm(
                    id = id,
                    label = data["label"].orEmpty(),
                    taskTitle = data["taskTitle"]?.takeIf { it.isNotBlank() },
                    fireAt = data["fireAt"]?.toLongOrNull(),
                    snoozeMinutes = data["snoozeMinutes"]?.toIntOrNull()
                        ?: RingingAlarm.DEFAULT_SNOOZE_MINUTES,
                )
                Log.i(TAG, "FCM alarm_ringing $id")
                RingingStore.ring(alarm)
                AlarmNotifier.showRinging(this, alarm)
            }

            "alarm_upsert" -> {
                val status = data["status"] ?: "scheduled"
                val fireAt = data["fireAt"]?.toLongOrNull()
                val snoozedToFuture = fireAt != null && fireAt > System.currentTimeMillis()
                val ringingCleared = data.containsKey("ringingAt") && data["ringingAt"] == ""
                if (status != "scheduled" || snoozedToFuture || ringingCleared) {
                    // 他の場所で止まった・スヌーズされた・鳴動解除された → S-04 を閉じる。
                    dismissLocally(id)
                }
            }

            "alarm_delete" -> dismissLocally(id)

            else -> Log.i(TAG, "Ignored FCM type: $type")
        }
    }

    private fun dismissLocally(alarmId: String) {
        val wasShowing = RingingStore.current.value?.id == alarmId
        RingingStore.clear(alarmId)
        if (wasShowing) {
            AlarmNotifier.cancel(this)
        }
        Log.i(TAG, "FCM cleared alarm $alarmId (showing=$wasShowing)")
    }

    /** トークンのローテーション。連携済みならその場でサーバーへ登録し直す。 */
    override fun onNewToken(token: String) {
        DeviceStore.saveFcmToken(this, token)
        if (!DeviceStore.isPaired(this)) return
        val app = applicationContext
        thread(name = "taskel-wear-token") {
            runCatching {
                WatchApi.registerFcmToken(app, token, android.os.Build.MODEL)
                DeviceStore.markFcmRegistered(app, token)
            }.onFailure { Log.w(TAG, "FCM token register failed: ${it.message}") }
        }
    }

    companion object {
        private const val TAG = "TaskelWearFcm"
    }
}
