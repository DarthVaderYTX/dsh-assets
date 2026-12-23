package com.stepx.dshapp

import android.app.job.JobParameters
import android.app.job.JobService
import com.stepx.dshapp.data.VoiceCleanup

class VoiceCleanupJobService : JobService() {
    override fun onStartJob(params: JobParameters?): Boolean {
        Thread({
            try {
                VoiceCleanup.sweep(applicationContext)
            } finally {
                jobFinished(params, false)
            }
        }, "dsh-voice-cleanup").start()
        return true
    }

    override fun onStopJob(params: JobParameters?): Boolean = true
}
