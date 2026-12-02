type PlaybackState = { paused: boolean; ended: boolean; seeking: boolean };

/** Natural media end pauses the element; a paused seek must not start a tail. */
export class PlaybackIntent {
  private playing = false;
  onPlay(paused: boolean) { if (!paused) this.playing = true; }
  onPause(ended: boolean) { if (!ended) this.playing = false; }
  stop() { this.playing = false; }
  canAdvance(state: PlaybackState) {
    return this.playing && !state.seeking && (!state.paused || state.ended);
  }
}
