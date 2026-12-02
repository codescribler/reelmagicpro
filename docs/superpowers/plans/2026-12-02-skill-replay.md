# Skill replay

The original clip plays first, then appends a short replay of the marked skill. The replay covers 1.4 source seconds before and 1.2 seconds after the mark, clipped to the original clip. It eases toward a 2.2x crop around the clicked point and holds that framing through the action, with no synthetic circle or pullback. Speed eases from the original rate toward half speed; already slower clips retain their slow speed. A shared sampled time map drives preview, export timestamps, durations and music alignment.

In the clip editor, arm **Mark skill** to restart the clip at quarter speed, then left-click the picture at the moment and location of the action. The mark uses source time and source coordinates, including when the preview is zoomed. Capture pauses the video and restores its saved playback speed. Save one moment per clip; marking again replaces it. **Skill replay On/Off** preserves the saved mark. Escape cancels marking. Trimming past the marked frame suppresses the replay until that frame is restored.

Preview and exports (individual clips, sequences, standard and Instagram) use the same generated replay clip. Generated segments never enter the saved clip library. Slow-motion source sound is muted; music spans the presentation. Sequence durations and music alignment include the added replay.

Main Play starts the full original clip with its replay appended, including after replay-only preview or a pause. Watch replay remains the shortcut to the ending alone. Pause stops playback; the next main Play restarts the full presentation.

An enabled replay is part of the clip during Reel framing. The recording pass continues from the original into its replay and saves separate pan paths for the two sections, which can show different compositions of the same source frames. Replay framing uses an absolute source-time anchor so trimming can rebase it without losing it. Off/On retains the framing; marking a different skill releases the old replay pan for the new camera move. Reframing after a trim replaces the prior timing baseline.

The main scrubber and Instagram preview show one output-time timeline covering both sections, including eased slow motion. A paused scrub can select either section without starting playback or advancing a sequence. Standard exports retain wide composition; Instagram exports apply the saved Reel framing to each section. Real FFmpeg tests check both exported duration and pixel positions with custom replay framing.

- [x] Test timing, camera framing, click mapping, trim/disable/persistence, and exported duration.
- [x] Implement shared replay derivation and marking state.
- [x] Add clip editor controls and left-click capture at quarter speed.
- [x] Append the replay in preview and all export paths.
- [x] Verify unit tests, integration exports, types, and build.

Independent review found replay phase retention on navigation and music-marker clock issues during replay edits. Added a tested playback session and source-frame music mapping, including recoverable Off/On anchors. Browser interaction verification remains unavailable; real FFmpeg integration tests verify standard/Instagram replay framing and durations.
