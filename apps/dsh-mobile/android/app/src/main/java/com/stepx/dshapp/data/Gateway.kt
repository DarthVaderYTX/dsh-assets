package com.stepx.dshapp.data

import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import android.util.Base64

class GatewayException(
    val status: Int,
    val code: String,
    override val message: String,
) : Exception(message)

class Gateway(
    host: String,
    private val token: String?,
    private val cache: CacheStore? = null,
) {
    val base: String = normalize(host)

    fun health(): HealthInfo {
        val raw = request("GET", "/health", null, auth = false)
        return parseHealth(raw)
    }

    fun pair(code: String, label: String): PairResult {
        val body = JSONObject()
            .put("code", code)
            .put("label", label)
        return parsePairResult(request("POST", "/pair", body, auth = false))
    }

    fun sessions(): List<SessionSummary> {
        val raw = request("GET", "/sessions", null)
        cache?.write(CacheStore.SESSIONS_KEY, raw)
        return parseSessions(raw)
    }

    fun workspaces(): WorkspaceSnapshot {
        val raw = request("GET", "/workspaces", null)
        cache?.write(CacheStore.WORKSPACES_KEY, raw)
        return parseWorkspaces(raw)
    }

    fun session(id: String, since: Long? = null, details: Boolean = true): SessionDetail {
        val query = buildQuery(
            "since" to since?.toString(),
            "details" to if (details) "1" else null,
        )
        val raw = request("GET", "/sessions/${encode(id)}$query", null)
        if (since == null) cache?.writeDetail(id, raw)
        return parseDetail(raw)
    }

    fun messages(id: String, since: Long?, details: Boolean = true): List<ChatMessage> {
        val query = buildQuery(
            "since" to since?.toString(),
            "details" to if (details) "1" else null,
        )
        val raw = request("GET", "/sessions/${encode(id)}/messages$query", null)
        return parseMessageArray(raw)
    }

    fun send(id: String, text: String, mode: String) {
        val body = JSONObject()
            .put("text", text)
            .put("mode", mode)
        request("POST", "/sessions/${encode(id)}/messages", body)
    }

    fun cancel(id: String) {
        request("POST", "/sessions/${encode(id)}/cancel", null)
    }

    fun rename(id: String, title: String): String {
        val body = JSONObject().put("title", title)
        val raw = request("POST", "/sessions/${encode(id)}/rename", body)
        return runCatching { JSONObject(raw).optString("title") }.getOrDefault(title)
    }

    fun queue(id: String): List<QueuedMessage> {
        val raw = request("GET", "/sessions/${encode(id)}/queue", null)
        return parseQueued(JSONObject(raw).optJSONArray("queued"))
    }

    fun updateQueue(id: String, itemId: String, action: String, text: String? = null) {
        val body = JSONObject().put("action", action)
        if (text != null) body.put("text", text)
        request("POST", "/sessions/${encode(id)}/queue/${encode(itemId)}", body)
    }

    fun archive(id: String, stopActivity: Boolean = false) {
        val body = JSONObject().put("stopActivity", stopActivity)
        request("POST", "/sessions/${encode(id)}/archive", body)
    }

    fun unarchive(id: String) {
        request("POST", "/sessions/${encode(id)}/unarchive", null)
    }

    fun image(id: String, attachmentId: String): ByteArray {
        return requestBytes("GET", "/sessions/${encode(id)}/images/${encode(attachmentId)}")
    }

    fun transcribe(wav: ByteArray, language: String? = null): TranscribeResult {
        val body = JSONObject().put(
            "audioBase64",
            Base64.encodeToString(wav, Base64.NO_WRAP),
        )
        if (!language.isNullOrBlank()) body.put("language", language)
        val raw = request("POST", "/transcribe", body, readTimeoutMs = 120_000)
        return parseTranscribe(raw)
    }

    fun speech(): SpeechInfo {
        val raw = request("GET", "/speech", null)
        return parseSpeech(raw)
    }

    private fun request(
        method: String,
        path: String,
        body: JSONObject?,
        auth: Boolean = true,
        readTimeoutMs: Int = 20_000,
    ): String {
        val connection = open(method, path, auth, readTimeoutMs)
        try {
            if (body != null) {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8")
                val bytes = body.toString().toByteArray(Charsets.UTF_8)
                connection.setFixedLengthStreamingMode(bytes.size)
                connection.outputStream.use { it.write(bytes) }
            }
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val text = stream?.use { it.readBytes().toString(Charsets.UTF_8) }.orEmpty()
            if (status !in 200..299) {
                throw parseError(status, text)
            }
            return text
        } finally {
            connection.disconnect()
        }
    }

    private fun requestBytes(
        method: String,
        path: String,
        readTimeoutMs: Int = 20_000,
    ): ByteArray {
        val connection = open(method, path, auth = true, readTimeoutMs = readTimeoutMs)
        try {
            val status = connection.responseCode
            if (status !in 200..299) {
                val text = connection.errorStream?.use { it.readBytes().toString(Charsets.UTF_8) }.orEmpty()
                throw parseError(status, text)
            }
            return connection.inputStream.use { it.readBytes() }
        } finally {
            connection.disconnect()
        }
    }

    private fun open(
        method: String,
        path: String,
        auth: Boolean,
        readTimeoutMs: Int,
    ): HttpURLConnection {
        val connection = (URL(base + path).openConnection() as HttpURLConnection)
        connection.requestMethod = method
        connection.connectTimeout = 8_000
        connection.readTimeout = readTimeoutMs
        connection.useCaches = false
        connection.instanceFollowRedirects = false
        connection.setRequestProperty("Accept", "application/json")
        if (auth && !token.isNullOrBlank()) {
            connection.setRequestProperty("Authorization", "Bearer $token")
        }
        return connection
    }

    private fun parseError(status: Int, raw: String): GatewayException {
        return try {
            val objectValue = JSONObject(raw)
            val code = objectValue.optString("error").ifBlank { "http-$status" }
            val message = objectValue.optString("message").ifBlank {
                if (status == 401) "配对已失效，请重新配对。" else "请求失败（$status）。"
            }
            GatewayException(status, code, message)
        } catch (_: Exception) {
            GatewayException(
                status,
                "http-$status",
                if (raw.isBlank()) "请求失败（$status）。" else raw.take(200),
            )
        }
    }

    companion object {
        private const val DEFAULT_LAN_PORT = 41999
        private const val DEFAULT_HTTPS_PORT = 443

        fun normalize(raw: String?): String {
            var value = raw?.trim().orEmpty()
            if (value.isEmpty()) return ""
            while (value.endsWith("/")) value = value.dropLast(1)
            if (value.isEmpty()) return ""
            val hasScheme = value.startsWith("http://", ignoreCase = true) ||
                value.startsWith("https://", ignoreCase = true)
            val scheme = when {
                hasScheme -> value.substringBefore("://").lowercase()
                looksLocal(value) -> "http"
                else -> "https"
            }
            var rest = if (hasScheme) value.substringAfter("://") else value
            rest = rest.substringBefore('/')
            if (rest.isEmpty()) return ""

            val host: String
            val portText: String?
            if (rest.startsWith("[")) {
                val end = rest.indexOf(']')
                if (end < 0) return ""
                host = rest.substring(0, end + 1)
                portText = if (end + 1 < rest.length && rest[end + 1] == ':') {
                    rest.substring(end + 2)
                } else {
                    null
                }
            } else {
                val colon = rest.lastIndexOf(':')
                if (colon > 0 && rest.indexOf(':') == colon) {
                    host = rest.substring(0, colon)
                    portText = rest.substring(colon + 1)
                } else {
                    host = rest
                    portText = null
                }
            }
            if (host.isEmpty()) return ""
            val defaultPort = if (scheme == "https") DEFAULT_HTTPS_PORT else DEFAULT_LAN_PORT
            val port = portText?.toIntOrNull()?.takeIf { it in 1..65535 } ?: defaultPort
            return "$scheme://$host:$port"
        }

        private fun looksLocal(value: String): Boolean {
            val hostPart = value.substringBefore('/').let { authority ->
                if (authority.startsWith("[")) return@let authority
                val colon = authority.lastIndexOf(':')
                if (colon > 0 && authority.indexOf(':') == colon) authority.substring(0, colon) else authority
            }.lowercase()
            if (hostPart == "localhost" || hostPart.endsWith(".local")) return true
            if (hostPart == "::1" || hostPart == "[::1]") return true
            if (hostPart.matches(Regex("^\\d{1,3}(\\.\\d{1,3}){3}$"))) return true
            return false
        }

        private fun encode(value: String): String = URLEncoder.encode(value, "UTF-8").replace("+", "%20")

        private fun buildQuery(vararg pairs: Pair<String, String?>): String {
            val parts = pairs.mapNotNull { (key, value) ->
                if (value == null) null else "$key=${encode(value)}"
            }
            return if (parts.isEmpty()) "" else "?${parts.joinToString("&")}"
        }

        private fun stringOrNull(objectValue: JSONObject, name: String): String? {
            if (!objectValue.has(name) || objectValue.isNull(name)) return null
            return objectValue.optString(name)
        }

        private fun longOrNull(objectValue: JSONObject, name: String): Long? {
            if (!objectValue.has(name) || objectValue.isNull(name)) return null
            return when (val value = objectValue.opt(name)) {
                is Number -> value.toLong()
                is String -> value.toLongOrNull()
                else -> null
            }
        }

        private fun intOrNull(objectValue: JSONObject, name: String): Int? {
            if (!objectValue.has(name) || objectValue.isNull(name)) return null
            return when (val value = objectValue.opt(name)) {
                is Number -> value.toInt()
                is String -> value.toIntOrNull()
                else -> null
            }
        }

        private fun parseSession(objectValue: JSONObject): SessionSummary {
            return SessionSummary(
                id = objectValue.optString("id"),
                title = stringOrNull(objectValue, "title"),
                cwd = stringOrNull(objectValue, "cwd"),
                createdAt = longOrNull(objectValue, "createdAt"),
                live = objectValue.optBoolean("live", false),
                running = objectValue.optBoolean("running", false),
                lastSeq = longOrNull(objectValue, "lastSeq"),
                lastActivityAt = longOrNull(objectValue, "lastActivityAt"),
                lastReplyAt = longOrNull(objectValue, "lastReplyAt"),
            )
        }

        fun parseSessions(raw: String): List<SessionSummary> {
            val array = JSONObject(raw).optJSONArray("sessions") ?: JSONArray()
            val result = ArrayList<SessionSummary>(array.length())
            for (index in 0 until array.length()) {
                val item = array.optJSONObject(index) ?: continue
                result.add(parseSession(item))
            }
            return result
        }

        fun parseWorkspaces(raw: String): WorkspaceSnapshot {
            val root = JSONObject(raw)
            val workspaces = ArrayList<WorkspaceGroup>()
            val groups = root.optJSONArray("workspaces") ?: JSONArray()
            for (index in 0 until groups.length()) {
                val group = groups.optJSONObject(index) ?: continue
                val ids = ArrayList<String>()
                val idArray = group.optJSONArray("sessionIds") ?: JSONArray()
                for (idIndex in 0 until idArray.length()) {
                    val id = idArray.optString(idIndex)
                    if (id.isNotEmpty()) ids.add(id)
                }
                workspaces.add(
                    WorkspaceGroup(
                        id = group.optString("id"),
                        title = group.optString("title"),
                        sessionIds = ids,
                    ),
                )
            }
            val archived = HashSet<String>()
            val archivedArray = root.optJSONArray("archivedSessionIds") ?: JSONArray()
            for (index in 0 until archivedArray.length()) archived.add(archivedArray.optString(index))
            val ungrouped = ArrayList<String>()
            val ungroupedArray = root.optJSONArray("ungroupedSessionIds") ?: JSONArray()
            for (index in 0 until ungroupedArray.length()) ungrouped.add(ungroupedArray.optString(index))
            return WorkspaceSnapshot(
                available = root.optBoolean("available", true),
                workspaces = workspaces,
                archived = archived,
                sessions = parseSessionArray(root.optJSONArray("sessions")),
                ungroupedSessionIds = ungrouped,
                archivedSessions = parseSessionArray(root.optJSONArray("archivedSessions")),
            )
        }

        private fun parseSessionArray(array: JSONArray?): List<SessionSummary> {
            if (array == null) return emptyList()
            val result = ArrayList<SessionSummary>(array.length())
            for (index in 0 until array.length()) {
                val item = array.optJSONObject(index) ?: continue
                result.add(parseSession(item))
            }
            return result
        }

        private fun parseToolCalls(array: JSONArray?): List<ToolCall> {
            if (array == null) return emptyList()
            val result = ArrayList<ToolCall>(array.length())
            for (index in 0 until array.length()) {
                val item = array.optJSONObject(index) ?: continue
                result.add(ToolCall(item.optString("name"), item.optInt("count", 1)))
            }
            return result
        }

        private fun parseImages(array: JSONArray?): List<MessageImage> {
            if (array == null) return emptyList()
            val result = ArrayList<MessageImage>(array.length())
            for (index in 0 until array.length()) {
                val item = array.optJSONObject(index) ?: continue
                val id = item.optString("attachmentId")
                if (id.isEmpty()) continue
                result.add(
                    MessageImage(
                        attachmentId = id,
                        mediaType = item.optString("mediaType", "image/png"),
                        width = intOrNull(item, "width"),
                        height = intOrNull(item, "height"),
                        bytes = intOrNull(item, "bytes"),
                    ),
                )
            }
            return result
        }

        private fun parseSteps(array: JSONArray?): List<ToolStep> {
            if (array == null) return emptyList()
            val result = ArrayList<ToolStep>(array.length())
            for (index in 0 until array.length()) {
                val item = array.optJSONObject(index) ?: continue
                result.add(
                    ToolStep(
                        name = item.optString("name", "工具"),
                        args = item.optString("args", ""),
                        status = item.optString("status", "done"),
                        result = stringOrNull(item, "result"),
                        ms = longOrNull(item, "ms"),
                    ),
                )
            }
            return result
        }

        private fun parseMessage(objectValue: JSONObject): ChatMessage {
            val seq = longOrNull(objectValue, "seq") ?: 0L
            return ChatMessage(
                seq = seq,
                seqTo = longOrNull(objectValue, "seqTo") ?: seq,
                time = longOrNull(objectValue, "time"),
                role = objectValue.optString("role", "assistant"),
                text = objectValue.optString("text", ""),
                toolCalls = parseToolCalls(objectValue.optJSONArray("toolCalls")),
                images = parseImages(objectValue.optJSONArray("images")),
                reasoning = stringOrNull(objectValue, "reasoning"),
                steps = parseSteps(objectValue.optJSONArray("steps")),
                truncated = objectValue.optBoolean("truncated", false),
            )
        }

        fun parseMessageArray(raw: String): List<ChatMessage> {
            val array = JSONObject(raw).optJSONArray("messages") ?: JSONArray()
            val result = ArrayList<ChatMessage>(array.length())
            for (index in 0 until array.length()) {
                val item = array.optJSONObject(index) ?: continue
                result.add(parseMessage(item))
            }
            return result
        }

        private fun parseQueued(array: JSONArray?): List<QueuedMessage> {
            if (array == null) return emptyList()
            val result = ArrayList<QueuedMessage>(array.length())
            for (index in 0 until array.length()) {
                val item = array.optJSONObject(index) ?: continue
                val id = item.optString("id")
                if (id.isEmpty()) continue
                result.add(
                    QueuedMessage(
                        id = id,
                        text = item.optString("text"),
                        mode = item.optString("mode", "queue"),
                    ),
                )
            }
            return result
        }

        fun parseQueuedJson(raw: String): List<QueuedMessage> {
            return parseQueued(JSONObject(raw).optJSONArray("queued"))
        }

        fun parseDetail(raw: String): SessionDetail {
            val root = JSONObject(raw)
            val sessionObject = root.optJSONObject("session") ?: JSONObject()
            val array = root.optJSONArray("messages") ?: JSONArray()
            val messages = ArrayList<ChatMessage>(array.length())
            for (index in 0 until array.length()) {
                val item = array.optJSONObject(index) ?: continue
                messages.add(parseMessage(item))
            }
            return SessionDetail(
                session = parseSession(sessionObject),
                messages = messages,
                lastSeq = longOrNull(root, "lastSeq"),
                running = root.optBoolean("running", false),
                queued = parseQueued(root.optJSONArray("queued")),
            )
        }

        private fun parseHealth(raw: String): HealthInfo {
            val root = JSONObject(raw)
            val capabilities = HashMap<String, Boolean>()
            val capabilityObject = root.optJSONObject("capabilities") ?: JSONObject()
            val keys = capabilityObject.keys()
            while (keys.hasNext()) {
                val key = keys.next()
                capabilities[key] = capabilityObject.optBoolean(key, false)
            }
            return HealthInfo(
                name = root.optString("name"),
                version = root.optString("version"),
                host = root.optString("host"),
                paired = root.optBoolean("paired", false),
                capabilities = capabilities,
            )
        }

        private fun parsePairResult(raw: String): PairResult {
            val root = JSONObject(raw)
            val gateway = root.optJSONObject("gateway") ?: JSONObject()
            return PairResult(
                token = root.optString("token"),
                gatewayName = gateway.optString("name"),
                gatewayVersion = gateway.optString("version"),
                gatewayHost = gateway.optString("host"),
            )
        }

        private fun parseTranscribe(raw: String): TranscribeResult {
            val root = JSONObject(raw)
            return TranscribeResult(
                text = root.optString("text"),
                audioSeconds = root.optDouble("audioSeconds", 0.0),
                inferenceSeconds = root.optDouble("inferenceSeconds", 0.0),
                provider = stringOrNull(root, "provider"),
            )
        }

        private fun parseSpeech(raw: String): SpeechInfo {
            val root = JSONObject(raw)
            val providers = root.optJSONArray("providers")
            return SpeechInfo(
                available = root.optBoolean("available", providers != null),
                providerCount = providers?.length() ?: 0,
            )
        }
    }
}
