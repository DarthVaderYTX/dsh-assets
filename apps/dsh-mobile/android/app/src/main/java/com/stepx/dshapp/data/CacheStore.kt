package com.stepx.dshapp.data

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

class CacheStore(context: Context) {
    private val directory = File(context.filesDir, "cache").apply { mkdirs() }

    fun write(key: String, text: String) {
        if (!directory.exists()) directory.mkdirs()
        File(directory, key).writeText(text, Charsets.UTF_8)
    }

    fun read(key: String): String? {
        val file = File(directory, key)
        if (!file.isFile) return null
        return runCatching { file.readText(Charsets.UTF_8) }.getOrNull()
    }

    fun savedAt(key: String): Long? {
        val file = File(directory, key)
        if (!file.isFile) return null
        val value = file.lastModified()
        return if (value > 0) value else null
    }

    fun clear() {
        directory.listFiles()?.forEach { it.delete() }
    }

    fun detailKey(sessionId: String): String {
        val safe = sessionId.replace(Regex("[^A-Za-z0-9._-]"), "_")
        return "detail_$safe.json"
    }

    fun writeDetail(sessionId: String, raw: String) {
        write(detailKey(sessionId), trimDetail(raw))
    }

    fun readDetail(sessionId: String): String? = read(detailKey(sessionId))

    fun detailSavedAt(sessionId: String): Long? = savedAt(detailKey(sessionId))

    private fun trimDetail(raw: String): String {
        return runCatching {
            val root = JSONObject(raw)
            val messages = root.optJSONArray("messages")
            if (messages != null && messages.length() > MAX_CACHED_MESSAGES) {
                val kept = JSONArray()
                for (index in messages.length() - MAX_CACHED_MESSAGES until messages.length()) {
                    kept.put(messages.get(index))
                }
                root.put("messages", kept)
            }
            root.toString()
        }.getOrDefault(raw)
    }

    companion object {
        const val SESSIONS_KEY = "sessions.json"
        const val WORKSPACES_KEY = "workspaces.json"
        private const val MAX_CACHED_MESSAGES = 120
    }
}
