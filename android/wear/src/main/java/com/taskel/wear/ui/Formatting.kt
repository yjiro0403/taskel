package com.taskel.wear.ui

import com.taskel.wear.data.WatchTask
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** epoch ms → "9:50"（端末タイムゾーン） */
fun formatClock(epochMs: Long): String =
    SimpleDateFormat("H:mm", Locale.getDefault()).format(Date(epochMs))

/** 残り/経過の大表示用 "8:20"・"1:02:05"（負値は呼び出し側で絶対値にする） */
fun formatDuration(ms: Long): String {
    val totalSeconds = ms / 1000
    val h = totalSeconds / 3600
    val m = (totalSeconds % 3600) / 60
    val s = totalSeconds % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%d:%02d".format(m, s)
}

/** 実施中タスクの消費合計（分）。actualMinutes + 今回セッションの経過分。 */
fun spentMinutes(task: WatchTask, now: Long): Long {
    val session = task.startedAt?.let { ((now - it).coerceAtLeast(0L)) / 60_000L } ?: 0L
    return task.actualMinutes + session
}

/** 実施中タスクの残り（ms）。見積もりが無ければ null。負値は超過。 */
fun remainingMs(task: WatchTask, now: Long): Long? {
    if (task.estimatedMinutes <= 0) return null
    val spentMs = task.actualMinutes * 60_000L +
        (task.startedAt?.let { (now - it).coerceAtLeast(0L) } ?: 0L)
    return task.estimatedMinutes * 60_000L - spentMs
}
