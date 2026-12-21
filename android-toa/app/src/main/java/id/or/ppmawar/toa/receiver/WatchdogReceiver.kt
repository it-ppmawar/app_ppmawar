package id.or.ppmawar.toa.receiver

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.PowerManager
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import id.or.ppmawar.toa.R
import id.or.ppmawar.toa.data.ToaPrefs
import id.or.ppmawar.toa.service.ToaForegroundService
import id.or.ppmawar.toa.service.ToaServiceState
import id.or.ppmawar.toa.ui.MainActivity

class WatchdogReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent?) {
        val prefs = ToaPrefs(context)
        if (!prefs.serviceEnabled || !prefs.isLoggedIn()) {
            cancelPeriodic(context)
            return
        }

        val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        val isScreenOff = !pm.isInteractive
        val delayMs = computeNextWakeDelayMs(prefs, isScreenOff)
        scheduleNextWakeup(context, delayMs, prefs.aggressiveDozeMode)

        // Pegang wakelock sementara agar CPU tidak langsung tidur kembali saat service memproses poll
        acquireWakeHandoff(context, 25_000L)

        if (!ToaForegroundService.isRunning) {
            ToaServiceState.appendLog("Watchdog membangkitkan service")
            startServiceSafely(context, ToaForegroundService.ACTION_ENSURE_ALIVE)
        } else {
            startServiceSafely(context, ToaForegroundService.ACTION_WAKEUP_TICK)
        }
    }

    companion object {
        private const val REQ_WATCHDOG_PERIODIC = 4101
        private const val REQ_WATCHDOG_RESTART = 4102
        private const val REQ_ALARM_SHOW = 4103
        private const val FALLBACK_NOTIF_ID = 9202

        const val WAKE_SCREEN_OFF_AGGRESSIVE_MS = 60_000L   // 1 menit saat layar mati (AlarmClock)
        const val WAKE_SCREEN_ON_MS = 120_000L              // 2 menit saat layar menyala
        const val WAKE_STANDARD_MS = 5 * 60_000L            // 5 menit bila mode agresif dimatikan

        @Volatile
        private var handoffWakeLock: PowerManager.WakeLock? = null

        fun computeNextWakeDelayMs(prefs: ToaPrefs, isScreenOff: Boolean): Long {
            return when {
                !prefs.aggressiveDozeMode -> WAKE_STANDARD_MS
                isScreenOff -> WAKE_SCREEN_OFF_AGGRESSIVE_MS
                else -> WAKE_SCREEN_ON_MS
            }
        }

        fun canUseExactAlarm(context: Context): Boolean {
            val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                am.canScheduleExactAlarms()
            } else {
                true
            }
        }

        @Synchronized
        fun acquireWakeHandoff(context: Context, timeoutMs: Long) {
            try {
                if (handoffWakeLock == null) {
                    val pm = context.applicationContext.getSystemService(Context.POWER_SERVICE) as PowerManager
                    handoffWakeLock = pm.newWakeLock(
                        PowerManager.PARTIAL_WAKE_LOCK,
                        "ppmawar:ToaWakeHandoff"
                    ).apply {
                        setReferenceCounted(false)
                    }
                }
                handoffWakeLock?.acquire(timeoutMs.coerceIn(5_000L, 180_000L))
            } catch (_: Exception) {
            }
        }

        fun schedulePeriodic(context: Context) {
            val prefs = ToaPrefs(context)
            val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
            val delayMs = computeNextWakeDelayMs(prefs, !pm.isInteractive)
            scheduleNextWakeup(context, delayMs, prefs.aggressiveDozeMode)
        }

        fun scheduleNextWakeup(context: Context, delayMs: Long, useAlarmClock: Boolean) {
            val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            val intent = Intent(context, WatchdogReceiver::class.java)
            val pi = PendingIntent.getBroadcast(
                context,
                REQ_WATCHDOG_PERIODIC,
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            val safeDelay = delayMs.coerceAtLeast(30_000L)
            val exactAllowed = canUseExactAlarm(context)

            try {
                if (useAlarmClock && exactAllowed) {
                    val showIntent = PendingIntent.getActivity(
                        context,
                        REQ_ALARM_SHOW,
                        Intent(context, MainActivity::class.java).apply {
                            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                        },
                        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                    )
                    val triggerAtRtc = System.currentTimeMillis() + safeDelay
                    val info = AlarmManager.AlarmClockInfo(triggerAtRtc, showIntent)
                    am.setAlarmClock(info, pi)
                    return
                }
            } catch (_: SecurityException) {
            } catch (_: Exception) {
            }

            val triggerAtElapsed = SystemClock.elapsedRealtime() + safeDelay
            try {
                if (exactAllowed) {
                    am.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAtElapsed, pi)
                } else {
                    am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAtElapsed, pi)
                }
            } catch (_: SecurityException) {
                am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAtElapsed, pi)
            } catch (_: Exception) {
                am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAtElapsed, pi)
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
            val safeDelay = delayMs.coerceAtLeast(1000L)
            val triggerAt = SystemClock.elapsedRealtime() + safeDelay
            try {
                if (canUseExactAlarm(context)) {
                    am.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi)
                } else {
                    am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi)
                }
            } catch (_: Exception) {
                am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi)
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
