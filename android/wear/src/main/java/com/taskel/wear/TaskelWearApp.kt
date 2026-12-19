package com.taskel.wear

import android.app.Application
import com.taskel.wear.alarm.AlarmNotifier

class TaskelWearApp : Application() {
    override fun onCreate() {
        super.onCreate()
        AlarmNotifier.ensureChannel(this)
    }
}
