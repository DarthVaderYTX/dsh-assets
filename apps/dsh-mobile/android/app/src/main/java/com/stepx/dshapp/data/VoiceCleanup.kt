package com.stepx.dshapp.data

import android.app.job.JobInfo
import android.app.job.JobScheduler
import android.content.ComponentName
import android.content.Context
import com.stepx.dshapp.VoiceCleanupJobService
import java.io.File

object VoiceCleanup {
    private const val MAX_AGE_MS = 7L * 24L * 60L * 60L * 1000L
    private const val JOB_ID = 4201
    private const val PREFS_NAME = "dsh_voice_cleanup"
    private const val KEY_LAST_CLEANUP = "last_cleanup"

    fun sweep(context: Context): Int {
        var deleted = 0
        val now = System.currentTimeMillis()
        for (directoryName in listOf("tts", "voice")) {
            val directory = File(context.filesDir, directoryName)
            val files = directory.listFiles() ?: continue
            for (file in files) {
                if (!file.isFile) continue
                val modified = file.lastModified()
                if (modified > 0L && now - modified > MAX_AGE_MS && file.delete()) {
                    deleted += 1
                }
            }
        }
        markCleanup(context)
        return deleted
    }

    fun scheduleDaily(context: Context) {
        val scheduler = context.getSystemService(JobScheduler::class.java) ?: return
        if (scheduler.getPendingJob(JOB_ID) != null) return
        val info = JobInfo.Builder(
            JOB_ID,
            ComponentName(context, VoiceCleanupJobService::class.java),
        )
            .setPeriodic(24L * 60L * 60L * 1000L)
            .setPersisted(true)
            .build()
        runCatching { scheduler.schedule(info) }
    }

    fun markCleanup(context: Context) {
        context.applicationContext
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putLong(KEY_LAST_CLEANUP, System.currentTimeMillis())
            .apply()
    }

    fun lastCleanup(context: Context): Long {
        return context.applicationContext
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getLong(KEY_LAST_CLEANUP, 0L)
    }
}
