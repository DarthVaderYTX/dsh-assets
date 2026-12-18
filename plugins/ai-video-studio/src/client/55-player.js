/* ── sequential preview ────────────────────────────────────────────────
 * Plays the active video of each shot in shot order. A shot without an
 * active video pauses the sequence with an explicit hint; nothing is faked.
 */
function SequentialPreviewModal({ t, shots, generations, startIndex, onClose }) {
  const count = Array.isArray(shots) ? shots.length : 0;
  const [index, setIndex] = useState(() => clampNumber(Math.round(Number(startIndex) || 0), 0, Math.max(0, count - 1)));
  const [ended, setEnded] = useState(false);
  const [videoError, setVideoError] = useState('');

  const current = count ? shots[clampNumber(index, 0, count - 1)] : null;
  const generation = current ? activeGeneration(generations, current.id, 'video') : null;
  const keyframe = current ? activeGeneration(generations, current.id, 'keyframe') : null;
  const videoUrl = generation ? generationVideoUrl(generation) : '';
  const generationId = generation ? generation.id : '';
  const hasVideo = (shot) => Boolean(activeGeneration(generations, shot.id, 'video'));

  useEffect(() => {
    setVideoError('');
  }, [index, generationId]);

  const jumpTo = (next) => {
    setEnded(false);
    setVideoError('');
    setIndex(clampNumber(next, 0, Math.max(0, count - 1)));
  };

  const advance = () => {
    setVideoError('');
    if (index + 1 < count) {
      setIndex(index + 1);
      setEnded(false);
    } else {
      setEnded(true);
    }
  };

  const currentTitle = current ? (current.title || '').trim() || t('shotUntitled') : '';

  return h(
    Modal,
    {
      title: t('playerTitle'),
      subtitle: count ? tr(t, 'playerSubtitle', { n: String(index + 1).padStart(2, '0'), total: count, title: currentTitle }) : undefined,
      size: 'wide',
      closeLabel: t('close'),
      onClose,
      footer: [
        h(
          'span',
          { key: 'hint', className: 'avs-modal-foot-note' },
          count ? tr(t, 'playerPosition', { n: String(index + 1).padStart(2, '0'), total: count }) : '',
        ),
        h(Btn, { key: 'restart', icon: 'refresh', onClick: () => jumpTo(0), disabled: count <= 1 && index === 0 && !ended }, t('playerRestart')),
        h(Btn, { key: 'close', variant: 'primary', onClick: onClose }, t('close')),
      ],
    },
    count
      ? h(
          'div',
          { className: 'avs-player' },
          h(
            'div',
            { className: 'avs-player-stage' },
            ended
              ? h(
                  'div',
                  { className: 'avs-player-message is-done' },
                  h('span', { className: 'avs-player-message-icon' }, h(Glyph, { name: 'check', size: 22 })),
                  h('strong', null, t('playerEndedTitle')),
                  h('p', { className: 'avs-hint' }, tr(t, 'playerEndedHint', { n: count })),
                  h(Btn, { variant: 'primary', icon: 'refresh', onClick: () => jumpTo(0) }, t('playerReplay')),
                )
              : !generation || !videoUrl
                ? h(
                    'div',
                    { className: 'avs-player-message is-missing', role: 'status' },
                    keyframe && generationImageUrl(keyframe)
                      ? h('img', { className: 'avs-player-keyframe', src: generationImageUrl(keyframe), alt: t('keyframePreviewLabel') })
                      : h('span', { className: 'avs-player-message-icon' }, h(Glyph, { name: 'film', size: 24 })),
                    h('strong', null, tr(t, 'playerMissingTitle', { n: String(index + 1).padStart(2, '0') })),
                    h('p', { className: 'avs-hint' }, keyframe ? t('playerMissingKeyframeOnly') : t('playerMissingHint')),
                    h(
                      'div',
                      { className: 'avs-player-message-actions' },
                      h(Btn, { variant: 'primary', icon: 'chevronRight', onClick: advance }, t('playerSkipShot')),
                      h(Btn, { icon: 'close', onClick: onClose }, t('close')),
                    ),
                  )
                : h(
                    'div',
                    { className: 'avs-player-video-wrap' },
                    h('video', {
                      key: generation.id + ':' + index,
                      className: 'avs-player-video',
                      controls: true,
                      autoPlay: true,
                      playsInline: true,
                      preload: 'metadata',
                      src: videoUrl,
                      poster: generation.posterUrl || undefined,
                      onEnded: advance,
                      onError: () => setVideoError(t('playerVideoError')),
                    }),
                    videoError
                      ? h(
                          'div',
                          { className: 'avs-player-video-error', role: 'alert' },
                          h(Glyph, { name: 'warning', size: 14 }),
                          h('span', null, videoError),
                          h(Btn, { size: 'sm', icon: 'chevronRight', onClick: advance }, t('playerSkipShot')),
                        )
                      : null,
                    h(
                      'div',
                      { className: 'avs-player-meta' },
                      h('span', { className: 'avs-hint' }, generation.mode === 'direct' ? t('modeDirect') : t('modeKeyframe')),
                      generation.model ? h('span', { className: 'avs-hint' }, generation.model) : null,
                      generation.params && generation.params.durationSec ? h('span', { className: 'avs-hint' }, generation.params.durationSec + 's') : null,
                      generation.params && generation.params.resolution ? h('span', { className: 'avs-hint' }, generation.params.resolution) : null,
                      h('span', { className: 'avs-hint' }, t('playerAutoAdvanceHint')),
                    ),
                  ),
          ),
          h(
            'div',
            { className: 'avs-player-strip', role: 'tablist', 'aria-label': t('playerStripLabel') },
            shots.map((shot, shotIndex) => {
              const ready = hasVideo(shot);
              const active = shotIndex === index && !ended;
              return h(
                'button',
                {
                  key: shot.id,
                  type: 'button',
                  role: 'tab',
                  'aria-selected': active ? 'true' : 'false',
                  className: 'avs-player-chip' + (active ? ' is-active' : '') + (ready ? ' is-ready' : ' is-missing'),
                  title: ready ? t('playerChipReady') : t('playerChipMissing'),
                  onClick: () => jumpTo(shotIndex),
                },
                h('span', { className: 'avs-player-chip-n' }, String(shotIndex + 1).padStart(2, '0')),
                h('span', { className: 'avs-player-chip-title' }, (shot.title || '').trim() || t('shotUntitled')),
                h('span', { className: 'avs-player-chip-dot', 'aria-hidden': 'true' }, ready ? h(Glyph, { name: 'check', size: 10 }) : h(Glyph, { name: 'warning', size: 10 })),
              );
            }),
          ),
          h('p', { className: 'avs-hint avs-player-note' }, t('playerNote')),
        )
      : h('div', { className: 'avs-hint' }, t('noShotsTitle')),
  );
}
