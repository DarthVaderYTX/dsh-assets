package com.stepx.dshapp.data

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.io.File
import java.util.Locale

class VoiceSpeaker(
    context: Context,
    private val cache: SpeechCache,
) {
    enum class State { IDLE, LOADING, PLAYING }

    var onState: ((State) -> Unit)? = null

    private val mainHandler = Handler(Looper.getMainLooper())
    private var tts: TextToSpeech? = null
    private var ready = false
    private var failed = false
    private var pendingText: String? = null
    private var generation = 0
    private var segments: List<String> = emptyList()
    private var segmentIndex = 0
    private var currentUtteranceId: String? = null
    private var currentText: String? = null
    private var mediaPlayer: MediaPlayer? = null

    var state: State = State.IDLE
        private set

    init {
        tts = TextToSpeech(context.applicationContext) { status ->
            if (status == TextToSpeech.SUCCESS) {
                val engine = tts
                if (engine != null) {
                    val preferred = Locale.SIMPLIFIED_CHINESE
                    val available = runCatching { engine.isLanguageAvailable(preferred) }.getOrDefault(-1)
                    runCatching {
                        engine.language = if (available >= TextToSpeech.LANG_AVAILABLE) preferred else Locale.getDefault()
                    }
                    engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                        override fun onStart(utteranceId: String?) = Unit

                        override fun onDone(utteranceId: String?) {
                            mainHandler.post {
                                if (utteranceId != currentUtteranceId) return@post
                                val file = cache.fileFor(currentText ?: "")
                                currentUtteranceId = null
                                if (file.isFile && file.length() > 0) {
                                    cache.trim()
                                    playFile(file, generation)
                                } else {
                                    playNext(generation)
                                }
                            }
                        }

                        override fun onError(utteranceId: String?) {
                            mainHandler.post {
                                if (utteranceId != currentUtteranceId) return@post
                                currentUtteranceId = null
                                playNext(generation)
                            }
                        }
                    })
                }
                ready = true
                pendingText?.let { text ->
                    pendingText = null
                    startSpeaking(text)
                }
            } else {
                failed = true
                pendingText = null
                setState(State.IDLE)
            }
        }
    }

    fun speak(text: String) {
        if (failed) return
        val cleaned = cleanForSpeech(text).trim()
        if (cleaned.isEmpty()) return
        if (!ready) {
            pendingText = cleaned
            setState(State.LOADING)
            return
        }
        startSpeaking(cleaned)
    }

    fun stop() {
        generation += 1
        pendingText = null
        currentUtteranceId = null
        currentText = null
        segments = emptyList()
        segmentIndex = 0
        runCatching { tts?.stop() }
        releasePlayer()
        setState(State.IDLE)
    }

    fun shutdown() {
        stop()
        runCatching { tts?.shutdown() }
        tts = null
        ready = false
        failed = true
    }

    private fun startSpeaking(text: String) {
        generation += 1
        val token = generation
        segments = splitText(text)
        segmentIndex = 0
        currentUtteranceId = null
        currentText = null
        if (segments.isEmpty()) {
            setState(State.IDLE)
            return
        }
        runCatching { tts?.stop() }
        releasePlayer()
        setState(State.LOADING)
        playNext(token)
    }

    private fun playNext(token: Int) {
        if (token != generation) return
        if (segmentIndex >= segments.size) {
            currentText = null
            setState(State.IDLE)
            return
        }
        val text = segments[segmentIndex]
        segmentIndex += 1
        currentText = text
        val cached = cache.find(text)
        if (cached != null) {
            playFile(cached, token)
            return
        }
        val engine = tts
        if (engine == null) {
            playNext(token)
            return
        }
        val file = cache.prepare(text)
        val utteranceId = "dsh-$token-${segmentIndex}-${System.nanoTime()}"
        currentUtteranceId = utteranceId
        val result = runCatching {
            engine.synthesizeToFile(text, Bundle(), file, utteranceId)
        }.getOrDefault(TextToSpeech.ERROR)
        if (result == TextToSpeech.ERROR) {
            currentUtteranceId = null
            playNext(token)
        }
    }

    private fun playFile(file: File, token: Int) {
        if (token != generation) return
        releasePlayer()
        val player = MediaPlayer()
        mediaPlayer = player
        try {
            player.setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build(),
            )
            player.setDataSource(file.absolutePath)
            player.setOnPreparedListener {
                if (token != generation) {
                    runCatching { it.release() }
                    return@setOnPreparedListener
                }
                runCatching { it.start() }
                setState(State.PLAYING)
            }
            player.setOnCompletionListener {
                if (token == generation) {
                    releasePlayer()
                    playNext(token)
                } else {
                    runCatching { it.release() }
                }
            }
            player.setOnErrorListener { _, _, _ ->
                if (token == generation) {
                    releasePlayer()
                    playNext(token)
                }
                true
            }
            player.prepareAsync()
        } catch (_: Exception) {
            releasePlayer()
            playNext(token)
        }
    }

    private fun releasePlayer() {
        val player = mediaPlayer
        mediaPlayer = null
        if (player != null) {
            runCatching { player.stop() }
            runCatching { player.release() }
        }
    }

    private fun setState(next: State) {
        if (state == next) return
        state = next
        val callback = onState ?: return
        if (Looper.myLooper() == Looper.getMainLooper()) callback(next)
        else mainHandler.post { callback(next) }
    }

    private fun cleanForSpeech(text: String): String {
        var value = text
        value = Regex("```[\\s\\S]*?```").replace(value, " 代码块 ")
        value = Regex("`([^`]+)`").replace(value, "$1")
        value = Regex("\\[([^\\]]+)]\\([^)]*\\)").replace(value, "$1")
        value = Regex("<[^>]+>").replace(value, " ")
        value = Regex("[#*_>`~]").replace(value, " ")
        value = value.replace(Regex("\\n{2,}"), "\n")
        return value
    }

    private fun splitText(text: String): List<String> {
        val result = ArrayList<String>()
        val builder = StringBuilder()
        fun flush() {
            val segment = builder.toString().trim()
            if (segment.isNotEmpty()) result.add(segment)
            builder.setLength(0)
        }
        val boundaries = "。！？!?；;."
        for (character in text) {
            if (character == '\n') {
                flush()
                continue
            }
            builder.append(character)
            if (boundaries.indexOf(character) >= 0 || builder.length >= MAX_SEGMENT) {
                flush()
            }
        }
        flush()
        return result
    }

    companion object {
        private const val MAX_SEGMENT = 160
    }
}
