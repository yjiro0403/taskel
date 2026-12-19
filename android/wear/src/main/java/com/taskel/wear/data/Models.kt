package com.taskel.wear.data

import org.json.JSONArray
import org.json.JSONObject

/**
 * /api/watch 配下の API が返すタスクの共通形。
 * 共通契約: 時刻は epoch ms、today / occurrenceDate は YYYY-MM-DD、
 * scheduledStart は Web 準拠の "HH:mm"、checklist は [{id,text,checked}]。
 */
data class ChecklistItem(
    val id: String,
    val text: String,
    val checked: Boolean,
)

data class WatchTask(
    val id: String,
    val title: String,
    val status: String,
    val scheduledStart: String?,
    val estimatedMinutes: Int,
    val actualMinutes: Int,
    val startedAt: Long?,
    val isVirtual: Boolean,
    val routineId: String?,
    val occurrenceDate: String?,
    // 詳細（GET /api/watch/tasks/:id）のみ
    val memo: String? = null,
    val sectionName: String? = null,
    val checklist: List<ChecklistItem> = emptyList(),
) {
    val isRunning: Boolean get() = status == "in_progress"
    val isDone: Boolean get() = status == "done"

    companion object {
        fun fromJson(obj: JSONObject): WatchTask = WatchTask(
            id = obj.optString("id"),
            title = obj.optString("title"),
            status = obj.optString("status", "open"),
            scheduledStart = obj.optStringOrNull("scheduledStart"),
            estimatedMinutes = obj.optInt("estimatedMinutes", 0),
            actualMinutes = obj.optInt("actualMinutes", 0),
            startedAt = obj.optLongOrNull("startedAt"),
            isVirtual = obj.optBoolean("isVirtual", false),
            routineId = obj.optStringOrNull("routineId"),
            occurrenceDate = obj.optStringOrNull("occurrenceDate"),
            memo = obj.optStringOrNull("memo"),
            sectionName = obj.optStringOrNull("sectionName"),
            checklist = parseChecklist(obj.optJSONArray("checklist")),
        )

        private fun parseChecklist(array: JSONArray?): List<ChecklistItem> {
            if (array == null) return emptyList()
            return buildList {
                for (i in 0 until array.length()) {
                    val item = array.optJSONObject(i) ?: continue
                    add(
                        ChecklistItem(
                            id = item.optString("id"),
                            text = item.optString("text"),
                            checked = item.optBoolean("checked", false),
                        )
                    )
                }
            }
        }
    }
}

/** GET /api/watch/today の応答。serverNow で端末との時刻ずれを補正する。 */
data class TodaySnapshot(
    val today: String,
    val serverNow: Long,
    val running: List<WatchTask>,
    val open: List<WatchTask>,
    val done: List<WatchTask>,
    /** この端末で取得した時刻（epoch ms）。オフライン表示「○時点」に使う。 */
    val fetchedAt: Long,
) {
    /** サーバー時刻と端末時刻の差。now() = System.currentTimeMillis() + offset */
    val serverOffset: Long get() = serverNow - fetchedAt

    companion object {
        fun fromJson(obj: JSONObject, fetchedAt: Long): TodaySnapshot = TodaySnapshot(
            today = obj.optString("today"),
            serverNow = obj.optLong("serverNow", fetchedAt),
            running = parseTasks(obj.optJSONArray("running")),
            open = parseTasks(obj.optJSONArray("open")),
            done = parseTasks(obj.optJSONArray("done")),
            fetchedAt = fetchedAt,
        )

        private fun parseTasks(array: JSONArray?): List<WatchTask> {
            if (array == null) return emptyList()
            return buildList {
                for (i in 0 until array.length()) {
                    val item = array.optJSONObject(i) ?: continue
                    add(WatchTask.fromJson(item))
                }
            }
        }
    }
}

/** 鳴動中アラーム（FCM の alarm_ringing、または GET /api/watch/alarms/ringing）。 */
data class RingingAlarm(
    val id: String,
    val label: String,
    val taskTitle: String?,
    val fireAt: Long?,
    val snoozeMinutes: Int = DEFAULT_SNOOZE_MINUTES,
) {
    companion object {
        const val DEFAULT_SNOOZE_MINUTES = 5

        fun fromJson(obj: JSONObject): RingingAlarm = RingingAlarm(
            id = obj.optString("id"),
            label = obj.optString("label"),
            taskTitle = obj.optStringOrNull("taskTitle"),
            fireAt = obj.optLongOrNull("fireAt"),
            snoozeMinutes = obj.optInt("snoozeMinutes", DEFAULT_SNOOZE_MINUTES),
        )
    }
}

internal fun JSONObject.optStringOrNull(key: String): String? {
    if (isNull(key)) return null
    val value = optString(key, "")
    return value.ifEmpty { null }
}

internal fun JSONObject.optLongOrNull(key: String): Long? {
    if (isNull(key)) return null
    return if (has(key)) optLong(key) else null
}
