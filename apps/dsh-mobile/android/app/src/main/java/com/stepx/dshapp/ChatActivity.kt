package com.stepx.dshapp

import android.Manifest
import android.app.Dialog
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.text.InputType
import android.view.Gravity
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.widget.doAfterTextChanged
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.google.android.material.appbar.MaterialToolbar
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.stepx.dshapp.data.ChatMessage
import com.stepx.dshapp.data.Gateway
import com.stepx.dshapp.data.MessageImage
import com.stepx.dshapp.data.PairStore
import com.stepx.dshapp.data.QueuedMessage
import com.stepx.dshapp.data.SpeechCache
import com.stepx.dshapp.data.SseClient
import com.stepx.dshapp.data.VoiceRecorder
import com.stepx.dshapp.data.VoiceSpeaker
import com.stepx.dshapp.ui.ImageLoader
import com.stepx.dshapp.ui.MessageAdapter
import com.stepx.dshapp.ui.Ui
import org.json.JSONObject

class ChatActivity : AppCompatActivity() {
    private lateinit var app: App
    private lateinit var store: PairStore
    private lateinit var sessionId: String
    private lateinit var toolbar: MaterialToolbar
    private lateinit var statusBar: TextView
    private lateinit var queuePanel: View
    private lateinit var queueRows: LinearLayout
    private lateinit var messagesList: RecyclerView
    private lateinit var emptyView: TextView
    private lateinit var loading: ProgressBar
    private lateinit var micButton: ImageButton
    private lateinit var inputEdit: EditText
    private lateinit var sendButton: ImageButton
    private lateinit var adapter: MessageAdapter
    private lateinit var speaker: VoiceSpeaker
    private lateinit var recorder: VoiceRecorder
    private lateinit var permissionLauncher: ActivityResultLauncher<String>
    private lateinit var pollRunnable: Runnable

    private val mainHandler = Handler(Looper.getMainLooper())
    private val imageFetch: (String, String) -> ByteArray = { sid, attachmentId ->
        newGateway().image(sid, attachmentId)
    }

    private var title: String? = null
    private var lastSeq: Long? = null
    private var running = false
    private var queued: List<QueuedMessage> = emptyList()
    private var nearBottom = true
    private var resumed = false
    private var startedOnce = false
    private var loadingFull = false
    private var initialMessagesLoaded = false
    private var emptyMessage = "这个会话还没有消息"
    private var sse: SseClient? = null
    private var pollMode = false
    private var pollInFlight = false
    private var reconnectRunnable: Runnable? = null
    private var recording = false
    private var recordingTimeout: Runnable? = null
    private var inputBusy = false
    private var sendInFlight = false
    private var speakingKey: String? = null
    private var autoSpokenSeq = -1L

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_chat)
        app = application as App
        store = app.store
        sessionId = intent.getStringExtra(MainActivity.EXTRA_SESSION_ID).orEmpty()
        if (sessionId.isBlank()) {
            finish()
            return
        }
        title = intent.getStringExtra(MainActivity.EXTRA_SESSION_TITLE)

        toolbar = findViewById(R.id.chatToolbar)
        statusBar = findViewById(R.id.chatStatusBar)
        queuePanel = findViewById(R.id.queuePanel)
        queueRows = findViewById(R.id.queueRows)
        messagesList = findViewById(R.id.chatMessages)
        emptyView = findViewById(R.id.chatEmpty)
        loading = findViewById(R.id.chatLoading)
        micButton = findViewById(R.id.micButton)
        inputEdit = findViewById(R.id.chatInput)
        sendButton = findViewById(R.id.chatSend)

        toolbar.setNavigationOnClickListener { finish() }
        toolbar.title = title?.takeIf { it.isNotBlank() } ?: "会话"
        toolbar.setOnClickListener { promptRename() }
        attachTitleClick()

        messagesList.layoutManager = LinearLayoutManager(this)
        messagesList.itemAnimator = null
        adapter = MessageAdapter(
            context = this,
            onImageClick = { _, image -> showImage(image) },
            onSpeak = { message -> speakMessage(message) },
        )
        adapter.sessionId = sessionId
        adapter.imageFetcher = imageFetch
        messagesList.adapter = adapter
        messagesList.addOnScrollListener(object : RecyclerView.OnScrollListener() {
            override fun onScrolled(recyclerView: RecyclerView, dx: Int, dy: Int) {
                nearBottom = !recyclerView.canScrollVertically(1)
            }
        })

        speechSetup()
        permissionLauncher = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) {
                if (!recording && !inputBusy) startRecording()
            } else {
                Ui.toast(this, "需要麦克风权限才能语音输入。")
            }
        }
        recorder = VoiceRecorder()

        inputEdit.doAfterTextChanged { updateSendButton() }
        sendButton.setOnClickListener { onSendClicked() }
        micButton.setOnClickListener { toggleRecording() }
        pollRunnable = object : Runnable {
            override fun run() {
                if (!resumed || !pollMode) return
                pollOnce()
                mainHandler.postDelayed(this, POLL_INTERVAL_MS)
            }
        }
        updateUi()
        updateSendButton()
        setStatus("连接中…")
    }

    private fun speechSetup() {
        speaker = VoiceSpeaker(this, SpeechCache(this))
        speaker.onState = { state ->
            if (state == VoiceSpeaker.State.IDLE) {
                speakingKey = null
                adapter.setSpeakingKey(null)
            }
        }
    }

    private fun attachTitleClick() {
        for (index in 0 until toolbar.childCount) {
            val child = toolbar.getChildAt(index)
            if (child is TextView) child.setOnClickListener { promptRename() }
        }
    }

    private fun newGateway(): Gateway {
        val host = store.host
        val token = store.token
        if (host.isBlank() || token.isNullOrBlank()) throw IllegalStateException("尚未配对。")
        return Gateway(host, token, app.cache)
    }

    override fun onResume() {
        super.onResume()
        resumed = true
        if (!store.paired) {
            finish()
            return
        }
        if (!startedOnce) {
            startedOnce = true
            loadFull()
        } else if (lastSeq == null) {
            if (!loadingFull) loadFull()
        } else {
            loadDeltaOnResume()
            connectSse()
        }
    }

    override fun onPause() {
        resumed = false
        reconnectRunnable?.let { mainHandler.removeCallbacks(it) }
        reconnectRunnable = null
        stopSse()
        stopPolling()
        if (recording) cancelRecording()
        speaker.stop()
        super.onPause()
    }

    override fun onDestroy() {
        stopSse()
        stopPolling()
        mainHandler.removeCallbacksAndMessages(null)
        speaker.onState = null
        speaker.shutdown()
        recorder.release()
        super.onDestroy()
    }

    private fun loadFull() {
        if (loadingFull) return
        loadingFull = true
        updateUi()
        val id = sessionId
        app.io.execute {
            val result = runCatching { newGateway().session(id, null, true) }
            var cached: com.stepx.dshapp.data.SessionDetail? = null
            var cachedAt: Long? = null
            if (result.isFailure) {
                cachedAt = app.cache.detailSavedAt(id)
                cached = app.cache.readDetail(id)?.let { raw ->
                    runCatching { Gateway.parseDetail(raw) }.getOrNull()
                }
            }
            mainHandler.post {
                if (isFinishing || isDestroyed) return@post
                loadingFull = false
                result.onSuccess { detail ->
                    setStatus("已同步")
                    applyDetail(detail, full = true)
                    if (resumed) connectSse()
                }.onFailure { error ->
                    if (cached != null) {
                        val age = Ui.relativeAge(cachedAt)
                        setStatus(if (age.isBlank()) "离线" else "离线（缓存 $age）")
                        applyDetail(cached, full = true)
                        if (resumed) connectSse()
                    } else {
                        emptyMessage = "读不到会话：${Ui.humanMessage(error)}"
                        updateUi()
                        setStatus("连接失败")
                        if (resumed) connectSse()
                    }
                }
            }
        }
    }

    private fun loadDeltaOnResume() {
        val since = lastSeq ?: return
        val id = sessionId
        app.io.execute {
            val result = runCatching { newGateway().session(id, since, true) }
            mainHandler.post {
                if (isFinishing || isDestroyed) return@post
                result.onSuccess { applyDetail(it, full = false) }
            }
        }
    }

    private fun loadDeltaSilently() {
        val id = sessionId
        val since = lastSeq
        app.io.execute {
            val result = runCatching { newGateway().session(id, since, true) }
            mainHandler.post {
                if (isFinishing || isDestroyed) return@post
                result.onSuccess { detail ->
                    applyDetail(detail, full = !initialMessagesLoaded)
                }
            }
        }
    }

    private fun pollOnce() {
        if (pollInFlight) return
        pollInFlight = true
        val id = sessionId
        val since = lastSeq
        app.io.execute {
            val result = runCatching { newGateway().session(id, since, true) }
            mainHandler.post {
                pollInFlight = false
                if (!resumed || !pollMode || isFinishing || isDestroyed) return@post
                result.onSuccess { detail ->
                    applyDetail(detail, full = !initialMessagesLoaded)
                }.onFailure {
                    setStatus("离线，重试中…")
                }
            }
        }
    }

    private fun applyDetail(detail: com.stepx.dshapp.data.SessionDetail, full: Boolean) {
        lastSeq = detail.lastSeq ?: lastSeq
        val nextTitle = detail.session.title?.takeIf { it.isNotBlank() }
        if (nextTitle != null && nextTitle != title) {
            title = nextTitle
            toolbar.title = nextTitle
            attachTitleClick()
            if (store.lastSessionId() == sessionId) store.saveLastSession(sessionId, nextTitle)
        }
        applyMessages(detail.messages, full, detail.running, detail.queued)
    }

    private fun applyMessages(
        messages: List<ChatMessage>,
        full: Boolean,
        newRunning: Boolean?,
        newQueued: List<QueuedMessage>?,
    ) {
        val follow = !messagesList.canScrollVertically(1)
        if (full) {
            adapter.show(messages)
            autoSpokenSeq = latestAssistant(messages)?.seq ?: -1L
            initialMessagesLoaded = true
        } else {
            adapter.apply(messages)
            maybeAutoSpeak(messages)
        }
        emptyMessage = "这个会话还没有消息"
        if (newRunning != null) running = newRunning
        if (newQueued != null) queued = newQueued
        updateUi()
        nearBottom = follow
        if (follow) scrollToBottom()
    }

    private fun latestAssistant(messages: List<ChatMessage>): ChatMessage? {
        return messages.lastOrNull { it.role == "assistant" && it.text.isNotBlank() }
    }

    private fun maybeAutoSpeak(messages: List<ChatMessage>) {
        val candidate = latestAssistant(messages) ?: return
        if (candidate.seq <= autoSpokenSeq) return
        autoSpokenSeq = candidate.seq
        if (store.autoSpeak && !recording) startSpeaking(candidate)
    }

    private fun updateUi() {
        if (adapter.itemCount == 0) {
            if (loadingFull) {
                emptyView.visibility = View.GONE
                loading.visibility = View.VISIBLE
            } else {
                emptyView.text = emptyMessage
                emptyView.visibility = View.VISIBLE
                loading.visibility = View.GONE
            }
        } else {
            emptyView.visibility = View.GONE
            loading.visibility = View.GONE
        }
        updateSendButton()
        renderQueue()
    }

    private fun renderQueue() {
        if (queued.isEmpty()) {
            queuePanel.visibility = View.GONE
            queueRows.removeAllViews()
            return
        }
        queuePanel.visibility = View.VISIBLE
        queueRows.removeAllViews()
        val inflater = LayoutInflater.from(this)
        for (item in queued.take(5)) {
            val row = inflater.inflate(R.layout.item_queued, queueRows, false)
            val text = row.findViewById<TextView>(R.id.queueText)
            text.text = if (item.mode == "steer") "插队 · ${item.text}" else item.text
            row.findViewById<ImageButton>(R.id.queueSteer).setOnClickListener {
                updateQueue(item.id, "steer", null)
            }
            row.findViewById<ImageButton>(R.id.queueEdit).setOnClickListener {
                promptForText("编辑排队消息", item.text) { value ->
                    updateQueue(item.id, "edit", value)
                }
            }
            row.findViewById<ImageButton>(R.id.queueDelete).setOnClickListener {
                updateQueue(item.id, "remove", null)
            }
            queueRows.addView(row)
        }
        if (queued.size > 5) {
            val more = TextView(this).apply {
                text = "还有 ${queued.size - 5} 条排队消息"
                textSize = 11f
                setTextColor(ContextCompat.getColor(this@ChatActivity, R.color.text_faint))
                setPadding(Ui.dp(context, 4), Ui.dp(context, 4), Ui.dp(context, 4), Ui.dp(context, 2))
            }
            queueRows.addView(more)
        }
    }

    private fun updateQueue(itemId: String, action: String, text: String?) {
        app.io.execute {
            val result = runCatching { newGateway().updateQueue(sessionId, itemId, action, text) }
            mainHandler.post {
                if (isFinishing || isDestroyed) return@post
                result.onSuccess { loadDeltaSilently() }.onFailure { error ->
                    Ui.toast(this, Ui.humanMessage(error))
                }
            }
        }
    }

    private fun updateSendButton() {
        val hasText = !inputEdit.text.isNullOrBlank()
        if (running && !hasText) {
            sendButton.setImageResource(R.drawable.ic_stop)
            sendButton.setBackgroundResource(R.drawable.bg_circle_red)
            sendButton.contentDescription = "停止"
        } else {
            sendButton.setImageResource(R.drawable.ic_send)
            sendButton.setBackgroundResource(R.drawable.bg_circle_primary)
            sendButton.contentDescription = "发送"
        }
        sendButton.isEnabled = !inputBusy
    }

    private fun onSendClicked() {
        val text = inputEdit.text?.toString()?.trim().orEmpty()
        if (text.isEmpty()) {
            if (running) cancelCurrent()
            return
        }
        if (sendInFlight || inputBusy) return
        sendInFlight = true
        val mode = if (running) "queue" else "steer"
        app.io.execute {
            val result = runCatching { newGateway().send(sessionId, text, mode) }
            mainHandler.post {
                sendInFlight = false
                if (isFinishing || isDestroyed) return@post
                result.onSuccess {
                    if (inputEdit.text?.toString()?.trim() == text) inputEdit.text?.clear()
                    val follow = !messagesList.canScrollVertically(1)
                    adapter.addLocal("user", text)
                    if (follow) {
                        nearBottom = true
                        scrollToBottom()
                    }
                    loadDeltaSilently()
                }.onFailure { error ->
                    Ui.toast(this, Ui.humanMessage(error))
                }
            }
        }
    }

    private fun cancelCurrent() {
        app.io.execute {
            val result = runCatching { newGateway().cancel(sessionId) }
            mainHandler.post {
                if (isFinishing || isDestroyed) return@post
                result.onSuccess {
                    Ui.toast(this, "已请求停止。")
                    loadDeltaSilently()
                }.onFailure { error ->
                    Ui.toast(this, Ui.humanMessage(error))
                }
            }
        }
    }

    private fun connectSse() {
        if (!resumed) return
        reconnectRunnable?.let { mainHandler.removeCallbacks(it) }
        reconnectRunnable = null
        sse?.stop()
        sse = null
        val base = store.host
        if (base.isBlank()) return
        val sincePart = lastSeq?.let { "since=$it&" } ?: ""
        val path = "/sessions/${Uri.encode(sessionId)}/stream?${sincePart}details=1"
        setStatus("连接中…")
        val client = SseClient(base, path) { store.token }
        sse = client
        client.start(
            onEvent = { event, data ->
                mainHandler.post {
                    if (resumed) handleSseEvent(event, data)
                }
            },
            onClosed = {
                mainHandler.post {
                    if (!resumed) return@post
                    setStatus("连接断开，改用轮询")
                    startPolling()
                    scheduleReconnect()
                }
            },
            onDegraded = {
                mainHandler.post {
                    if (!resumed) return@post
                    setStatus("已同步（轮询）")
                    startPolling()
                }
            },
            onRecovered = {
                mainHandler.post {
                    if (!resumed) return@post
                    stopPolling()
                    setStatus("已同步")
                }
            },
        )
    }

    private fun stopSse() {
        sse?.stop()
        sse = null
    }

    private fun scheduleReconnect() {
        reconnectRunnable?.let { mainHandler.removeCallbacks(it) }
        val runnable = Runnable {
            reconnectRunnable = null
            if (resumed) connectSse()
        }
        reconnectRunnable = runnable
        mainHandler.postDelayed(runnable, 5000L)
    }

    private fun startPolling() {
        if (pollMode) return
        pollMode = true
        mainHandler.removeCallbacks(pollRunnable)
        mainHandler.post(pollRunnable)
    }

    private fun stopPolling() {
        pollMode = false
        mainHandler.removeCallbacks(pollRunnable)
    }

    private fun handleSseEvent(event: String, data: String) {
        try {
            when (event) {
                "ready" -> {
                    if (!pollMode) setStatus("已同步")
                }
                "messages" -> {
                    val json = JSONObject(data)
                    val messages = Gateway.parseMessageArray(data)
                    val full = !initialMessagesLoaded
                    val newRunning = if (json.has("running")) json.optBoolean("running", running) else null
                    applyMessages(messages, full, newRunning, null)
                    if (json.has("lastSeq") && !json.isNull("lastSeq")) {
                        val seq = json.optLong("lastSeq")
                        lastSeq = maxOf(lastSeq ?: seq, seq)
                    }
                    if (!pollMode) setStatus("已同步")
                }
                "state" -> {
                    val json = JSONObject(data)
                    if (json.has("running")) running = json.optBoolean("running", running)
                    if (json.has("queued")) queued = Gateway.parseQueuedJson(data)
                    updateUi()
                    if (!pollMode) setStatus("已同步")
                }
                "error" -> {
                    setStatus("流读取失败，改用轮询")
                    startPolling()
                }
            }
        } catch (_: Exception) {
            setStatus("流数据解析失败，改用轮询")
            startPolling()
        }
    }

    private fun setStatus(state: String) {
        val host = store.host
        if (host.isBlank()) {
            statusBar.text = state
            return
        }
        val hostText = host.removePrefix("http://").removePrefix("https://")
        statusBar.text = "${Ui.connectionOf(host)} · $hostText · $state"
    }

    private fun scrollToBottom() {
        messagesList.post {
            val count = adapter.itemCount
            if (count > 0) messagesList.scrollToPosition(count - 1)
        }
    }

    private fun promptRename() {
        promptForText("重命名", title.orEmpty()) { value -> renameSession(value) }
    }

    private fun renameSession(value: String) {
        app.io.execute {
            val result = runCatching { newGateway().rename(sessionId, value) }
            mainHandler.post {
                if (isFinishing || isDestroyed) return@post
                result.onSuccess { newTitle ->
                    val accepted = newTitle.ifBlank { value }
                    title = accepted
                    toolbar.title = accepted
                    attachTitleClick()
                    if (store.lastSessionId() == sessionId) {
                        store.saveLastSession(sessionId, accepted)
                    }
                    Ui.toast(this, "已重命名。")
                }.onFailure { error ->
                    Ui.toast(this, Ui.humanMessage(error))
                }
            }
        }
    }

    private fun promptForText(dialogTitle: String, initial: String, onText: (String) -> Unit) {
        val edit = EditText(this).apply {
            inputType = InputType.TYPE_CLASS_TEXT
            setSingleLine(true)
            setText(initial)
            setSelection(text.length)
            setPadding(Ui.dp(context, 14), Ui.dp(context, 10), Ui.dp(context, 14), Ui.dp(context, 10))
        }
        val container = FrameLayout(this).apply {
            setPadding(Ui.dp(context, 20), Ui.dp(context, 8), Ui.dp(context, 20), 0)
            addView(edit, FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ))
        }
        MaterialAlertDialogBuilder(this)
            .setTitle(dialogTitle)
            .setView(container)
            .setPositiveButton("保存") { _, _ ->
                val value = edit.text?.toString()?.trim().orEmpty()
                if (value.isEmpty()) Ui.toast(this, "内容不能为空。") else onText(value)
            }
            .setNegativeButton("取消", null)
            .show()
    }

    private fun speakMessage(message: ChatMessage) {
        if (message.text.isBlank()) return
        val key = message.seq.toString()
        if (speakingKey == key) {
            speaker.stop()
            speakingKey = null
            adapter.setSpeakingKey(null)
            return
        }
        startSpeaking(message)
    }

    private fun startSpeaking(message: ChatMessage) {
        speaker.stop()
        val key = message.seq.toString()
        speakingKey = key
        adapter.setSpeakingKey(key)
        speaker.speak(message.text)
    }

    private fun showImage(image: MessageImage) {
        val frame = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        val imageView = ImageView(this).apply {
            scaleType = ImageView.ScaleType.FIT_CENTER
            layoutParams = FrameLayout.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.MATCH_PARENT,
            )
        }
        val progress = ProgressBar(this).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER,
            )
            indeterminateTintList = ContextCompat.getColorStateList(this@ChatActivity, R.color.primary)
        }
        frame.addView(imageView)
        frame.addView(progress)
        val dialog = Dialog(this, android.R.style.Theme_Black_NoTitleBar_Fullscreen)
        dialog.setContentView(frame)
        dialog.window?.setLayout(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
        )
        dialog.window?.setBackgroundDrawable(ColorDrawable(Color.BLACK))
        frame.setOnClickListener { dialog.dismiss() }
        imageView.setOnClickListener { dialog.dismiss() }
        dialog.show()
        ImageLoader.fetch(image, sessionId, imageFetch) { bitmap ->
            if (!dialog.isShowing) return@fetch
            progress.visibility = View.GONE
            if (bitmap != null) {
                imageView.setImageBitmap(bitmap)
            } else {
                Ui.toast(this, "图片加载失败。")
                dialog.dismiss()
            }
        }
    }

    private fun toggleRecording() {
        if (inputBusy) return
        if (recording) {
            stopRecording()
        } else if (ensureMicPermission()) {
            startRecording()
        }
    }

    private fun ensureMicPermission(): Boolean {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) ==
            PackageManager.PERMISSION_GRANTED
        ) {
            return true
        }
        permissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
        return false
    }

    private fun startRecording() {
        if (recording) return
        val started = runCatching { recorder.start() }.isSuccess
        if (!started) {
            Ui.toast(this, "无法开始录音，请检查麦克风。")
            return
        }
        recording = true
        setRecordingVisual(true)
        Ui.toast(this, "录音中，再点一次结束。")
        val timeout = Runnable {
            if (recording) stopRecording()
        }
        recordingTimeout = timeout
        mainHandler.postDelayed(timeout, 60_000L)
    }

    private fun stopRecording() {
        if (!recording) return
        recording = false
        recordingTimeout?.let { mainHandler.removeCallbacks(it) }
        recordingTimeout = null
        setRecordingVisual(false)
        setInputBusy(true)
        app.io.execute {
            val wave = runCatching { recorder.stop() }.getOrDefault(ByteArray(0))
            if (wave.size <= 44) {
                mainHandler.post {
                    if (isFinishing || isDestroyed) return@post
                    setInputBusy(false)
                    Ui.toast(this, "没有录到声音。")
                }
                return@execute
            }
            val result = runCatching { newGateway().transcribe(wave) }
            mainHandler.post {
                if (isFinishing || isDestroyed) return@post
                setInputBusy(false)
                result.onSuccess { transcript ->
                    if (transcript.text.isNotBlank()) appendToInput(transcript.text)
                }.onFailure { error ->
                    Ui.toast(this, Ui.humanMessage(error))
                }
            }
        }
    }

    private fun cancelRecording() {
        if (!recording) return
        recording = false
        recordingTimeout?.let { mainHandler.removeCallbacks(it) }
        recordingTimeout = null
        setRecordingVisual(false)
        setInputBusy(false)
        app.io.execute { runCatching { recorder.stop() } }
    }

    private fun setRecordingVisual(active: Boolean) {
        micButton.setBackgroundResource(if (active) R.drawable.bg_circle_red else R.drawable.bg_circle_primary)
        micButton.setImageResource(if (active) R.drawable.ic_stop else R.drawable.ic_mic)
        micButton.contentDescription = if (active) "停止录音" else "语音输入"
    }

    private fun setInputBusy(busy: Boolean) {
        inputBusy = busy
        inputEdit.isEnabled = !busy
        inputEdit.hint = if (busy) "正在识别语音…" else "发消息…"
        updateSendButton()
    }

    private fun appendToInput(text: String) {
        val current = inputEdit.text?.toString().orEmpty()
        val next = if (current.isBlank()) text else "$current $text"
        inputEdit.setText(next)
        inputEdit.setSelection(next.length)
    }

    companion object {
        private const val POLL_INTERVAL_MS = 2500L
    }
}
