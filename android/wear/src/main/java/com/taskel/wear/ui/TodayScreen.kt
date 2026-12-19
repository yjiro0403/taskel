package com.taskel.wear.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.offset
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import androidx.wear.compose.foundation.lazy.TransformingLazyColumn
import androidx.wear.compose.foundation.lazy.rememberTransformingLazyColumnState
import androidx.wear.compose.material3.Card
import androidx.wear.compose.material3.CardDefaults
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.OutlinedButton
import androidx.wear.compose.material3.ScreenScaffold
import androidx.wear.compose.material3.Text
import com.taskel.wear.R
import com.taskel.wear.data.ApiException
import com.taskel.wear.data.DeviceStore
import com.taskel.wear.data.TodayRepo
import com.taskel.wear.data.WatchApi
import com.taskel.wear.data.WatchTask
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.roundToInt

/**
 * S-01 今日のタスク一覧（S-06 空表示・オフライン表示を含む）。
 * 上から 実施中 → 未着手（今日の予定）→ 完了。実施中チップは左スワイプで完了
 * （1 秒間は取り消せる）。表示中は 60 秒ごとに取り直す。
 */
@Composable
fun TodayScreen(
    onOpenTask: (WatchTask) -> Unit,
    onUnpaired: () -> Unit,
) {
    val context = LocalContext.current.applicationContext
    val scope = rememberCoroutineScope()
    val snapshot by TodayRepo.snapshot.collectAsState()
    val offline by TodayRepo.offline.collectAsState()
    val notice by TodayRepo.notice.collectAsState()
    var now by remember { mutableStateOf(System.currentTimeMillis()) }
    var actionError by remember { mutableStateOf(false) }
    // 左スワイプ完了の「1 秒取り消し」待ちのタスク
    val pendingComplete = remember { mutableStateMapOf<String, Job>() }

    val lifecycleOwner = LocalLifecycleOwner.current

    // 60 秒ごとの取り直し（前面表示中のみ。裏では取らない＝電池要件）
    LaunchedEffect(Unit) {
        TodayRepo.loadCacheIfEmpty(context)
        lifecycleOwner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                TodayRepo.refresh(context)
                if (!DeviceStore.isPaired(context)) {
                    onUnpaired() // Main ディスパッチャ上
                    return@repeatOnLifecycle
                }
                delay(60_000)
            }
        }
    }

    // 経過・残りは腕時計内で 1 秒ごとに計算（serverNow で時刻ずれ補正）
    LaunchedEffect(Unit) {
        lifecycleOwner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                now = System.currentTimeMillis() +
                    (TodayRepo.snapshot.value?.serverOffset ?: 0L)
                delay(1_000)
            }
        }
    }

    fun completeNow(task: WatchTask) {
        if (offline) {
            actionError = true
            return
        }
        if (pendingComplete.containsKey(task.id)) return
        val job = scope.launch {
            delay(1_000) // 取り消し猶予
            pendingComplete.remove(task.id)
            val result = withContext(Dispatchers.IO) {
                runCatching { WatchApi.completeTask(context, task.id, null) }
            }
            val failure = result.exceptionOrNull()
            if (failure == null) {
                TodayRepo.refresh(context)
            } else if (failure is ApiException && failure.code == 401) {
                onUnpaired() // Main スレッドで画面遷移
            } else {
                actionError = true
            }
        }
        pendingComplete[task.id] = job
    }

    // TransformingLazyColumn は上から詰めて並ぶ（丸型での上部余白と欠けを防ぐ）。
    // リューズ・スワイプのスクロールは既定で有効。
    val listState = rememberTransformingLazyColumnState()
    ScreenScaffold(scrollState = listState) { contentPadding ->
        TransformingLazyColumn(
            state = listState,
            modifier = Modifier,
            contentPadding = contentPadding,
        ) {
            val snap = snapshot

            // オフライン・エラー表示
            if (offline && snap != null) {
                item {
                    Text(
                        stringResource(R.string.offline_at, formatClock(snap.fetchedAt)),
                        style = MaterialTheme.typography.bodySmall,
                        color = TaskelColors.overrun,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
            val noticeRes = notice
            if (noticeRes != null) {
                item {
                    Text(
                        stringResource(noticeRes),
                        style = MaterialTheme.typography.bodySmall,
                        color = TaskelColors.overrun,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
            if (actionError) {
                item {
                    Text(
                        stringResource(R.string.offline_retry),
                        style = MaterialTheme.typography.bodySmall,
                        color = TaskelColors.overrun,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }

            if (snap == null) {
                item {
                    Text(
                        stringResource(if (offline) R.string.load_error else R.string.loading),
                        style = MaterialTheme.typography.bodySmall,
                        color = TaskelColors.dim,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.fillMaxWidth().padding(top = 24.dp),
                    )
                }
                return@TransformingLazyColumn
            }

            // ---- 実施中 ----
            item {
                SectionHeader(
                    text = "${stringResource(R.string.section_running)} ${snap.running.size}",
                    color = TaskelColors.running,
                )
            }
            if (snap.running.isEmpty()) {
                item {
                    Text(
                        stringResource(R.string.empty_running),
                        style = MaterialTheme.typography.bodySmall,
                        color = TaskelColors.dim,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
            items(snap.running.size) { index ->
                val task = snap.running[index]
                if (pendingComplete.containsKey(task.id)) {
                    PendingCompleteCard(
                        onUndo = {
                            pendingComplete.remove(task.id)?.cancel()
                        },
                    )
                } else {
                    RunningTaskCard(
                        task = task,
                        now = now,
                        onClick = { onOpenTask(task) },
                        onSwipeComplete = { completeNow(task) },
                    )
                }
            }

            // ---- 未着手（今日の予定） ----
            item { SectionHeader(stringResource(R.string.section_open)) }
            if (snap.open.isEmpty()) {
                item {
                    Text(
                        stringResource(R.string.empty_today),
                        style = MaterialTheme.typography.bodySmall,
                        color = TaskelColors.dim,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
            items(snap.open.size) { index ->
                val task = snap.open[index]
                OpenTaskCard(task = task, onClick = { onOpenTask(task) })
            }

            // ---- 完了 ----
            item {
                SectionHeader(
                    text = "${stringResource(R.string.section_done)} ${snap.done.size}",
                    color = TaskelColors.dim,
                )
            }
            items(snap.done.size) { index ->
                val task = snap.done[index]
                DoneTaskRow(task)
            }
        }
    }

    // 操作エラー・通知の表示は数秒で消す
    LaunchedEffect(actionError) {
        if (actionError) {
            delay(3_000)
            actionError = false
        }
    }
    LaunchedEffect(notice) {
        if (notice != null) {
            delay(5_000)
            TodayRepo.clearNotice()
        }
    }
}

@Composable
private fun SectionHeader(text: String, color: androidx.compose.ui.graphics.Color = TaskelColors.dim) {
    Text(
        text,
        style = MaterialTheme.typography.labelMedium,
        color = color,
        fontWeight = FontWeight.SemiBold,
        textAlign = TextAlign.Center,
        modifier = Modifier.fillMaxWidth().padding(top = 6.dp, bottom = 2.dp),
    )
}

/** 実施中チップ（緑枠）。タップで詳細、左スワイプで完了。 */
@Composable
private fun RunningTaskCard(
    task: WatchTask,
    now: Long,
    onClick: () -> Unit,
    onSwipeComplete: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val offsetX = remember { Animatable(0f) }
    var widthPx by remember { mutableStateOf(0) }

    Card(
        onClick = onClick,
        border = BorderStroke(1.dp, TaskelColors.running),
        modifier = Modifier
            .fillMaxWidth()
            .onSizeChanged { widthPx = it.width }
            .offset { IntOffset(offsetX.value.roundToInt(), 0) }
            .pointerInput(task.id) {
                detectHorizontalDragGestures(
                    onDragEnd = {
                        val threshold = widthPx * 0.4f
                        if (offsetX.value < -threshold) {
                            onSwipeComplete()
                        }
                        scope.launch { offsetX.animateTo(0f) }
                    },
                    onDragCancel = { scope.launch { offsetX.animateTo(0f) } },
                ) { change, dragAmount ->
                    change.consume()
                    scope.launch {
                        // 右（戻る方向）には動かさない
                        offsetX.snapTo((offsetX.value + dragAmount).coerceAtMost(0f))
                    }
                }
            },
    ) {
        Text(
            task.title,
            style = MaterialTheme.typography.bodyMedium,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
        Spacer(Modifier.height(2.dp))
        val remaining = remainingMs(task, now)
        if (remaining != null) {
            val minutes = (remaining / 60_000L)
            if (remaining >= 0) {
                Text(
                    stringResource(R.string.remaining_min, minutes),
                    style = MaterialTheme.typography.labelSmall,
                    color = TaskelColors.running,
                )
            } else {
                Text(
                    stringResource(R.string.overrun_min, -minutes),
                    style = MaterialTheme.typography.labelSmall,
                    color = TaskelColors.overrun,
                )
            }
        } else {
            Text(
                stringResource(R.string.elapsed_min, spentMinutes(task, now)),
                style = MaterialTheme.typography.labelSmall,
                color = TaskelColors.dim,
            )
        }
    }
}

/** 左スワイプ直後の「完了します… 取り消し」表示（1 秒） */
@Composable
private fun PendingCompleteCard(onUndo: () -> Unit) {
    Card(onClick = onUndo, modifier = Modifier.fillMaxWidth()) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                stringResource(R.string.completing),
                style = MaterialTheme.typography.bodySmall,
                color = TaskelColors.dim,
                modifier = Modifier.weight(1f),
            )
            Spacer(Modifier.width(4.dp))
            OutlinedButton(onClick = onUndo) {
                Text(stringResource(R.string.undo), style = MaterialTheme.typography.labelSmall)
            }
        }
    }
}

/** 未着手タスク行: タイトル + 予定時刻（なければ見積もり分） */
@Composable
private fun OpenTaskCard(task: WatchTask, onClick: () -> Unit) {
    Card(onClick = onClick, modifier = Modifier.fillMaxWidth()) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                task.title,
                style = MaterialTheme.typography.bodyMedium,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Spacer(Modifier.width(6.dp))
            val trailing = task.scheduledStart
                ?: task.estimatedMinutes.takeIf { it > 0 }
                    ?.let { stringResource(R.string.actual_min, it) }
            if (trailing != null) {
                Text(
                    trailing,
                    style = MaterialTheme.typography.labelSmall,
                    color = TaskelColors.dim,
                )
            }
        }
    }
}

/** 完了タスク行（薄く、タップなし） */
@Composable
private fun DoneTaskRow(task: WatchTask) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            task.title,
            style = MaterialTheme.typography.bodySmall,
            color = TaskelColors.dim,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        if (task.actualMinutes > 0) {
            Spacer(Modifier.width(6.dp))
            Text(
                stringResource(R.string.actual_min, task.actualMinutes),
                style = MaterialTheme.typography.labelSmall,
                color = TaskelColors.dim,
            )
        }
    }
}
