package com.stepx.dshapp.data

data class SessionSummary(
    val id: String,
    val title: String?,
    val cwd: String?,
    val createdAt: Long?,
    val live: Boolean,
    val running: Boolean,
    val lastSeq: Long?,
    val lastActivityAt: Long?,
    val lastReplyAt: Long?,
)

data class ToolCall(
    val name: String,
    val count: Int,
)

data class ToolStep(
    val name: String,
    val args: String,
    val status: String,
    val result: String?,
    val ms: Long?,
) {
    val isRunning: Boolean get() = status == "running"
    val isError: Boolean get() = status == "error"
}

data class MessageImage(
    val attachmentId: String,
    val mediaType: String,
    val width: Int?,
    val height: Int?,
    val bytes: Int?,
)

data class ChatMessage(
    val seq: Long,
    val seqTo: Long,
    val time: Long?,
    val role: String,
    val text: String,
    val toolCalls: List<ToolCall> = emptyList(),
    val images: List<MessageImage> = emptyList(),
    val reasoning: String? = null,
    val steps: List<ToolStep> = emptyList(),
    val truncated: Boolean = false,
)

data class WorkspaceGroup(
    val id: String,
    val title: String,
    val sessionIds: List<String>,
)

data class WorkspaceSnapshot(
    val available: Boolean,
    val workspaces: List<WorkspaceGroup>,
    val archived: Set<String>,
    val sessions: List<SessionSummary>,
    val ungroupedSessionIds: List<String>,
    val archivedSessions: List<SessionSummary>,
)

data class SessionDetail(
    val session: SessionSummary,
    val messages: List<ChatMessage>,
    val lastSeq: Long?,
    val running: Boolean,
    val queued: List<QueuedMessage>,
)

data class QueuedMessage(
    val id: String,
    val text: String,
    val mode: String,
)

data class HealthInfo(
    val name: String,
    val version: String,
    val host: String,
    val paired: Boolean,
    val capabilities: Map<String, Boolean>,
)

data class PairResult(
    val token: String,
    val gatewayName: String,
    val gatewayVersion: String,
    val gatewayHost: String,
)

data class TranscribeResult(
    val text: String,
    val audioSeconds: Double,
    val inferenceSeconds: Double,
    val provider: String?,
)

data class SpeechInfo(
    val available: Boolean,
    val providerCount: Int,
)
