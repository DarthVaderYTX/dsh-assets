package com.stepx.dshapp.data

import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.sqrt

class VoiceRecorder {
    @Volatile
    private var running = false

    @Volatile
    private var currentLevel = 0f

    private var audioRecord: AudioRecord? = null
    private var thread: Thread? = null
    private val pcm = ByteArrayOutputStream()

    val isRecording: Boolean
        get() = running

    fun level(): Float = currentLevel

    fun start() {
        if (running) return
        pcm.reset()
        currentLevel = 0f
        val minBuffer = AudioRecord.getMinBufferSize(
            SAMPLE_RATE,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT,
        )
        require(minBuffer > 0) { "无法获取录音缓冲区大小" }
        val record = AudioRecord(
            MediaRecorder.AudioSource.MIC,
            SAMPLE_RATE,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_16BIT,
            maxOf(minBuffer * 2, SAMPLE_RATE / 5 * 2),
        )
        check(record.state == AudioRecord.STATE_INITIALIZED) { "麦克风初始化失败" }
        record.startRecording()
        audioRecord = record
        running = true
        thread = Thread({
            readLoop(record)
        }, "dsh-voice-recorder").apply {
            isDaemon = true
            start()
        }
    }

    private fun readLoop(record: AudioRecord) {
        val buffer = ShortArray(1600)
        val bytes = ByteArray(buffer.size * 2)
        var totalSamples = 0
        try {
            while (running) {
                val read = record.read(buffer, 0, buffer.size)
                if (read < 0) break
                if (read == 0) continue
                for (index in 0 until read) {
                    val sample = buffer[index].toInt()
                    bytes[index * 2] = (sample and 0xff).toByte()
                    bytes[index * 2 + 1] = ((sample shr 8) and 0xff).toByte()
                }
                synchronized(pcm) {
                    pcm.write(bytes, 0, read * 2)
                }
                totalSamples += read
                updateLevel(buffer, read)
                if (totalSamples >= MAX_SAMPLES) {
                    running = false
                    break
                }
            }
        } catch (_: Exception) {
            running = false
        }
    }

    private fun updateLevel(buffer: ShortArray, count: Int) {
        var sum = 0.0
        for (index in 0 until count) {
            val value = buffer[index].toDouble()
            sum += value * value
        }
        val rms = sqrt(sum / count) / 32768.0
        val db = 20.0 * kotlin.math.log10(maxOf(rms, 1e-6))
        val normalized = ((db + 50.0) / 50.0).coerceIn(0.0, 1.0)
        val next = sqrt(normalized).toFloat()
        val previous = currentLevel
        currentLevel = if (next > previous) {
            previous + (next - previous) * 0.7f
        } else {
            previous + (next - previous) * 0.25f
        }
    }

    fun stop(): ByteArray {
        if (!running && audioRecord == null) {
            return buildWave(snapshot())
        }
        running = false
        val record = audioRecord
        runCatching { record?.stop() }
        runCatching { thread?.join(800) }
        runCatching { record?.release() }
        audioRecord = null
        thread = null
        currentLevel = 0f
        return buildWave(snapshot())
    }

    fun release() {
        stop()
    }

    private fun snapshot(): ByteArray {
        synchronized(pcm) {
            return pcm.toByteArray()
        }
    }

    private fun buildWave(data: ByteArray): ByteArray {
        val output = ByteArray(44 + data.size)
        val buffer = ByteBuffer.wrap(output).order(ByteOrder.LITTLE_ENDIAN)
        buffer.put("RIFF".toByteArray(Charsets.US_ASCII))
        buffer.putInt(36 + data.size)
        buffer.put("WAVE".toByteArray(Charsets.US_ASCII))
        buffer.put("fmt ".toByteArray(Charsets.US_ASCII))
        buffer.putInt(16)
        buffer.putShort(1)
        buffer.putShort(1)
        buffer.putInt(SAMPLE_RATE)
        buffer.putInt(SAMPLE_RATE * 2)
        buffer.putShort(2)
        buffer.putShort(16)
        buffer.put("data".toByteArray(Charsets.US_ASCII))
        buffer.putInt(data.size)
        buffer.put(data)
        return output
    }

    companion object {
        const val SAMPLE_RATE = 16000
        private const val MAX_SAMPLES = SAMPLE_RATE * 60
    }
}
