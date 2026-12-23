package com.stepx.dshapp.ui

import android.content.Context
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.content.ContextCompat
import androidx.recyclerview.widget.RecyclerView
import com.google.android.material.imageview.ShapeableImageView
import com.google.android.material.shape.ShapeAppearanceModel
import com.stepx.dshapp.R
import com.stepx.dshapp.data.ChatMessage
import com.stepx.dshapp.data.MessageImage
import com.stepx.dshapp.data.ToolCall
import com.stepx.dshapp.data.ToolStep
import java.util.ArrayList

class MessageAdapter(
    private val context: Context,
    private val onImageClick: (ChatMessage, MessageImage) -> Unit,
    private val onSpeak: (ChatMessage) -> Unit,
) : RecyclerView.Adapter<RecyclerView.ViewHolder>() {

    var sessionId: String? = null
    var imageFetcher: ((String, String) -> ByteArray)? = null

    private val serverMessages = ArrayList<ChatMessage>()
    private val localMessages = ArrayList<ChatMessage>()
    private val display = ArrayList<ChatMessage>()
    private val expandedReasoning = HashSet<String>()
    private val collapsedSteps = HashSet<String>()
    private val expandedStepDetail = HashSet<String>()
    private var speakingKey: String? = null

    fun show(messages: List<ChatMessage>) {
        serverMessages.clear()
        serverMessages.addAll(messages)
        serverMessages.sortBy { it.seq }
        pruneLocal()
        rebuild()
    }

    fun apply(delta: List<ChatMessage>) {
        if (delta.isEmpty()) return
        for (incoming in delta) {
            val index = serverMessages.indexOfFirst { it.seq == incoming.seq && it.role == incoming.role }
            if (index >= 0) {
                serverMessages[index] = incoming
            } else {
                serverMessages.add(incoming)
            }
        }
        serverMessages.sortBy { it.seq }
        pruneLocal()
        rebuild()
    }

    fun addLocal(role: String, text: String) {
        localMessages.add(
            ChatMessage(
                seq = Long.MAX_VALUE,
                seqTo = Long.MAX_VALUE,
                time = System.currentTimeMillis(),
                role = role,
                text = text,
            ),
        )
        rebuild()
    }

    fun clearLocal() {
        if (localMessages.isEmpty()) return
        localMessages.clear()
        rebuild()
    }

    fun clear() {
        serverMessages.clear()
        localMessages.clear()
        display.clear()
        expandedReasoning.clear()
        collapsedSteps.clear()
        expandedStepDetail.clear()
        notifyDataSetChanged()
    }

    fun lastMessageTime(): Long {
        return serverMessages.mapNotNull { it.time }.maxOrNull() ?: 0L
    }

    fun setSpeakingKey(key: String?) {
        if (speakingKey == key) return
        speakingKey = key
        notifyDataSetChanged()
    }

    override fun getItemCount(): Int = display.size

    override fun getItemViewType(position: Int): Int {
        return if (display[position].role == "user") VIEW_USER else VIEW_ASSISTANT
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): RecyclerView.ViewHolder {
        val inflater = LayoutInflater.from(parent.context)
        return if (viewType == VIEW_USER) {
            UserHolder(inflater.inflate(R.layout.item_message_user, parent, false))
        } else {
            AssistantHolder(inflater.inflate(R.layout.item_message_assistant, parent, false))
        }
    }

    override fun onBindViewHolder(holder: RecyclerView.ViewHolder, position: Int) {
        val message = display[position]
        if (holder is UserHolder) bindUser(holder, message) else bindAssistant(holder as AssistantHolder, message)
    }

    private fun bindUser(holder: UserHolder, message: ChatMessage) {
        if (message.text.isBlank()) {
            holder.text.visibility = View.GONE
        } else {
            holder.text.visibility = View.VISIBLE
            holder.text.text = message.text
        }
        holder.images.removeAllViews()
        if (message.images.isEmpty()) {
            holder.images.visibility = View.GONE
        } else {
            holder.images.visibility = View.VISIBLE
            for (image in message.images) addImage(holder.images, message, image)
        }
    }

    private fun bindAssistant(holder: AssistantHolder, message: ChatMessage) {
        val key = message.seq.toString()

        val reasoning = message.reasoning?.trim().orEmpty()
        if (reasoning.isNotEmpty()) {
            holder.reasoningHeader.visibility = View.VISIBLE
            val expanded = expandedReasoning.contains(key)
            holder.reasoningHeader.text = if (expanded) "▾ 思考过程" else "▸ 思考过程"
            holder.reasoningText.visibility = if (expanded) View.VISIBLE else View.GONE
            holder.reasoningText.text = reasoning
            holder.reasoningHeader.setOnClickListener {
                if (expanded) expandedReasoning.remove(key) else expandedReasoning.add(key)
                notifyDataSetChanged()
            }
        } else {
            holder.reasoningHeader.visibility = View.GONE
            holder.reasoningText.visibility = View.GONE
        }

        bindSteps(holder, message, key)

        if (message.steps.isEmpty() && message.toolCalls.isNotEmpty()) {
            holder.toolChipsScroll.visibility = View.VISIBLE
            holder.toolChips.removeAllViews()
            for (call in message.toolCalls) holder.toolChips.addView(chip(call))
        } else {
            holder.toolChipsScroll.visibility = View.GONE
            holder.toolChips.removeAllViews()
        }

        if (message.text.isBlank()) {
            holder.text.visibility = View.GONE
            holder.text.text = ""
        } else {
            holder.text.visibility = View.VISIBLE
            MarkdownRenderer.bind(context, holder.text, message.text)
        }

        holder.images.removeAllViews()
        if (message.images.isEmpty()) {
            holder.images.visibility = View.GONE
        } else {
            holder.images.visibility = View.VISIBLE
            for (image in message.images) addImage(holder.images, message, image)
        }

        if (message.text.isBlank()) {
            holder.speakButton.visibility = View.GONE
        } else {
            holder.speakButton.visibility = View.VISIBLE
            val speaking = speakingKey == key
            holder.speakButton.setImageResource(if (speaking) R.drawable.ic_stop else R.drawable.ic_speaker)
            holder.speakButton.setColorFilter(
                ContextCompat.getColor(context, if (speaking) R.color.red else R.color.text_muted),
            )
            holder.speakButton.setOnClickListener { onSpeak(message) }
        }
    }

    private fun bindSteps(holder: AssistantHolder, message: ChatMessage, key: String) {
        val steps = message.steps
        if (steps.isEmpty()) {
            holder.stepsHeader.visibility = View.GONE
            holder.stepsContainer.visibility = View.GONE
            holder.stepsContainer.removeAllViews()
            return
        }
        val collapsed = collapsedSteps.contains(key)
        holder.stepsHeader.visibility = View.VISIBLE
        val running = steps.count { it.isRunning }
        val suffix = if (running > 0) " · $running 运行中" else ""
        holder.stepsHeader.text = (if (collapsed) "▸" else "▾") + " 执行步骤 ${steps.size}$suffix"
        holder.stepsHeader.setOnClickListener {
            if (collapsed) collapsedSteps.remove(key) else collapsedSteps.add(key)
            notifyDataSetChanged()
        }
        holder.stepsContainer.visibility = if (collapsed) View.GONE else View.VISIBLE
        holder.stepsContainer.removeAllViews()
        if (collapsed) return
        val inflater = LayoutInflater.from(context)
        steps.forEachIndexed { index, step ->
            val stepView = inflater.inflate(R.layout.item_tool_step, holder.stepsContainer, false)
            bindStep(stepView, step, "$key:$index")
            holder.stepsContainer.addView(stepView)
        }
    }

    private fun bindStep(view: View, step: ToolStep, detailKey: String) {
        val bullet = view.findViewById<TextView>(R.id.stepBullet)
        val name = view.findViewById<TextView>(R.id.stepName)
        val status = view.findViewById<TextView>(R.id.stepStatus)
        val ms = view.findViewById<TextView>(R.id.stepMs)
        val args = view.findViewById<TextView>(R.id.stepArgsSummary)
        val detail = view.findViewById<TextView>(R.id.stepDetail)

        val color = ContextCompat.getColor(
            context,
            when {
                step.isError -> R.color.red
                step.isRunning -> R.color.primary
                else -> R.color.done
            },
        )
        bullet.setTextColor(color)
        status.setTextColor(color)
        name.text = step.name
        status.text = when {
            step.isRunning -> "运行中"
            step.isError -> "失败"
            else -> "完成"
        }
        ms.text = if (step.ms != null && !step.isRunning) "${step.ms}ms" else ""

        if (step.args.isBlank()) {
            args.visibility = View.GONE
        } else {
            args.visibility = View.VISIBLE
            args.text = step.args
        }

        val expanded = expandedStepDetail.contains(detailKey)
        detail.visibility = if (expanded) View.VISIBLE else View.GONE
        detail.text = "参数：${step.args.ifBlank { "（无）" }}\n结果：${step.result?.ifBlank { "（无）" } ?: "（无）"}"
        view.setOnClickListener {
            if (expandedStepDetail.contains(detailKey)) expandedStepDetail.remove(detailKey)
            else expandedStepDetail.add(detailKey)
            notifyDataSetChanged()
        }
    }

    private fun chip(call: ToolCall): TextView {
        return TextView(context).apply {
            text = "${call.name} ×${call.count}"
            textSize = 11f
            setTextColor(ContextCompat.getColor(context, R.color.primary_dark))
            setBackgroundResource(R.drawable.bg_chip)
            setPadding(Ui.dp(context, 8), Ui.dp(context, 4), Ui.dp(context, 8), Ui.dp(context, 4))
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply { marginEnd = Ui.dp(context, 6) }
        }
    }

    private fun addImage(container: LinearLayout, message: ChatMessage, image: MessageImage) {
        val imageView = ShapeableImageView(context)
        imageView.shapeAppearanceModel = ShapeAppearanceModel.builder()
            .setAllCornerSizes(Ui.dp(context, 12).toFloat())
            .build()
        imageView.scaleType = ImageView.ScaleType.FIT_CENTER
        imageView.adjustViewBounds = true
        imageView.contentDescription = "图片"
        val target = imageSize(image, message.role == "user")
        imageView.layoutParams = LinearLayout.LayoutParams(target.first, target.second).apply {
            topMargin = Ui.dp(context, 6)
        }
        val currentSession = sessionId
        val fetcher = imageFetcher
        if (currentSession != null && fetcher != null) {
            ImageLoader.load(image, currentSession, fetcher, imageView)
        }
        imageView.setOnClickListener { onImageClick(message, image) }
        container.addView(imageView)
    }

    private fun imageSize(image: MessageImage, user: Boolean): Pair<Int, Int> {
        val maxWidth = Ui.dp(context, if (user) 220 else 240)
        val maxHeight = Ui.dp(context, 320)
        val sourceWidth = image.width ?: 0
        val sourceHeight = image.height ?: 0
        if (sourceWidth <= 0 || sourceHeight <= 0) {
            return Ui.dp(context, 180) to Ui.dp(context, 120)
        }
        val scale = minOf(maxWidth.toFloat() / sourceWidth, maxHeight.toFloat() / sourceHeight, 2f)
        val width = (sourceWidth * scale).toInt().coerceAtLeast(Ui.dp(context, 48))
        val height = (sourceHeight * scale).toInt().coerceAtLeast(Ui.dp(context, 48))
        return width to height
    }

    private fun pruneLocal() {
        if (serverMessages.isEmpty() || localMessages.isEmpty()) return
        val serverUserTexts = serverMessages.asSequence()
            .filter { it.role == "user" }
            .map { it.text }
            .toHashSet()
        localMessages.removeAll { it.role == "user" && serverUserTexts.contains(it.text) }
    }

    private fun rebuild() {
        display.clear()
        display.addAll(serverMessages)
        display.addAll(localMessages)
        notifyDataSetChanged()
    }

    private class UserHolder(view: View) : RecyclerView.ViewHolder(view) {
        val text: TextView = view.findViewById(R.id.userText)
        val images: LinearLayout = view.findViewById(R.id.userImages)
    }

    private class AssistantHolder(view: View) : RecyclerView.ViewHolder(view) {
        val reasoningHeader: TextView = view.findViewById(R.id.reasoningHeader)
        val reasoningText: TextView = view.findViewById(R.id.reasoningText)
        val stepsHeader: TextView = view.findViewById(R.id.stepsHeader)
        val stepsContainer: LinearLayout = view.findViewById(R.id.stepsContainer)
        val toolChipsScroll: View = view.findViewById(R.id.toolChipsScroll)
        val toolChips: LinearLayout = view.findViewById(R.id.toolChips)
        val text: TextView = view.findViewById(R.id.assistantText)
        val images: LinearLayout = view.findViewById(R.id.assistantImages)
        val speakButton: ImageButton = view.findViewById(R.id.speakButton)
    }

    companion object {
        private const val VIEW_USER = 0
        private const val VIEW_ASSISTANT = 1
    }
}
