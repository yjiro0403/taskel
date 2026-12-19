package com.taskel.wear

import android.Manifest
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import androidx.navigation.NavType
import androidx.navigation.navArgument
import androidx.wear.compose.material3.AppScaffold
import androidx.wear.compose.navigation.SwipeDismissableNavHost
import androidx.wear.compose.navigation.composable
import androidx.wear.compose.navigation.rememberSwipeDismissableNavController
import com.taskel.wear.alarm.AlarmNotifier
import com.taskel.wear.alarm.RingingStore
import com.taskel.wear.data.DeviceStore
import com.taskel.wear.data.TodayRepo
import com.taskel.wear.data.WatchApi
import com.taskel.wear.fcm.FcmRegistrar
import com.taskel.wear.ui.DetailScreen
import com.taskel.wear.ui.PairingScreen
import com.taskel.wear.ui.TaskelTheme
import com.taskel.wear.ui.TodayScreen
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * 起動 → 連携済みなら S-01 一覧、未連携なら S-05 連携。
 * 一覧 → 詳細（S-02/S-03）は右スワイプで戻る。
 * アプリを開いたときに鳴動中アラームを取り直し、あれば S-04 を最前面に出す。
 */
class MainActivity : ComponentActivity() {

    private val notificationPermission =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
            != PackageManager.PERMISSION_GRANTED
        ) {
            notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
        }

        setContent {
            TaskelTheme {
                var paired by remember { mutableStateOf(DeviceStore.isPaired(this@MainActivity)) }
                AppScaffold {
                    if (!paired) {
                        PairingScreen(
                            onPaired = {
                                paired = true
                                FcmRegistrar.syncToken(this@MainActivity, force = true)
                                lifecycleScope.launch { TodayRepo.refresh(this@MainActivity) }
                            },
                        )
                    } else {
                        val navController = rememberSwipeDismissableNavController()
                        SwipeDismissableNavHost(
                            navController = navController,
                            startDestination = "today",
                        ) {
                            composable("today") {
                                TodayScreen(
                                    onOpenTask = { task ->
                                        navController.navigate(detailRoute(task.id, task.occurrenceDate))
                                    },
                                    onUnpaired = {
                                        TodayRepo.clear()
                                        paired = false
                                    },
                                )
                            }
                            composable(
                                route = "detail/{id}?occ={occ}",
                                arguments = listOf(
                                    navArgument("id") { type = NavType.StringType },
                                    navArgument("occ") {
                                        type = NavType.StringType
                                        nullable = true
                                        defaultValue = null
                                    },
                                ),
                            ) { entry ->
                                val id = entry.arguments?.getString("id").orEmpty()
                                val occ = entry.arguments?.getString("occ")
                                DetailScreen(
                                    taskId = id,
                                    occurrenceDate = occ,
                                    onBack = { navController.popBackStack() },
                                    onSwitchTask = { task ->
                                        // 「開始」「完了して次へ」後は今の詳細を置き換える
                                        navController.navigate(detailRoute(task.id, task.occurrenceDate)) {
                                            popUpTo("today")
                                        }
                                    },
                                    onUnpaired = {
                                        TodayRepo.clear()
                                        paired = false
                                    },
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        if (!DeviceStore.isPaired(this)) return
        FcmRegistrar.syncToken(this)
        lifecycleScope.launch {
            // 画面に戻ったときの取り直し（非機能要件: 開いたとき・戻ったとき）
            TodayRepo.refresh(this@MainActivity)
            // 鳴動中アラームの取りこぼし対策（FCM が届かなかった場合）
            val ringing = withContext(Dispatchers.IO) {
                runCatching { WatchApi.ringingAlarms(this@MainActivity) }.getOrNull()
            }
            val first = ringing?.firstOrNull()
            if (first != null) {
                RingingStore.ring(first)
                AlarmNotifier.showRinging(this@MainActivity, first)
            }
        }
    }

    private fun detailRoute(id: String, occurrenceDate: String?): String {
        val base = "detail/${Uri.encode(id)}"
        return if (occurrenceDate != null) "$base?occ=${Uri.encode(occurrenceDate)}" else base
    }
}
