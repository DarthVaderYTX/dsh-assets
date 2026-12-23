package com.stepx.dshapp.ui

import android.content.Context
import android.graphics.Typeface
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.core.content.ContextCompat
import androidx.recyclerview.widget.RecyclerView
import com.stepx.dshapp.R
import com.stepx.dshapp.data.SessionSummary

sealed class SessionRow {
    data class Group(
        val key: String,
        val title: String,
        val sessions: List<SessionSummary>,
        val collapsed: Boolean,
        val pinned: Boolean = false,
        val archived: Boolean = false,
    ) : SessionRow()

    data class Flat(val session: SessionSummary) : SessionRow()
}

class SessionAdapter(
    private val context: Context,
    private val onSessionClick: (SessionSummary) -> Unit,
    private val onSessionLongClick: (SessionSummary) -> Unit,
    private val onToggleGroup: (String) -> Unit,
    private val isPinned: (String) -> Boolean,
    private val isSelected: (String) -> Boolean,
    private val seenAt: (String) -> Long,
) : RecyclerView.Adapter<RecyclerView.ViewHolder>() {

    private var rows: List<SessionRow> = emptyList()

    fun submit(next: List<SessionRow>) {
        rows = next
        notifyDataSetChanged()
    }

    override fun getItemCount(): Int = rows.size

    override fun getItemViewType(position: Int): Int {
        return if (rows[position] is SessionRow.Group) VIEW_GROUP else VIEW_ROW
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): RecyclerView.ViewHolder {
        val inflater = LayoutInflater.from(parent.context)
        return if (viewType == VIEW_GROUP) {
            GroupHolder(inflater.inflate(R.layout.item_session_group_card, parent, false))
        } else {
            RowHolder(inflater.inflate(R.layout.item_session_row, parent, false))
        }
    }

    override fun onBindViewHolder(holder: RecyclerView.ViewHolder, position: Int) {
        when (val row = rows[position]) {
            is SessionRow.Group -> bindGroup(holder as GroupHolder, row)
            is SessionRow.Flat -> bindRow(holder.itemView, row.session, child = false)
        }
    }

    private fun bindGroup(holder: GroupHolder, row: SessionRow.Group) {
        holder.triangle.text = if (row.collapsed) "▸" else "▾"
        holder.title.text = row.title
        holder.count.text = row.sessions.size.toString()
        val latest = row.sessions.mapNotNull { it.lastReplyAt }.maxOrNull()
        holder.time.text = Ui.formatSessionTime(latest ?: row.sessions.mapNotNull { it.lastActivityAt }.maxOrNull())
        holder.header.setOnClickListener { onToggleGroup(row.key) }
        holder.rows.removeAllViews()
        holder.rows.visibility = if (row.collapsed) View.GONE else View.VISIBLE
        if (row.collapsed) return
        val inflater = LayoutInflater.from(context)
        for (session in row.sessions) {
            val child = inflater.inflate(R.layout.item_session_row, holder.rows, false)
            bindRow(child, session, child = true)
            holder.rows.addView(child)
        }
    }

    private fun bindRow(view: View, session: SessionSummary, child: Boolean) {
        val title = view.findViewById<TextView>(R.id.sessionTitle)
        val time = view.findViewById<TextView>(R.id.sessionTime)
        val pin = view.findViewById<ImageView>(R.id.sessionPin)
        val unread = view.findViewById<View>(R.id.sessionUnread)
        val running = view.findViewById<ProgressBar>(R.id.sessionRunning)

        title.text = session.title?.takeIf { it.isNotBlank() } ?: "未命名会话"
        time.text = Ui.formatSessionTime(session.lastReplyAt ?: session.lastActivityAt)
        running.visibility = if (session.running) View.VISIBLE else View.GONE
        pin.visibility = if (isPinned(session.id)) View.VISIBLE else View.GONE
        val lastActivity = session.lastActivityAt ?: 0L
        unread.visibility = if (lastActivity > seenAt(session.id)) View.VISIBLE else View.GONE

        val selected = isSelected(session.id)
        title.setTextColor(
            ContextCompat.getColor(context, if (selected) R.color.primary else R.color.text),
        )
        title.setTypeface(null, if (selected) Typeface.BOLD else Typeface.NORMAL)

        if (child) {
            view.setPadding(
                Ui.dp(context, 30),
                view.paddingTop,
                view.paddingRight,
                view.paddingBottom,
            )
        }
        view.setOnClickListener { onSessionClick(session) }
        view.setOnLongClickListener {
            onSessionLongClick(session)
            true
        }
    }

    private class GroupHolder(view: View) : RecyclerView.ViewHolder(view) {
        val header: View = view.findViewById(R.id.groupHeader)
        val triangle: TextView = view.findViewById(R.id.groupTriangle)
        val title: TextView = view.findViewById(R.id.groupTitle)
        val count: TextView = view.findViewById(R.id.groupCount)
        val time: TextView = view.findViewById(R.id.groupTime)
        val rows: LinearLayout = view.findViewById(R.id.groupRows)
    }

    private class RowHolder(view: View) : RecyclerView.ViewHolder(view)

    companion object {
        private const val VIEW_GROUP = 0
        private const val VIEW_ROW = 1
    }
}
