import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useProjectStore } from '../state/projectStore';
import { useSettings } from '../state/settings';
import { previewClock } from '../state/previewClock';
import { sourceColour } from '../lib/sourceColors';
import { usePlayerProfiles } from '../state/playerProfiles';
import { bookmarkRange, BOOKMARK_PLAYBACK_BEFORE_SECONDS, BOOKMARK_PLAYBACK_AFTER_SECONDS } from '../state/bookmarkPlayback';

function fmt(s: number): string {
  const m = Math.floor(s / 60);
  const sec = (s % 60).toFixed(1);
  return `${m}:${sec.padStart(4, '0')}`;
}

function findClosestId(list: { id: string; time: number }[], t: number): string | null {
  let bestId: string | null = null;
  let bestDist = Infinity;
  for (const item of list) {
    const d = Math.abs(item.time - t);
    if (d < bestDist) { bestId = item.id; bestDist = d; }
  }
  return bestId;
}

export function BookmarkList({ onManagePlayers, active = true }: { onManagePlayers?: () => void; active?: boolean }) {
  const project = useProjectStore(s => s.project);
  const activeSourceId = useProjectStore(s => s.activeSourceId);
  const addBookmark = useProjectStore(s => s.addBookmark);
  const updateBookmark = useProjectStore(s => s.updateBookmark);
  const deleteBookmark = useProjectStore(s => s.deleteBookmark);
  const requestSeek = useProjectStore(s => s.requestSeek);
  const previewMode = useProjectStore(s => s.previewMode);
  const playBookmarks = useProjectStore(s => s.playBookmarks);
  const bookmarkPlaybackStartId = useProjectStore(s => s.bookmarkPlaybackStartId);
  const setBookmarkPlaybackStart = useProjectStore(s => s.setBookmarkPlaybackStart);
  const setHighlightedBookmark = useProjectStore(s => s.setHighlightedBookmark);
  const promoteBookmarkToClip = useProjectStore(s => s.promoteBookmarkToClip);
  const rewindSeconds = useSettings(s => s.bookmarkRewindSeconds);
  const profiles = usePlayerProfiles(s => s.profiles);
  const [playerId, setPlayerId] = useState('');
  const players = useMemo(() => {
    const all = profiles.map(p => ({ ...p, removed: false }));
    for (const b of project?.bookmarks ?? []) {
      if (b.playerId && !all.some(p => p.id === b.playerId)) {
        all.push({ id: b.playerId, name: b.playerName || 'Removed player', shortcut: '', removed: true });
      }
    }
    return all;
  }, [profiles, project?.bookmarks]);
  const selectedPlayer = players.find(p => p.id === playerId);
  const selectedPlayerId = selectedPlayer?.id;
  const shortcut = selectedPlayer ? selectedPlayer.shortcut.toUpperCase() : 'B';

  // Sort by time AND filter to the active source. Bookmarks reference a
  // specific source's timeline, so showing another source's bookmarks
  // beside the active source's timeline would be misleading.
  const sorted = useMemo(() => {
    if (!project) return [];
    const primaryId = project.sources[0]?.id;
    return [...project.bookmarks]
      .filter(b => (b.sourceId ?? primaryId) === activeSourceId)
      .filter(b => b.playerId === selectedPlayerId)
      .sort((a, b) => a.time - b.time || a.createdAt - b.createdAt);
  }, [project?.bookmarks, project?.sources, activeSourceId, selectedPlayerId]);
  const multiSource = (project?.sources.length ?? 0) > 1;
  const playingId = previewMode.kind === 'bookmarks' ? previewMode.bookmarkIds[previewMode.index] : null;
  const canPlayAll = !!project && sorted.some(b => bookmarkRange(project, {
    kind: 'bookmarks', sourceId: activeSourceId ?? '', bookmarkIds: [b.id], index: 0,
    rewindSeconds: BOOKMARK_PLAYBACK_BEFORE_SECONDS,
  }));

  // Held in a ref so the rAF loop reads the latest list without restarting on
  // every bookmark change.
  const sortedRef = useRef(sorted);
  sortedRef.current = sorted;

  const [currentId, setCurrentId] = useState<string | null>(null);
  const startId = sorted.some(b => b.id === bookmarkPlaybackStartId) ? bookmarkPlaybackStartId : currentId;
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  useEffect(() => {
    setHighlightedBookmark(active ? playingId ?? startId : null);
    return () => setHighlightedBookmark(null);
  }, [active, playingId, startId, setHighlightedBookmark]);

  // Poll the (non-React) preview clock every animation frame and highlight
  // whichever bookmark is closest to the current playhead time. setState only
  // re-renders when the closest id actually changes, so this is cheap when
  // the playhead is between bookmarks or paused.
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    const tick = () => {
      const id = findClosestId(sortedRef.current, previewClock.currentTime);
      setCurrentId(prev => prev === id ? prev : id);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active]);

  // Keep the active playlist item visible without moving a manually browsed
  // list when the user returns from another tab.
  useEffect(() => {
    // Follow playlist transitions, but preserve manual browsing on tab return.
    if (!active || !playingId) return;
    const el = rowRefs.current.get(playingId);
    if (el) el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [playingId, active]);

  if (!project) return <div className="dim" style={{ padding: 12 }}>Open a video to begin</div>;

  function onAdd() {
    addBookmark(previewClock.currentTime, selectedPlayer);
  }

  function onSeek(id: string, time: number) {
    setBookmarkPlaybackStart(id);
    requestSeek(Math.max(0, time - rewindSeconds));
  }

  function stopPlayback() {
    const state = useProjectStore.getState();
    state.viewSource();
    state.requestPause();
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div style={{
        flex: '0 0 auto',
        padding: '12px 12px 8px 12px',
        borderBottom: '1px solid var(--border)',
        background: 'var(--panel)',
      }}>
        <div className="bookmark-player-controls">
          <select className="bookmark-player-select" aria-label="Bookmark list" value={selectedPlayerId ?? ''}
            onChange={e => {
              if (playingId) stopPlayback();
              setPlayerId(e.target.value);
            }}>
            <option value="">General bookmarks (B)</option>
            {players.map(p => <option key={p.id} value={p.id}>
              {p.name}{p.removed ? ' (profile removed)' : ` (${p.shortcut.toUpperCase()})`}
            </option>)}
          </select>
          {onManagePlayers && <button onClick={onManagePlayers}>Players…</button>}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span className="dim">{selectedPlayer?.name ?? 'General'} ({sorted.length})</span>
          <button
            disabled={!playingId && !canPlayAll}
            onClick={() => playingId ? stopPlayback() : playBookmarks(sorted.map(b => b.id), undefined, startId)}
            title={playingId ? 'Stop playing bookmarks'
              : `Play from the current bookmark to the end of this list, from ${BOOKMARK_PLAYBACK_BEFORE_SECONDS}s before to ${BOOKMARK_PLAYBACK_AFTER_SECONDS}s after each bookmark`}>
            {playingId ? '■ Stop' : '▶ Play all'}
          </button>
          <button
            onClick={onAdd}
            title={`Add a bookmark at the preview's current time${shortcut ? ` (shortcut: ${shortcut})` : ''}. Clicking a bookmark jumps ${rewindSeconds}s before it.`}>
            + Bookmark
          </button>
        </div>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 12 }}>
        {sorted.length === 0 ? (
          <div className="dim" style={{ fontSize: 12 }}>
            No bookmarks yet. {shortcut && <>Press <strong>{shortcut}</strong> while watching, or </>}click <strong>+ Bookmark</strong> to mark a moment{selectedPlayer ? ` for ${selectedPlayer.name}` : ''}.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {sorted.map(b => {
              const isCurrent = b.id === (playingId ?? startId);
              const promoted = !!b.promotedClipId && project.clips.some(c => c.id === b.promotedClipId);
              const stripeColour = sourceColour(project, b.sourceId);
              return (
                <div key={b.id}
                  aria-current={isCurrent ? 'true' : undefined}
                  tabIndex={0}
                  onClick={() => onSeek(b.id, b.time)}
                  onKeyDown={e => {
                    if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
                    e.preventDefault();
                    onSeek(b.id, b.time);
                  }}
                  ref={el => {
                    if (el) rowRefs.current.set(b.id, el);
                    else rowRefs.current.delete(b.id);
                  }}
                  style={{
                    position: 'relative',
                    cursor: 'pointer',
                    padding: '6px 8px 6px 12px',
                    borderRadius: 5,
                    background: isCurrent ? 'var(--accent-2)' : 'var(--panel-2)',
                    border: isCurrent ? '1px solid var(--accent)' : '1px solid var(--border)',
                    display: 'flex', alignItems: 'center', gap: 4,
                    transition: 'background-color 150ms ease, border-color 150ms ease, box-shadow 150ms ease',
                    boxShadow: isCurrent ? '0 0 0 1px rgba(109,209,13,0.25)' : 'none',
                    overflow: 'hidden',
                  }}>
                  {multiSource && (
                    <span aria-hidden="true" style={{
                      position: 'absolute', left: 0, top: 0, bottom: 0,
                      width: 4, background: stripeColour,
                    }} />
                  )}
                  <button
                    onClick={e => { e.stopPropagation(); playBookmarks([b.id]); }}
                    aria-label="Play bookmark"
                    title={`Play this bookmark (${BOOKMARK_PLAYBACK_BEFORE_SECONDS}s before to ${BOOKMARK_PLAYBACK_AFTER_SECONDS}s after)`}
                    style={{ flex: '0 0 auto' }}>
                    ▶
                  </button>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <input
                      type="text"
                      value={b.label ?? ''}
                      placeholder="(no label)"
                      onChange={e => updateBookmark(b.id, { label: e.target.value })}
                      style={{
                        width: '100%', background: 'transparent', color: 'var(--text)',
                        border: 'none', padding: 0, fontSize: 13,
                      }}
                    />
                    <div className="dim" style={{ fontSize: 11 }}>{fmt(b.time)}</div>
                  </div>
                  <button
                    disabled={promoted}
                    onClick={e => { e.stopPropagation(); promoteBookmarkToClip(b.id); }}
                    aria-label={promoted ? 'Bookmark promoted to clip' : 'Promote bookmark to clip'}
                    title={promoted ? 'Already promoted to a clip' : 'Promote to clip (C): 5s before to 10s after this bookmark'}
                    style={{
                      flex: '0 0 auto', width: 26, height: 26, padding: 0, fontSize: 16,
                      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    }}>
                    <span aria-hidden="true">{promoted ? '✓' : '↑'}</span>
                  </button>
                  <button
                    onClick={e => { e.stopPropagation(); updateBookmark(b.id, { starred: !b.starred }); }}
                    aria-label={b.starred ? 'Unstar bookmark' : 'Star bookmark'}
                    aria-pressed={!!b.starred}
                    title={b.starred ? 'Unstar bookmark (1 while playing)' : 'Star bookmark (1 while playing)'}
                    style={{ color: b.starred ? '#f2c14e' : 'var(--muted)', flex: '0 0 auto' }}>
                    {b.starred ? '★' : '☆'}
                  </button>
                  <button onClick={e => { e.stopPropagation(); deleteBookmark(b.id); }} title="Delete bookmark">×</button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
