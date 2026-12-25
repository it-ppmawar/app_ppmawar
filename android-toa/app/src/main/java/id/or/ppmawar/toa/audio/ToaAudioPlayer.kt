package id.or.ppmawar.toa.audio

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.PlaybackParams
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import id.or.ppmawar.toa.data.PanggilanItem
import id.or.ppmawar.toa.data.ToaApiClient
import id.or.ppmawar.toa.data.ToaPrefs
import id.or.ppmawar.toa.data.TtsDownloadResult
import id.or.ppmawar.toa.data.TtsDownloadStatus
import id.or.ppmawar.toa.data.TtsSegment
import java.io.File
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

class ToaAudioPlayer(private val context: Context) {

    private val appContext = context.applicationContext
    private val audioManager = appContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private val mainHandler = Handler(Looper.getMainLooper())
    private val arabicRegex = Regex("[\\u0600-\\u06FF]")

    @Volatile
    private var mediaPlayer: MediaPlayer? = null
    @Volatile
    private var tts: TextToSpeech? = null
    @Volatile
    private var ttsReady = false
    @Volatile
    private var activeLatch: CountDownLatch? = null
    private val skipFlag = AtomicBoolean(false)

    private var focusRequest: AudioFocusRequest? = null

    fun playPanggilan(item: PanggilanItem, prefs: ToaPrefs) {
        skipFlag.set(false)
        val text = item.teksPanggilan.trim()
        val segments = item.segmenTts.filter { it.teks.isNotBlank() }
        val isBell = item.tipePanggilan.startsWith("bell")
        val modeSuara = item.modeSuara.ifBlank { "bell_and_tts" }
        val nadaBel = item.nadaBel.ifBlank { "chime_default" }
        val isBellOnly = modeSuara == "bell_only"

        if (!isBellOnly && segments.isEmpty() && text.isBlank() && nadaBel == "tanpa_bel") return

        val volume = (if (item.volume >= 0f) item.volume else prefs.volume).coerceIn(0f, 1f)
        if (volume <= 0f) return

        val rate = (if (item.rate > 0f) item.rate else prefs.speechRate).coerceIn(0.6f, 1.3f)
        val repeat = item.pengulangan.coerceIn(1, 5)
        val useAlarmStream = prefs.useAlarmStream
        val streamType = if (useAlarmStream) AudioManager.STREAM_ALARM else AudioManager.STREAM_MUSIC

        val playbackSegments = when {
            segments.size > 1 -> segments
            segments.size == 1 -> segments
            text.isNotBlank() -> listOf(TtsSegment(bahasa = item.bahasa.ifBlank { "id" }, teks = text))
            else -> emptyList()
        }
        val effectiveVoice = when (prefs.voiceOverride) {
            "pria", "wanita" -> prefs.voiceOverride
            else -> if (item.jenisSuara == "wanita") "wanita" else "pria"
        }

        val previousStreamVol = if (prefs.autoBoostVolume) {
            try {
                val cur = audioManager.getStreamVolume(streamType)
                val max = audioManager.getStreamMaxVolume(streamType)
                if (cur < max) {
                    audioManager.setStreamVolume(streamType, max, 0)
                }
                cur
            } catch (_: Exception) {
                null
            }
        } else {
            null
        }

        requestFocus(useAlarmStream)
        try {
            val shouldPlayChime = when {
                isBellOnly -> true
                modeSuara == "tts_only" -> false
                nadaBel == "tanpa_bel" -> false
                isBell -> true
                else -> prefs.ringChime
            }

            val prefetchedFiles = Array<File?>(playbackSegments.size) { null }
            val prefetchedStatus = Array(playbackSegments.size) { TtsDownloadStatus(TtsDownloadResult.FAILED, false) }
            val prefetchLatch = CountDownLatch(if (!isBellOnly && playbackSegments.size > 1) playbackSegments.size else 0)

            if (!isBellOnly && playbackSegments.size > 1 && !skipFlag.get()) {
                val baseTs = System.currentTimeMillis()
                playbackSegments.forEachIndexed { idx, seg ->
                    val segLang = when {
                        arabicRegex.containsMatchIn(seg.teks) -> "ar"
                        seg.bahasa in listOf("ar", "en", "jv", "id") -> seg.bahasa
                        else -> "id"
                    }
                    val targetFile = File(appContext.cacheDir, "toa_seg_${baseTs}_$idx.mp3")
                    prefetchedFiles[idx] = targetFile
                    Thread {
                        try {
                            prefetchedStatus[idx] = ToaApiClient.downloadTtsAudio(
                                prefs.serverUrl,
                                seg.teks,
                                segLang,
                                effectiveVoice,
                                targetFile
                            )
                        } finally {
                            prefetchLatch.countDown()
                        }
                    }.start()
                }
            }

            if (shouldPlayChime && !skipFlag.get()) {
                val effectiveNada = if (isBellOnly && nadaBel == "tanpa_bel") "chime_default" else nadaBel
                ChimePlayer.playChime(effectiveNada, volume, useAlarmStream)
            }

            if (isBellOnly || playbackSegments.isEmpty()) {
                return
            }

            if (!isBellOnly && playbackSegments.size > 1 && !skipFlag.get()) {
                try {
                    prefetchLatch.await(15, TimeUnit.SECONDS)
                } catch (_: Exception) {
                }
            }

            try {
                for (i in 0 until repeat) {
                    if (skipFlag.get()) break
                    for (sIdx in playbackSegments.indices) {
                        if (skipFlag.get()) break
                        val seg = playbackSegments[sIdx]
                        val segLang = when {
                            arabicRegex.containsMatchIn(seg.teks) -> "ar"
                            seg.bahasa in listOf("ar", "en", "jv", "id") -> seg.bahasa
                            else -> "id"
                        }
                        val preFile = if (playbackSegments.size > 1) prefetchedFiles[sIdx] else null
                        val preStatus = if (playbackSegments.size > 1) prefetchedStatus[sIdx] else null
                        val proxyResult = when (preStatus?.result) {
                            TtsDownloadResult.FILTERED -> TtsDownloadResult.FILTERED
                            TtsDownloadResult.OK -> playViaServerProxy(
                                serverUrl = prefs.serverUrl,
                                text = seg.teks,
                                lang = segLang,
                                jenisSuara = effectiveVoice,
                                volume = volume,
                                rate = rate,
                                useAlarmStream = useAlarmStream,
                                prefetchedFile = preFile,
                                prefetchedNativeVoice = preStatus.isNativeVoice
                            )
                            else -> playViaServerProxy(
                                serverUrl = prefs.serverUrl,
                                text = seg.teks,
                                lang = segLang,
                                jenisSuara = effectiveVoice,
                                volume = volume,
                                rate = rate,
                                useAlarmStream = useAlarmStream,
                                prefetchedFile = null,
                                prefetchedNativeVoice = false
                            )
                        }
                        if (proxyResult == TtsDownloadResult.FAILED && !skipFlag.get()) {
                            playViaAndroidTts(
                                text = seg.teks,
                                lang = segLang,
                                jenisSuara = effectiveVoice,
                                volume = volume,
                                rate = rate,
                                useAlarmStream = useAlarmStream
                            )
                        }
                        if (sIdx < playbackSegments.size - 1 && !skipFlag.get()) {
                            sleepInterruptible(60L)
                        }
                    }
                    if (i < repeat - 1 && !skipFlag.get()) {
                        sleepInterruptible(700L)
                    }
                }
            } finally {
                prefetchedFiles.forEach { file ->
                    try {
                        if (file != null && file.exists()) file.delete()
                    } catch (_: Exception) {
                    }
                }
            }
        } finally {
            abandonFocus()
            if (previousStreamVol != null) {
                try {
                    audioManager.setStreamVolume(streamType, previousStreamVol, 0)
                } catch (_: Exception) {
                }
            }
        }
    }

    fun skipCurrent() {
        skipFlag.set(true)
        try {
            mediaPlayer?.stop()
        } catch (_: Exception) {
        }
        try {
            tts?.stop()
        } catch (_: Exception) {
        }
        activeLatch?.countDown()
    }

    fun release() {
        skipCurrent()
        try {
            mediaPlayer?.release()
        } catch (_: Exception) {
        }
        mediaPlayer = null
        try {
            tts?.shutdown()
        } catch (_: Exception) {
        }
        tts = null
        ttsReady = false
    }

    private fun playViaServerProxy(
        serverUrl: String,
        text: String,
        lang: String,
        jenisSuara: String,
        volume: Float,
        rate: Float,
        useAlarmStream: Boolean,
        prefetchedFile: File? = null,
        prefetchedNativeVoice: Boolean = false
    ): TtsDownloadResult {
        val ownsTempFile = prefetchedFile == null
        val tempFile = prefetchedFile ?: File(appContext.cacheDir, "toa_tts_${System.currentTimeMillis()}.mp3")
        var isNativeVoice = prefetchedNativeVoice
        return try {
            if (ownsTempFile) {
                val downloadStatus = ToaApiClient.downloadTtsAudio(serverUrl, text, lang, jenisSuara, tempFile)
                if (downloadStatus.result != TtsDownloadResult.OK || skipFlag.get()) {
                    return if (downloadStatus.result == TtsDownloadResult.FILTERED) TtsDownloadResult.FILTERED else TtsDownloadResult.FAILED
                }
                isNativeVoice = downloadStatus.isNativeVoice
            } else if (!tempFile.exists() || tempFile.length() <= 512 || skipFlag.get()) {
                return TtsDownloadResult.FAILED
            }

            val latch = CountDownLatch(1)
            activeLatch = latch
            var playedOk = false

            val usage = if (useAlarmStream) AudioAttributes.USAGE_ALARM else AudioAttributes.USAGE_MEDIA
            val attrs = AudioAttributes.Builder()
                .setUsage(usage)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build()

            val mp = MediaPlayer()
            mediaPlayer = mp
            mp.setAudioAttributes(attrs)
            mp.setDataSource(tempFile.absolutePath)
            mp.setVolume(volume, volume)
            mp.setOnCompletionListener {
                playedOk = true
                latch.countDown()
            }
            mp.setOnErrorListener { _, _, _ ->
                playedOk = false
                latch.countDown()
                true
            }
            mp.prepare()

            try {
                // Matikan pitch-shift untuk suara native (Google Cloud / Azure) agar 100% alami;
                // pada fallback gratis, gunakan pitch halus (pria 0.93f, wanita 1.0f).
                val targetPitch = when {
                    isNativeVoice -> 1.0f
                    jenisSuara == "wanita" -> 1.0f
                    else -> 0.93f
                }
                val params = PlaybackParams()
                    .setSpeed(rate.coerceIn(0.5f, 1.5f))
                    .setPitch(targetPitch)
                mp.playbackParams = params
            } catch (_: Exception) {
                try {
                    val params = PlaybackParams().setSpeed(rate.coerceIn(0.5f, 1.5f))
                    mp.playbackParams = params
                } catch (_: Exception) {
                }
            }

            if (!skipFlag.get()) {
                if (!mp.isPlaying) mp.start()
                latch.await(90, TimeUnit.SECONDS)
            }
            if (playedOk || skipFlag.get()) TtsDownloadResult.OK else TtsDownloadResult.FAILED
        } catch (_: Exception) {
            TtsDownloadResult.FAILED
        } finally {
            activeLatch = null
            val mp = mediaPlayer
            mediaPlayer = null
            try {
                mp?.reset()
                mp?.release()
            } catch (_: Exception) {
            }
            try {
                if (ownsTempFile && tempFile.exists()) tempFile.delete()
            } catch (_: Exception) {
            }
        }
    }

    private fun playViaAndroidTts(
        text: String,
        lang: String,
        jenisSuara: String,
        volume: Float,
        rate: Float,
        useAlarmStream: Boolean
    ) {
        if (!ensureTtsInitialized()) return
        val engine = tts ?: return

        val locale = when (lang) {
            "ar" -> Locale("ar", "SA")
            "en" -> Locale.US
            "jv" -> Locale("jv", "ID")
            else -> Locale("id", "ID")
        }
        try {
            val langResult = engine.setLanguage(locale)
            if (langResult == TextToSpeech.LANG_MISSING_DATA || langResult == TextToSpeech.LANG_NOT_SUPPORTED) {
                engine.setLanguage(Locale("id", "ID"))
            }
        } catch (_: Exception) {
        }

        val usage = if (useAlarmStream) AudioAttributes.USAGE_ALARM else AudioAttributes.USAGE_MEDIA
        try {
            engine.setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(usage)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            )
        } catch (_: Exception) {
        }

        engine.setSpeechRate(rate.coerceIn(0.5f, 1.5f))
        engine.setPitch(if (jenisSuara == "wanita") 1.15f else 0.85f)

        val latch = CountDownLatch(1)
        activeLatch = latch
        val utteranceId = "toa_${System.currentTimeMillis()}"

        engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(id: String?) {}
            override fun onDone(id: String?) {
                if (id == utteranceId) latch.countDown()
            }
            @Deprecated("Deprecated in Java")
            override fun onError(id: String?) {
                if (id == utteranceId) latch.countDown()
            }
            override fun onError(id: String?, errorCode: Int) {
                if (id == utteranceId) latch.countDown()
            }
        })

        val params = Bundle().apply {
            putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, volume)
        }
        engine.speak(text, TextToSpeech.QUEUE_FLUSH, params, utteranceId)
        try {
            latch.await(30, TimeUnit.SECONDS)
        } catch (_: Exception) {
        } finally {
            activeLatch = null
        }
    }

    private fun ensureTtsInitialized(): Boolean {
        if (ttsReady && tts != null) return true
        val initLatch = CountDownLatch(1)
        mainHandler.post {
            try {
                tts = TextToSpeech(appContext) { status ->
                    ttsReady = (status == TextToSpeech.SUCCESS)
                    initLatch.countDown()
                }
            } catch (_: Exception) {
                ttsReady = false
                initLatch.countDown()
            }
        }
        return try {
            initLatch.await(5, TimeUnit.SECONDS) && ttsReady
        } catch (_: Exception) {
            false
        }
    }

    private fun requestFocus(useAlarmStream: Boolean) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val usage = if (useAlarmStream) AudioAttributes.USAGE_ALARM else AudioAttributes.USAGE_MEDIA
                val req = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                    .setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(usage)
                            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                            .build()
                    )
                    .setAcceptsDelayedFocusGain(false)
                    .setOnAudioFocusChangeListener { }
                    .build()
                focusRequest = req
                audioManager.requestAudioFocus(req)
            } else {
                @Suppress("DEPRECATION")
                val streamType = if (useAlarmStream) AudioManager.STREAM_ALARM else AudioManager.STREAM_MUSIC
                @Suppress("DEPRECATION")
                audioManager.requestAudioFocus(
                    null,
                    streamType,
                    AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK
                )
            }
        } catch (_: Exception) {
        }
    }

    private fun abandonFocus() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                focusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
                focusRequest = null
            } else {
                @Suppress("DEPRECATION")
                audioManager.abandonAudioFocus(null)
            }
        } catch (_: Exception) {
        }
    }

    private fun sleepInterruptible(ms: Long) {
        val end = System.currentTimeMillis() + ms
        while (!skipFlag.get() && System.currentTimeMillis() < end) {
            try {
                Thread.sleep(50L)
            } catch (_: InterruptedException) {
                break
            }
        }
    }
}
