package com.stepx.dshapp

import android.content.Intent
import android.view.View
import android.widget.ImageView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat

private data class TabSpec(
    val containerId: Int,
    val iconId: Int,
    val labelId: Int,
    val target: Class<*>,
)

fun bindBottomNav(activity: AppCompatActivity, currentTabId: Int) {
    val tabs = listOf(
        TabSpec(R.id.tabTasks, R.id.tabTasksIcon, R.id.tabTasksLabel, SessionsActivity::class.java),
        TabSpec(R.id.tabScheduled, R.id.tabScheduledIcon, R.id.tabScheduledLabel, ScheduledActivity::class.java),
        TabSpec(R.id.tabDiscover, R.id.tabDiscoverIcon, R.id.tabDiscoverLabel, DiscoverActivity::class.java),
        TabSpec(R.id.tabMine, R.id.tabMineIcon, R.id.tabMineLabel, ProfileActivity::class.java),
    )
    for (tab in tabs) {
        val container = activity.findViewById<View>(tab.containerId) ?: continue
        val icon = activity.findViewById<ImageView>(tab.iconId)
        val label = activity.findViewById<TextView>(tab.labelId)
        val selected = tab.containerId == currentTabId
        val color = ContextCompat.getColor(
            activity,
            if (selected) R.color.primary else R.color.text_muted,
        )
        icon?.setColorFilter(color)
        label?.setTextColor(color)
        container.isSelected = selected
        container.isClickable = !selected
        if (!selected) {
            container.setOnClickListener {
                val intent = Intent(activity, tab.target).addFlags(
                    Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP,
                )
                activity.startActivity(intent)
                activity.overridePendingTransition(0, 0)
                activity.finish()
            }
        }
    }
}
