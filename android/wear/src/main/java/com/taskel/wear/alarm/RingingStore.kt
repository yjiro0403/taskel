package com.taskel.wear.alarm

import com.taskel.wear.data.RingingAlarm
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/**
 * いま腕時計に出している鳴動中アラーム。
 * FCM（alarm_ringing / alarm_upsert / alarm_delete）と、アプリを開いたときの
 * GET /api/watch/alarms/ringing の両方から更新され、AlarmActivity が購読する。
 * 他の場所で止まったら current が null になり、S-04 は自動で閉じる。
 */
object RingingStore {
    private val _current = MutableStateFlow<RingingAlarm?>(null)
    val current: StateFlow<RingingAlarm?> = _current

    fun ring(alarm: RingingAlarm) {
        _current.value = alarm
    }

    /** 指定 ID が鳴動中なら消す（他端末での停止・スヌーズ・削除）。 */
    fun clear(alarmId: String) {
        if (_current.value?.id == alarmId) {
            _current.value = null
        }
    }

    fun clearAll() {
        _current.value = null
    }
}
