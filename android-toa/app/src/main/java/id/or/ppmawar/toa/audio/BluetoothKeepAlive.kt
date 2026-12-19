package id.or.ppmawar.toa.audio

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Memutar gelombang dither sangat kecil (±1 / ~-90 dBFS) agar receiver Bluetooth
 * (mis. modul XKB02 / amplifier TOA) tidak tidur dan tidak memotong suku kata awal.
 */
class BluetoothKeepAlive {

    private val running = AtomicBoolean(false)
    @Volatile
    private var worker: Thread? = null
    @Volatile
    private var audioTrack: AudioTrack? = null

    val isActive: Boolean
        get() = running.get()

    @Synchronized
    fun start(): Boolean {
        if (running.get()) return true
        return try {
            val sampleRate = 8000
            val minBuf = AudioTrack.getMinBufferSize(
                sampleRate,
                AudioFormat.CHANNEL_OUT_MONO,
                AudioFormat.ENCODING_PCM_16BIT
            ).coerceAtLeast(sampleRate)

            val attrs = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                .build()
            val format = AudioFormat.Builder()
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setSampleRate(sampleRate)
                .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                .build()

            val track = AudioTrack.Builder()
                .setAudioAttributes(attrs)
                .setAudioFormat(format)
                .setBufferSizeInBytes(minBuf)
                .setTransferMode(AudioTrack.MODE_STREAM)
                .build()

            track.play()
            audioTrack = track
            running.set(true)

            val ditherChunk = ShortArray(800) { idx ->
                if (idx % 2 == 0) 1.toShort() else (-1).toShort()
            }

            worker = Thread({
                while (running.get()) {
                    val t = audioTrack ?: break
                    try {
                        val written = t.write(ditherChunk, 0, ditherChunk.size)
                        if (written < 0) break
                    } catch (_: Exception) {
                        break
                    }
                }
            }, "toa-bt-keepalive").apply {
                isDaemon = true
                start()
            }
            true
        } catch (_: Exception) {
            stop()
            false
        }
    }

    @Synchronized
    fun stop() {
        running.set(false)
        val t = audioTrack
        val w = worker
        audioTrack = null
        worker = null
        try {
            t?.pause()
            t?.flush()
            t?.stop()
        } catch (_: Exception) {
        }
        try {
            w?.join(400)
        } catch (_: Exception) {
        }
        try {
            t?.release()
        } catch (_: Exception) {
        }
    }
}
