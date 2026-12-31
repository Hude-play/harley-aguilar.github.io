import { SCENE_LAYERS, floorOf, roomFloors, floorScene, wallContains, movementBarriers, overlapInterval, SCENE_GEOMETRY_LIMITS } from "./model.mjs";
import { SceneError } from "./actions.mjs";

const journalLimit = 24;
const journalBytes = 140_000;
const sceneCollections = [...SCENE_LAYERS, "floors"];
const historyConflict = () => { throw new SceneError(409, "A cena mudou desde essa edição. Confira os elementos antes de continuar."); };
const sameHistoryValue = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const historyKey = (layer, value) => layer === "floors" ? value.level : value.id;

export function sceneSnapshot(state) {
  return structuredClone(Object.fromEntries([...sceneCollections, "turns"].map(layer => [
    layer, layer === "floors" ? roomFloors(state) : state[layer] ?? (layer === "turns" ? null : []),
  ])));
}

function saveJournalEntry(state, entry) {
  const discarded = [];
  const log = (state.editHistory ?? []).filter(edit => {
    if (edit.actor !== entry.actor || !edit.undone) return true;
    discarded.push(edit);
    return false;
  });
  log.push(entry);
  while (log.length > 1 && (log.length > journalLimit || JSON.stringify(log).length > journalBytes)) discarded.push(log.shift());
  state.editHistory = log;
  return discarded.some(edit => edit.mapChange
    || edit.pieces.some(([layer, , old, next]) => layer === "tokens" && (!old || !next)));
}

export function recordSceneEdit(state, actor, floor, before, mapChange = null) {
  if (!before) return mapChange && saveJournalEntry(state, { actor, floor, pieces: [], turns: null, mapChange });
  const pieces = [];
  for (const layer of sceneCollections) {
    const previous = new Map(before[layer].map(piece => [historyKey(layer, piece), piece]));
    const after = layer === "floors" ? roomFloors(state) : state[layer] ?? [];
    const current = new Map(after.map(piece => [historyKey(layer, piece), piece]));
    for (const key of new Set([...previous.keys(), ...current.keys()])) {
      const old = previous.get(key) ?? null, next = current.get(key) ?? null;
      if (!sameHistoryValue(old, next)) pieces.push([layer, key, old, structuredClone(next)]);
    }
  }
  const afterTurns = state.turns ?? null;
  const turns = sameHistoryValue(before.turns, afterTurns) ? null : [before.turns, structuredClone(afterTurns)];
  if (!pieces.length && !turns && !mapChange) return false;
  return saveJournalEntry(state, { actor, floor, pieces, turns, mapChange });
}

export function recordTokenMovement(state, actor, floor, before) {
  const token = state.tokens.find(piece => piece.id === before.id);
  if (sameHistoryValue(before, token)) return false;
  return saveJournalEntry(state, { actor, floor, pieces: [["tokens", token.id, before, structuredClone(token)]], turns: null, mapChange: null });
}

export function editHistoryEntry(state, actor, redo, allowMapChanges = true) {
  const log = state.editHistory ?? [];
  const eligible = edit => edit.actor === actor && Boolean(edit.undone) === redo && (allowMapChanges || !edit.mapChange);
  return redo ? log.find(eligible) : log.findLast(eligible);
}

export function restoreSceneEdit(state, entry, redo) {
  const index = redo ? 2 : 3;
  const target = redo ? 3 : 2;
  const next = { ...state };
  const floors = new Set([entry.floor]);
  for (const [layer, key, before, after] of entry.pieces) {
    next[layer] ??= layer === "floors" ? roomFloors(state) : [];
    const change = [layer, key, before, after];
    const current = next[layer].find(piece => historyKey(layer, piece) === key) ?? null;
    if (!sameHistoryValue(current, change[index])) historyConflict();
    next[layer] = next[layer].filter(piece => historyKey(layer, piece) !== key);
    if (change[target]) next[layer].push(structuredClone(change[target]));
    if (layer !== "floors") for (const piece of [before, after]) if (piece) floors.add(floorOf(piece));
  }
  if (entry.turns) {
    if (!sameHistoryValue(state.turns ?? null, entry.turns[redo ? 0 : 1])) historyConflict();
    next.turns = structuredClone(entry.turns[redo ? 1 : 0]);
  }
  for (const floor of floors) {
    const original = floorScene(state, floor), scene = floorScene(next, floor);
    const barriers = movementBarriers(scene), prior = movementBarriers(original);
    const blocked = (point, walls) => walls.some(({ wall }) => wallContains(point, wall));
    for (const layer of ["tokens", "stairs"]) for (const point of scene[layer]) {
      const old = original[layer].find(piece => piece.id === point.id);
      if (blocked(point, barriers) && (!old || old.x !== point.x || old.y !== point.y || !blocked(old, prior))) historyConflict();
    }
    if (scene.stairs.length > 24 || scene.lights.length > 20 || scene.walls.length > SCENE_GEOMETRY_LIMITS.walls
      || scene.doors.length > SCENE_GEOMETRY_LIMITS.doors || next.tokens.length > 50
      || scene.stairs.some((stair, i) => scene.stairs.some((other, j) => j < i && stair.x === other.x && stair.y === other.y))
      || scene.doors.some((door, i) => scene.doors.some((other, j) => j < i && overlapInterval(door, other)))) historyConflict();
  }
  next.floors?.sort((a, b) => a.level - b.level);
  if (state.floors !== next.floors) next.fog = roomFloors(next).find(floor => floor.level === 0)?.fog ?? state.fog;
  Object.assign(state, next);
  entry.undone = !redo;
}
