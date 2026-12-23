package com.stepx.dshapp

import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity

class ScheduledActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_scheduled)
        bindBottomNav(this, R.id.tabScheduled)
    }
}
