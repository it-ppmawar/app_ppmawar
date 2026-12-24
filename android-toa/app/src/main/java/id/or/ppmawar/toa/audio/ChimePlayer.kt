package id.or.ppmawar.toa.audio

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.sin

object ChimePlayer {

    private const val SAMPLE_RATE = 24000

    /**
     * Memainkan nada bel sesuai pilihan dari server:
     * chime_default | madrasah_klasik | ding_dong | peringatan | genta_pesantren | tanpa_bel
     */
    fun playChime(nadaBel: String, volume: Float, useAlarmStream: Boolean) {
        if (volume <= 0f || nadaBel == "tanpa_bel") return
        when (nadaBel) {
            "madrasah_klasik" -> playMadrasahKlasik(volume, useAlarmStream)
            "ding_dong" -> playDingDong(volume, useAlarmStream)
            "peringatan" -> playPeringatan(volume, useAlarmStream)
            "genta_pesantren" -> playGentaPesantren(volume, useAlarmStream)
            else -> playAttentionChime(volume, useAlarmStream)
        }
    }

    /**
     * Memainkan 3 nada bel merdu (D5 - F#5 - A5) seperti pengumuman pesantren.
     */
    fun playAttentionChime(volume: Float, useAlarmStream: Boolean) {
        if (volume <= 0f) return
        val notes = doubleArrayOf(587.33, 739.99, 880.0)
        val noteStartOffsetSec = 0.22
        val noteDurationSec = 0.50
        val totalDurationSec = 0.04 + (notes.size - 1) * noteStartOffsetSec + noteDurationSec
        val gain = (volume * 0.40f).coerceIn(0.05f, 0.55f)
        playNotes(notes, noteStartOffsetSec, noteDurationSec, totalDurationSec, gain, useAlarmStream)
    }

    /**
     * Bel madrasah klasik: dering lonceng listrik bergetar 2 kali.
     */
    private fun playMadrasahKlasik(volume: Float, useAlarmStream: Boolean) {
        val totalDurSec = 1.48
        val totalSamples = (SAMPLE_RATE * totalDurSec).toInt()
        val mix = DoubleArray(totalSamples)
        val gain = (volume * 0.26f).coerceIn(0.05f, 0.42f).toDouble()

        val bursts = doubleArrayOf(0.02, 0.74)
        for (burstStart in bursts) {
            for (hit in 0 until 10) {
                val tStart = burstStart + hit * 0.052
                val startSample = (tStart * SAMPLE_RATE).toInt()
                val durSamples = (0.095 * SAMPLE_RATE).toInt()
                for (i in 0 until durSamples) {
                    val idx = startSample + i
                    if (idx >= totalSamples) break
                    val t = i.toDouble() / SAMPLE_RATE
                    val env = if (i < 120) i / 120.0 else exp(-28.0 * t)
                    val s =
                        sin(2.0 * PI * 1396.91 * t) * 0.60 +
                        sin(2.0 * PI * 2793.83 * t) * 0.25 +
                        sin(2.0 * PI * 2110.0 * t) * 0.15
                    mix[idx] += s * env * gain
                }
            }
        }
        playPcm(mix, totalDurSec, useAlarmStream)
    }

    /**
     * Ding-dong bandara: 4 nada hangat C5 - E5 - G5 - C6.
     */
    private fun playDingDong(volume: Float, useAlarmStream: Boolean) {
        val notes = doubleArrayOf(523.25, 659.25, 783.99, 1046.50)
        val totalDurSec = 2.05
        val totalSamples = (SAMPLE_RATE * totalDurSec).toInt()
        val mix = DoubleArray(totalSamples)
        val gain = (volume * 0.36f).coerceIn(0.05f, 0.50f).toDouble()

        for (nIdx in notes.indices) {
            val freq = notes[nIdx]
            val startSample = ((0.03 + nIdx * 0.34) * SAMPLE_RATE).toInt()
            val durSec = if (nIdx == notes.lastIndex) 0.96 else 0.62
            val durSamples = (durSec * SAMPLE_RATE).toInt()
            val attack = (0.015 * SAMPLE_RATE).toInt().coerceAtLeast(1)
            for (i in 0 until durSamples) {
                val idx = startSample + i
                if (idx >= totalSamples) break
                val t = i.toDouble() / SAMPLE_RATE
                val env = if (i < attack) i.toDouble() / attack else exp(-4.2 * t / durSec)
                val s = sin(2.0 * PI * freq * t) * 0.80 + sin(2.0 * PI * freq * 2.0 * t) * 0.20
                mix[idx] += s * env * gain
            }
        }
        playPcm(mix, totalDurSec, useAlarmStream)
    }

    /**
     * Nada peringatan: 3 beep tegas A5 (880 Hz).
     */
    private fun playPeringatan(volume: Float, useAlarmStream: Boolean) {
        val totalDurSec = 0.92
        val totalSamples = (SAMPLE_RATE * totalDurSec).toInt()
        val mix = DoubleArray(totalSamples)
        val gain = (volume * 0.32f).coerceIn(0.05f, 0.45f).toDouble()

        for (beep in 0 until 3) {
            val startSample = ((0.03 + beep * 0.26) * SAMPLE_RATE).toInt()
            val durSamples = (0.16 * SAMPLE_RATE).toInt()
            val fadeSamples = (0.015 * SAMPLE_RATE).toInt().coerceAtLeast(1)
            for (i in 0 until durSamples) {
                val idx = startSample + i
                if (idx >= totalSamples) break
                val t = i.toDouble() / SAMPLE_RATE
                val env = when {
                    i < fadeSamples -> i.toDouble() / fadeSamples
                    i > durSamples - fadeSamples -> (durSamples - i).toDouble() / fadeSamples
                    else -> 1.0
                }
                val s = sin(2.0 * PI * 880.0 * t) * 0.72 + sin(2.0 * PI * 1320.0 * t) * 0.28
                mix[idx] += s * env * gain
            }
        }
        playPcm(mix, totalDurSec, useAlarmStream)
    }

    /**
     * Genta pesantren: 2 pukulan lonceng dalam bergema.
     */
    private fun playGentaPesantren(volume: Float, useAlarmStream: Boolean) {
        val totalDurSec = 2.35
        val totalSamples = (SAMPLE_RATE * totalDurSec).toInt()
        val mix = DoubleArray(totalSamples)
        val gain = (volume * 0.42f).coerceIn(0.06f, 0.55f).toDouble()

        for (offset in doubleArrayOf(0.03, 0.96)) {
            val startSample = (offset * SAMPLE_RATE).toInt()
            val durSamples = (1.35 * SAMPLE_RATE).toInt()
            val attack = (0.02 * SAMPLE_RATE).toInt().coerceAtLeast(1)
            for (i in 0 until durSamples) {
                val idx = startSample + i
                if (idx >= totalSamples) break
                val t = i.toDouble() / SAMPLE_RATE
                val env = if (i < attack) i.toDouble() / attack else exp(-2.9 * t)
                val s =
                    sin(2.0 * PI * 261.63 * t) * 0.58 +
                    sin(2.0 * PI * 523.25 * t) * 0.28 +
                    sin(2.0 * PI * 783.99 * t) * 0.14
                mix[idx] += s * env * gain
            }
        }
        playPcm(mix, totalDurSec, useAlarmStream)
    }

    /**
     * Bel konfirmasi singkat & lembut (C5 - G5) saat Siaga TOA aktif.
     */
    fun playSessionReadyChime(volume: Float, useAlarmStream: Boolean) {
        if (volume <= 0f) return
        val notes = doubleArrayOf(523.25, 783.99)
        val noteStartOffsetSec = 0.16
        val noteDurationSec = 0.35
        val totalDurationSec = 0.03 + noteStartOffsetSec + noteDurationSec
        val gain = (volume * 0.25f).coerceIn(0.04f, 0.35f)
        playNotes(notes, noteStartOffsetSec, noteDurationSec, totalDurationSec, gain, useAlarmStream)
    }

    private fun playNotes(
        notes: DoubleArray,
        offsetSec: Double,
        noteDurSec: Double,
        totalDurSec: Double,
        gain: Float,
        useAlarmStream: Boolean
    ) {
        val totalSamples = (SAMPLE_RATE * totalDurSec).toInt()
        val mix = DoubleArray(totalSamples)

        for (nIdx in notes.indices) {
            val freq = notes[nIdx]
            val startSample = ((0.03 + nIdx * offsetSec) * SAMPLE_RATE).toInt()
            val durSamples = (noteDurSec * SAMPLE_RATE).toInt()
            val attackSamples = (0.02 * SAMPLE_RATE).toInt().coerceAtLeast(1)

            for (i in 0 until durSamples) {
                val targetIdx = startSample + i
                if (targetIdx >= totalSamples) break
                val t = i.toDouble() / SAMPLE_RATE
                val env = if (i < attackSamples) {
                    i.toDouble() / attackSamples
                } else {
                    exp(-5.2 * (i - attackSamples).toDouble() / (durSamples - attackSamples).coerceAtLeast(1))
                }
                mix[targetIdx] += sin(2.0 * PI * freq * t) * env * gain
            }
        }

        playPcm(mix, totalDurSec, useAlarmStream)
    }

    private fun playPcm(mix: DoubleArray, totalDurSec: Double, useAlarmStream: Boolean) {
        val pcm = ShortArray(mix.size) { i ->
            (mix[i].coerceIn(-0.98, 0.98) * Short.MAX_VALUE).toInt().toShort()
        }

        var track: AudioTrack? = null
        try {
            val usage = if (useAlarmStream) {
                AudioAttributes.USAGE_ALARM
            } else {
                AudioAttributes.USAGE_MEDIA
            }
            val attrs = AudioAttributes.Builder()
                .setUsage(usage)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
            val format = AudioFormat.Builder()
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setSampleRate(SAMPLE_RATE)
                .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                .build()

            val bufferBytes = pcm.size * 2
            track = AudioTrack.Builder()
                .setAudioAttributes(attrs)
                .setAudioFormat(format)
                .setBufferSizeInBytes(bufferBytes)
                .setTransferMode(AudioTrack.MODE_STATIC)
                .build()

            track.write(pcm, 0, pcm.size)
            track.play()

            val waitMs = (totalDurSec * 1000).toLong() + 120L
            Thread.sleep(waitMs)
        } catch (_: Exception) {
            // Jangan gagalkan panggilan jika chime bermasalah di perangkat tertentu
        } finally {
            try {
                track?.stop()
            } catch (_: Exception) {
            }
            try {
                track?.release()
            } catch (_: Exception) {
            }
        }
    }
}
