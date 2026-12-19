package com.taskel.wear.fcm

import android.content.Context
import android.os.Build
import android.util.Log
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import com.taskel.wear.data.DeviceStore
import com.taskel.wear.data.WatchApi
import kotlin.concurrent.thread

/**
 * FCM トークンを /api/device-tokens（ヘッダー認証 + platform:"wear_os"）へ登録する。
 * google-services.json 無しのビルドでは FirebaseApp が初期化されないため何もしない
 * （連携・タスク操作は FCM 無しでも動く。アラーム鳴動通知だけが届かない）。
 */
object FcmRegistrar {
    private const val TAG = "TaskelWearFcmReg"

    fun syncToken(context: Context, force: Boolean = false) {
        val app = context.applicationContext
        if (!DeviceStore.isPaired(app)) return
        if (FirebaseApp.getApps(app).isEmpty()) {
            Log.i(TAG, "Firebase not configured; skip FCM registration")
            return
        }
        if (!force && DeviceStore.isFcmRegistered(app)) return
        FirebaseMessaging.getInstance().token
            .addOnSuccessListener { token ->
                if (token.isNullOrBlank()) return@addOnSuccessListener
                DeviceStore.saveFcmToken(app, token)
                thread(name = "taskel-wear-token") {
                    runCatching {
                        WatchApi.registerFcmToken(app, token, Build.MODEL)
                        DeviceStore.markFcmRegistered(app, token)
                        Log.i(TAG, "FCM token registered")
                    }.onFailure { Log.w(TAG, "FCM token register failed: ${it.message}") }
                }
            }
            .addOnFailureListener { Log.w(TAG, "FCM token fetch failed: ${it.message}") }
    }
}
