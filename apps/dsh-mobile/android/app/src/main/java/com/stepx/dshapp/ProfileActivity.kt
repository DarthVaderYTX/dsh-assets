package com.stepx.dshapp

import android.content.Intent
import android.os.Bundle
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import com.google.android.material.dialog.MaterialAlertDialogBuilder

class ProfileActivity : AppCompatActivity() {
    private lateinit var app: App

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_profile)
        app = application as App
        bindBottomNav(this, R.id.tabMine)
        findViewById<TextView>(R.id.profileVersion).text = appVersion()
        findViewById<android.view.View>(R.id.rowSettings).setOnClickListener {
            startActivity(Intent(this, SettingsActivity::class.java))
        }
        findViewById<android.view.View>(R.id.rowPairInfo).setOnClickListener { showPairInfo() }
    }

    private fun appVersion(): String {
        return runCatching {
            packageManager.getPackageInfo(packageName, 0).versionName
        }.getOrNull()?.let { "版本 $it" } ?: "版本 0.3.54"
    }

    private fun showPairInfo() {
        val host = app.store.host.ifBlank { "未连接" }
        val label = app.store.deviceLabel
        val paired = if (app.store.paired) "已配对" else "未配对"
        val message = buildString {
            append("电脑地址：").append(host).append('\n')
            append("设备名称：").append(label).append('\n')
            append("状态：").append(paired).append('\n')
            append("令牌保存在本机 Android Keystore 中，不会明文写入偏好。")
        }
        MaterialAlertDialogBuilder(this)
            .setTitle("配对信息")
            .setMessage(message)
            .setPositiveButton("知道了", null)
            .show()
    }
}
