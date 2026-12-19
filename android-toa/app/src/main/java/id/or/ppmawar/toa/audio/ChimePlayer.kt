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

        val pcm = ShortArray(totalSamples) { i ->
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
