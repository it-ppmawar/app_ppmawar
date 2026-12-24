package id.or.ppmawar.toa.receiver

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat
import id.or.ppmawar.toa.data.ToaPrefs
import id.or.ppmawar.toa.service.BellAlarmScheduler
import id.or.ppmawar.toa.service.ToaForegroundService
import id.or.ppmawar.toa.service.ToaServiceState

class BellAlarmReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        val prefs = ToaPrefs(context)
        if (!prefs.serviceEnabled || !prefs.isLoggedIn()) {
            BellAlarmScheduler.cancel(context)
            return
        }

        val rutinKey = intent?.getStringExtra(BellAlarmScheduler.EXTRA_RUTIN_KEY).orEmpty()
        if (rutinKey.isBlank()) {
            BellAlarmScheduler.scheduleNext(context, prefs)
            return
        }

        WatchdogReceiver.acquireWakeHandoff(context, 45_000L)
        ToaServiceState.appendLog("Alarm bell lokal tepat waktu: $rutinKey")

        val svcIntent = Intent(context, ToaForegroundService::class.java).apply {
            action = ToaForegroundService.ACTION_TRIGGER_LOCAL_BELL
            putExtra(BellAlarmScheduler.EXTRA_RUTIN_KEY, rutinKey)
        }
        try {
            ContextCompat.startForegroundService(context, svcIntent)
        } catch (_: Exception) {
            // Jika gagal start service di background tertentu, biarkan server SSE/poll yang memicu
        }
    }
}
