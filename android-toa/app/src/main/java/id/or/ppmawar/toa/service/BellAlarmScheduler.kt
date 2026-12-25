package id.or.ppmawar.toa.service

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import id.or.ppmawar.toa.data.BellScheduleItem
import id.or.ppmawar.toa.data.ToaApiClient
import id.or.ppmawar.toa.data.ToaPrefs
import id.or.ppmawar.toa.receiver.BellAlarmReceiver
import id.or.ppmawar.toa.receiver.WatchdogReceiver
import id.or.ppmawar.toa.ui.MainActivity
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

object BellAlarmScheduler {

    private const val REQ_BELL_ALARM = 4201
    private const val REQ_BELL_SHOW = 4202
    const val EXTRA_RUTIN_KEY = "extra_rutin_key"

    fun saveSchedules(prefs: ToaPrefs, items: List<BellScheduleItem>, version: String) {
        val arr = JSONArray()
        items.forEach { item ->
            val obj = JSONObject().apply {
                put("rutin_key", item.rutinKey)
                put("label", item.label)
                put("sumber", item.sumber)
                put("tanggal", item.tanggal)
                put("jam", item.jam)
                put("trigger_epoch_ms", item.triggerEpochMs)
                put("mode_suara", item.modeSuara)
                put("nada_bel", item.nadaBel)
                put("teks_panggilan", item.teksPanggilan)
                put("bahasa", item.bahasa)
                put("segmen_tts", ToaApiClient.serializeTtsSegments(item.segmenTts))
                put("jenis_suara", item.jenisSuara)
                put("pengulangan", item.pengulangan)
                put("volume", item.volume.toDouble())
                put("rate", item.rate.toDouble())
            }
            arr.put(obj)
        }
        prefs.cachedBellSchedulesJson = arr.toString()
        prefs.bellScheduleVersion = version
        prefs.lastBellSyncMs = System.currentTimeMillis()
    }

    fun loadSchedules(prefs: ToaPrefs): List<BellScheduleItem> {
        val raw = prefs.cachedBellSchedulesJson
        if (raw.isBlank()) return emptyList()
        return try {
            val arr = JSONArray(raw)
            val list = ArrayList<BellScheduleItem>(arr.length())
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                list.add(ToaApiClient.parseBellScheduleItem(obj))
            }
            list.sortedBy { it.triggerEpochMs }
        } catch (_: Exception) {
            emptyList()
        }
    }

    fun findByKey(prefs: ToaPrefs, rutinKey: String): BellScheduleItem? {
        if (rutinKey.isBlank()) return null
        return loadSchedules(prefs).firstOrNull { it.rutinKey == rutinKey }
    }

    fun scheduleNext(context: Context, prefs: ToaPrefs) {
        if (!prefs.serviceEnabled || !prefs.isLoggedIn()) {
            cancel(context)
            ToaServiceState.update {
                it.copy(nextBellTime = "", nextBellLabel = "", todayBellCount = 0)
            }
            return
        }

        val nowMs = System.currentTimeMillis()
        val all = loadSchedules(prefs)
        val todayStr = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("Asia/Jakarta")
        }.format(Date(nowMs))

        val todayCount = all.count { it.tanggal == todayStr }

        // Ambil bell berikutnya yang belum lewat lebih dari 10 detik dan belum diputar
        val next = all.firstOrNull {
            it.triggerEpochMs >= nowMs - 10_000L &&
                it.rutinKey.isNotBlank() &&
                !prefs.hasProcessedRutinKey(it.rutinKey)
        }

        if (next == null) {
            cancel(context)
            ToaServiceState.update {
                it.copy(
                    nextBellTime = "",
                    nextBellLabel = "",
                    todayBellCount = todayCount
                )
            }
            return
        }

        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val fireIntent = Intent(context, BellAlarmReceiver::class.java).apply {
            putExtra(EXTRA_RUTIN_KEY, next.rutinKey)
        }
        val pi = PendingIntent.getBroadcast(
            context,
            REQ_BELL_ALARM,
            fireIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val triggerAt = next.triggerEpochMs.coerceAtLeast(nowMs + 500L)
        val exactAllowed = WatchdogReceiver.canUseExactAlarm(context)

        try {
            if (exactAllowed) {
                val showIntent = PendingIntent.getActivity(
                    context,
                    REQ_BELL_SHOW,
                    Intent(context, MainActivity::class.java).apply {
                        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
                    },
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
                am.setAlarmClock(AlarmManager.AlarmClockInfo(triggerAt, showIntent), pi)
            } else {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi)
            }
        } catch (_: SecurityException) {
            try {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi)
            } catch (_: Exception) {
            }
        } catch (_: Exception) {
        }

        ToaServiceState.update {
            it.copy(
                nextBellTime = "${next.jam} WIB",
                nextBellLabel = next.label,
                todayBellCount = todayCount
            )
        }
    }

    fun cancel(context: Context) {
        val am = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val pi = PendingIntent.getBroadcast(
            context,
            REQ_BELL_ALARM,
            Intent(context, BellAlarmReceiver::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        am.cancel(pi)
    }
}
