import { SkillReplaySession } from '../../src/renderer/state/skillReplaySession';

test('returning to a clip or sequence occurrence starts its main play, not a previous replay', () => {
  const session = new SkillReplaySession();
  expect(session.enter('clip:A')).toBe(false);
  session.start('clip:A');
  expect(session.enter('clip:A')).toBe(true);
  expect(session.enter('clip:B')).toBe(false);
  expect(session.enter('clip:A')).toBe(false);
  session.start('sequence:0');
  expect(session.enter('sequence:0')).toBe(true);
  expect(session.enter('sequence:1')).toBe(false);
  expect(session.enter('sequence:0')).toBe(false);
});

test('arming another tool cancels replay and a later explicit Watch can start it again', () => {
  const session = new SkillReplaySession();
  session.start('clip:A');
  expect(session.enter('clip:A', false)).toBe(false);
  expect(session.enter('clip:A', true)).toBe(false);
  session.start('clip:A');
  expect(session.enter('clip:A')).toBe(true);
});
