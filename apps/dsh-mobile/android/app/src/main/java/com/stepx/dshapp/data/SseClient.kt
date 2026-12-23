package com.stepx.dshapp.data

import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL

class SseClient(
    private val baseUrl: String,
    private val path: String,
    private val tokenProvider: () -> String?,
) {
    @Volatile
    private var stopped = false
    @Volatile
    private var connectedAt = 0L
    @Volatile
    private var lastEventAt = 0L
    @Volatile
    private var degraded = false

    private var connection: HttpURLConnection? = null
    private var readerThread: Thread? = null
    private var watchThread: Thread? = null

    fun start(
        onEvent: (String, String) -> Unit,
        onClosed: (String) -> Unit,
        onDegraded: () -> Unit,
        onRecovered: () -> Unit,
    ) {
        stopped = false
        degraded = false
        connectedAt = 0L
        lastEventAt = 0L

        readerThread = Thread({
            readLoop(onEvent, onClosed, onRecovered)
        }, "dsh-sse-reader").apply {
            isDaemon = true
            start()
        }
        watchThread = Thread({
            while (!stopped) {
                try {
                    Thread.sleep(250)
                } catch (_: InterruptedException) {
                    return@Thread
                }
                val anchor = maxOf(connectedAt, lastEventAt)
                if (anchor > 0L && !degraded && System.currentTimeMillis() - anchor >= DEGRADE_AFTER_MS) {
                    degraded = true
                    onDegraded()
                }
            }
        }, "dsh-sse-watch").apply {
            isDaemon = true
            start()
        }
    }

    fun stop() {
        stopped = true
        runCatching { connection?.disconnect() }
        readerThread?.interrupt()
        watchThread?.interrupt()
    }

    private fun readLoop(
        onEvent: (String, String) -> Unit,
        onClosed: (String) -> Unit,
        onRecovered: () -> Unit,
    ) {
        var reason = "连接已关闭"
        var notified = false
        try {
            val url = URL(baseUrl + path)
            val http = url.openConnection() as HttpURLConnection
            connection = http
            http.requestMethod = "GET"
            http.connectTimeout = 8_000
            http.readTimeout = 0
            http.useCaches = false
            http.setRequestProperty("Accept", "text/event-stream")
            http.setRequestProperty("Cache-Control", "no-cache")
            http.setRequestProperty("Accept-Encoding", "identity")
            tokenProvider()?.takeIf { it.isNotBlank() }?.let {
                http.setRequestProperty("Authorization", "Bearer $it")
            }
            val status = http.responseCode
            if (status != 200) {
                val body = runCatching {
                    http.errorStream?.use { it.readBytes().toString(Charsets.UTF_8) }
                }.getOrNull()
                reason = if (body.isNullOrBlank()) "HTTP $status" else "HTTP $status: ${body.take(160)}"
                return
            }
            connectedAt = System.currentTimeMillis()
            lastEventAt = connectedAt

            BufferedReader(InputStreamReader(http.inputStream, Charsets.UTF_8)).use { reader ->
                var eventType = "message"
                val data = StringBuilder()
                while (!stopped) {
                    val line = reader.readLine() ?: break
                    if (line.isEmpty()) {
                        if (data.isNotEmpty()) {
                            lastEventAt = System.currentTimeMillis()
                            if (degraded) {
                                degraded = false
                                onRecovered()
                            }
                            onEvent(eventType, data.toString())
                            eventType = "message"
                            data.setLength(0)
                        }
                        continue
                    }
                    when {
                        line.startsWith(":") -> Unit
                        line.startsWith("event:") -> eventType = line.substring(6).trim()
                        line.startsWith("data:") -> {
                            val value = line.substring(5).trimStart()
                            if (data.isNotEmpty()) data.append('\n')
                            data.append(value)
                        }
                        else -> Unit
                    }
                }
            }
            if (!stopped) reason = "连接已关闭"
        } catch (error: Exception) {
            if (!stopped) reason = error.message ?: error.javaClass.simpleName
        } finally {
            connectedAt = 0L
            connection = null
            if (!stopped && !notified) {
                notified = true
                onClosed(reason)
            }
        }
    }

    companion object {
        private const val DEGRADE_AFTER_MS = 8_000L
    }
}
