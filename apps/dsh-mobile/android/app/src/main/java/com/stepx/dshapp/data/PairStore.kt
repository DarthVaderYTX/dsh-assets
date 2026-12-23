package com.stepx.dshapp.data

import android.content.Context
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class PairStore(context: Context) {
    private val preferences = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private var cachedToken: String? = null
    private var tokenLoaded = false

    val host: String
        get() = preferences.getString(KEY_HOST, "").orEmpty()

    var deviceLabel: String
        get() = preferences.getString(KEY_DEVICE_LABEL, null)
            ?: Build.MODEL.takeIf { it.isNotBlank() }?.let { "手机-$it" }
            ?: "Android 设备"
        set(value) {
            preferences.edit().putString(KEY_DEVICE_LABEL, value.trim()).apply()
        }

    val token: String?
        get() {
            if (!tokenLoaded) {
                cachedToken = decrypt(preferences.getString(KEY_TOKEN, null))
                tokenLoaded = true
            }
            return cachedToken
        }

    val paired: Boolean
        get() = host.isNotBlank() && !token.isNullOrBlank()

    fun savePairing(host: String, token: String, label: String? = null) {
        val encrypted = encrypt(token)
        val editor = preferences.edit()
            .putString(KEY_HOST, host)
            .putString(KEY_TOKEN, encrypted)
        if (!label.isNullOrBlank()) editor.putString(KEY_DEVICE_LABEL, label.trim())
        editor.apply()
        cachedToken = token
        tokenLoaded = true
    }

    fun clearPairing() {
        preferences.edit().remove(KEY_TOKEN).apply()
        cachedToken = null
        tokenLoaded = true
    }

    fun clearAll() {
        preferences.edit().clear().apply()
        cachedToken = null
        tokenLoaded = true
        runCatching {
            val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
            if (keyStore.containsAlias(KEY_ALIAS)) keyStore.deleteEntry(KEY_ALIAS)
        }
    }

    fun seenAt(sessionId: String): Long = preferences.getLong(seenKey(sessionId), 0L)

    fun markSeen(sessionId: String, time: Long): Boolean {
        if (time <= 0L) return false
        val current = seenAt(sessionId)
        if (time <= current) return false
        preferences.edit().putLong(seenKey(sessionId), time).apply()
        return true
    }

    fun pinnedIds(): Set<String> {
        return preferences.getStringSet(KEY_PINNED, emptySet())?.toSet() ?: emptySet()
    }

    fun isPinned(sessionId: String): Boolean = pinnedIds().contains(sessionId)

    fun setPinned(sessionId: String, pinned: Boolean) {
        val next = pinnedIds().toMutableSet()
        if (pinned) next.add(sessionId) else next.remove(sessionId)
        preferences.edit().putStringSet(KEY_PINNED, next).apply()
    }

    fun isCollapsed(groupKey: String): Boolean {
        return preferences.getBoolean("collapsed_$groupKey", false)
    }

    fun setCollapsed(groupKey: String, collapsed: Boolean) {
        preferences.edit().putBoolean("collapsed_$groupKey", collapsed).apply()
    }

    fun lastSessionId(): String? = preferences.getString(KEY_LAST_SESSION_ID, null)

    fun lastSessionTitle(): String? = preferences.getString(KEY_LAST_SESSION_TITLE, null)

    fun saveLastSession(sessionId: String, title: String?) {
        val editor = preferences.edit().putString(KEY_LAST_SESSION_ID, sessionId)
        if (title.isNullOrBlank()) editor.remove(KEY_LAST_SESSION_TITLE)
        else editor.putString(KEY_LAST_SESSION_TITLE, title)
        editor.apply()
    }

    var autoSpeak: Boolean
        get() = preferences.getBoolean(KEY_AUTO_SPEAK, false)
        set(value) {
            preferences.edit().putBoolean(KEY_AUTO_SPEAK, value).apply()
        }

    private fun seenKey(sessionId: String): String = "seen_$sessionId"

    private fun encrypt(plain: String): String {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
        val iv = cipher.iv
        val encrypted = cipher.doFinal(plain.toByteArray(Charsets.UTF_8))
        val ivText = Base64.encodeToString(iv, Base64.NO_WRAP)
        val bodyText = Base64.encodeToString(encrypted, Base64.NO_WRAP)
        return "$ivText:$bodyText"
    }

    private fun decrypt(stored: String?): String? {
        if (stored.isNullOrBlank()) return null
        return runCatching {
            val parts = stored.split(':')
            if (parts.size != 2) return@runCatching null
            val iv = Base64.decode(parts[0], Base64.NO_WRAP)
            val body = Base64.decode(parts[1], Base64.NO_WRAP)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(128, iv))
            String(cipher.doFinal(body), Charsets.UTF_8)
        }.getOrNull()
    }

    private fun getOrCreateKey(): SecretKey {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        if (!keyStore.containsAlias(KEY_ALIAS)) {
            val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
            val spec = KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
            generator.init(spec)
            generator.generateKey()
        }
        val entry = keyStore.getEntry(KEY_ALIAS, null) as KeyStore.SecretKeyEntry
        return entry.secretKey
    }

    companion object {
        private const val PREFS_NAME = "dsh_companion"
        private const val KEY_HOST = "host"
        private const val KEY_DEVICE_LABEL = "device_label"
        private const val KEY_TOKEN = "token"
        private const val KEY_PINNED = "pinned_sessions"
        private const val KEY_LAST_SESSION_ID = "last_session_id"
        private const val KEY_LAST_SESSION_TITLE = "last_session_title"
        private const val KEY_AUTO_SPEAK = "auto_speak"
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val KEY_ALIAS = "dsh_token_key"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
    }
}
