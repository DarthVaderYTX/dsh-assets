package com.stepx.dshapp.ui

import android.content.Context
import android.widget.Toast
import com.stepx.dshapp.data.Gateway
import com.stepx.dshapp.data.GatewayException
import java.net.ConnectException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

object Ui {
    fun formatSessionTime(time: Long?, now: Long = System.currentTimeMillis()): String {
        if (time == null || time <= 0L) return ""
        val calendar = Calendar.getInstance().apply { timeInMillis = time }
        val today = Calendar.getInstance().apply { timeInMillis = now }
        val startOfToday = startOfDay(today)
        val startOfTarget = startOfDay(calendar)
        val days = ((startOfToday - startOfTarget) / DAY_MS).toInt()
        val clock = SimpleDateFormat("HH:mm", Locale.getDefault()).format(Date(time))
        if (days == 0) return "今天 $clock"
        if (days == 1) return "昨天 $clock"
        if (days == 2) return "前天 $clock"
        return if (calendar.get(Calendar.YEAR) == today.get(Calendar.YEAR)) {
            SimpleDateFormat("MM-dd HH:mm", Locale.getDefault()).format(Date(time))
        } else {
            SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.getDefault()).format(Date(time))
        }
    }

    fun formatClock(time: Long?): String {
        if (time == null || time <= 0L) return ""
        return SimpleDateFormat("HH:mm", Locale.getDefault()).format(Date(time))
    }

    fun relativeAge(time: Long?, now: Long = System.currentTimeMillis()): String {
        if (time == null || time <= 0L) return ""
        val diff = (now - time).coerceAtLeast(0L)
        return when {
            diff < 60_000L -> "刚刚"
            diff < 3_600_000L -> "${diff / 60_000L} 分钟前"
            diff < 86_400_000L -> "${diff / 3_600_000L} 小时前"
            else -> "${diff / 86_400_000L} 天前"
        }
    }

    fun connectionOf(base: String): String {
        val normalized = Gateway.normalize(base)
        if (normalized.isEmpty()) return "未连接"
        val authority = normalized.substringAfter("://").substringBefore("/")
        val host = if (authority.startsWith("[")) {
            authority.substringBefore("]") + "]"
        } else {
            authority.substringBefore(":")
        }.lowercase()
        val local = host == "localhost" ||
            host == "[::1]" ||
            host.endsWith(".local") ||
            host.startsWith("127.") ||
            host.startsWith("10.") ||
            host.startsWith("192.168.") ||
            host.startsWith("169.254.") ||
            local172(host)
        return if (local) "局域网" else "远程"
    }

    private fun local172(host: String): Boolean {
        if (!host.startsWith("172.")) return false
        val second = host.split('.').getOrNull(1)?.toIntOrNull() ?: return false
        return second in 16..31
    }

    fun humanMessage(error: Throwable): String {
        if (error is GatewayException) {
            val mapped = when (error.code) {
                "unauthorized" -> "配对已失效，请重新配对。"
                "pairing-code-invalid" -> "配对码不正确。"
                "pairing-code-expired" -> "配对码已过期，请刷新电脑上的配对码。"
                "pair-rate-limited" -> "尝试过于频繁，请稍后再试。"
                "session-running" -> "会话正在运行，请先停止再归档。"
                "agent-busy", "session/agent-busy", "model-unavailable", "session/model-unavailable" ->
                    "桌面端正忙，请稍后再试。"
                "not-found", "session/not-found", "image-not-found" -> "会话或资源不存在。"
                "invalid-audio", "audio-too-long" -> "录音无法识别，请重试。"
                "transcribe-disabled", "speech-unavailable" -> "桌面端未开启语音转写。"
                "send-disabled", "rename-disabled" -> "桌面端已关闭该操作。"
                "payload-too-large", "audio-too-large" -> "内容太大。"
                "send-timeout", "transcribe-timeout" -> "操作超时，请稍后重试。"
                else -> null
            }
            if (mapped != null) return mapped
            if (error.status == 401) return "配对已失效，请重新配对。"
            return error.message.ifBlank { "请求失败。" }
        }
        return when (error) {
            is SocketTimeoutException -> "请求超时，请检查网络。"
            is UnknownHostException -> "找不到电脑地址，请检查网络。"
            is ConnectException -> "连接不上电脑，请检查地址和网络。"
            is java.io.IOException -> "连接不上电脑，请检查地址和网络。"
            else -> error.message?.takeIf { it.isNotBlank() } ?: "操作失败。"
        }
    }

    fun toast(context: Context, message: String) {
        Toast.makeText(context.applicationContext, message, Toast.LENGTH_SHORT).show()
    }

    fun dp(context: Context, value: Int): Int {
        return (value * context.resources.displayMetrics.density + 0.5f).toInt()
    }

    private fun startOfDay(calendar: Calendar): Long {
        return Calendar.getInstance().apply {
            timeInMillis = calendar.timeInMillis
            set(Calendar.HOUR_OF_DAY, 0)
            set(Calendar.MINUTE, 0)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
        }.timeInMillis
    }

    private const val DAY_MS = 86_400_000L
}
