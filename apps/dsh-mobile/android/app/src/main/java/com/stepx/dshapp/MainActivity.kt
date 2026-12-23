package com.stepx.dshapp

import android.content.Intent
import android.content.pm.ApplicationInfo
import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity

class MainActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        val app = application as App
        val debuggable = (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
        val debugTarget = if (debuggable) intent.getStringExtra(EXTRA_DEBUG_TARGET) else null
        val openChat = debuggable &&
            intent.getStringExtra(EXTRA_OPEN_CHAT) == "1" &&
            !intent.getStringExtra(EXTRA_SESSION_ID).isNullOrBlank()
        val target = when (debugTarget) {
            "sessions" -> SessionsActivity::class.java
            "chat" -> ChatActivity::class.java
            "settings" -> SettingsActivity::class.java
            "profile" -> ProfileActivity::class.java
            "scheduled" -> ScheduledActivity::class.java
            "discover" -> DiscoverActivity::class.java
            "pairing" -> PairingActivity::class.java
            else -> when {
                app.store.paired && openChat -> ChatActivity::class.java
                app.store.paired -> SessionsActivity::class.java
                else -> PairingActivity::class.java
            }
        }
        val source = intent
        val next = Intent(this, target).addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK,
        )
        for (key in listOf(
            EXTRA_SESSION_ID,
            EXTRA_SESSION_TITLE,
            EXTRA_VOICE_PREVIEW,
            EXTRA_OPEN_CHAT,
            EXTRA_DEBUG_HOST,
            EXTRA_DEBUG_CODE,
            EXTRA_OPEN_DRAWER,
        )) {
            source.getStringExtra(key)?.let { next.putExtra(key, it) }
        }
        startActivity(next)
        overridePendingTransition(0, 0)
        finish()
    }

    companion object {
        const val EXTRA_SESSION_ID = "dsh_session_id"
        const val EXTRA_SESSION_TITLE = "dsh_session_title"
        const val EXTRA_VOICE_PREVIEW = "dsh_voice_preview"
        const val EXTRA_OPEN_CHAT = "dsh_open_chat"
        const val EXTRA_DEBUG_HOST = "dsh_debug_host"
        const val EXTRA_DEBUG_CODE = "dsh_debug_code"
        const val EXTRA_DEBUG_TARGET = "dsh_debug_target"
        const val EXTRA_OPEN_DRAWER = "dsh_open_drawer"
    }
}
