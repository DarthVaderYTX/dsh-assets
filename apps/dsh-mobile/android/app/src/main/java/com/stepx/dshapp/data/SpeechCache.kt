package com.stepx.dshapp.data

import android.content.Context
import java.io.File
import java.security.MessageDigest

class SpeechCache(context: Context) {
    private val directory = File(context.filesDir, "tts").apply { mkdirs() }

    fun find(text: String): File? {
        val file = fileFor(text)
        if (!file.isFile || file.length() <= 0L) return null
        file.setLastModified(System.currentTimeMillis())
        return file
    }

    fun prepare(text: String): File {
        val file = fileFor(text)
        if (file.exists()) file.delete()
        return file
    }

    fun fileFor(text: String): File {
        return File(directory, "${hash(text.trim())}.wav")
    }

    fun trim(maxBytes: Long = MAX_BYTES) {
        val files = directory.listFiles()?.filter { it.isFile } ?: return
        var total = files.sumOf { it.length() }
        if (total <= maxBytes) return
        for (file in files.sortedBy { it.lastModified() }) {
            if (total <= maxBytes) break
            val length = file.length()
            if (file.delete()) total -= length
        }
    }

    fun totalBytes(): Long {
        return directory.listFiles()?.filter { it.isFile }?.sumOf { it.length() } ?: 0L
    }

    fun clear(): Int {
        var count = 0
        directory.listFiles()?.forEach { file ->
            if (file.isFile && file.delete()) count += 1
        }
        return count
    }

    private fun hash(text: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(text.toByteArray(Charsets.UTF_8))
        return digest.joinToString("") { "%02x".format(it) }
    }

    companion object {
        private const val MAX_BYTES = 50L * 1024L * 1024L
    }
}
