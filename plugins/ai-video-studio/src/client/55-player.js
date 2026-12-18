/* ── timeline player ───────────────────────────────────────────────────
 * Inline preview player shown above the timeline whenever at least one shot
 * has an active video. The timeline/ruler is the scrubber: this component
 * only renders the stage, custom controls, and the <video> element, and syncs
 * currentTime / play / pause / mute imperatively from workspace state.
 * Workspace owns playhead, playing and muted; the component owns the media
 * element (no native progress bar / no auto-play on mount).
 */
function TimelinePlayer({
  t,
  segments,
  segment,
  info,
  video,
  keyframe,
  playheadSec,
  totalDuration,
  playing,
  muted,
  error,
  locked,
  onTogglePlay,
  onPrev,
  onNext,
  onToggleMute,
  onTimeUpdate,
  onEnded,
  onVideoError,
}) {
  const videoRef = useRef(null);
  const shot = segment ? segment.shot : null;
  const index = segment ? segment.index : 0;
  const segmentStart = segment ? segment.start : 0;
  const segmentDuration = segment ? segment.duration : 0;
  const videoUrl = video ? generationVideoUrl(video) : '';
  const videoId = video ? video.id : '';
  const showVideo = Boolean(video && videoUrl);
  const title = shot ? (shot.title || '').trim() || t('shotUntitled') : '';
  const mode = info ? info.mode : 'fixed';
  const videoModel = video && video.model ? video.model : '';
  const keyframeUrl = keyframe ? generationImageUrl(keyframe) : '';

  useEffect(() => {
    const node = videoRef.current;
    if (!node) return;
    if (!videoId || !videoUrl) {
      try {
        if (typeof node.pause === 'function') node.pause();
      } catch {
        /* ignore */
      }
      return;
    }
    // Absolute offset inside the current shot's effective duration. When the
    // media element reports a shorter duration (metadata fallback) clamp the
    // seek target so it never lands past the end.
    const offset = Math.max(0, Math.min(segmentDuration, playheadSec - segmentStart));
    const mediaDuration = Number.isFinite(node.duration) && node.duration > 0 ? node.duration : null;
    const desired = mediaDuration !== null ? Math.min(offset, Math.max(0, mediaDuration - 0.05)) : offset;
    if (Number.isFinite(node.currentTime) && Math.abs(node.currentTime - desired) > 0.15) {
      try {
        node.currentTime = desired;
      } catch {
        /* metadata may not be ready yet; onLoadedMetadata re-syncs */
      }
    }
    if ('muted' in node) node.muted = Boolean(muted);
    if (playing) {
      if (node.paused) {
        try {
          const result = node.play();
          if (result && typeof result.catch === 'function') result.catch(() => {});
        } catch {
          /* ignore autoplay rejections; user can press play again */
        }
      }
    } else if (!node.paused) {
      try {
        node.pause();
      } catch {
        /* ignore */
      }
    }
  }, [videoId, videoUrl, segmentStart, segmentDuration, playheadSec, playing, muted]);

  const applyLoadedMetadata = (event) => {
    const node = event && event.currentTarget ? event.currentTarget : videoRef.current;
    if (!node || !videoId) return;
    const offset = Math.max(0, Math.min(segmentDuration, playheadSec - segmentStart));
    const mediaDuration = Number.isFinite(node.duration) && node.duration > 0 ? node.duration : null;
    const desired = mediaDuration !== null ? Math.min(offset, Math.max(0, mediaDuration - 0.05)) : offset;
    try {
      node.currentTime = desired;
    } catch {
      /* ignore */
    }
    if (playing) {
      try {
        const result = node.play();
        if (result && typeof result.catch === 'function') result.catch(() => {});
      } catch {
        /* ignore */
      }
    }
  };

  if (!segment || !shot) return null;

  return h(
    'div',
    { className: 'avs-tplayer' + (locked ? ' is-locked' : ''), role: 'region', 'aria-label': t('playerAria'), 'aria-busy': locked ? 'true' : undefined },
    h(
      'div',
      { className: 'avs-tplayer-main' },
      h(
        'div',
        { className: 'avs-tplayer-stage' + (showVideo ? '' : ' is-missing') },
        showVideo
          ? h('video', {
              key: video.id,
              ref: videoRef,
              className: 'avs-tplayer-video',
              src: videoUrl,
              poster: video.posterUrl || undefined,
              playsInline: true,
              preload: 'metadata',
              muted: Boolean(muted),
              onLoadedMetadata: applyLoadedMetadata,
              onTimeUpdate: (event) => {
                const current = Number(event && event.currentTarget ? event.currentTarget.currentTime : 0) || 0;
                // [start, end) belongs to this shot: an exact end timeupdate must
                // not move the playhead onto the next (possibly video-less) shot
                // before `ended` fires, otherwise the missing-shot effect would
                // stop playback and select the empty shot. Keep a tiny epsilon
                // inside this segment; `ended` advances/skips/stops cleanly.
                const clamped = Math.min(Math.max(current, 0), Math.max(0, segmentDuration - 0.001));
                onTimeUpdate(segmentStart + clamped, shot.id, video.id);
              },
              onEnded: () => onEnded(shot.id, video.id),
              onError: () => onVideoError(video.id),
            })
          : keyframeUrl
            ? h('img', { className: 'avs-tplayer-keyframe', src: keyframeUrl, alt: t('keyframePreviewLabel') })
            : h('span', { className: 'avs-tplayer-placeholder' }, h(Glyph, { name: 'film', size: 24 })),
        showVideo ? null : h('span', { className: 'avs-tplayer-missing-tag' }, t('playerMissingVideo')),
        error ? h('div', { className: 'avs-tplayer-error', role: 'alert' }, h(Glyph, { name: 'warning', size: 14 }), h('span', null, error)) : null,
      ),
      h(
        'div',
        { className: 'avs-tplayer-side' },
        h(
          'div',
          { className: 'avs-tplayer-head' },
          h('span', { className: 'avs-tplayer-index' }, String(index + 1).padStart(2, '0')),
          h('strong', { className: 'avs-tplayer-title', title }, title),
          h(Badge, { tone: 'brand' }, generationModeLabel(t, shot.generationMode)),
          h(Badge, { tone: mode === 'auto' ? 'warn' : 'idle' }, mode === 'auto' ? t('durationModeAutoShort') : t('durationModeFixedShort')),
        ),
        h(
          'div',
          { className: 'avs-tplayer-meta' },
          videoModel ? h('span', null, videoModel) : null,
          info && info.differs
            ? h('span', { className: 'avs-tplayer-dur is-diff' }, tr(t, 'planActualBadge', { actual: fmtSeconds(info.actual), planned: fmtSeconds(info.planned) }))
            : h('span', { className: 'avs-tplayer-dur' }, fmtSeconds(info ? info.effective : segmentDuration)),
          h('span', null, t('playerTimelineLabel') + ' ' + fmtSeconds(segmentDuration)),
        ),
        h(
          'div',
          { className: 'avs-tplayer-controls' },
          h(IconBtn, { name: 'chevronLeft', label: t('previousShot'), onClick: onPrev, disabled: index <= 0 || Boolean(locked) }),
          h(
            Btn,
            { variant: 'primary', size: 'sm', icon: playing ? 'pause' : 'play', onClick: onTogglePlay, disabled: Boolean(locked), title: playing ? t('playerPause') : t('playerPlay') },
            playing ? t('playerPause') : t('playerPlay'),
          ),
          h(IconBtn, { name: 'chevronRight', label: t('nextShot'), onClick: onNext, disabled: index >= segments.length - 1 || Boolean(locked) }),
          h('span', { className: 'avs-tplayer-time', 'aria-live': 'off' }, fmtClock(playheadSec) + ' / ' + fmtClock(totalDuration)),
          h('span', { className: 'avs-tplayer-spacer' }),
          h(
            Btn,
            { size: 'sm', variant: 'ghost', icon: 'audio', onClick: onToggleMute, disabled: Boolean(locked), title: muted ? t('playerUnmute') : t('playerMute') },
            muted ? t('playerUnmute') : t('playerMute'),
          ),
        ),
        h('p', { className: 'avs-hint avs-tplayer-hint' }, t('playerScrubHint')),
      ),
    ),
  );
}
