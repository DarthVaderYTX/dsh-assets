package com.stepx.dshapp

import android.app.Application
import com.stepx.dshapp.data.CacheStore
import com.stepx.dshapp.data.PairStore
import com.stepx.dshapp.data.VoiceCleanup
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

class App : Application() {
    lateinit var store: PairStore
        private set
    lateinit var cache: CacheStore
        private set
    val io: ExecutorService = Executors.newCachedThreadPool { runnable ->
        Thread(runnable, "dsh-io").apply { isDaemon = true }
    }

    override fun onCreate() {
        super.onCreate()
        store = PairStore(this)
        cache = CacheStore(this)
        io.execute { VoiceCleanup.sweep(this) }
        VoiceCleanup.scheduleDaily(this)
    }
}
