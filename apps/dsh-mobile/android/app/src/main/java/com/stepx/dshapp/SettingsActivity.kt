package com.stepx.dshapp

import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.widget.EditText
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import com.google.android.material.appbar.MaterialToolbar
import com.google.android.material.button.MaterialButton
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.switchmaterial.SwitchMaterial
import com.stepx.dshapp.data.Gateway
import com.stepx.dshapp.data.SpeechCache
import com.stepx.dshapp.ui.Ui

class SettingsActivity : AppCompatActivity() {
    private lateinit var app: App
    private lateinit var deviceNameInput: EditText
    private lateinit var gatewayHostText: TextView
    private lateinit var gatewayVersionText: TextView
    private lateinit var gatewayPairedText: TextView
    private lateinit var autoSpeakSwitch: SwitchMaterial
    private lateinit var speechCacheText: TextView
    private val mainHandler = Handler(Looper.getMainLooper())

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_settings)
        app = application as App
        findViewById<MaterialToolbar>(R.id.settingsToolbar).setNavigationOnClickListener { finish() }
        deviceNameInput = findViewById(R.id.deviceNameInput)
        gatewayHostText = findViewById(R.id.gatewayHostText)
        gatewayVersionText = findViewById(R.id.gatewayVersionText)
        gatewayPairedText = findViewById(R.id.gatewayPairedText)
        autoSpeakSwitch = findViewById(R.id.autoSpeakSwitch)
        speechCacheText = findViewById(R.id.speechCacheText)

        deviceNameInput.setText(app.store.deviceLabel)
        findViewById<MaterialButton>(R.id.saveNameButton).setOnClickListener {
            val name = deviceNameInput.text?.toString()?.trim().orEmpty()
            if (name.isEmpty()) {
                Ui.toast(this, "设备名称不能为空。")
            } else {
                app.store.deviceLabel = name
                Ui.toast(this, "设备名称已保存。")
            }
        }

        autoSpeakSwitch.isChecked = app.store.autoSpeak
        autoSpeakSwitch.setOnCheckedChangeListener { _, checked ->
            app.store.autoSpeak = checked
        }

        gatewayHostText.text = app.store.host.ifBlank { "未连接" }
        gatewayPairedText.text = if (app.store.paired) {
            "已配对 · 令牌已加密保存在本机"
        } else {
            "未配对"
        }
        gatewayVersionText.text = "网关版本：正在读取…"
        loadGatewayInfo()
        loadSpeechCache()

        findViewById<MaterialButton>(R.id.clearCacheButton).setOnClickListener {
            app.io.execute {
                val cache = SpeechCache(this)
                cache.clear()
                mainHandler.post {
                    if (isFinishing || isDestroyed) return@post
                    updateSpeechCache(0L)
                    Ui.toast(this, "语音缓存已清理。")
                }
            }
        }
        findViewById<MaterialButton>(R.id.rePairButton).setOnClickListener {
            MaterialAlertDialogBuilder(this)
                .setTitle("重新配对")
                .setMessage("将清除当前配对令牌，保留电脑地址和设备名称。")
                .setPositiveButton("重新配对") { _, _ ->
                    app.store.clearPairing()
                    openPairing()
                }
                .setNegativeButton("取消", null)
                .show()
        }
        findViewById<MaterialButton>(R.id.resetButton).setOnClickListener {
            MaterialAlertDialogBuilder(this)
                .setTitle("清除全部数据")
                .setMessage("会删除配对令牌、本地偏好与离线缓存，无法恢复。")
                .setPositiveButton("清除") { _, _ ->
                    app.store.clearAll()
                    app.cache.clear()
                    SpeechCache(this).clear()
                    openPairing()
                }
                .setNegativeButton("取消", null)
                .show()
        }
    }

    private fun loadGatewayInfo() {
        val host = app.store.host
        if (host.isBlank()) {
            gatewayVersionText.text = "网关版本：未连接"
            return
        }
        app.io.execute {
            val result = runCatching { Gateway(host, null).health() }
            mainHandler.post {
                if (isFinishing || isDestroyed) return@post
                result.onSuccess { health ->
                    gatewayVersionText.text = "网关版本：${health.version} · ${health.name}"
                    gatewayPairedText.text = if (health.paired) {
                        "已配对 · 令牌已加密保存在本机"
                    } else {
                        "网关没有有效配对设备"
                    }
                }.onFailure { error ->
                    gatewayVersionText.text = "网关版本：无法读取（${Ui.humanMessage(error)}）"
                }
            }
        }
    }

    private fun loadSpeechCache() {
        app.io.execute {
            val bytes = SpeechCache(this).totalBytes()
            mainHandler.post {
                if (isFinishing || isDestroyed) return@post
                updateSpeechCache(bytes)
            }
        }
    }

    private fun updateSpeechCache(bytes: Long) {
        speechCacheText.text = "语音缓存：${formatBytes(bytes)}（超过 7 天的文件会被自动清理）"
    }

    private fun formatBytes(bytes: Long): String {
        if (bytes < 1024L) return "$bytes B"
        val kb = bytes / 1024.0
        if (kb < 1024.0) return String.format("%.1f KB", kb)
        return String.format("%.1f MB", kb / 1024.0)
    }

    private fun openPairing() {
        val next = Intent(this, PairingActivity::class.java).addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK,
        )
        startActivity(next)
        overridePendingTransition(0, 0)
        finish()
    }
}
