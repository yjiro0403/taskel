package com.taskel.wear.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import androidx.wear.compose.foundation.lazy.TransformingLazyColumn
import androidx.wear.compose.foundation.lazy.rememberTransformingLazyColumnState
import androidx.wear.compose.material3.Button
import androidx.wear.compose.material3.Card
import androidx.wear.compose.material3.EdgeButton
import androidx.wear.compose.material3.FilledTonalButton
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.OutlinedButton
import androidx.wear.compose.material3.ScreenScaffold
import androidx.wear.compose.material3.Text
import com.taskel.wear.R
import com.taskel.wear.data.ApiException
import com.taskel.wear.data.ChecklistItem
import com.taskel.wear.data.TodayRepo
import com.taskel.wear.data.WatchApi
import com.taskel.wear.data.WatchTask
import com.taskel.wear.data.optStringOrNull
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * S-02（実施中）/ S-03（未着手）のタスク詳細。
 * 実施中: 大きな残り時間、「完了」「完了して次へ」、下へスクロールで一時停止・メモ・持ち物。
 * 未着手: メモ・持ち物（タップでチェック）、「開始」。
 * 操作は成功（2xx）後に一覧を取り直す（共通契約）。
 */
@Composable
fun DetailScreen(
    taskId: String,
    occurrenceDate: String?,
    onBack: () -> Unit,
    onSwitchTask: (WatchTask) -> Unit,
    onUnpaired: () -> Unit,
) {
    val context = LocalContext.current.applicationContext
    val scope = rememberCoroutineScope()
    var task by remember { mutableStateOf(TodayRepo.findTask(taskId)) }
    var loadFailed by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var actionError by remember { mutableStateOf(false) }
    var now by remember { mutableStateOf(System.currentTimeMillis()) }
    var refreshKey by remember { mutableStateOf(0) }

    // IO で呼び、401 のときは Main（この呼び出し元）で S-05 へ遷移させる。
    suspend fun <T> api(block: () -> T): T? {
        val result = withContext(Dispatchers.IO) { runCatching(block) }
        val failure = result.exceptionOrNull()
        if (failure is ApiException && failure.code == 401) onUnpaired()
        return result.getOrNull()
    }

    val lifecycleOwner = LocalLifecycleOwner.current

    // 詳細の取得（一覧のタスクを先に出し、memo / checklist を足す）。
    // 前面表示中（STARTED）は 60 秒ごとに取り直し、画面復帰時にも取り直す。
    // 一覧側 refresh も合わせて行い、オフライン判定（操作可否）を更新する。
    LaunchedEffect(taskId, refreshKey) {
        lifecycleOwner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                TodayRepo.refresh(context)
                val detail = api { WatchApi.taskDetail(context, taskId, occurrenceDate) }
                if (detail != null) {
                    task = detail
                    loadFailed = false
                } else if (task == null) {
                    loadFailed = true
                }
                delay(60_000)
            }
        }
    }

    // 残り時間の 1 秒更新（前面表示中のみ。サーバー時刻ずれを補正）
    LaunchedEffect(Unit) {
        lifecycleOwner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                now = System.currentTimeMillis() +
                    (TodayRepo.snapshot.value?.serverOffset ?: 0L)
                delay(1_000)
            }
        }
    }

    LaunchedEffect(actionError) {
        if (actionError) {
            delay(3_000)
            actionError = false
        }
    }

    fun runAction(block: suspend () -> Unit) {
        if (busy) return
        busy = true
        scope.launch {
            // オフライン表示中でも、まず取り直して復帰していれば操作を受け付ける。
            // つながらないままなら「接続してからもう一度」。
            if (TodayRepo.offline.value && !TodayRepo.refresh(context)) {
                actionError = true
                busy = false
                return@launch
            }
            block()
            busy = false
        }
    }

    // 上から詰める TransformingLazyColumn（丸型での上部余白と欠けを防ぐ）。
    // リューズ・スワイプのスクロールは既定で有効。
    val listState = rememberTransformingLazyColumnState()
    ScreenScaffold(scrollState = listState) { contentPadding ->
        TransformingLazyColumn(
            state = listState,
            contentPadding = contentPadding,
        ) {
            val current = task
            if (current == null) {
                item {
                    Text(
                        stringResource(if (loadFailed) R.string.load_error else R.string.loading),
                        style = MaterialTheme.typography.bodySmall,
                        color = TaskelColors.dim,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.fillMaxWidth().padding(top = 24.dp),
                    )
                }
                if (loadFailed) {
                    item {
                        OutlinedButton(onClick = { refreshKey++ }) {
                            Text(stringResource(R.string.retry))
                        }
                    }
                }
                return@TransformingLazyColumn
            }

            // ---- タイトル・時間 ----
            item {
                Text(
                    current.title,
                    style = MaterialTheme.typography.titleMedium,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
                )
            }

            if (current.isRunning) {
                item { RunningBigTime(current, now) }
                item { RunningSubLine(current) }
            } else {
                item { MetaLine(current) }
            }

            if (actionError) {
                item {
                    Text(
                        stringResource(R.string.action_failed),
                        style = MaterialTheme.typography.bodySmall,
                        color = TaskelColors.overrun,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }

            // ---- 主操作 ----
            if (current.isRunning) {
                // 完了
                item {
                    Button(
                        onClick = {
                            runAction {
                                val ok = api { WatchApi.completeTask(context, current.id, null) }
                                if (ok != null) {
                                    TodayRepo.refresh(context)
                                    onBack()
                                } else {
                                    actionError = true
                                }
                            }
                        },
                        enabled = !busy,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text(stringResource(R.string.action_complete))
                    }
                }
                // 完了して次へ（次のタスク名を押す前に見せる）
                val next = TodayRepo.nextOpenTask(excludeId = current.id)
                if (next != null) {
                    item {
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            FilledTonalButton(
                                onClick = {
                                    runAction {
                                        // 次が仮想ルーチンのときは occurrenceDate も送る（統合契約）
                                        val response = api {
                                            WatchApi.completeTask(
                                                context,
                                                current.id,
                                                startNextId = next.id,
                                                startNextOccurrenceDate =
                                                    next.occurrenceDate.takeIf { next.isVirtual },
                                            )
                                        }
                                        if (response != null) {
                                            TodayRepo.refresh(context)
                                            val nextId = response.optStringOrNull("nextId")
                                            if (nextId != null) {
                                                val started = TodayRepo.findTask(nextId)
                                                    ?: next.copy(id = nextId, status = "in_progress")
                                                onSwitchTask(started)
                                            } else {
                                                // 完了はできたが次を開始できなかった → 一覧で通知
                                                TodayRepo.postNotice(R.string.next_start_failed)
                                                onBack()
                                            }
                                        } else {
                                            actionError = true
                                        }
                                    }
                                },
                                enabled = !busy,
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Text(stringResource(R.string.action_complete_next))
                            }
                            Text(
                                stringResource(R.string.next_prefix, next.title),
                                style = MaterialTheme.typography.labelSmall,
                                color = TaskelColors.dim,
                                textAlign = TextAlign.Center,
                                maxLines = 1,
                            )
                        }
                    }
                }
            } else if (!current.isDone) {
                // 開始（仮想タスクはサーバーで実体化され、応答直下の id が実 ID）
                item {
                    Button(
                        onClick = {
                            runAction {
                                val newId = api {
                                    WatchApi.startTask(
                                        context,
                                        current.id,
                                        current.occurrenceDate.takeIf { current.isVirtual },
                                    )
                                }
                                if (newId != null) {
                                    TodayRepo.refresh(context)
                                    val started = TodayRepo.findTask(newId)
                                        ?: current.copy(id = newId, status = "in_progress")
                                    onSwitchTask(started)
                                } else {
                                    actionError = true
                                }
                            }
                        },
                        enabled = !busy,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text("▶ " + stringResource(R.string.action_start))
                    }
                }
            }

            // ---- メモ（サーバー側で Markdown を外した文字だけが来る） ----
            val memo = current.memo
            if (!memo.isNullOrBlank()) {
                item { SectionLabel(stringResource(R.string.detail_memo)) }
                item {
                    Card(onClick = {}, enabled = false, modifier = Modifier.fillMaxWidth()) {
                        Text(memo, style = MaterialTheme.typography.bodySmall)
                    }
                }
            }

            // ---- 持ち物リスト ----
            if (current.checklist.isNotEmpty()) {
                item { SectionLabel(stringResource(R.string.detail_checklist)) }
                items(current.checklist.size) { index ->
                    val item = current.checklist[index]
                    ChecklistRow(
                        item = item,
                        enabled = !busy,
                        onToggle = { checked ->
                            runAction {
                                // 仮想タスクは occurrenceDate を送るとサーバーで実体化される
                                val ok = api {
                                    WatchApi.setChecklist(
                                        context,
                                        current.id,
                                        item.id,
                                        checked,
                                        occurrenceDate =
                                            current.occurrenceDate.takeIf { current.isVirtual },
                                    )
                                }
                                if (ok != null) {
                                    refreshKey++ // 2xx 後に再取得（共通契約）
                                } else {
                                    actionError = true
                                }
                            }
                        },
                    )
                }
            }

            // ---- 一時停止（実施中のみ・いちばん下、画面下端の EdgeButton） ----
            if (current.isRunning) {
                item {
                    EdgeButton(
                        onClick = {
                            runAction {
                                val ok = api { WatchApi.pauseTask(context, current.id) }
                                if (ok != null) {
                                    TodayRepo.refresh(context)
                                    onBack()
                                } else {
                                    actionError = true
                                }
                            }
                        },
                        enabled = !busy,
                    ) {
                        Text(stringResource(R.string.action_pause))
                    }
                }
            }
        }
    }
}

/** S-02 の大きな残り時間（見積もり無しは経過時間） */
@Composable
private fun RunningBigTime(task: WatchTask, now: Long) {
    val remaining = remainingMs(task, now)
    val (text, color) = when {
        remaining == null -> {
            val spentMs = task.actualMinutes * 60_000L +
                (task.startedAt?.let { (now - it).coerceAtLeast(0L) } ?: 0L)
            stringResource(R.string.elapsed_big, formatDuration(spentMs)) to TaskelColors.running
        }
        remaining >= 0 ->
            stringResource(R.string.remaining_big, formatDuration(remaining)) to TaskelColors.running
        else ->
            stringResource(R.string.overrun_big, formatDuration(-remaining)) to TaskelColors.overrun
    }
    Text(
        text,
        fontSize = 26.sp,
        fontWeight = FontWeight.Bold,
        color = color,
        textAlign = TextAlign.Center,
        modifier = Modifier.fillMaxWidth(),
    )
}

/** S-02 のサブ行: 「見積 30分・開始 9:50」 */
@Composable
private fun RunningSubLine(task: WatchTask) {
    val parts = buildList {
        if (task.estimatedMinutes > 0) add(stringResource(R.string.estimate_min, task.estimatedMinutes))
        task.startedAt?.let { add(stringResource(R.string.started_at, formatClock(it))) }
    }
    if (parts.isNotEmpty()) {
        Text(
            parts.joinToString("・"),
            style = MaterialTheme.typography.bodySmall,
            color = TaskelColors.dim,
            textAlign = TextAlign.Center,
            modifier = Modifier.fillMaxWidth(),
        )
    }
}

/** S-03 のメタ行: 「見積 30分・セクション: 午前」 */
@Composable
private fun MetaLine(task: WatchTask) {
    val parts = buildList {
        task.scheduledStart?.let { add(it) }
        if (task.estimatedMinutes > 0) add(stringResource(R.string.estimate_min, task.estimatedMinutes))
        task.sectionName?.let { add(stringResource(R.string.section_label, it)) }
    }
    if (parts.isNotEmpty()) {
        Text(
            parts.joinToString("・"),
            style = MaterialTheme.typography.bodySmall,
            color = TaskelColors.dim,
            textAlign = TextAlign.Center,
            modifier = Modifier.fillMaxWidth(),
        )
    }
}

@Composable
private fun SectionLabel(text: String) {
    Text(
        text,
        style = MaterialTheme.typography.labelMedium,
        color = TaskelColors.dim,
        textAlign = TextAlign.Center,
        modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
    )
}

@Composable
private fun ChecklistRow(item: ChecklistItem, enabled: Boolean, onToggle: (Boolean) -> Unit) {
    Card(
        onClick = { if (enabled) onToggle(!item.checked) },
        enabled = enabled,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                if (item.checked) "☑" else "☐",
                style = MaterialTheme.typography.titleMedium,
                color = if (item.checked) TaskelColors.running else TaskelColors.dim,
            )
            Spacer(Modifier.width(6.dp))
            Text(
                item.text,
                style = MaterialTheme.typography.bodySmall,
                color = if (item.checked) TaskelColors.dim else MaterialTheme.colorScheme.onSurface,
            )
        }
    }
}
