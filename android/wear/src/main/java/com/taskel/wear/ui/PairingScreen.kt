package com.taskel.wear.ui

import android.os.Build
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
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
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.Text
import com.taskel.wear.R
import com.taskel.wear.data.DeviceStore
import com.taskel.wear.data.WatchApi
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

/**
 * S-05 連携画面（初回だけ）。
 * 1. 端末秘密（32 バイト乱数 hex）を作り、SHA-256 を pair/start へ送る
 * 2. 画面のコードを Web（taskel.vercel.app/watch）で入力してもらう
 * 3. 3 秒ごとに status を確認し、approved で端末秘密を保存して一覧へ
 * コードが失効（expired）したら新しいコードを取り直す。
 */
@Composable
fun PairingScreen(onPaired: () -> Unit) {
    val context = LocalContext.current.applicationContext
    val lifecycleOwner = LocalLifecycleOwner.current
    var userCode by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf(false) }

    // 画面が前面（STARTED）の間だけポーリングし、背景では止める。
    LaunchedEffect(Unit) {
        lifecycleOwner.lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            val deviceName = Build.MODEL.ifEmpty { "Pixel Watch" }
            while (true) {
                // コード発行。secret_hash は unique のため、失効後の再発行では
                // 端末秘密そのものを作り直す（使い回すと登録が拒否される）。
                val secret = DeviceStore.generateSecret()
                val secretHash = DeviceStore.sha256Hex(secret)
                val started = withContext(Dispatchers.IO) {
                    runCatching { WatchApi.pairStart(secretHash, deviceName) }.getOrNull()
                }
                if (started == null) {
                    error = true
                    delay(5_000)
                    continue
                }
                error = false
                userCode = started.optString("userCode")
                val pairingId = started.optString("pairingId")

                // 3 秒ごとに承認を確認
                var state = "pending"
                while (state == "pending") {
                    delay(3_000)
                    state = withContext(Dispatchers.IO) {
                        runCatching { WatchApi.pairStatus(pairingId) }.getOrDefault("pending")
                    }
                }
                if (state == "approved") {
                    DeviceStore.saveSecret(context, secret)
                    onPaired() // repeatOnLifecycle 内は Main ディスパッチャ
                    return@repeatOnLifecycle
                }
                // expired → ループ先頭で秘密ごと取り直し
                userCode = null
            }
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 20.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text(
            stringResource(R.string.pair_title),
            style = MaterialTheme.typography.titleMedium,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(6.dp))
        Text(
            stringResource(R.string.pair_instruction),
            style = MaterialTheme.typography.bodySmall,
            color = TaskelColors.dim,
            textAlign = TextAlign.Center,
        )
        Spacer(Modifier.height(10.dp))
        val code = userCode
        if (code != null) {
            Text(
                formatUserCode(code),
                fontSize = 28.sp,
                fontWeight = FontWeight.Bold,
                color = TaskelColors.running,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(6.dp))
            Text(
                stringResource(R.string.pair_code_valid),
                style = MaterialTheme.typography.bodySmall,
                color = TaskelColors.dim,
            )
        } else {
            Text(
                stringResource(if (error) R.string.pair_error else R.string.pair_waiting),
                style = MaterialTheme.typography.bodySmall,
                color = if (error) TaskelColors.overrun else TaskelColors.dim,
                textAlign = TextAlign.Center,
            )
        }
    }
}

/** "K7P4QX" → "K7P 4QX" のように読みやすく区切る */
private fun formatUserCode(code: String): String =
    if (code.length == 6) "${code.substring(0, 3)} ${code.substring(3)}" else code
