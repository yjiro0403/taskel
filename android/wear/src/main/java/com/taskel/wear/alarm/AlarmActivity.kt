package com.taskel.wear.alarm

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import com.taskel.wear.ui.AlarmScreen
import com.taskel.wear.ui.TaskelTheme

/**
 * S-04 アラーム停止画面。FCM の alarm_ringing（または鳴動中の取り直し）で最前面に出る。
 * 音は出さず、強い振動だけ行う（スマホ側が鳴っているため）。
 */
class AlarmActivity : ComponentActivity() {
    private var vibrator: Vibrator? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        startVibration()
        setContent {
            TaskelTheme {
                val alarm by RingingStore.current.collectAsState()
                AlarmScreen(
                    alarm = alarm,
                    onStopVibration = { stopVibration() },
                    onFinished = {
                        AlarmNotifier.cancel(this)
                        stopVibration()
                        finish()
                    },
                )
            }
        }
    }

    override fun onDestroy() {
        stopVibration()
        super.onDestroy()
    }

    private fun startVibration() {
        if (vibrator != null) return
        val v = (getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager)
            .defaultVibrator
        vibrator = v
        // 強め・繰り返し。停止かスヌーズ、他端末での停止まで続く。
        v.vibrate(VibrationEffect.createWaveform(longArrayOf(0, 700, 350), 0))
    }

    private fun stopVibration() {
        vibrator?.cancel()
        vibrator = null
    }

    companion object {
        fun intent(context: Context): Intent =
            Intent(context, AlarmActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
}
