package id.or.ppmawar.toa.receiver

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import id.or.ppmawar.toa.data.ToaPrefs
import id.or.ppmawar.toa.service.BellAlarmScheduler
import id.or.ppmawar.toa.service.ToaForegroundService

class BootCompletedReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        val supported = setOf(
            Intent.ACTION_BOOT_COMPLETED,
            Intent.ACTION_MY_PACKAGE_REPLACED,
            "android.intent.action.QUICKBOOT_POWERON",
            "com.htc.intent.action.QUICKBOOT_POWERON"
        )
        if (action !in supported) return

        val prefs = ToaPrefs(context)
        if (!prefs.isLoggedIn() || !prefs.serviceEnabled || !prefs.autoStartOnBoot) return

        WatchdogReceiver.schedulePeriodic(context)
        BellAlarmScheduler.scheduleNext(context, prefs)
        WatchdogReceiver.startServiceSafely(context, ToaForegroundService.ACTION_ENSURE_ALIVE)
    }
}
