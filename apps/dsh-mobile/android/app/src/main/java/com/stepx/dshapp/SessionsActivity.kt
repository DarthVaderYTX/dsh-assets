package com.stepx.dshapp

import android.Manifest
import android.animation.Animator
import android.animation.ObjectAnimator
import android.animation.ValueAnimator
import android.app.Dialog
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.text.InputType
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.view.WindowManager
import android.view.animation.AccelerateDecelerateInterpolator
import android.view.animation.DecelerateInterpolator
import android.widget.ArrayAdapter
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.widget.doAfterTextChanged
import androidx.drawerlayout.widget.DrawerLayout
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.google.android.material.appbar.MaterialToolbar
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.stepx.dshapp.data.CacheStore
import com.stepx.dshapp.data.ChatMessage
import com.stepx.dshapp.data.Gateway
import com.stepx.dshapp.data.MessageImage
import com.stepx.dshapp.data.PairStore
import com.stepx.dshapp.data.SessionDetail
import com.stepx.dshapp.data.SessionSummary
import com.stepx.dshapp.data.SpeechCache
import com.stepx.dshapp.data.VoiceRecorder
import com.stepx.dshapp.data.VoiceSpeaker
import com.stepx.dshapp.data.WorkspaceSnapshot
import com.stepx.dshapp.ui.ImageLoader
import com.stepx.dshapp.ui.MessageAdapter
import com.stepx.dshapp.ui.SessionAdapter
import com.stepx.dshapp.ui.SessionRow
import com.stepx.dshapp.ui.Ui

class SessionsActivity : AppCompatActivity() {
    private lateinit var app: App
    private lateinit var store: PairStore
    private lateinit var drawerRoot: DrawerLayout
    private lateinit var toolbar: MaterialToolbar
    private lateinit var connectionBar: TextView
    private lateinit var stateBar: TextView
    private lateinit var messagesList: RecyclerView
    private lateinit var emptyView: TextView
    private lateinit var loadingSpinner: ProgressBar
    private lateinit var scrollFab: ImageButton
    private lateinit var inputBar: View
    private lateinit var inputEdit: EditText
    private lateinit var sendButton: ImageButton
    private lateinit var drawerList: RecyclerView
    private lateinit var drawerEmpty: TextView
    private lateinit var adapter: MessageAdapter
    private lateinit var sessionAdapter: SessionAdapter
    private lateinit var voiceOverlay: View
    private lateinit var voicePanel: View
    private lateinit var voicePulse: View
    private lateinit var voiceTimer: TextView
    private lateinit var voiceCancel: TextView
    private lateinit var voiceBars: List<View>
    private lateinit var permissionLauncher: ActivityResultLauncher<String>
    private lateinit var recorder: VoiceRecorder
    private lateinit var speaker: VoiceSpeaker
    private lateinit var speechCache: SpeechCache
    private lateinit var voiceTickRunnable: Runnable
    private lateinit var pollDetailRunnable: Runnable
    private lateinit var pollListRunnable: Runnable

    private val mainHandler = Handler(Looper.getMainLooper())
    private val imageFetch: (String, String) -> ByteArray = { sessionId, attachmentId ->
        newGateway().image(sessionId, attachmentId)
    }
    private val pulseAnimators = ArrayList<Animator>()

    private var resumed = false
    private var currentSessionId: String? = null
    private var currentTitle: String? = null
    private var snapshot: WorkspaceSnapshot? = null
    private var currentDetail: SessionDetail? = null
    private var lastSeq: Long? = null
    private var running = false
    private var nearBottom = true
    private var loadTicket = 0
    private var openedActivityAt = 0L
    private var offline = false
    private var cacheSavedAt = 0L
    private var lastSyncAt = 0L
    private var loadingDetail = false
    private var workspaceInFlight = false
    private var restoredLast = false
    private var pendingSessionId: String? = null
    private var pendingSessionTitle: String? = null
    private var voiceRecording = false
    private var voiceCancelled = false
    private var voiceStartedAt = 0L
    private var touchDownRawY = 0f
    private var sendInFlight = false
    private var inputBusy = false
    private var speakingKey: String? = null
    private var voicePreviewRunnable: Runnable? = null
    private var debugOpenDrawer = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_sessions)
        app = application as App
        store = app.store

        drawerRoot = findViewById(R.id.drawerRoot)
        toolbar = findViewById(R.id.toolbar)
        connectionBar = findViewById(R.id.connectionBar)
        stateBar = findViewById(R.id.stateBar)
        messagesList = findViewById(R.id.messagesList)
        emptyView = findViewById(R.id.emptyView)
        loadingSpinner = findViewById(R.id.loadingSpinner)
        scrollFab = findViewById(R.id.scrollFab)
        inputBar = findViewById(R.id.inputBar)
        inputEdit = findViewById(R.id.inputEdit)
        sendButton = findViewById(R.id.sendButton)
        drawerList = findViewById(R.id.drawerList)
        drawerEmpty = findViewById(R.id.drawerEmpty)
        voiceOverlay = findViewById(R.id.voiceOverlay)
        voicePanel = findViewById(R.id.voicePanel)
        voicePulse = findViewById(R.id.voicePulse)
        voiceTimer = findViewById(R.id.voiceTimer)
        voiceCancel = findViewById(R.id.voiceCancel)
        voiceBars = listOf(
            findViewById(R.id.voiceBar1),
            findViewById(R.id.voiceBar2),
            findViewById(R.id.voiceBar3),
            findViewById(R.id.voiceBar4),
            findViewById(R.id.voiceBar5),
        )

        speechCache = SpeechCache(this)
        recorder = VoiceRecorder()
        speaker = VoiceSpeaker(this, speechCache)
        pendingSessionId = intent.getStringExtra(MainActivity.EXTRA_SESSION_ID)
        pendingSessionTitle = intent.getStringExtra(MainActivity.EXTRA_SESSION_TITLE)
        debugOpenDrawer = (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0 &&
            intent.getStringExtra(MainActivity.EXTRA_OPEN_DRAWER) == "1"

        setupToolbar()
        setupLists()
        setupInput()
        setupVoice()
        setupScrollFab()
        setupDrawer()
        bindBottomNav(this, R.id.tabTasks)

        updateEmptyState()
        updateStateBar()
        updateSendButton()
        updateConnectionBar()

        if (intent.getStringExtra(MainActivity.EXTRA_VOICE_PREVIEW) == "1") {
            mainHandler.postDelayed({ showVoicePreview() }, 700)
        }
    }

    private fun newGateway(): Gateway {
        val host = store.host
        val token = store.token
        if (host.isBlank() || token.isNullOrBlank()) throw IllegalStateException("尚未配对。")
        return Gateway(host, token, app.cache)
    }

    private fun setupToolbar() {
        toolbar.setNavigationOnClickListener { drawerRoot.openDrawer(Gravity.START) }
        toolbar.inflateMenu(R.menu.menu_sessions)
        toolbar.setOnMenuItemClickListener { item ->
            when (item.itemId) {
                R.id.action_full_chat -> {
                    val id = currentSessionId
                    if (id == null) {
                        Ui.toast(this, "先选择一个会话。")
                    } else {
                        startActivity(
                            Intent(this, ChatActivity::class.java)
                                .putExtra(MainActivity.EXTRA_SESSION_ID, id)
                                .putExtra(MainActivity.EXTRA_SESSION_TITLE, currentTitle),
                        )
                    }
                    true
                }
                R.id.action_settings -> {
                    startActivity(Intent(this, SettingsActivity::class.java))
                    true
                }
                else -> false
            }
        }
    }

    private fun setupLists() {
        messagesList.layoutManager = LinearLayoutManager(this)
        messagesList.itemAnimator = null
        adapter = MessageAdapter(
            context = this,
            onImageClick = { _, image -> showImage(image) },
            onSpeak = { message -> speakMessage(message) },
        )
        adapter.imageFetcher = imageFetch
        messagesList.adapter = adapter
        messagesList.addOnScrollListener(object : RecyclerView.OnScrollListener() {
            override fun onScrolled(recyclerView: RecyclerView, dx: Int, dy: Int) {
                val atBottom = !recyclerView.canScrollVertically(1)
                if (atBottom && !nearBottom) {
                    nearBottom = true
                    markSeenForCurrent()
                }
                nearBottom = atBottom
            }
        })

        sessionAdapter = SessionAdapter(
            context = this,
            onSessionClick = { session -> selectSession(session) },
            onSessionLongClick = { session -> showSessionActions(session) },
            onToggleGroup = { key ->
                store.setCollapsed(key, !store.isCollapsed(key))
                rebuildDrawer()
            },
            isPinned = { id -> store.isPinned(id) },
            isSelected = { id -> id == currentSessionId },
            seenAt = { id -> store.seenAt(id) },
        )
        drawerList.layoutManager = LinearLayoutManager(this)
        drawerList.itemAnimator = null
        drawerList.adapter = sessionAdapter
    }

    private fun setupInput() {
        inputEdit.doAfterTextChanged { updateSendButton() }
        sendButton.setOnClickListener { onSendClicked() }
        inputEdit.setOnLongClickListener {
            if (voiceRecording) return@setOnLongClickListener true
            if (ensureMicPermission()) startVoiceRecording()
            true
        }
        inputEdit.setOnTouchListener { _, event -> handleInputTouch(event) }
    }

    private fun setupVoice() {
        permissionLauncher = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) {
                Ui.toast(this, "已获得麦克风权限，请再次长按输入框说话。")
            } else {
                Ui.toast(this, "需要麦克风权限才能语音输入。")
            }
        }
        speaker.onState = { state ->
            if (state == VoiceSpeaker.State.IDLE) {
                speakingKey = null
                adapter.setSpeakingKey(null)
            }
        }
        voiceTickRunnable = object : Runnable {
            override fun run() {
                if (!voiceRecording) return
                updateVoiceBars(recorder.level())
                val seconds = ((SystemClock.elapsedRealtime() - voiceStartedAt) / 1000L).toInt()
                voiceTimer.text = "正在听你说… ${seconds}s"
                if (seconds >= 60) {
                    finishVoice(skip = false)
                    return
                }
                mainHandler.postDelayed(this, 90)
            }
        }
        pollDetailRunnable = object : Runnable {
            override fun run() {
                if (!resumed) return
                if (currentSessionId != null && !loadingDetail) loadConversation(false)
                mainHandler.postDelayed(this, if (running) 1200L else 3000L)
            }
        }
        pollListRunnable = object : Runnable {
            override fun run() {
                if (!resumed) return
                refreshWorkspaces()
                mainHandler.postDelayed(this, 5000L)
            }
        }
    }

    private fun setupScrollFab() {
        val touchSlop = ViewConfiguration.get(this).scaledTouchSlop.toFloat()
        var downX = 0f
        var downY = 0f
        var startTx = 0f
        var startTy = 0f
        var dragging = false
        scrollFab.setOnClickListener {
            nearBottom = true
            scrollToBottom(true)
        }
        scrollFab.setOnTouchListener { view, event ->
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    downX = event.rawX
                    downY = event.rawY
                    startTx = view.translationX
                    startTy = view.translationY
                    dragging = false
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = event.rawX - downX
                    val dy = event.rawY - downY
                    if (!dragging && Math.hypot(dx.toDouble(), dy.toDouble()) > touchSlop) {
                        dragging = true
                    }
                    if (dragging) {
                        val parent = view.parent as? ViewGroup
                        if (parent != null) {
                            val minTx = -view.left.toFloat()
                            val maxTx = (parent.width - view.right).toFloat()
                            val minTy = -view.top.toFloat()
                            val maxTy = (parent.height - view.bottom).toFloat()
                            view.translationX = (startTx + dx).coerceIn(minTx, maxTx)
                            view.translationY = (startTy + dy).coerceIn(minTy, maxTy)
                        }
                    }
                    true
                }
                MotionEvent.ACTION_UP -> {
                    if (!dragging) view.performClick()
                    true
                }
                MotionEvent.ACTION_CANCEL -> true
                else -> true
            }
        }
    }

    private fun setupDrawer() {
        drawerRoot.addDrawerListener(object : DrawerLayout.SimpleDrawerListener() {
            override fun onDrawerOpened(drawerView: View) {
                refreshWorkspaces()
            }
        })
    }

    override fun onResume() {
        super.onResume()
        resumed = true
        if (!store.paired) {
            val next = Intent(this, PairingActivity::class.java).addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK,
            )
            startActivity(next)
            overridePendingTransition(0, 0)
            finish()
            return
        }
        refreshWorkspaces()
        startPolling()
        if (currentSessionId != null) loadConversation(false)
    }

    override fun onPause() {
        resumed = false
        stopPolling()
        cancelVoicePreview()
        if (voiceRecording) cancelVoiceSilently()
        speaker.stop()
        super.onPause()
    }

    override fun onDestroy() {
        stopPolling()
        mainHandler.removeCallbacksAndMessages(null)
        speaker.onState = null
        speaker.shutdown()
        recorder.release()
        super.onDestroy()
    }

    @Deprecated("Back handling is kept explicit for the custom drawer.")
    override fun onBackPressed() {
        if (drawerRoot.isDrawerOpen(Gravity.START)) {
            drawerRoot.closeDrawer(Gravity.START)
        } else {
            super.onBackPressed()
        }
    }

    private fun startPolling() {
        stopPolling()
        mainHandler.postDelayed(pollDetailRunnable, 3000L)
        mainHandler.postDelayed(pollListRunnable, 5000L)
    }

    private fun stopPolling() {
        mainHandler.removeCallbacks(pollDetailRunnable)
        mainHandler.removeCallbacks(pollListRunnable)
    }

    private fun refreshWorkspaces() {
        if (workspaceInFlight) return
        if (store.host.isBlank()) return
        workspaceInFlight = true
        app.io.execute {
            val result = runCatching { newGateway().workspaces() }
            var cached: WorkspaceSnapshot? = null
            var cachedAt: Long? = null
            if (result.isFailure) {
                cachedAt = app.cache.savedAt(CacheStore.WORKSPACES_KEY)
                cached = app.cache.read(CacheStore.WORKSPACES_KEY)?.let { raw ->
                    runCatching { Gateway.parseWorkspaces(raw) }.getOrNull()
                }
            }
            mainHandler.post {
                workspaceInFlight = false
                if (isFinishing || isDestroyed) return@post
                result.onSuccess { snap ->
                    offline = false
                    lastSyncAt = System.currentTimeMillis()
                    applySnapshot(snap)
                    updateConnectionBar()
                }.onFailure {
                    if (cached != null) {
                        offline = true
                        cacheSavedAt = cachedAt ?: 0L
                        applySnapshot(cached)
                    } else {
                        offline = true
                    }
                    updateConnectionBar()
                }
            }
        }
    }

    private fun applySnapshot(next: WorkspaceSnapshot) {
        snapshot = next
        rebuildDrawer()
        maybeRestoreLast()
        syncWatermarkFromSnapshot()
        if (debugOpenDrawer) {
            debugOpenDrawer = false
            mainHandler.postDelayed({
                if (!isFinishing && !isDestroyed) drawerRoot.openDrawer(Gravity.START)
            }, 700)
        }
    }

    private fun maybeRestoreLast() {
        if (currentSessionId != null || restoredLast) return
        restoredLast = true
        val targetId = pendingSessionId ?: store.lastSessionId() ?: return
        val targetTitle = pendingSessionTitle ?: store.lastSessionTitle()
        pendingSessionId = null
        pendingSessionTitle = null
        val snap = snapshot ?: return
        val found = (snap.sessions + snap.archivedSessions).firstOrNull { it.id == targetId }
        if (found != null) {
            selectSession(found)
        } else if (app.cache.detailSavedAt(targetId) != null) {
            selectSession(
                SessionSummary(
                    id = targetId,
                    title = targetTitle,
                    cwd = null,
                    createdAt = null,
                    live = false,
                    running = false,
                    lastSeq = null,
                    lastActivityAt = null,
                    lastReplyAt = null,
                ),
            )
        }
    }

    private fun rebuildDrawer() {
        val snap = snapshot
        if (snap == null) {
            drawerEmpty.visibility = View.VISIBLE
            sessionAdapter.submit(emptyList())
            return
        }
        val all = HashMap<String, SessionSummary>()
        for (session in snap.sessions) all[session.id] = session
        for (session in snap.archivedSessions) all[session.id] = session
        val pinnedIds = store.pinnedIds()
        val rows = ArrayList<SessionRow>()

        if (pinnedIds.isNotEmpty()) {
            val pinnedSessions = all.values
                .filter { pinnedIds.contains(it.id) }
                .sortedByDescending { it.lastReplyAt ?: it.lastActivityAt ?: 0L }
            if (pinnedSessions.isNotEmpty()) {
                rows.add(
                    SessionRow.Group(
                        key = PINNED_KEY,
                        title = "置顶",
                        sessions = pinnedSessions,
                        collapsed = store.isCollapsed(PINNED_KEY),
                        pinned = true,
                    ),
                )
            }
        }
        for (workspace in snap.workspaces) {
            val sessions = workspace.sessionIds
                .mapNotNull { all[it] }
                .filter { !pinnedIds.contains(it.id) && !snap.archived.contains(it.id) }
            if (sessions.isNotEmpty()) {
                rows.add(
                    SessionRow.Group(
                        key = workspace.id,
                        title = workspace.title,
                        sessions = sessions,
                        collapsed = store.isCollapsed(workspace.id),
                    ),
                )
            }
        }
        val ungrouped = snap.ungroupedSessionIds
            .mapNotNull { all[it] }
            .filter { !pinnedIds.contains(it.id) && !snap.archived.contains(it.id) }
        if (ungrouped.isNotEmpty()) {
            rows.add(
                SessionRow.Group(
                    key = UNGROUPED_KEY,
                    title = "未分组",
                    sessions = ungrouped,
                    collapsed = store.isCollapsed(UNGROUPED_KEY),
                ),
            )
        }
        val archived = snap.archivedSessions.filter { !pinnedIds.contains(it.id) }
        if (archived.isNotEmpty()) {
            rows.add(
                SessionRow.Group(
                    key = ARCHIVED_KEY,
                    title = "已归档",
                    sessions = archived,
                    collapsed = store.isCollapsed(ARCHIVED_KEY),
                    archived = true,
                ),
            )
        }
        drawerEmpty.visibility = if (rows.isEmpty()) View.VISIBLE else View.GONE
        sessionAdapter.submit(rows)
    }

    private fun selectSession(session: SessionSummary) {
        if (session.id == currentSessionId) {
            drawerRoot.closeDrawers()
            loadConversation(false)
            return
        }
        loadTicket += 1
        currentSessionId = session.id
        currentTitle = session.title
        openedActivityAt = session.lastActivityAt ?: 0L
        lastSeq = null
        currentDetail = null
        running = session.running
        nearBottom = true
        loadingDetail = true
        scrollFab.translationX = 0f
        scrollFab.translationY = 0f
        adapter.clear()
        adapter.sessionId = session.id
        inputEdit.text?.clear()
        store.saveLastSession(session.id, session.title)
        updateTitle()
        updateSendButton()
        updateEmptyState()
        updateStateBar()
        updateConnectionBar()
        sessionAdapter.notifyDataSetChanged()
        drawerRoot.closeDrawers()
        loadConversation(true)
    }

    private fun loadConversation(full: Boolean) {
        val id = currentSessionId ?: return
        val ticket = ++loadTicket
        if (full) {
            loadingDetail = true
            currentDetail = null
            lastSeq = null
            adapter.clear()
            updateEmptyState()
            updateStateBar()
        }
        val since = if (full) null else lastSeq
        app.io.execute {
            val result = runCatching { newGateway().session(id, since, true) }
            var cached: SessionDetail? = null
            var cachedAt: Long? = null
            if (result.isFailure && full) {
                cachedAt = app.cache.detailSavedAt(id)
                cached = app.cache.readDetail(id)?.let { raw ->
                    runCatching { Gateway.parseDetail(raw) }.getOrNull()
                }
            }
            mainHandler.post {
                if (ticket != loadTicket || id != currentSessionId || isFinishing || isDestroyed) return@post
                result.onSuccess { detail ->
                    loadingDetail = false
                    offline = false
                    lastSyncAt = System.currentTimeMillis()
                    applyDetail(detail, full)
                }.onFailure { error ->
                    loadingDetail = false
                    if (cached != null) {
                        offline = true
                        cacheSavedAt = cachedAt ?: 0L
                        applyDetail(cached, true)
                    } else if (full) {
                        offline = true
                        currentDetail = null
                        adapter.clear()
                        updateEmptyState()
                        emptyView.text = "读不到会话：${Ui.humanMessage(error)}"
                        emptyView.visibility = View.VISIBLE
                        loadingSpinner.visibility = View.GONE
                        updateStateBar()
                        updateConnectionBar()
                    } else {
                        offline = true
                        if (lastSyncAt > 0L) cacheSavedAt = lastSyncAt
                        updateStateBar()
                        updateConnectionBar()
                    }
                }
            }
        }
    }

    private fun applyDetail(detail: SessionDetail, full: Boolean) {
        val id = currentSessionId ?: return
        val follow = !messagesList.canScrollVertically(1)
        if (full) adapter.show(detail.messages) else adapter.apply(detail.messages)
        currentDetail = detail
        if (detail.lastSeq != null) {
            lastSeq = detail.lastSeq
        } else if (full) {
            lastSeq = null
        }
        running = detail.running
        val title = detail.session.title?.takeIf { it.isNotBlank() }
        if (title != null && title != currentTitle) {
            currentTitle = title
            store.saveLastSession(id, title)
        }
        updateTitle()
        updateSendButton()
        updateEmptyState()
        updateStateBar()
        updateConnectionBar()
        nearBottom = follow
        if (follow) {
            scrollToBottom(false)
            markSeenForCurrent()
        }
    }

    private fun updateTitle() {
        toolbar.title = when {
            currentSessionId == null -> "DSH 随身"
            currentTitle.isNullOrBlank() -> "未命名会话"
            else -> currentTitle
        }
    }

    private fun updateEmptyState() {
        if (currentSessionId == null) {
            emptyView.text = "从左侧选择一个会话\n也可以先在电脑上开始对话"
            emptyView.visibility = View.VISIBLE
            loadingSpinner.visibility = View.GONE
            inputBar.visibility = View.GONE
            scrollFab.visibility = View.GONE
            stateBar.visibility = View.GONE
            return
        }
        inputBar.visibility = View.VISIBLE
        scrollFab.visibility = View.VISIBLE
        if (loadingDetail && adapter.itemCount == 0) {
            emptyView.visibility = View.GONE
            loadingSpinner.visibility = View.VISIBLE
        } else if (adapter.itemCount == 0) {
            emptyView.text = "这个会话还没有消息"
            emptyView.visibility = View.VISIBLE
            loadingSpinner.visibility = View.GONE
        } else {
            emptyView.visibility = View.GONE
            loadingSpinner.visibility = View.GONE
        }
    }

    private fun updateStateBar() {
        if (currentSessionId == null) {
            stateBar.visibility = View.GONE
            return
        }
        val parts = ArrayList<String>()
        if (loadingDetail) parts.add("加载中…")
        if (running) parts.add("正在运行…")
        val queued = currentDetail?.queued?.size ?: 0
        if (queued > 0) parts.add("排队中 $queued 条（等当前回复结束）")
        if (parts.isEmpty()) {
            stateBar.visibility = View.GONE
        } else {
            stateBar.text = parts.joinToString(" · ")
            stateBar.visibility = View.VISIBLE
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

    private fun updateConnectionBar() {
        val host = store.host
        if (host.isBlank()) {
            connectionBar.text = "未连接"
            return
        }
        val hostText = host.removePrefix("http://").removePrefix("https://")
        val state = when {
            offline && cacheSavedAt > 0L -> "离线（缓存 ${Ui.relativeAge(cacheSavedAt)}）"
            offline -> "连接失败"
            lastSyncAt > 0L -> "已同步"
            else -> "连接中…"
        }
        connectionBar.text = "${Ui.connectionOf(host)} · $hostText · $state"
    }

    private fun markSeenForCurrent() {
        val id = currentSessionId ?: return
        if (currentDetail == null || !nearBottom) return
        val watermark = maxOf(openedActivityAt, adapter.lastMessageTime())
        if (store.markSeen(id, watermark)) rebuildDrawer()
    }

    private fun syncWatermarkFromSnapshot() {
        val id = currentSessionId ?: return
        if (currentDetail == null || !nearBottom) return
        val snap = snapshot ?: return
        val summary = snap.sessions.firstOrNull { it.id == id }
            ?: snap.archivedSessions.firstOrNull { it.id == id }
            ?: return
        val watermark = maxOf(openedActivityAt, adapter.lastMessageTime(), summary.lastActivityAt ?: 0L)
        if (store.markSeen(id, watermark)) rebuildDrawer()
    }

    private fun scrollToBottom(smooth: Boolean) {
        messagesList.post {
            val count = adapter.itemCount
            if (count == 0) return@post
            if (smooth) messagesList.smoothScrollToPosition(count - 1)
            else messagesList.scrollToPosition(count - 1)
        }
    }

    private fun onSendClicked() {
        val id = currentSessionId ?: return
        val text = inputEdit.text?.toString()?.trim().orEmpty()
        if (text.isEmpty()) {
            if (running) cancelCurrent()
            return
        }
        if (sendInFlight) return
        sendInFlight = true
        val mode = if (running) "queue" else "steer"
        app.io.execute {
            val result = runCatching { newGateway().send(id, text, mode) }
            mainHandler.post {
                sendInFlight = false
                if (isFinishing || isDestroyed) return@post
                result.onSuccess {
                    if (currentSessionId == id) {
                        if (inputEdit.text?.toString()?.trim() == text) inputEdit.text?.clear()
                        val follow = !messagesList.canScrollVertically(1)
                        adapter.addLocal("user", text)
                        if (follow) {
                            nearBottom = true
                            scrollToBottom(false)
                        }
                        loadConversation(false)
                    } else {
                        Ui.toast(this, "消息已发送到原会话。")
                    }
                }.onFailure { error ->
                    Ui.toast(this, Ui.humanMessage(error))
                }
            }
        }
    }

    private fun cancelCurrent() {
        val id = currentSessionId ?: return
        app.io.execute {
            val result = runCatching { newGateway().cancel(id) }
            mainHandler.post {
                if (isFinishing || isDestroyed) return@post
                result.onSuccess {
                    Ui.toast(this, "已请求停止。")
                    loadConversation(false)
                }.onFailure { error ->
                    Ui.toast(this, Ui.humanMessage(error))
                }
            }
        }
    }

    private fun showSessionActions(session: SessionSummary) {
        val pinned = store.isPinned(session.id)
        val items = listOf(if (pinned) "取消置顶" else "置顶", "重命名", "归档")
        val listAdapter = object : ArrayAdapter<String>(
            this,
            android.R.layout.simple_list_item_1,
            items,
        ) {
            override fun getView(position: Int, convertView: View?, parent: ViewGroup): View {
                val view = super.getView(position, convertView, parent)
                if (view is TextView) {
                    view.setTextColor(
                        ContextCompat.getColor(
                            this@SessionsActivity,
                            if (position == 2) R.color.red else R.color.text,
                        ),
                    )
                    view.textSize = 16f
                }
                return view
            }
        }
        MaterialAlertDialogBuilder(this)
            .setTitle(session.title?.takeIf { it.isNotBlank() } ?: "会话")
            .setAdapter(listAdapter) { _, which ->
                when (which) {
                    0 -> {
                        val next = !store.isPinned(session.id)
                        store.setPinned(session.id, next)
                        rebuildDrawer()
                        Ui.toast(this, if (next) "已置顶。" else "已取消置顶。")
                    }
                    1 -> promptRename(session)
                    2 -> confirmArchive(session)
                }
            }
            .show()
    }

    private fun promptRename(session: SessionSummary) {
        val edit = EditText(this).apply {
            inputType = InputType.TYPE_CLASS_TEXT
            setSingleLine(true)
            setText(session.title.orEmpty())
            setSelection(text.length)
        }
        val container = FrameLayout(this).apply {
            setPadding(Ui.dp(context, 22), Ui.dp(context, 8), Ui.dp(context, 22), 0)
            addView(edit, FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ))
        }
        MaterialAlertDialogBuilder(this)
            .setTitle("重命名")
            .setView(container)
            .setPositiveButton("保存") { _, _ ->
                val title = edit.text?.toString()?.trim().orEmpty()
                if (title.isEmpty()) {
                    Ui.toast(this, "标题不能为空。")
                } else {
                    renameSession(session.id, title)
                }
            }
            .setNegativeButton("取消", null)
            .show()
    }

    private fun renameSession(id: String, title: String) {
        app.io.execute {
            val result = runCatching { newGateway().rename(id, title) }
            mainHandler.post {
                if (isFinishing || isDestroyed) return@post
                result.onSuccess { newTitle ->
                    val accepted = newTitle.ifBlank { title }
                    if (currentSessionId == id) {
                        currentTitle = accepted
                        updateTitle()
                        store.saveLastSession(id, accepted)
                    }
                    rebuildDrawer()
                    refreshWorkspaces()
                    Ui.toast(this, "已重命名。")
                }.onFailure { error ->
                    Ui.toast(this, Ui.humanMessage(error))
                }
            }
        }
    }

    private fun confirmArchive(session: SessionSummary) {
        val dialog = MaterialAlertDialogBuilder(this)
            .setTitle("归档会话？")
            .setMessage("归档后手机和桌面端都会隐藏这个会话，桌面端可以取消归档。")
            .setPositiveButton("归档") { _, _ -> archiveSession(session.id) }
            .setNegativeButton("取消", null)
            .show()
        dialog.getButton(AlertDialog.BUTTON_POSITIVE)?.setTextColor(
            ContextCompat.getColor(this, R.color.red),
        )
    }

    private fun archiveSession(id: String) {
        app.io.execute {
            val result = runCatching { newGateway().archive(id) }
            mainHandler.post {
                if (isFinishing || isDestroyed) return@post
                result.onSuccess {
                    refreshWorkspaces()
                    Ui.toast(this, "已归档。")
                }.onFailure { error ->
                    Ui.toast(this, Ui.humanMessage(error))
                }
            }
        }
    }

    private fun showImage(image: MessageImage) {
        val id = currentSessionId ?: return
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
            indeterminateTintList = ContextCompat.getColorStateList(this@SessionsActivity, R.color.primary)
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
        ImageLoader.fetch(image, id, imageFetch) { bitmap ->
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

    private fun speakMessage(message: ChatMessage) {
        if (message.text.isBlank()) return
        val key = message.seq.toString()
        if (speakingKey == key) {
            speaker.stop()
            speakingKey = null
            adapter.setSpeakingKey(null)
            return
        }
        speaker.stop()
        speakingKey = key
        adapter.setSpeakingKey(key)
        speaker.speak(message.text)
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

    private fun handleInputTouch(event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                touchDownRawY = event.rawY
                return false
            }
            MotionEvent.ACTION_MOVE -> {
                if (!voiceRecording) return false
                val cancelled = touchDownRawY - event.rawY > Ui.dp(this, 72)
                if (cancelled != voiceCancelled) {
                    voiceCancelled = cancelled
                    updateVoiceCancelState(cancelled)
                }
                return true
            }
            MotionEvent.ACTION_UP -> {
                if (voiceRecording) {
                    val skip = voiceCancelled
                    finishVoice(skip)
                    return true
                }
                return false
            }
            MotionEvent.ACTION_CANCEL -> {
                if (voiceRecording) {
                    finishVoice(true)
                    return true
                }
                return false
            }
        }
        return false
    }

    private fun startVoiceRecording() {
        if (voiceRecording) return
        cancelVoicePreview()
        val started = runCatching { recorder.start() }.isSuccess
        if (!started) {
            Ui.toast(this, "无法开始录音，请检查麦克风。")
            return
        }
        voiceRecording = true
        voiceCancelled = false
        voiceStartedAt = SystemClock.elapsedRealtime()
        showVoiceOverlay()
        voiceTimer.text = "正在听你说… 0s"
        updateVoiceCancelState(false)
        startVoicePulse()
        updateVoiceBars(0f)
        mainHandler.postDelayed(voiceTickRunnable, 90)
    }

    private fun finishVoice(skip: Boolean) {
        if (!voiceRecording) return
        voiceRecording = false
        mainHandler.removeCallbacks(voiceTickRunnable)
        stopVoicePulse()
        hideVoiceOverlay()
        updateVoiceCancelState(false)
        if (!skip) setInputBusy(true)
        val id = currentSessionId
        app.io.execute {
            val wave = runCatching { recorder.stop() }.getOrDefault(ByteArray(0))
            if (skip || wave.size <= 44) {
                mainHandler.post {
                    if (isFinishing || isDestroyed) return@post
                    setInputBusy(false)
                    if (!skip) Ui.toast(this, "没有录到声音。")
                }
                return@execute
            }
            val result = runCatching { newGateway().transcribe(wave) }
            mainHandler.post {
                if (isFinishing || isDestroyed) return@post
                setInputBusy(false)
                result.onSuccess { transcript ->
                    if (currentSessionId == id && transcript.text.isNotBlank()) {
                        appendToInput(transcript.text)
                    }
                }.onFailure { error ->
                    Ui.toast(this, Ui.humanMessage(error))
                }
            }
        }
    }

    private fun cancelVoiceSilently() {
        if (!voiceRecording) return
        voiceRecording = false
        mainHandler.removeCallbacks(voiceTickRunnable)
        stopVoicePulse()
        hideVoiceOverlay()
        updateVoiceCancelState(false)
        setInputBusy(false)
        app.io.execute { runCatching { recorder.stop() } }
    }

    private fun setInputBusy(busy: Boolean) {
        inputBusy = busy
        inputEdit.isEnabled = !busy
        inputEdit.hint = if (busy) "正在识别语音…" else "发消息…"
        sendButton.isEnabled = !busy
    }

    private fun appendToInput(text: String) {
        val current = inputEdit.text?.toString().orEmpty()
        val next = if (current.isBlank()) text else "$current $text"
        inputEdit.setText(next)
        inputEdit.setSelection(next.length)
    }

    private fun showVoiceOverlay() {
        voiceOverlay.animate().cancel()
        voiceOverlay.alpha = 1f
        voiceOverlay.visibility = View.VISIBLE
        voicePanel.animate().cancel()
        voicePanel.alpha = 0f
        voicePanel.scaleX = 1f
        voicePanel.scaleY = 1f
        voicePanel.translationY = Ui.dp(this, 24).toFloat()
        voicePanel.animate()
            .alpha(1f)
            .translationY(0f)
            .setDuration(180)
            .setInterpolator(DecelerateInterpolator())
            .start()
        voiceCancel.visibility = View.GONE
    }

    private fun hideVoiceOverlay() {
        if (voiceOverlay.visibility != View.VISIBLE) return
        voiceOverlay.animate().cancel()
        voiceOverlay.animate()
            .alpha(0f)
            .setDuration(140)
            .withEndAction {
                voiceOverlay.visibility = View.GONE
                voiceOverlay.alpha = 1f
                voicePanel.alpha = 1f
                voicePanel.scaleX = 1f
                voicePanel.scaleY = 1f
                voicePanel.translationY = 0f
            }
            .start()
    }

    private fun updateVoiceCancelState(cancelled: Boolean) {
        voiceCancel.visibility = if (cancelled) View.VISIBLE else View.GONE
        if (voiceOverlay.visibility == View.VISIBLE) {
            val scale = if (cancelled) 0.97f else 1f
            voicePanel.animate().scaleX(scale).scaleY(scale).setDuration(120).start()
        }
    }

    private fun startVoicePulse() {
        stopVoicePulse()
        val scaleX = ObjectAnimator.ofFloat(voicePulse, View.SCALE_X, 1f, 1.35f)
        val scaleY = ObjectAnimator.ofFloat(voicePulse, View.SCALE_Y, 1f, 1.35f)
        val alpha = ObjectAnimator.ofFloat(voicePulse, View.ALPHA, 0.35f, 0.08f)
        for (animator in listOf(scaleX, scaleY, alpha)) {
            animator.duration = 1100
            animator.repeatCount = ValueAnimator.INFINITE
            animator.repeatMode = ValueAnimator.REVERSE
            animator.interpolator = AccelerateDecelerateInterpolator()
            animator.start()
            pulseAnimators.add(animator)
        }
    }

    private fun stopVoicePulse() {
        for (animator in pulseAnimators) animator.cancel()
        pulseAnimators.clear()
        voicePulse.scaleX = 1f
        voicePulse.scaleY = 1f
        voicePulse.alpha = 0.22f
    }

    private fun updateVoiceBars(level: Float) {
        val factors = floatArrayOf(0.55f, 0.8f, 1f, 0.8f, 0.55f)
        val minHeight = Ui.dp(this, 6)
        val maxHeight = Ui.dp(this, 26)
        for (index in voiceBars.indices) {
            val bar = voiceBars[index]
            val layoutParams = bar.layoutParams
            layoutParams.height = (minHeight + (maxHeight - minHeight) * level * factors[index]).toInt()
                .coerceAtLeast(Ui.dp(this, 4))
            bar.layoutParams = layoutParams
        }
    }

    private fun showVoicePreview() {
        if (voiceRecording || isFinishing || isDestroyed) return
        showVoiceOverlay()
        voiceTimer.text = "正在听你说… 2s"
        updateVoiceCancelState(false)
        startVoicePulse()
        updateVoiceBars(0.75f)
        val runnable = Runnable {
            voicePreviewRunnable = null
            if (!voiceRecording) {
                stopVoicePulse()
                hideVoiceOverlay()
            }
        }
        voicePreviewRunnable = runnable
        mainHandler.postDelayed(runnable, 2200)
    }

    private fun cancelVoicePreview() {
        val runnable = voicePreviewRunnable
        voicePreviewRunnable = null
        if (runnable != null) mainHandler.removeCallbacks(runnable)
        stopVoicePulse()
        if (!voiceRecording) hideVoiceOverlay()
    }

    companion object {
        private const val PINNED_KEY = "__pinned__"
        private const val UNGROUPED_KEY = "__ungrouped__"
        private const val ARCHIVED_KEY = "__archived__"
    }
}
