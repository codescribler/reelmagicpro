/** A replay belongs to one visit to a clip or sequence occurrence. */
export class SkillReplaySession {
  private key: string | null = null;
  private replaying = false;

  enter(key: string, allowed = true): boolean {
    if (key !== this.key || !allowed) this.replaying = false;
    this.key = key;
    return this.replaying;
  }

  start(key: string): void {
    this.key = key;
    this.replaying = true;
  }
}
