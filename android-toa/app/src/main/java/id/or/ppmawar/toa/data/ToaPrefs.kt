package id.or.ppmawar.toa.data

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

class ToaPrefs(context: Context) {

    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)

    var serverUrl: String
        get() = normalizeUrl(prefs.getString(KEY_SERVER_URL, DEFAULT_SERVER_URL) ?: DEFAULT_SERVER_URL)
        set(value) = prefs.edit().putString(KEY_SERVER_URL, normalizeUrl(value)).apply()

    var authToken: String
        get() = prefs.getString(KEY_AUTH_TOKEN, "") ?: ""
        set(value) = prefs.edit().putString(KEY_AUTH_TOKEN, value.trim()).apply()

    var user: ToaUser?
        get() {
            val raw = prefs.getString(KEY_USER_JSON, null) ?: return null
            return try {
                val obj = JSONObject(raw)
                ToaUser(
                    id = obj.optInt("id", 0),
                    username = obj.optString("username", ""),
                    nama = obj.optString("nama", ""),
                    role = obj.optString("role", ""),
                    asrama = obj.optString("asrama", ""),
                    lockedAsrama = obj.optString("lockedAsrama", "")
                )
            } catch (_: Exception) {
                null
            }
        }
        set(value) {
            if (value == null) {
                prefs.edit().remove(KEY_USER_JSON).apply()
            } else {
                val obj = JSONObject().apply {
                    put("id", value.id)
                    put("username", value.username)
                    put("nama", value.nama)
                    put("role", value.role)
                    put("asrama", value.asrama)
                    put("lockedAsrama", value.lockedAsrama)
                }
                prefs.edit().putString(KEY_USER_JSON, obj.toString()).apply()
            }
        }

    var asramaList: List<String>
        get() {
            val raw = prefs.getString(KEY_ASRAMA_LIST, null) ?: return emptyList()
            return try {
                val arr = JSONArray(raw)
                List(arr.length()) { arr.optString(it, "") }.filter { it.isNotBlank() }
            } catch (_: Exception) {
                emptyList()
            }
        }
        set(value) {
            val arr = JSONArray()
            value.filter { it.isNotBlank() }.distinct().forEach { arr.put(it) }
            prefs.edit().putString(KEY_ASRAMA_LIST, arr.toString()).apply()
        }

    var selectedAsrama: String
        get() {
            val locked = user?.lockedAsrama.orEmpty()
            if (locked.isNotBlank()) return locked
            return prefs.getString(KEY_SELECTED_ASRAMA, "") ?: ""
        }
        set(value) {
            val locked = user?.lockedAsrama.orEmpty()
            val finalVal = if (locked.isNotBlank()) locked else value.trim()
            prefs.edit().putString(KEY_SELECTED_ASRAMA, finalVal).apply()
        }

    val deviceId: String
        get() {
            val existing = prefs.getString(KEY_DEVICE_ID, null)
            if (!existing.isNullOrBlank()) return existing
            val generated = "toa_apk_${UUID.randomUUID().toString().replace("-", "").take(10)}"
            prefs.edit().putString(KEY_DEVICE_ID, generated).apply()
            return generated
        }

    var serviceEnabled: Boolean
        get() = prefs.getBoolean(KEY_SERVICE_ENABLED, false)
        set(value) = prefs.edit().putBoolean(KEY_SERVICE_ENABLED, value).apply()

    var autoStartOnBoot: Boolean
        get() = prefs.getBoolean(KEY_AUTO_START_BOOT, true)
        set(value) = prefs.edit().putBoolean(KEY_AUTO_START_BOOT, value).apply()

    var volume: Float
        get() = prefs.getFloat(KEY_VOLUME, 1.0f).coerceIn(0f, 1f)
        set(value) = prefs.edit().putFloat(KEY_VOLUME, value.coerceIn(0f, 1f)).apply()

    var speechRate: Float
        get() = prefs.getFloat(KEY_SPEECH_RATE, 0.88f).coerceIn(0.6f, 1.3f)
        set(value) = prefs.edit().putFloat(KEY_SPEECH_RATE, value.coerceIn(0.6f, 1.3f)).apply()

    // "auto" (ikuti pengirim) | "pria" | "wanita"
    var voiceOverride: String
        get() = prefs.getString(KEY_VOICE_OVERRIDE, "auto") ?: "auto"
        set(value) = prefs.edit().putString(KEY_VOICE_OVERRIDE, value).apply()

    var ringChime: Boolean
        get() = prefs.getBoolean(KEY_RING_CHIME, true)
        set(value) = prefs.edit().putBoolean(KEY_RING_CHIME, value).apply()

    var btKeepAlive: Boolean
        get() = prefs.getBoolean(KEY_BT_KEEP_ALIVE, true)
        set(value) = prefs.edit().putBoolean(KEY_BT_KEEP_ALIVE, value).apply()

    var autoBoostVolume: Boolean
        get() = prefs.getBoolean(KEY_AUTO_BOOST_VOL, false)
        set(value) = prefs.edit().putBoolean(KEY_AUTO_BOOST_VOL, value).apply()

    var useAlarmStream: Boolean
        get() = prefs.getBoolean(KEY_USE_ALARM_STREAM, false)
        set(value) = prefs.edit().putBoolean(KEY_USE_ALARM_STREAM, value).apply()

    var aggressiveDozeMode: Boolean
        get() = prefs.getBoolean(KEY_AGGRESSIVE_DOZE_MODE, true)
        set(value) = prefs.edit().putBoolean(KEY_AGGRESSIVE_DOZE_MODE, value).apply()

    var bellScheduleVersion: String
        get() = prefs.getString(KEY_BELL_VERSION, "") ?: ""
        set(value) = prefs.edit().putString(KEY_BELL_VERSION, value).apply()

    var cachedBellSchedulesJson: String
        get() = prefs.getString(KEY_BELL_CACHE_JSON, "[]") ?: "[]"
        set(value) = prefs.edit().putString(KEY_BELL_CACHE_JSON, value).apply()

    var lastBellSyncMs: Long
        get() = prefs.getLong(KEY_LAST_BELL_SYNC_MS, 0L)
        set(value) = prefs.edit().putLong(KEY_LAST_BELL_SYNC_MS, value).apply()

    var isDarkMode: Boolean
        get() = prefs.getBoolean(KEY_DARK_MODE, true)
        set(value) = prefs.edit().putBoolean(KEY_DARK_MODE, value).apply()

    fun isLoggedIn(): Boolean = authToken.isNotBlank() && user != null

    fun clearSession() {
        prefs.edit()
            .remove(KEY_AUTH_TOKEN)
            .remove(KEY_USER_JSON)
            .remove(KEY_SELECTED_ASRAMA)
            .remove(KEY_ASRAMA_LIST)
            .remove(KEY_BELL_VERSION)
            .remove(KEY_BELL_CACHE_JSON)
            .remove(KEY_LAST_BELL_SYNC_MS)
            .remove(KEY_PROCESSED_RUTIN_KEYS)
            .putBoolean(KEY_SERVICE_ENABLED, false)
            .apply()
    }

    @Synchronized
    fun hasProcessedId(id: Int): Boolean {
        if (id <= 0) return false
        return loadIntList(KEY_PROCESSED_IDS).contains(id)
    }

    @Synchronized
    fun markProcessedId(id: Int) {
        if (id <= 0) return
        val list = loadIntList(KEY_PROCESSED_IDS).toMutableList()
        list.remove(id)
        list.add(id)
        val trimmed = if (list.size > MAX_PROCESSED_IDS) {
            list.takeLast(MAX_PROCESSED_IDS)
        } else {
            list
        }
        saveIntList(KEY_PROCESSED_IDS, trimmed)
    }

    @Synchronized
    fun addPendingAck(id: Int) {
        if (id <= 0) return
        val list = loadIntList(KEY_PENDING_ACKS).toMutableList()
        if (!list.contains(id)) {
            list.add(id)
            saveIntList(KEY_PENDING_ACKS, list.takeLast(100))
        }
    }

    @Synchronized
    fun removePendingAck(id: Int) {
        val list = loadIntList(KEY_PENDING_ACKS).toMutableList()
        if (list.remove(id)) {
            saveIntList(KEY_PENDING_ACKS, list)
        }
    }

    @Synchronized
    fun getPendingAcks(): List<Int> = loadIntList(KEY_PENDING_ACKS)

    @Synchronized
    fun hasProcessedRutinKey(key: String): Boolean {
        val clean = key.trim()
        if (clean.isBlank()) return false
        return loadStringList(KEY_PROCESSED_RUTIN_KEYS).contains(clean)
    }

    @Synchronized
    fun markProcessedRutinKey(key: String) {
        val clean = key.trim()
        if (clean.isBlank()) return
        val list = loadStringList(KEY_PROCESSED_RUTIN_KEYS).toMutableList()
        list.remove(clean)
        list.add(clean)
        val trimmed = if (list.size > MAX_PROCESSED_IDS) list.takeLast(MAX_PROCESSED_IDS) else list
        prefs.edit().putString(KEY_PROCESSED_RUTIN_KEYS, trimmed.joinToString("\n")).apply()
    }

    private fun loadStringList(key: String): List<String> {
        val raw = prefs.getString(key, null) ?: return emptyList()
        if (raw.isBlank()) return emptyList()
        return raw.split("\n").map { it.trim() }.filter { it.isNotBlank() }
    }

    private fun loadIntList(key: String): List<Int> {
        val raw = prefs.getString(key, null) ?: return emptyList()
        if (raw.isBlank()) return emptyList()
        return raw.split(",").mapNotNull { it.trim().toIntOrNull() }
    }

    private fun saveIntList(key: String, values: List<Int>) {
        prefs.edit().putString(key, values.joinToString(",")).apply()
    }

    companion object {
        const val DEFAULT_SERVER_URL = "https://app.ppmawar.or.id"
        private const val PREF_NAME = "ppmawar_toa_prefs"
        private const val MAX_PROCESSED_IDS = 150

        private const val KEY_SERVER_URL = "server_url"
        private const val KEY_AUTH_TOKEN = "auth_token"
        private const val KEY_USER_JSON = "user_json"
        private const val KEY_ASRAMA_LIST = "asrama_list"
        private const val KEY_SELECTED_ASRAMA = "selected_asrama"
        private const val KEY_DEVICE_ID = "device_id"
        private const val KEY_SERVICE_ENABLED = "service_enabled"
        private const val KEY_AUTO_START_BOOT = "auto_start_boot"
        private const val KEY_VOLUME = "volume"
        private const val KEY_SPEECH_RATE = "speech_rate"
        private const val KEY_VOICE_OVERRIDE = "voice_override"
        private const val KEY_RING_CHIME = "ring_chime"
        private const val KEY_BT_KEEP_ALIVE = "bt_keep_alive"
        private const val KEY_AUTO_BOOST_VOL = "auto_boost_vol"
        private const val KEY_USE_ALARM_STREAM = "use_alarm_stream"
        private const val KEY_AGGRESSIVE_DOZE_MODE = "aggressive_doze_mode"
        private const val KEY_DARK_MODE = "dark_mode"
        private const val KEY_PROCESSED_IDS = "processed_ids"
        private const val KEY_PENDING_ACKS = "pending_acks"
        private const val KEY_BELL_VERSION = "bell_schedule_version"
        private const val KEY_BELL_CACHE_JSON = "bell_schedule_cache_json"
        private const val KEY_LAST_BELL_SYNC_MS = "last_bell_sync_ms"
        private const val KEY_PROCESSED_RUTIN_KEYS = "processed_rutin_keys"

        fun normalizeUrl(raw: String): String {
            val cleaned = raw.trim().trimEnd('/')
            if (cleaned.isBlank()) return DEFAULT_SERVER_URL
            return if (cleaned.startsWith("https://") || cleaned.startsWith("http://")) {
                cleaned
            } else {
                "https://$cleaned"
            }
        }
    }
}
