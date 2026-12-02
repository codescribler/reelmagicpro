# Bookmark navigation and playback

**Goal:** Retain the selected player and list position across tab changes, and play the current bookmark list in order with an accurate active-row highlight.

**Approach:** Keep the bookmark panel mounted while the Clips tab is visible. Use a dedicated bookmark preview mode and a small media controller, following the existing preview modes. Play each bookmark from 5 seconds before to 10 seconds after its timestamp, clamped to the source. Play all uses the visible source/player list in its displayed order, starting at the current bookmark. Stop retains that starting point. Clicking a bookmark selects a new starting point. Playback stops at the final bookmark; ordinary preview navigation cancels the playlist. The 1 key toggles a star on the current playlist item; stars also have a row button and persist in project files.

**Implementation and checks:**

- [x] Add regression tests for list scoping, ordered playback, clamping, final stop, duplicate boundary events, loading, cancellation, and deleted bookmarks.
- [x] Add bookmark playback actions and a media controller without adding clips or changing project data.
- [x] Connect Preview and its transport to bookmark ranges; keep current bookmark identity independent of nearest-time highlighting.
- [x] Preserve the bookmark panel across tab changes; add Play all / Stop and accessible active-row marking.
- [x] Add tests for the extended playback window, Stop/Play starting point, star shortcuts, and star persistence.
- [x] Add Promote / C for the visible highlighted bookmark. Create a named clip from its playback window and retain the bookmark and ongoing playback. Persist the promoted clip link to prevent duplicates; allow promotion again after that clip is deleted.
- [x] Run focused tests, the unit suite, TypeScript, and the production build.
- [ ] Browser checks: blocked by browser launch failure and Computer Use URL verification. Temporary verification files removed.

Use the existing React, Zustand, TypeScript, and Jest setup. No dependencies required. Review source changes, user pauses, project switches, and bookmark edits during playback.
