package com.taskel.wear.data

import android.content.Context
import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject

/**
 * 今日の一覧の共有状態。一覧と詳細の両方から参照し、操作の成功（2xx）後に
 * refresh() で取り直す（共通契約）。オフライン時は最後のキャッシュを出す。
 */
object TodayRepo {
    private const val TAG = "TaskelTodayRepo"

    private val _snapshot = MutableStateFlow<TodaySnapshot?>(null)
    val snapshot: StateFlow<TodaySnapshot?> = _snapshot

    /** true = 最後の取得が失敗（表示中の snapshot はキャッシュ） */
    private val _offline = MutableStateFlow(false)
    val offline: StateFlow<Boolean> = _offline

    private val mutex = Mutex()

    /** 一覧の上に数秒出す通知（例: 次のタスクを開始できなかった）。string リソース ID。 */
    private val _notice = MutableStateFlow<Int?>(null)
    val notice: StateFlow<Int?> = _notice

    fun postNotice(resId: Int) {
        _notice.value = resId
    }

    fun clearNotice() {
        _notice.value = null
    }

    /** 起動直後にキャッシュを先に出す（速さ要件: 保存分を先に表示）。 */
    fun loadCacheIfEmpty(context: Context) {
        if (_snapshot.value != null) return
        val cached = DeviceStore.loadTodayCache(context) ?: return
        runCatching {
            _snapshot.value = TodaySnapshot.fromJson(JSONObject(cached.first), cached.second)
            _offline.value = true
        }.onFailure { Log.w(TAG, "cache parse failed: ${it.message}") }
    }

    /**
     * サーバーから取り直す。成功で snapshot を置き換えキャッシュへ保存。
     * 失敗（オフライン等）は offline=true にして表示中の内容を保つ。
     * 401 は WatchApi 側で端末秘密が消えるので、呼び出し側が isPaired で S-05 へ戻す。
     */
    suspend fun refresh(context: Context): Boolean = mutex.withLock {
        withContext(Dispatchers.IO) {
            runCatching { WatchApi.today(context) }
                .onSuccess { (snap, raw) ->
                    _snapshot.value = snap
                    _offline.value = false
                    DeviceStore.saveTodayCache(context, raw, snap.fetchedAt)
                }
                .onFailure {
                    Log.w(TAG, "today fetch failed: ${it.message}")
                    _offline.value = true
                }
                .isSuccess
        }
    }

    fun clear() {
        _snapshot.value = null
        _offline.value = false
    }

    /** 一覧にいるタスクを ID で引く（詳細のフォールバック表示用）。 */
    fun findTask(id: String): WatchTask? {
        val snap = _snapshot.value ?: return null
        return (snap.running + snap.open + snap.done).firstOrNull { it.id == id }
    }

    /** 「完了して次へ」の候補: 一覧で次にある未着手タスク。 */
    fun nextOpenTask(excludeId: String? = null): WatchTask? =
        _snapshot.value?.open?.firstOrNull { it.id != excludeId }
}
