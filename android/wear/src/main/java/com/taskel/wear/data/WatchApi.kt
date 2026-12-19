package com.taskel.wear.data

import android.content.Context
import android.util.Log
import com.taskel.wear.BuildConfig
import java.net.URLEncoder
import java.util.concurrent.TimeUnit
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

/** 2xx 以外の応答。401 は呼び出し側で連携解除（S-05 へ戻す）扱いにする。 */
class ApiException(val code: Int, message: String) : Exception(message)

/**
 * taskel.vercel.app の /api/watch 配下を直接呼ぶ薄いクライアント。
 * すべて同期呼び出しなので Dispatchers.IO から使う。
 * 認証は X-Taskel-Device-Secret ヘッダー（連携 API の start/status を除く）。
 */
object WatchApi {
    private const val TAG = "TaskelWatchApi"
    private const val SECRET_HEADER = "X-Taskel-Device-Secret"
    private const val TIMEOUT_MS = 10_000

    val base: String get() = BuildConfig.TASKEL_API_BASE.trimEnd('/')

    // ---- 連携（S-05） ----

    /** POST /api/watch/pair/start → {pairingId, userCode, expiresAt} */
    fun pairStart(secretHash: String, deviceName: String): JSONObject =
        request("POST", "/api/watch/pair/start", secret = null) {
            put("secretHash", secretHash)
            put("deviceName", deviceName)
        }

    /** GET /api/watch/pair/status?id= → {state: pending|approved|expired} */
    fun pairStatus(pairingId: String): String {
        val encoded = URLEncoder.encode(pairingId, "UTF-8")
        val result = request("GET", "/api/watch/pair/status?id=$encoded", secret = null)
        return result.optString("state", "pending")
    }

    // ---- タスク ----

    /** GET /api/watch/today。キャッシュ用に生 JSON 文字列も返す。 */
    fun today(context: Context): Pair<TodaySnapshot, String> {
        val raw = authedRaw(context, "GET", "/api/watch/today")
        val fetchedAt = System.currentTimeMillis()
        return TodaySnapshot.fromJson(JSONObject(raw), fetchedAt) to raw
    }

    /** GET /api/watch/tasks/:id（詳細は直接 task JSON）。仮想タスクは occurrenceDate を付ける。 */
    fun taskDetail(context: Context, id: String, occurrenceDate: String?): WatchTask {
        var path = "/api/watch/tasks/${URLEncoder.encode(id, "UTF-8")}"
        if (occurrenceDate != null) {
            path += "?occurrenceDate=${URLEncoder.encode(occurrenceDate, "UTF-8")}"
        }
        return WatchTask.fromJson(JSONObject(authedRaw(context, "GET", path)))
    }

    /**
     * POST /api/watch/tasks/:id/start。仮想タスクは {occurrenceDate} を送り、
     * サーバーで実体化される。成功応答の直下 id が実体化後のタスク ID。
     */
    fun startTask(context: Context, id: String, occurrenceDate: String?): String {
        val result = authedRequest(
            context, "POST", "/api/watch/tasks/${URLEncoder.encode(id, "UTF-8")}/start"
        ) {
            if (occurrenceDate != null) put("occurrenceDate", occurrenceDate)
        }
        return result.optString("id", id)
    }

    /**
     * POST /api/watch/tasks/:id/complete。{startNextId} を送ると完了と次の開始を
     * 1 回で行う。次が仮想ルーチンのときは startNextOccurrenceDate も送る。
     * 成功応答の直下 nextId が開始された実タスク ID（開始できなかったときは null）。
     */
    fun completeTask(
        context: Context,
        id: String,
        startNextId: String? = null,
        startNextOccurrenceDate: String? = null,
    ): JSONObject =
        authedRequest(
            context, "POST", "/api/watch/tasks/${URLEncoder.encode(id, "UTF-8")}/complete"
        ) {
            if (startNextId != null) put("startNextId", startNextId)
            if (startNextOccurrenceDate != null) put("startNextOccurrenceDate", startNextOccurrenceDate)
        }

    /** POST /api/watch/tasks/:id/pause（open に戻し、経過分を加算）。 */
    fun pauseTask(context: Context, id: String) {
        authedRequest(context, "POST", "/api/watch/tasks/${URLEncoder.encode(id, "UTF-8")}/pause")
    }

    /**
     * PATCH /api/watch/tasks/:id/checklist {itemId, checked}。
     * 仮想タスクは {occurrenceDate} も送り、サーバーで実体化してからチェックされる。
     */
    fun setChecklist(
        context: Context,
        id: String,
        itemId: String,
        checked: Boolean,
        occurrenceDate: String? = null,
    ) {
        authedRequest(
            context, "PATCH", "/api/watch/tasks/${URLEncoder.encode(id, "UTF-8")}/checklist"
        ) {
            put("itemId", itemId)
            put("checked", checked)
            if (occurrenceDate != null) put("occurrenceDate", occurrenceDate)
        }
    }

    // ---- アラーム ----

    /** GET /api/watch/alarms/ringing → 鳴動中の取り直し（アプリを開いたとき）。 */
    fun ringingAlarms(context: Context): List<RingingAlarm> {
        val result = JSONObject(authedRaw(context, "GET", "/api/watch/alarms/ringing"))
        val array = result.optJSONArray("alarms") ?: return emptyList()
        return buildList {
            for (i in 0 until array.length()) {
                val item = array.optJSONObject(i) ?: continue
                add(RingingAlarm.fromJson(item))
            }
        }
    }

    /**
     * POST /api/device-alarms/report（既存 API をそのまま使う）。
     * action は ring / dismiss / snooze。snooze は fireAt（epoch ms）必須。
     */
    fun reportAlarm(context: Context, alarmId: String, action: String, fireAt: Long? = null) {
        authedRequest(context, "POST", "/api/device-alarms/report") {
            put("alarmId", alarmId)
            put("action", action)
            if (fireAt != null) put("fireAt", fireAt)
        }
    }

    /** POST /api/device-tokens（ヘッダー認証 + {fcmToken, platform:"wear_os"}）。 */
    fun registerFcmToken(context: Context, fcmToken: String, deviceName: String) {
        authedRequest(context, "POST", "/api/device-tokens") {
            put("fcmToken", fcmToken)
            put("platform", "wear_os")
            put("deviceName", deviceName)
        }
    }

    // ---- 内部 ----

    private fun requireSecret(context: Context): String =
        DeviceStore.loadSecret(context) ?: throw ApiException(401, "not paired")

    private fun request(
        method: String,
        path: String,
        secret: String?,
        body: (JSONObject.() -> Unit)? = null,
    ): JSONObject {
        val text = execute(method, path, secret, body?.let { JSONObject().apply(it) })
        return if (text.isBlank()) JSONObject() else JSONObject(text)
    }

    /**
     * 認証付き呼び出しの共通処理。401（連携解除された端末秘密）のときは
     * 端末秘密とキャッシュを消し、呼び出し側が S-05 へ戻れるようにする。
     */
    private fun authedRequest(
        context: Context,
        method: String,
        path: String,
        body: (JSONObject.() -> Unit)? = null,
    ): JSONObject =
        try {
            request(method, path, secret = requireSecret(context), body = body)
        } catch (e: ApiException) {
            if (e.code == 401) DeviceStore.clearSecret(context)
            throw e
        }

    private fun authedRaw(context: Context, method: String, path: String): String =
        try {
            execute(method, path, requireSecret(context), null)
        } catch (e: ApiException) {
            if (e.code == 401) DeviceStore.clearSecret(context)
            throw e
        }

    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()

    private val client: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(TIMEOUT_MS.toLong(), TimeUnit.MILLISECONDS)
            .readTimeout(TIMEOUT_MS.toLong(), TimeUnit.MILLISECONDS)
            .writeTimeout(TIMEOUT_MS.toLong(), TimeUnit.MILLISECONDS)
            .followRedirects(false)
            .build()
    }

    private fun execute(method: String, path: String, secret: String?, body: JSONObject?): String {
        val builder = Request.Builder()
            .url("$base$path")
            .header("Accept", "application/json")
        if (secret != null) builder.header(SECRET_HEADER, secret)
        val requestBody = body?.toString()?.toRequestBody(jsonMediaType)
            ?: if (method == "GET") null else "{}".toRequestBody(jsonMediaType)
        builder.method(method, requestBody)
        client.newCall(builder.build()).execute().use { response ->
            val text = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                Log.w(TAG, "$method $path -> HTTP ${response.code}")
                throw ApiException(response.code, "HTTP ${response.code}")
            }
            return text
        }
    }
}
