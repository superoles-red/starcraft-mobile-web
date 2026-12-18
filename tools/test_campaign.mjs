import assert from 'node:assert/strict';
import test from 'node:test';
import { campaignVictory, recoverImportedProgress, saveDetails } from '../site/game-files.js';

const one = 'terran/terran01', two = 'terran/terran02';
const progress = () => ({completed: [one], unlocked: [two]});
const load = value => recoverImportedProgress({
  analyzePath: () => ({exists: true}),
  readFile: () => new TextEncoder().encode(JSON.stringify({id: 'backup', progress: value})),
}, {});

test('victory records the engine destination and keeps it through backup metadata recovery', () => {
  const state = {completed: [], unlocked: []};
  campaignVictory(state, one, two);
  campaignVictory(state, one, two);
  assert.deepEqual(state, {...progress(), nextMission: two});
  assert.equal(saveDetails(null, load(state)).nextMission, two);
  assert.equal(saveDetails(null, load(state)).saveMission, '');
});

test('ambiguous legacy replay keeps both choices, a new replay keeps its own save', () => {
  const old = {...progress(), save: {id: one}};
  const both = saveDetails(null, load(old));
  assert.equal(both.nextMission, two);
  assert.equal(both.saveMission, one);
  const replay = saveDetails(null, load({...old, nextMission: null}));
  assert.equal(replay.nextMission, '');
  assert.equal(replay.saveMission, one);
});

test('legacy inference requires a single open mission in the same episode', () => {
  const state = progress();
  assert.equal(saveDetails(null, state).nextMission, two);
  assert.equal(saveDetails(null, {...state, save: {id: two}}).nextMission, '');
  assert.equal(saveDetails(null, {...state, save: {mapName: 'map.scx'}}).nextMission, '');
  assert.equal(saveDetails(null, {...state, unlocked: ['expterran/terran02']}).nextMission, '');
  assert.equal(saveDetails(null, {...state, unlocked: [two, 'terran/terran03']}).nextMission, '');
});

test('branches follow the supplied mission, self-loops and episode endings do not restart', () => {
  const state = progress();
  campaignVictory(state, 'expterran/terran04', 'expterran/terran05b');
  assert.equal(saveDetails(null, state).nextMission, 'expterran/terran05b');
  campaignVictory(state, two, two);
  assert.equal(saveDetails(null, state).nextMission, '');
  campaignVictory(state, 'expterran/terran08', '');
  assert.equal(saveDetails(null, load(state)).nextMission, '');
});
