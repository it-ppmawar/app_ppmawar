package id.or.ppmawar.toa.data

import android.net.Uri
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.concurrent.TimeUnit

class ApiHttpException(val code: Int, message: String) : Exception(message)

enum class TtsDownloadResult {
    OK,
    FAILED,
    FILTERED
}

data class TtsDownloadStatus(
    val result: TtsDownloadResult,
    val isNativeVoice: Boolean = false
)

object ToaApiClient {

    private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()

    val apiClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .build()
    }

    val sseClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            // Server mengirim `: heartbeat` tiap 12 detik; batas 45 detik mendeteksi socket 4G/Wi-Fi mati diam-diam saat Doze
            .readTimeout(45, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .build()
    }

    fun login(serverUrl: String, username: String, password: String): Result<LoginResult> {
        return runCatching {
            val url = "${ToaPrefs.normalizeUrl(serverUrl)}/api/panggilan/toa/login"
            val payload = JSONObject().apply {
                put("username", username.trim())
                put("password", password.trim())
            }
            val req = Request.Builder()
                .url(url)
                .post(payload.toString().toRequestBody(JSON_MEDIA))
                .build()

            apiClient.newCall(req).execute().use { res ->
                val raw = res.body?.string().orEmpty()
                val json = parseJsonObject(raw)
                if (!res.isSuccessful || !json.optBoolean("success", false)) {
                    val err = json.optString("error", "Login gagal (HTTP ${res.code})")
                    throw ApiHttpException(res.code, err)
                }

                val token = json.optString("token", "")
                if (token.isBlank()) throw ApiHttpException(500, "Token tidak diterima dari server")

                val user = parseUser(json.getJSONObject("user"))
                val asramaList = parseStringArray(json.optJSONArray("asramaList"))
                LoginResult(token = token, user = user, asramaList = asramaList)
            }
        }
    }

    fun refreshProfile(serverUrl: String, token: String): Result<Pair<ToaUser, List<String>>> {
        return runCatching {
            val url = "${ToaPrefs.normalizeUrl(serverUrl)}/api/panggilan/toa/login"
            val req = Request.Builder()
                .url(url)
                .header("Authorization", "Bearer $token")
                .get()
                .build()

            apiClient.newCall(req).execute().use { res ->
                val raw = res.body?.string().orEmpty()
                val json = parseJsonObject(raw)
                if (!res.isSuccessful || !json.optBoolean("success", false)) {
                    val err = json.optString("error", "Gagal memuat profil (HTTP ${res.code})")
                    throw ApiHttpException(res.code, err)
                }
                val user = parseUser(json.getJSONObject("user"))
                val asramaList = parseStringArray(json.optJSONArray("asramaList"))
                Pair(user, asramaList)
            }
        }
    }

    fun pollPendingCalls(
        serverUrl: String,
        token: String,
        deviceId: String,
        asrama: String
    ): Result<PollResult> {
        return runCatching {
            val url = "${ToaPrefs.normalizeUrl(serverUrl)}/api/panggilan/toa/poll"
            val payload = JSONObject().apply {
                put("device_id", deviceId)
                put("asrama", asrama)
            }
            val req = Request.Builder()
                .url(url)
                .header("Authorization", "Bearer $token")
                .header("User-Agent", "PpMawarTOA-Android/1.2")
                .post(payload.toString().toRequestBody(JSON_MEDIA))
                .build()

            apiClient.newCall(req).execute().use { res ->
                val raw = res.body?.string().orEmpty()
                val json = parseJsonObject(raw)
                if (!res.isSuccessful || !json.optBoolean("success", false)) {
                    val err = json.optString("error", "Poll gagal (HTTP ${res.code})")
                    throw ApiHttpException(res.code, err)
                }
                val arr = json.optJSONArray("data") ?: JSONArray()
                val items = ArrayList<PanggilanItem>(arr.length())
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    items.add(parsePanggilan(obj))
                }
                val bellVersion = json.optString("bell_schedule_version", "")
                PollResult(items = items, bellScheduleVersion = bellVersion)
            }
        }
    }

    fun fetchBellSchedule(
        serverUrl: String,
        token: String,
        asrama: String
    ): Result<BellSyncResponse> {
        return runCatching {
            val uriBuilder = Uri.parse("${ToaPrefs.normalizeUrl(serverUrl)}/api/panggilan/rutin/sync")
                .buildUpon()
            if (asrama.isNotBlank()) {
                uriBuilder.appendQueryParameter("asrama", asrama)
            }
            val req = Request.Builder()
                .url(uriBuilder.build().toString())
                .header("Authorization", "Bearer $token")
                .header("User-Agent", "PpMawarTOA-Android/1.2")
                .get()
                .build()

            apiClient.newCall(req).execute().use { res ->
                val raw = res.body?.string().orEmpty()
                val json = parseJsonObject(raw)
                if (!res.isSuccessful || !json.optBoolean("success", false)) {
                    val err = json.optString("error", "Sync bell gagal (HTTP ${res.code})")
                    throw ApiHttpException(res.code, err)
                }
                val arr = json.optJSONArray("items") ?: JSONArray()
                val items = ArrayList<BellScheduleItem>(arr.length())
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    items.add(parseBellScheduleItem(obj))
                }
                BellSyncResponse(
                    scheduleVersion = json.optString("schedule_version", "1"),
                    serverTimeMs = json.optLong("server_time_ms", System.currentTimeMillis()),
                    modeLibur = json.optBoolean("mode_libur", false),
                    items = items
                )
            }
        }
    }

    fun sendHeartbeat(serverUrl: String, deviceId: String, asrama: String): Result<Int> {
        return runCatching {
            val url = "${ToaPrefs.normalizeUrl(serverUrl)}/api/panggilan/devices"
            val payload = JSONObject().apply {
                put("device_id", deviceId)
                put("nama_asrama", asrama.ifBlank { JSONObject.NULL })
            }
            val req = Request.Builder()
                .url(url)
                .header("User-Agent", "PpMawarTOA-Android/1.0")
                .post(payload.toString().toRequestBody(JSON_MEDIA))
                .build()

            apiClient.newCall(req).execute().use { res ->
                val raw = res.body?.string().orEmpty()
                if (!res.isSuccessful) {
                    throw ApiHttpException(res.code, "Heartbeat HTTP ${res.code}")
                }
                val json = parseJsonObject(raw)
                json.optInt("pending_queue", 0)
            }
        }
    }

    fun markCallStatus(serverUrl: String, token: String, callId: Int, status: String): Result<Unit> {
        return runCatching {
            val url = "${ToaPrefs.normalizeUrl(serverUrl)}/api/panggilan/$callId"
            val payload = JSONObject().apply {
                put("status", status)
            }
            val req = Request.Builder()
                .url(url)
                .header("Authorization", "Bearer $token")
                .patch(payload.toString().toRequestBody(JSON_MEDIA))
                .build()

            apiClient.newCall(req).execute().use { res ->
                if (!res.isSuccessful) {
                    throw ApiHttpException(res.code, "PATCH panggilan HTTP ${res.code}")
                }
            }
        }
    }

    fun fetchTodayCalls(
        serverUrl: String,
        token: String,
        asrama: String,
        limit: Int = 30
    ): Result<List<PanggilanItem>> {
        return runCatching {
            val uriBuilder = Uri.parse("${ToaPrefs.normalizeUrl(serverUrl)}/api/panggilan")
                .buildUpon()
                .appendQueryParameter("limit", limit.toString())
            if (asrama.isNotBlank()) {
                uriBuilder.appendQueryParameter("asrama", asrama)
            }
            val req = Request.Builder()
                .url(uriBuilder.build().toString())
                .header("Authorization", "Bearer $token")
                .get()
                .build()

            apiClient.newCall(req).execute().use { res ->
                val raw = res.body?.string().orEmpty()
                val json = parseJsonObject(raw)
                if (!res.isSuccessful || !json.optBoolean("success", false)) {
                    val err = json.optString("error", "Gagal memuat riwayat (HTTP ${res.code})")
                    throw ApiHttpException(res.code, err)
                }
                val arr = json.optJSONArray("data") ?: JSONArray()
                val items = ArrayList<PanggilanItem>(arr.length())
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    items.add(parsePanggilan(obj))
                }
                items
            }
        }
    }

    fun downloadTtsAudio(
        serverUrl: String,
        text: String,
        lang: String,
        voice: String,
        targetFile: File
    ): TtsDownloadStatus {
        return try {
            val safeVoice = if (voice == "wanita") "wanita" else "pria"
            val url = Uri.parse("${ToaPrefs.normalizeUrl(serverUrl)}/api/tts")
                .buildUpon()
                .appendQueryParameter("text", text)
                .appendQueryParameter("lang", lang)
                .appendQueryParameter("voice", safeVoice)
                .build()
                .toString()

            val req = Request.Builder()
                .url(url)
                .get()
                .build()

            apiClient.newCall(req).execute().use { res ->
                if (!res.isSuccessful) {
                    if (res.code == 400) {
                        val errRaw = res.body?.string().orEmpty()
                        val errJson = parseJsonObject(errRaw)
                        if (errJson.optBoolean("filtered", false)) {
                            return TtsDownloadStatus(TtsDownloadResult.FILTERED, false)
                        }
                    }
                    return TtsDownloadStatus(TtsDownloadResult.FAILED, false)
                }
                val isNative = res.header("X-TTS-Voice-Native") == "1"
                val body = res.body ?: return TtsDownloadStatus(TtsDownloadResult.FAILED, false)
                FileOutputStream(targetFile).use { out ->
                    body.byteStream().copyTo(out)
                }
                if (targetFile.exists() && targetFile.length() > 512) {
                    TtsDownloadStatus(TtsDownloadResult.OK, isNative)
                } else {
                    TtsDownloadStatus(TtsDownloadResult.FAILED, false)
                }
            }
        } catch (_: Exception) {
            TtsDownloadStatus(TtsDownloadResult.FAILED, false)
        }
    }

    fun buildSseUrl(serverUrl: String, asrama: String, deviceId: String): String {
        val builder = Uri.parse("${ToaPrefs.normalizeUrl(serverUrl)}/api/panggilan/stream")
            .buildUpon()
            .appendQueryParameter("device_id", deviceId)
        if (asrama.isNotBlank()) {
            builder.appendQueryParameter("asrama", asrama)
        }
        return builder.build().toString()
    }

    fun parsePanggilan(obj: JSONObject): PanggilanItem {
        val volRaw = if (obj.isNull("volume")) -1f else obj.optString("volume", "-1").toFloatOrNull() ?: -1f
        val rateRaw = if (obj.isNull("rate")) -1f else obj.optString("rate", "-1").toFloatOrNull() ?: -1f
        return PanggilanItem(
            id = obj.optInt("id", -1),
            santriNama = obj.optString("santri_nama", "Panggilan"),
            santriNamaPanggilan = obj.optString("santri_nama_panggilan", ""),
            namaKamar = if (obj.isNull("nama_kamar")) "" else obj.optString("nama_kamar", ""),
            namaAsrama = if (obj.isNull("nama_asrama")) "" else obj.optString("nama_asrama", ""),
            teksPanggilan = obj.optString("teks_panggilan", ""),
            tujuan = if (obj.isNull("tujuan")) "" else obj.optString("tujuan", ""),
            pengulangan = obj.optInt("pengulangan", 1).coerceIn(1, 5),
            bahasa = obj.optString("bahasa", "id").ifBlank { "id" },
            segmenTts = parseTtsSegments(obj.opt("segmen_tts")),
            jenisSuara = obj.optString("jenis_suara", "pria").ifBlank { "pria" },
            status = obj.optString("status", "pending"),
            jamPanggilan = obj.optString("jam_panggilan", ""),
            namaPemanggil = if (obj.isNull("nama_pemanggil")) "" else obj.optString("nama_pemanggil", ""),
            tipePanggilan = if (obj.isNull("tipe_panggilan")) "santri" else obj.optString("tipe_panggilan", "santri").ifBlank { "santri" },
            nadaBel = if (obj.isNull("nada_bel")) "chime_default" else obj.optString("nada_bel", "chime_default").ifBlank { "chime_default" },
            modeSuara = if (obj.isNull("mode_suara")) "bell_and_tts" else obj.optString("mode_suara", "bell_and_tts").ifBlank { "bell_and_tts" },
            volume = volRaw,
            rate = rateRaw,
            rutinKey = if (obj.isNull("rutin_key")) "" else obj.optString("rutin_key", "")
        )
    }

    fun parseBellScheduleItem(obj: JSONObject): BellScheduleItem {
        val volRaw = if (obj.isNull("volume")) 1.0f else obj.optString("volume", "1.0").toFloatOrNull() ?: 1.0f
        val rateRaw = if (obj.isNull("rate")) 0.88f else obj.optString("rate", "0.88").toFloatOrNull() ?: 0.88f
        return BellScheduleItem(
            rutinKey = obj.optString("rutin_key", ""),
            label = obj.optString("label", "Bell Madrasah"),
            sumber = obj.optString("sumber", "custom"),
            tanggal = obj.optString("tanggal", ""),
            jam = obj.optString("jam", ""),
            triggerEpochMs = obj.optLong("trigger_epoch_ms", 0L),
            modeSuara = obj.optString("mode_suara", "bell_and_tts").ifBlank { "bell_and_tts" },
            nadaBel = obj.optString("nada_bel", "chime_default").ifBlank { "chime_default" },
            teksPanggilan = if (obj.isNull("teks_panggilan")) "" else obj.optString("teks_panggilan", ""),
            bahasa = obj.optString("bahasa", "id").ifBlank { "id" },
            segmenTts = parseTtsSegments(obj.opt("segmen_tts")),
            jenisSuara = obj.optString("jenis_suara", "pria").ifBlank { "pria" },
            pengulangan = obj.optInt("pengulangan", 1).coerceIn(1, 5),
            volume = volRaw.coerceIn(0f, 1f),
            rate = rateRaw.coerceIn(0.6f, 1.3f)
        )
    }

    fun parseTtsSegments(raw: Any?): List<TtsSegment> {
        val arr = when (raw) {
            is JSONArray -> raw
            is String -> {
                val trimmed = raw.trim()
                if (trimmed.isBlank()) return emptyList()
                try {
                    JSONArray(trimmed)
                } catch (_: Exception) {
                    return emptyList()
                }
            }
            else -> return emptyList()
        }
        val validLangs = setOf("id", "ar", "jv", "en")
        val out = ArrayList<TtsSegment>(arr.length().coerceAtMost(4))
        for (i in 0 until arr.length()) {
            if (out.size >= 4) break
            val item = arr.optJSONObject(i) ?: continue
            val teks = if (item.isNull("teks")) "" else item.optString("teks", "").trim()
            if (teks.isBlank()) continue
            val rawLang = item.optString("bahasa", "id").trim().lowercase()
            val lang = if (rawLang in validLangs) rawLang else "id"
            out.add(TtsSegment(bahasa = lang, teks = teks))
        }
        return out
    }

    fun serializeTtsSegments(segments: List<TtsSegment>): JSONArray {
        val arr = JSONArray()
        segments.take(4).forEach { seg ->
            if (seg.teks.isNotBlank()) {
                arr.put(JSONObject().apply {
                    put("bahasa", seg.bahasa)
                    put("teks", seg.teks)
                })
            }
        }
        return arr
    }

    private fun parseUser(obj: JSONObject): ToaUser {
        return ToaUser(
            id = obj.optInt("id", 0),
            username = obj.optString("username", ""),
            nama = obj.optString("nama", ""),
            role = obj.optString("role", ""),
            asrama = if (obj.isNull("asrama")) "" else obj.optString("asrama", ""),
            lockedAsrama = if (obj.isNull("lockedAsrama")) "" else obj.optString("lockedAsrama", "")
        )
    }

    private fun parseStringArray(arr: JSONArray?): List<String> {
        if (arr == null) return emptyList()
        return List(arr.length()) { arr.optString(it, "") }.filter { it.isNotBlank() }
    }

    private fun parseJsonObject(raw: String): JSONObject {
        return try {
            if (raw.isBlank()) JSONObject() else JSONObject(raw)
        } catch (_: Exception) {
            JSONObject()
        }
    }
}
