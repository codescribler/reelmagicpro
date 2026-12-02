import React from 'react';
import type { Clip } from '../../shared/types';
import { skillReplayRange } from '../../shared/skillReplay';
import { useProjectStore } from '../state/projectStore';

export function SkillMomentControls({ clip }: { clip: Clip }) {
  const armed = useProjectStore(s => s.skillMarkingClipId === clip.id);
  const arm = useProjectStore(s => s.armSkillMoment);
  const update = useProjectStore(s => s.updateClip);
  const watch = useProjectStore(s => s.watchSkillReplay);
  const moment = clip.skillMoment;
  return <section className="step" style={{ borderColor: armed ? 'var(--accent)' : undefined }}>
    <h3 className="step-title">✦ Skill replay <span className="step-optional">(optional)</span></h3>
    <p className="step-hint">Give a clever touch a second look. The full play is followed by a tight,
      replay that smoothly zooms into your marked point and eases into slow motion.</p>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
      <button aria-pressed={armed} className={armed ? 'primary' : undefined}
        onClick={() => arm(armed ? null : clip.id)}>
        {armed ? 'Cancel marking' : moment ? 'Re-mark skill' : 'Mark skill'}
      </button>
      {moment && <>
        <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <input type="checkbox" checked={moment.enabled}
            onChange={e => {
              if (!e.target.checked) arm(null);
              update(clip.id, { skillMoment: { ...moment, enabled: e.target.checked } });
            }} />
          Skill replay {moment.enabled ? 'On' : 'Off'}
        </label>
        <button disabled={!skillReplayRange(clip)} onClick={() => watch(clip.id)}>Watch replay</button>
        <button onClick={() => { arm(null); update(clip.id, { skillMoment: undefined }); }} title="Remove the saved skill moment">×</button>
      </>}
    </div>
    <div className="dim" role="status" style={{ fontSize: 11, marginTop: 8 }}>
      {armed ? 'Playing at ¼ speed. Left-click the picture where the skill happens. Esc cancels.'
        : moment ? `Marked at ${moment.time.toFixed(2)}s. ${moment.enabled ? 'Included in preview and export.' : 'Saved, but excluded from preview and export.'}`
        : 'Mark one moment per clip. Mark skill starts ¼-speed playback; left-click captures the exact time and position.'}
      {moment?.enabled && !skillReplayRange(clip) && ' This moment is outside the trimmed clip; extend the clip to include it.'}
    </div>
  </section>;
}
