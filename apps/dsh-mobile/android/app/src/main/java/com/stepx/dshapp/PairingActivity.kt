package com.stepx.dshapp

import android.content.Intent
import android.content.pm.ApplicationInfo
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.View
import android.widget.EditText
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.widget.doAfterTextChanged
import com.google.android.material.button.MaterialButton
import com.stepx.dshapp.data.Gateway
import com.stepx.dshapp.data.GatewayException
import com.stepx.dshapp.ui.Ui

class PairingActivity : AppCompatActivity() {
    private lateinit var app: App
    private lateinit var hostInput: EditText
    private lateinit var codeInput: EditText
    private lateinit var previewText: TextView
    private lateinit var statusText: TextView
    private lateinit var findButton: MaterialButton
    private lateinit var pairButton: MaterialButton
    private val mainHandler = Handler(Looper.getMainLooper())
    private var working = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_pairing)
        app = application as App
        hostInput = findViewById(R.id.hostInput)
        codeInput = findViewById(R.id.codeInput)
        previewText = findViewById(R.id.previewText)
        statusText = findViewById(R.id.pairingStatus)
        findButton = findViewById(R.id.findButton)
        pairButton = findViewById(R.id.pairButton)

        app.store.host.takeIf { it.isNotBlank() }?.let { hostInput.setText(it) }
        hostInput.doAfterTextChanged { updatePreview() }
        findButton.setOnClickListener { probe() }
        pairButton.setOnClickListener { pair() }
        updatePreview()
        if (isDebuggable()) {
            val debugHost = intent.getStringExtra(MainActivity.EXTRA_DEBUG_HOST)
            val debugCode = intent.getStringExtra(MainActivity.EXTRA_DEBUG_CODE)
            if (!debugHost.isNullOrBlank() && !debugCode.isNullOrBlank()) {
                hostInput.setText(debugHost)
                codeInput.setText(debugCode)
                updatePreview()
                mainHandler.postDelayed({ if (!working) pair() }, 200)
            }
        }
    }

    private fun isDebuggable(): Boolean {
        return (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
    }

    private fun updatePreview() {
        val normalized = Gateway.normalize(hostInput.text?.toString())
        if (normalized.isEmpty()) {
            previewText.text = "输入地址后显示连接方式"
            previewText.setTextColor(ContextCompat.getColor(this, R.color.text_muted))
            return
        }
        previewText.text = "将使用：$normalized · ${Ui.connectionOf(normalized)}"
        previewText.setTextColor(ContextCompat.getColor(this, R.color.primary))
    }

    private fun setStatus(message: String, error: Boolean) {
        if (message.isBlank()) {
            statusText.visibility = View.GONE
            return
        }
        statusText.visibility = View.VISIBLE
        statusText.text = message
        statusText.setTextColor(
            ContextCompat.getColor(this, if (error) R.color.red else R.color.text_muted),
        )
    }

    private fun setWorking(next: Boolean) {
        working = next
        findButton.isEnabled = !next
        pairButton.isEnabled = !next
    }

    private fun probe() {
        if (working) return
        val normalized = Gateway.normalize(hostInput.text?.toString())
        if (normalized.isEmpty()) {
            setStatus("请先输入电脑地址。", true)
            return
        }
        setWorking(true)
        setStatus("正在查找电脑…", false)
        app.io.execute {
            val result = runCatching { Gateway(normalized, null).health() }
            mainHandler.post {
                if (isFinishing || isDestroyed) return@post
                setWorking(false)
                result.onSuccess { health ->
                    val pairedText = if (health.paired) "已配对过设备" else "尚未配对设备"
                    setStatus("已找到 ${health.name} ${health.version}，$pairedText。", false)
                }.onFailure { error ->
                    setStatus("没找到网关：${Ui.humanMessage(error)}", true)
                }
            }
        }
    }

    private fun pair() {
        if (working) return
        val normalized = Gateway.normalize(hostInput.text?.toString())
        val code = codeInput.text?.toString()?.trim().orEmpty()
        if (normalized.isEmpty()) {
            setStatus("请先输入电脑地址。", true)
            return
        }
        if (!code.matches(Regex("^\\d{6}$"))) {
            setStatus("请输入 6 位配对码。", true)
            return
        }
        setWorking(true)
        setStatus("正在配对…", false)
        app.io.execute {
            val result = runCatching {
                val pair = Gateway(normalized, null).pair(code, app.store.deviceLabel)
                app.store.savePairing(normalized, pair.token, app.store.deviceLabel)
                app.cache.clear()
                pair
            }
            mainHandler.post {
                if (isFinishing || isDestroyed) return@post
                result.onSuccess {
                    setStatus("配对成功，正在打开会话…", false)
                    val openChat = isDebuggable() &&
                        intent.getStringExtra(MainActivity.EXTRA_OPEN_CHAT) == "1" &&
                        !intent.getStringExtra(MainActivity.EXTRA_SESSION_ID).isNullOrBlank()
                    val target = if (openChat) ChatActivity::class.java else SessionsActivity::class.java
                    val next = Intent(this, target).addFlags(
                        Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK,
                    )
                    for (key in listOf(
                        MainActivity.EXTRA_SESSION_ID,
                        MainActivity.EXTRA_SESSION_TITLE,
                        MainActivity.EXTRA_VOICE_PREVIEW,
                        MainActivity.EXTRA_OPEN_DRAWER,
                    )) {
                        intent?.getStringExtra(key)?.let { next.putExtra(key, it) }
                    }
                    startActivity(next)
                    overridePendingTransition(0, 0)
                    finish()
                }.onFailure { error ->
                    setWorking(false)
                    val message = when {
                        error is GatewayException && error.status == 410 ->
                            "配对码已过期，电脑上已生成新码，请重新查看配对信息。"
                        error is GatewayException && error.status == 401 -> "配对码不正确。"
                        error is GatewayException && error.status == 429 -> "尝试过于频繁，请稍后再试。"
                        else -> Ui.humanMessage(error)
                    }
                    setStatus(message, true)
                }
            }
        }
    }
}
