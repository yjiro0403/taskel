package com.taskel.wear.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.wear.compose.material3.Button
import androidx.wear.compose.material3.FilledTonalButton
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.Text
import com.taskel.wear.R
import com.taskel.wear.data.RingingAlarm
import com.taskel.wear.data.WatchApi
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * S-04 アラーム停止画面。
 * 「停止」→ /api/device-alarms/report (dismiss) で全端末が止まる。
 * 「スヌーズ」→ 同 (snooze, fireAt=now+分数)。
 * 他の場所で止まったとき（alarm が null になったとき）は黙って閉じる。
 */
@Composable
fun AlarmScreen(
    alarm: RingingAlarm?,
    onStopVibration: () -> Unit,
    onFinished: () -> Unit,
) {
    val context = androidx.compose.ui.platform.LocalContext.current.applicationContext
    val scope = rememberCoroutineScope()
    var resultText by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }

    val stoppedText = stringResource(R.string.alarm_stopped)
    val snoozeMinutes = alarm?.snoozeMinutes ?: RingingAlarm.DEFAULT_SNOOZE_MINUTES
    val snoozedText = stringResource(R.string.alarm_snoozed, snoozeMinutes)

    // 他の場所で止まった（FCM の alarm_upsert / delete）→ そのまま閉じる。
    LaunchedEffect(alarm) {
        if (alarm == null && resultText == null) onFinished()
    }

    fun report(action: String, doneText: String) {
        val target = alarm ?: return
        if (busy) return
        busy = true
        failed = false
        onStopVibration()
        scope.launch {
            val ok = withContext(Dispatchers.IO) {
                runCatching {
                    val fireAt = if (action == "snooze") {
                        System.currentTimeMillis() + target.snoozeMinutes * 60_000L
                    } else null
                    WatchApi.reportAlarm(context, target.id, action, fireAt)
                }.isSuccess
            }
            if (ok) {
                resultText = doneText
                delay(1_000)
                com.taskel.wear.alarm.RingingStore.clearAll()
                onFinished()
            } else {
                busy = false
                failed = true
            }
        }
    }

    Box(
        modifier = Modifier.fillMaxSize(),
        contentAlignment = Alignment.Center,
    ) {
        val result = resultText
        if (result != null) {
            // 「止めました」を 1 秒出して閉じる
            Text(result, style = MaterialTheme.typography.titleLarge, textAlign = TextAlign.Center)
        } else if (alarm != null) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 16.dp, vertical = 24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                Text(
                    stringResource(R.string.alarm_ringing_title),
                    style = MaterialTheme.typography.bodySmall,
                    color = TaskelColors.dim,
                    textAlign = TextAlign.Center,
                )
                Spacer(Modifier.height(6.dp))
                Text(
                    (alarm.taskTitle ?: alarm.label).ifEmpty { stringResource(R.string.app_name) },
                    style = MaterialTheme.typography.titleMedium,
                    textAlign = TextAlign.Center,
                    maxLines = 2,
                )
                alarm.fireAt?.let {
                    Spacer(Modifier.height(2.dp))
                    Text(
                        stringResource(R.string.alarm_fire_at, formatClock(it)),
                        style = MaterialTheme.typography.bodySmall,
                        color = TaskelColors.dim,
                    )
                }
                if (failed) {
                    Spacer(Modifier.height(4.dp))
                    Text(
                        stringResource(R.string.action_failed),
                        style = MaterialTheme.typography.bodySmall,
                        color = TaskelColors.overrun,
                        textAlign = TextAlign.Center,
                    )
                }
                Spacer(Modifier.height(12.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.Center,
                ) {
                    Button(
                        onClick = { report("dismiss", stoppedText) },
                        enabled = !busy,
                        modifier = Modifier.weight(1f),
                    ) {
                        Text(stringResource(R.string.alarm_stop), textAlign = TextAlign.Center)
                    }
                    Spacer(Modifier.width(8.dp))
                    FilledTonalButton(
                        onClick = { report("snooze", snoozedText) },
                        enabled = !busy,
                        modifier = Modifier.weight(1f),
                    ) {
                        Text(stringResource(R.string.alarm_snooze), textAlign = TextAlign.Center)
                    }
                }
            }
        }
    }
}
