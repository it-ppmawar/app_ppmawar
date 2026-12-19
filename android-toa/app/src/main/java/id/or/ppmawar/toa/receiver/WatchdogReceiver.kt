package id.or.ppmawar.toa.receiver

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.BroadcastReceiver
import android.os.Build
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import id.or.ppmawar.toa.R
import id.or.ppmawar.toa.data.ToaPrefs
import id.or.ppmawar.toa.service.ToaForegroundService
import id.or.ppmawar.toa.ui.MainActivity

class WatchdogReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        val prefs = ToaPrefs(context)
        if (!prefs.serviceEnabled || !prefs.isLoggedIn()) {
            cancelPeriodic(context)
            return
        }

        // Jadwalkan pemeriksaan berikutnya agar service tetap siaga
        schedulePeriodic(context)

        if (!ToaForegroundService.isRunning) {
            startServiceSafely(context, ToaForegroundService.ACTION_ENSURE_ALIVE)
        }
    }

    companion object {
        private const val REQ_WATCHDOG_PERIODIC = 4101
        private const val REQ_WATCHDOG_RESTART = 4102
        private const val PERIOD_MS = 15 * 60 * 1000L // 15 menit
        private const val FALLBACK_NOTIF_ID = 9202

        fun schedulePeriodic(context: Context) {
            val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            val intent = Intent(context, WatchdogReceiver::class.java)
            val pi = PendingIntent.getBroadcast(
                context,
                REQ_WATCHDOG_PERIODIC,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            val triggerAt = SystemClock.elapsedRealtime() + PERIOD_MS
            try {
                am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi)
            } catch (_: Exception) {
                am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi)
            }
        }

        fun scheduleRestart(context: Context, delayMs: Long = 1500L) {
            val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            val intent = Intent(context, WatchdogReceiver::class.java)
            val pi = PendingIntent.getBroadcast(
                context,
                REQ_WATCHDOG_RESTART,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            val triggerAt = SystemClock.elapsedRealtime() + delayMs.coerceAtLeast(1000L)
            try {
                am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi)
            } catch (_: Exception) {
                am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi)
            }
        }

        fun cancelPeriodic(context: Context) {
            val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            val p1 = PendingIntent.getBroadcast(
                context,
                REQ_WATCHDOG_PERIODIC,
                Intent(context, WatchdogReceiver::class.java),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            val p2 = PendingIntent.getBroadcast(
                context,
                REQ_WATCHDOG_RESTART,
                Intent(context, WatchdogReceiver::class.java),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            am.cancel(p1)
            am.cancel(p2)
        }

        fun startServiceSafely(context: Context, action: String) {
            val svcIntent = Intent(context, ToaForegroundService::class.java).apply {
                this.action = action
            }
            try {
                ContextCompat.startForegroundService(context, svcIntent)
            } catch (_: Exception) {
                // Fallback jika Android OEM memblokir auto-start dari latar belakang
                postResumePromptNotification(context)
            }
        }

        private fun postResumePromptNotification(context: Context) {
            val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val channelId = ToaForegroundService.CHANNEL_ALERT_ID
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val ch = NotificationChannel(
                    channelId,
                    context.getString(R.string.notif_channel_alert_name),
                    NotificationManager.IMPORTANCE_HIGH
                )
                nm.createNotificationChannel(ch)
            }
            val openIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            val pi = PendingIntent.getActivity(
                context,
                9203,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            val notif = NotificationCompat.Builder(context, channelId)
                .setSmallIcon(R.drawable.ic_notif_toa)
                .setContentTitle("Siaga TOA Perlu Dilanjutkan")
                .setContentText("Ketuk untuk mengaktifkan kembali penerima panggilan TOA.")
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setContentIntent(pi)
                .build()
            try {
                nm.notify(FALLBACK_NOTIF_ID, notif)
            } catch (_: SecurityException) {
            }
        }
    }
}
