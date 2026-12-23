package com.stepx.dshapp.ui

import android.content.Context
import android.widget.TextView
import io.noties.markwon.Markwon

object MarkdownRenderer {
    private var markwon: Markwon? = null

    fun init(context: Context) {
        if (markwon == null) {
            markwon = Markwon.builder(context.applicationContext).build()
        }
    }

    fun bind(context: Context, view: TextView, markdown: String) {
        if (markdown.isBlank()) {
            view.text = ""
            return
        }
        init(context)
        val renderer = markwon
        if (renderer == null) {
            view.text = markdown
            return
        }
        runCatching {
            renderer.setMarkdown(view, markdown)
        }.onFailure {
            view.text = markdown
        }
    }
}
