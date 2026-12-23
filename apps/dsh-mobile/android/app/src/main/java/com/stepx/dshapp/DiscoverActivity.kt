package com.stepx.dshapp

import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity

class DiscoverActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_discover)
        bindBottomNav(this, R.id.tabDiscover)
    }
}
