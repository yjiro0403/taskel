package com.taskel.wear.alarm

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import com.taskel.wear.R
import com.taskel.wear.data.RingingAlarm

/**
 * S-04（アラーム停止画面）を最前面に出すための全画面インテント通知。
 * 音は出さない（スマホが鳴っているため）。振動は AlarmActivity 側で行う。
 */
object AlarmNotifier {
    const val CHANNEL_ID = "taskel_wear_alarm"
    private const val NOTIFICATION_ID = 1001

    fun ensureChannel(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java)
        val channel = NotificationChannel(
            CHANNEL_ID,
            context.getString(R.string.alarm_channel_name),
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = context.getString(R.string.alarm_channel_desc)
            setSound(null, null)
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 800, 400)
            setBypassDnd(true)
        }
        manager.createNotificationChannel(channel)
    }

    fun showRinging(context: Context, alarm: RingingAlarm) {
        ensureChannel(context)
        val fullScreenPending = PendingIntent.getActivity(
            context,
            0,
            AlarmActivity.intent(context),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val title = alarm.taskTitle ?: alarm.label.ifEmpty {
            context.getString(R.string.alarm_ringing_title)
        }
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_alarm)
            .setContentTitle(title)
            .setContentText(context.getString(R.string.alarm_ringing_title))
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setOngoing(true)
            .setSilent(true)
            .setFullScreenIntent(fullScreenPending, true)
            .setContentIntent(fullScreenPending)
            .build()
        context.getSystemService(NotificationManager::class.java)
            .notify(NOTIFICATION_ID, notification)
        // 全画面インテントが抑止される環境向けの保険（スマホ版と同じ方式）。
        runCatching { context.startActivity(AlarmActivity.intent(context)) }
    }

    fun cancel(context: Context) {
        context.getSystemService(NotificationManager::class.java).cancel(NOTIFICATION_ID)
    }
}
