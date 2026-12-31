import { WIDTH, HEIGHT, WORLD_MIN, WORLD_MAX, COLORS, DICE, WALL_WIDTH, SCENE_GEOMETRY_LIMITS, MAP_SCALE, TOKEN_SIZE, ROLL_HISTORY_LIMIT, MOVE_PATH_LIMIT, canUseDoor, movementBarriers, movementBlocked, overlapInterval, solidWalls, wallContains, mapPositionFor, placedMapSegment, reshapeMapSegments, SCENE_LAYERS, translatePiece, roomFloors, floorScene, floorOf } from "./model.mjs?v=mesa-colaborativa";

export class SceneError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const reject = (status, message) => { throw new SceneError(status, message); };
const nameFor = name => typeof name === "string" ? name.trim().slice(0, 48) : "";

function locationFor(value, gridIntersection = false) {
  const inset = gridIntersection ? 0 : .5;
  const min = WORLD_MIN + inset;
  const max = WORLD_MAX - inset;
  if (!Number.isFinite(value?.x) || !Number.isFinite(value?.y)
      || value.x < min || value.y < min || value.x > max || value.y > max) {
    reject(400, "Posição inválida no mapa.");
  }
  const snap = gridIntersection ? Math.round : coordinate => Math.floor(coordinate) + .5;
  return { x: snap(value.x), y: snap(value.y) };
}

function segmentFor(body) {
  const a = locationFor(body.a, true);
  const b = locationFor(body.b, true);
  if (a.x === b.x && a.y === b.y) reject(400, "Escolha dois pontos diferentes.");
  return { a, b };
}

function radiusFor(radius, minimum) {
  if (!Number.isInteger(radius) || radius < minimum || radius > 12) {
    reject(400, "Escolha um alcance entre " + minimum + " e 12.");
  }
  return radius;
}

function colorFor(color) {
  if (!COLORS.includes(color)) reject(400, "Cor inválida.");
  return color;
}

function thicknessFor(width = WALL_WIDTH.default) {
  if (!Number.isFinite(width) || width < WALL_WIDTH.min || width > WALL_WIDTH.max) {
    reject(400, "Escolha uma espessura de 0,10 a 0,90 quadrado.");
  }
  return Math.round(width * 100) / 100;
}

function tokenSizeFor(value) {
  if (!Number.isFinite(value) || value < TOKEN_SIZE.min || value > TOKEN_SIZE.max) {
    reject(400, "Use um tamanho de 0,5 a 6 quadrados.");
  }
  return Math.round(value * 100) / 100;
}

function findPiece(pieces, id) {
  const piece = pieces.find(item => item.id === id);
  if (!piece) reject(404, "Elemento não encontrado.");
  return piece;
}

function assertUnoccupied(tokens, segments) {
  if (tokens.some(token => segments.some(segment => wallContains(token, segment)))) {
    reject(409, "Afaste os tokens do traçado antes de bloquear a passagem.");
  }
}

function rollDie(sides) {
  if (!DICE.includes(sides)) reject(400, "Escolha um dado válido.");
  const cutoff = Math.floor(2 ** 32 / sides) * sides;
  const entropy = new Uint32Array(1);
  do { crypto.getRandomValues(entropy); } while (entropy[0] >= cutoff);
  return entropy[0] % sides + 1;
}

export function appendRoll(state, user, sides, details = {}) {
  const roll = { id: crypto.randomUUID(), by: user.name, sides, result: rollDie(sides), time: Date.now(), ...details };
  state.rolls.unshift(roll);
  state.rolls.length = Math.min(state.rolls.length, ROLL_HISTORY_LIMIT);
  return roll;
}

function removeTurn(turns, id) {
  const index = turns?.entries.findIndex(item => item.id === id) ?? -1;
  if (index < 0) return;
  turns.entries.splice(index, 1);
  if (!turns.entries.length) {
    turns.active = null;
    turns.round = 0;
  } else if (turns.active === id) {
    if (index === turns.entries.length) turns.round++;
    turns.active = turns.entries[index % turns.entries.length].id;
  }
}

function editTurns(state, body) {
  const turns = state.turns ??= { entries: [], round: 0, active: null };
  switch (body.action) {
    case "turnSet": {
      const token = findPiece(state.tokens, body.id);
      const initiative = body.initiative ?? rollDie(20);
      if (!Number.isInteger(initiative) || Math.abs(initiative) > 999) reject(400, "Use uma iniciativa inteira entre -999 e 999.");
      const entry = turns.entries.find(item => item.id === token.id);
      if (entry) entry.initiative = initiative;
      else turns.entries.push({ id: token.id, initiative });
      turns.entries.sort((a, b) => b.initiative - a.initiative);
      return;
    }
    case "turnRemove":
      removeTurn(turns, body.id);
      return;
    case "turnStart":
      if (!turns.entries.length || turns.round) reject(409, "Adicione um token antes de iniciar uma nova ordem de turnos.");
      turns.round = 1;
      turns.active = turns.entries[0].id;
      return;
    case "turnNext": {
      if (!turns.round) reject(409, "Inicie os turnos primeiro.");
      const next = (turns.entries.findIndex(item => item.id === turns.active) + 1) % turns.entries.length;
      if (!next) turns.round++;
      turns.active = turns.entries[next].id;
      return;
    }
    case "turnEnd":
      turns.round = 0;
      turns.active = null;
  }
}

function editWall(state, body) {
  const existing = body.action === "editWall";
  if (!existing && state.walls.length >= SCENE_GEOMETRY_LIMITS.walls) reject(409, "Limite de 60 paredes nesta cena.");
  const wall = existing ? findPiece(state.walls, body.id) : segmentFor(body);
  const updated = { ...wall, width: thicknessFor(body.width) };
  if (wall.imageGeometry) {
    const { scale } = mapPositionFor(state.mapPlacement, wall.imageGeometry.map);
    updated.imageGeometry = { ...wall.imageGeometry, width: updated.width / scale };
  }
  assertUnoccupied(state.tokens, solidWalls({ walls: [updated], doors: state.doors }));
  if (existing) Object.assign(wall, updated);
  else state.walls.push({ id: crypto.randomUUID(), ...updated });
}

function editDoor(state, user, master, body) {
  const open = body.open === true;
  if (body.action === "doorState") {
    const door = findPiece(state.doors, body.id);
    if (!master && !canUseDoor(state, user.id, door)) reject(403, "Aproxime um dos seus tokens da porta para interagir.");
    if (!open) assertUnoccupied(state.tokens, [door]);
    door.open = open;
    return;
  }
  if (state.doors.length >= SCENE_GEOMETRY_LIMITS.doors) reject(409, "Limite de 30 portas nesta cena.");
  const segment = segmentFor(body);
  if (state.doors.some(door => overlapInterval(door, segment))) reject(409, "Já existe uma porta nessa passagem.");
  const wall = state.walls.find(item => overlapInterval(item, segment));
  const door = { id: crypto.randomUUID(), ...segment, width: wall?.width ?? WALL_WIDTH.default, open };
  if (!open) assertUnoccupied(state.tokens, [door]);
  state.doors.push(door);
}

function applyMapGeometry(state, body) {
  const transform = { ...mapPositionFor(state.mapPlacement, body.map), map: body.map };
  const additions = {};
  const replace = body.replacePrior===true && typeof body.map==="string";
  const keep = piece => !replace || !piece.imageGeometry || piece.imageGeometry.map===body.map;
  const retained = { walls:state.walls.filter(keep), doors:state.doors.filter(keep) };
  for (const layer of ["doors", "walls"]) {
    const segments = body[layer];
    const limit = SCENE_GEOMETRY_LIMITS[layer];
    if (!Array.isArray(segments) || segments.length > limit) reject(400, "Seleção de geometria inválida.");
    const added = additions[layer] = [];
    const point = value => {
      if (!Number.isFinite(value?.x) || !Number.isFinite(value?.y)
        || value.x < 0 || value.x > WIDTH || value.y < 0 || value.y > HEIGHT) {
        reject(400, "Traçado fora da imagem do mapa.");
      }
      return { x: Math.round(value.x * 100) / 100, y: Math.round(value.y * 100) / 100 };
    };
    for (const raw of segments) {
      const a = point(raw?.a);
      const b = point(raw?.b);
      if (Math.hypot(a.x - b.x, a.y - b.y) < .2) reject(400, "O traçado é curto demais.");
      const traced = { a, b, width: thicknessFor(raw.width) };
      const segment = typeof body.map === "string"
        ? placedMapSegment({ ...traced, imageGeometry: { ...traced, map: body.map } }, transform)
        : traced;
      const duplicate = [...retained[layer], ...added].some(existing => {
        const overlap = overlapInterval(segment, existing);
        return overlap && (layer === "doors" || overlap[1] - overlap[0] > .95);
      });
      if (!duplicate) added.push({ ...segment, id: crypto.randomUUID(), ...(layer === "doors" && { open: true }) });
    }
    if (added.length && retained[layer].length + added.length > limit) {
      reject(409, layer === "walls" ? "Selecione menos paredes para respeitar o limite de 60." : "Selecione menos passagens para respeitar o limite de 30.");
    }
  }
  if (!additions.walls.length && !additions.doors.length) reject(409, "As sugestões selecionadas já estão na cena.");
  const affected = replace ? retained.walls.filter(wall=>state.doors.some(door=>!keep(door)&&overlapInterval(wall,door))) : [];
  const barriers = solidWalls({ walls: [...affected,...additions.walls], doors: [...retained.doors, ...additions.doors] });
  assertUnoccupied(state.tokens, barriers);
  if (state.stairs?.some(stair => barriers.some(wall => wallContains(stair, wall)))) {
    reject(409, "Uma sugestão cruza uma escada. Desmarque esse trecho para aplicar os demais.");
  }
  state.walls=[...retained.walls,...additions.walls];
  state.doors=[...retained.doors,...additions.doors];
}

function reshapeMap(state, body) {
  if (mapPositionFor(state.mapPlacement, body.map).locked) reject(409, "Destrave a imagem do mapa para ajustar a posição ou o tamanho.");
  const { x, y, scale } = body;
  if (typeof body.map !== "string" || !body.map || !Number.isFinite(scale) || scale < MAP_SCALE.min || scale > MAP_SCALE.max ||
    !Number.isFinite(x) || x < WORLD_MIN || x + WIDTH * scale > WORLD_MAX ||
    !Number.isFinite(y) || y < WORLD_MIN || y + HEIGHT * scale > WORLD_MAX) {
    reject(400, "Use um tamanho e uma posição dentro dos limites da grade.");
  }
  const transform = { x, y, scale, map: body.map, ...(body.locked === true && { locked: true }) };
  const { walls, doors } = reshapeMapSegments(state, transform, body.attachExisting === true);
  const changed = piece => piece.imageGeometry?.map === body.map;
  const outOfBounds = point => point.x < WORLD_MIN || point.x > WORLD_MAX || point.y < WORLD_MIN || point.y > WORLD_MAX;
  if ([...walls, ...doors].some(piece => changed(piece) && (outOfBounds(piece.a) || outOfBounds(piece.b)))) {
    reject(400, "A nova posição levaria um traçado para fora da grade.");
  }
  const barriers = [...solidWalls({ walls: walls.filter(changed), doors }), ...doors.filter(door => changed(door) && !door.open)];
  if ([...state.tokens, ...state.stairs].some(point => barriers.some(segment => wallContains(point, segment)))) {
    reject(409, "O ajuste bloquearia um token ou uma escada. Afaste o traçado ou o token.");
  }
  state.walls = walls;
  state.doors = doors;
  state.mapPlacement = transform;
}

function editCamera(state, body) {
  const existing = body.action === "editCamera";
  if (!existing && state.cameras.length >= 16) reject(409, "Limite de 16 câmeras nesta cena.");
  if (!Number.isInteger(body.direction) || body.direction < 0 || body.direction >= 360) {
    reject(400, "Escolha uma direção entre 0 e 359 graus.");
  }
  if (!Number.isInteger(body.aperture) || body.aperture < 20 || body.aperture > 150) {
    reject(400, "Escolha um campo de visão entre 20 e 150 graus.");
  }
  const camera = existing ? findPiece(state.cameras, body.id) : { id: crypto.randomUUID(), ...locationFor(body.point) };
  const properties = {
    name: nameFor(body.name) || "Câmera " + (state.cameras.length + 1),
    direction: body.direction,
    aperture: body.aperture,
    radius: radiusFor(body.radius, 1),
  };
  Object.assign(camera, properties);
  if (!existing) state.cameras.push(camera);
}

function editToken(state, body) {
  const existing = body.action === "editToken";
  if (!existing && state.tokens.length >= 50) reject(409, "Limite de 50 tokens nesta cena.");
  const token = existing ? findPiece(state.tokens, body.id) : { id: crypto.randomUUID(), ...locationFor(body.point) };
  const name = nameFor(body.name);
  if (!name) reject(400, "Dê um nome ao token.");
  const enemy = body.action === "enemy" || token.enemy === true;
  const previousSize = token.size ?? TOKEN_SIZE.normal;
  const size = tokenSizeFor(body.size ?? previousSize);
  if (size !== previousSize) requireUnlocked(token);
  Object.assign(token, {
    name, color: colorFor(body.color), radius: radiusFor(body.radius, 0),
    size,
    controller: !enemy && state.members.some(member => member.id === body.controller) ? body.controller : null,
    hidden: body.hidden === true,
  });
  if (enemy) token.enemy = true;
  if (!existing) { state.tokens.push(token); return token.id; }
}

function requireUnlocked(token) {
  if (token.lockedBy) reject(409, "Destrave o token antes de mudar a posição ou o tamanho.");
}

function editTokenPlacement(state, user, master, body) {
  const token = findPiece(state.tokens, body.id);
  if (!master && (token.controller !== user.id || token.hidden)) reject(403, "Você só pode ajustar seu próprio token.");
  if (body.action === "tokenSize") {
    requireUnlocked(token);
    token.size = tokenSizeFor(body.size);
    return;
  }
  if (typeof body.locked !== "boolean") reject(400, "Informe se o token deve ficar travado.");
  if (!master && token.lockedBy === "mestre") reject(403, "O mestre travou este token.");
  if (body.locked) token.lockedBy = master ? "mestre" : "jogador";
  else delete token.lockedBy;
}

function validateMove(state, user, master, body) {
  const token = findPiece(state.tokens, body.id);
  const point = locationFor(body.point);
  if (!master && (token.controller !== user.id || token.hidden)) reject(403, "Você só pode mover seus próprios tokens.");
  requireUnlocked(token);
  if (body.from && !sameSquare(token, body.from)) reject(409, "O token já mudou de posição. Arraste de novo.");
  if (!master) {
    const path = body.path ?? [];
    if (!Array.isArray(path) || path.length > MOVE_PATH_LIMIT) reject(400, "Trajeto inválido.");
    let start = token;
    const barriers = movementBarriers(state);
    for (const stop of [...path.map(item => locationFor(item)), point]) {
      if (movementBlocked(start, stop, barriers)) {
        reject(409, "Uma parede ou porta fechada bloqueia esse movimento.");
      }
      start = stop;
    }
  }
  return { token, point };
}

const sameSquare = (a, b) => a.x === b.x && a.y === b.y;
const STAIR_LIMIT = 24;

function stairBlocked(scene, point) {
  const closedDoors = scene.doors.filter(door => !door.open);
  return [...solidWalls(scene), ...closedDoors].some(wall => wallContains(point, wall));
}

function moveSelection(state, scene, body) {
  const { groups, dx, dy } = body;
  if (!Number.isInteger(dx) || !Number.isInteger(dy) || (!dx && !dy)
      || Math.abs(dx) > WORLD_MAX - WORLD_MIN || Math.abs(dy) > WORLD_MAX - WORLD_MIN
      || !groups || typeof groups !== "object" || Array.isArray(groups)) {
    reject(400, "Deslocamento da seleção inválido.");
  }
  const moved = new Map();
  const next = { ...scene };
  for (const [layer, ids] of Object.entries(groups)) {
    if (!SCENE_LAYERS.includes(layer) || !Array.isArray(ids) || ids.length > scene[layer].length
        || !ids.every(id => typeof id === "string") || new Set(ids).size !== ids.length) {
      reject(400, "Seleção inválida.");
    }
    for (const id of ids) {
      const piece = findPiece(scene[layer], id);
      if (layer === "tokens") requireUnlocked(piece);
      const updated = translatePiece(piece, dx, dy);
      const points = updated.a ? [updated.a, updated.b] : [updated];
      for (const { x, y } of points) {
        if (x < WORLD_MIN || x > WORLD_MAX || y < WORLD_MIN || y > WORLD_MAX) {
          reject(400, "A seleção ultrapassa a área do mapa.");
        }
      }
      if (piece.imageGeometry) {
        const { scale } = mapPositionFor(scene.mapPlacement, piece.imageGeometry.map);
        updated.imageGeometry = translatePiece(piece.imageGeometry, dx / scale, dy / scale);
      }
      moved.set(id, updated);
    }
    next[layer] = scene[layer].map(piece => moved.get(piece.id) ?? piece);
  }
  if (!moved.size) reject(400, "Selecione pelo menos um elemento.");
  if (next.doors.some(door => moved.has(door.id)
      && next.doors.some(other => door.id !== other.id && overlapInterval(door, other)))) {
    reject(409, "A seleção colocaria duas portas na mesma passagem.");
  }
  const before = movementBarriers(scene), after = movementBarriers(next);
  const onBarrier = (barriers, point) => barriers.some(({ wall }) => wallContains(point, wall));
  for (const token of next.tokens) {
    if (onBarrier(after, token) && (moved.has(token.id) || !onBarrier(before, token))) {
      reject(409, "A seleção colocaria um token dentro de uma parede ou porta fechada.");
    }
  }
  const returns = [];
  for (const stair of next.stairs) {
    const moving = moved.has(stair.id);
    if (onBarrier(after, stair) && (moving || !onBarrier(before, stair))) {
      reject(409, "A seleção bloquearia a entrada de uma escada.");
    }
    if (!moving) continue;
    if (next.stairs.some(other => stair.id !== other.id && sameSquare(stair, other))) {
      reject(409, "A seleção colocaria duas escadas no mesmo quadrado.");
    }
    const original = findPiece(scene.stairs, stair.id);
    const reciprocal = (state.stairs ?? []).find(other => stair.returnId
      ? other.id === stair.returnId && other.returnId === stair.id
      : floorOf(other) === stair.to && other.to === floorOf(stair)
        && sameSquare(other, stair.landing) && sameSquare(other.landing, original));
    if (reciprocal) returns.push({ reciprocal, landing: { x: stair.x, y: stair.y } });
  }
  for (const layer of SCENE_LAYERS) state[layer] = (state[layer] ?? []).map(piece => moved.get(piece.id) ?? piece);
  for (const { reciprocal, landing } of returns) reciprocal.landing = landing;
}

function editStair(state, scene, level, body) {
  const existing = body.action === "editStair" ? findPiece(scene.stairs, body.id) : null;
  if (!existing && scene.stairs.length >= STAIR_LIMIT) reject(409, "Limite de 24 escadas neste andar.");
  if (body.to === level || !state.floors.some(floor => floor.level === body.to)) {
    reject(400, "Escolha outro andar como destino da escada.");
  }
  const point = locationFor(existing ?? body.point);
  const landing = locationFor(body.landing);
  if (!existing && scene.stairs.some(stair => sameSquare(stair, point))) reject(409, "Já existe uma escada nesse quadrado.");
  const target = floorScene(state, body.to);
  const previousReturn = existing?.returnId && state.stairs.find(stair => stair.id === existing.returnId && stair.returnId === existing.id);
  const occupied = target.stairs.find(stair => sameSquare(stair, landing));
  const legacyReturn = occupied && !occupied.returnId && occupied.to === level && sameSquare(occupied.landing, point);
  if (occupied && occupied !== previousReturn && !legacyReturn) {
    reject(409, "Já existe outra escada no quadrado de saída.");
  }
  if (!occupied && target.stairs.length >= STAIR_LIMIT && (!previousReturn || floorOf(previousReturn) !== body.to)) {
    reject(409, "O andar de destino atingiu o limite de 24 escadas.");
  }
  if (stairBlocked(scene, point) || stairBlocked(target, landing)) {
    reject(409, "Escolha uma entrada e uma saída livres de paredes ou portas fechadas.");
  }
  const id = existing?.id ?? crypto.randomUUID();
  const returnId = occupied?.id ?? previousReturn?.id ?? crypto.randomUUID();
  state.stairs = (state.stairs ?? []).filter(stair => stair !== existing && stair !== previousReturn && stair !== occupied);
  state.stairs.push(
    { id, ...point, floor: level, to: body.to, landing, returnId },
    { id: returnId, ...landing, floor: body.to, to: level, landing: point, returnId: id },
  );
}

function moveBetweenFloors(state, scene, user, master, body, level) {
  const { token, point } = validateMove(scene, user, master, body);
  const stair = !sameSquare(token, point) && scene.stairs.find(item => sameSquare(item, point));
  if (!stair) {
    Object.assign(token, point);
    return { level };
  }
  const target = floorScene(state, stair.to);
  if (stairBlocked(target, stair.landing)) reject(409, "A saída da escada está bloqueada.");
  Object.assign(token, stair.landing, { floor: stair.to });
  return { level: stair.to, usedStair: true };
}

export function applyAction(state, user, master, body) {
  if (body.action === "move") {
    const { token, point } = validateMove(state, user, master, body);
    Object.assign(token, point);
    return;
  }
  if (body.action === "roll") {
    appendRoll(state, user, body.sides);
    return;
  }
  if (body.action === "tokenSize" || body.action === "tokenLock") {
    editTokenPlacement(state, user, master, body);
    return;
  }
  if (body.action === "doorState") {
    editDoor(state, user, master, body);
    return;
  }
  if (!master) reject(403, "Somente o mestre pode editar os elementos da cena.");

  state.doors ??= [];
  state.cameras ??= [];
  switch (body.action) {
    case "fog":
      state.fog = body.enabled === true;
      break;
    case "wall":
    case "editWall":
      editWall(state, body);
      break;
    case "door":
      editDoor(state, user, master, body);
      break;
    case "mapGeometry":
      applyMapGeometry(state, body);
      break;
    case "mapPlacement":
      reshapeMap(state, body);
      break;
    case "mapLock":
      if (typeof body.map !== "string" || !body.map || typeof body.locked !== "boolean") reject(400, "Estado da trava inválido.");
      state.mapPlacement = { ...mapPositionFor(state.mapPlacement, body.map), map: body.map, locked: body.locked };
      break;
    case "camera":
    case "editCamera":
      editCamera(state, body);
      break;
    case "ambient":
      if (!Number.isInteger(body.value) || body.value < 0 || body.value > 100) reject(400, "Use claridade de 0 a 100%.");
      state.ambient = body.value;
      break;
    case "light":
    case "editLight": {
      const existing = body.action === "editLight";
      if (!existing && state.lights.length >= 20) reject(409, "Limite de 20 luzes neste andar.");
      const intensity = body.intensity ?? 70;
      if (!Number.isInteger(intensity) || intensity < 10 || intensity > 100) reject(400, "Use intensidade de 10 a 100%.");
      const light = existing ? findPiece(state.lights, body.id) : { id: crypto.randomUUID(), ...locationFor(body.point) };
      Object.assign(light, { radius: radiusFor(body.radius, 1), color: colorFor(body.color), intensity });
      if (!existing) state.lights.push(light);
      break;
    }
    case "token":
    case "enemy":
    case "editToken":
      return editToken(state, body);
    case "remove": {
      if (!SCENE_LAYERS.includes(body.layer)) reject(400, "Camada inválida.");
      const pieces = state[body.layer] ?? [];
      const removed = findPiece(pieces, body.id);
      const remaining = pieces.filter(piece => piece.id !== body.id);
      if (body.layer === "doors" && removed.open) {
        const adjacent = state.walls.filter(wall => overlapInterval(wall, removed));
        const nearby = state.tokens.filter(token => wallContains(token, { ...removed, width: WALL_WIDTH.max }));
        assertUnoccupied(nearby, solidWalls({ walls: adjacent, doors: remaining }));
      }
      state[body.layer] = remaining;
      break;
    }
    default:
      reject(400, "Comando inválido.");
  }
}

export function applyRoomAction(state, user, master, body, level) {
  if (["turnSet", "turnRemove", "turnStart", "turnNext", "turnEnd"].includes(body.action)) {
    if (!master) reject(403, "Somente o mestre organiza os turnos.");
    editTurns(state, body);
    return { level };
  }
  state.floors ??= roomFloors(state);
  if (body.action === "addFloor" || body.action === "moveFloor") {
    if (!master) reject(403, "Somente o mestre organiza os andares.");
    if (body.action === "addFloor") {
      if (state.floors.length >= 12) reject(409, "A mesa comporta até 12 andares.");
      if (body.step !== 1 && body.step !== -1) reject(400, "Escolha acima ou abaixo.");
      const levels = state.floors.map(item => item.level);
      const added = body.step > 0 ? Math.max(...levels) + 1 : Math.min(...levels) - 1;
      state.floors.push({ level: added, fog: roomFloors(state).find(item => item.level === level)?.fog ?? false, ambient: 0 });
      state.floors.sort((a, b) => a.level - b.level);
      return { level: added };
    }
    if (!state.floors.some(item => item.level === body.to)) reject(404, "Andar não encontrado.");
    const token = findPiece(state.tokens.filter(piece => floorOf(piece) === level), body.id);
    requireUnlocked(token);
    token.floor = body.to;
    return { level };
  }

  const scene = floorScene(state, level);
  if (body.action === "move") return moveBetweenFloors(state, scene, user, master, body, level);
  if (body.action === "removeSelection" || body.action === "remove") {
    if (!master) reject(403, "Somente o mestre pode excluir elementos da cena.");
    const groups = body.action === "remove" ? { [body.layer]: [body.id] } : body.groups;
    if (!groups || typeof groups !== "object" || Array.isArray(groups)) reject(400, "Seleção inválida.");
    const removed = new Set();
    for (const [layer, ids] of Object.entries(groups)) {
      if (!SCENE_LAYERS.includes(layer) || !Array.isArray(ids) || ids.length > 200) reject(400, "Seleção inválida.");
      for (const id of ids) {
        const piece = findPiece(scene[layer], id);
        removed.add(piece.id);
        if (layer === "stairs" && piece.returnId
          && state.stairs.some(other => other.id === piece.returnId && other.returnId === piece.id)) removed.add(piece.returnId);
      }
    }
    if (!removed.size) reject(400, "Selecione pelo menos um elemento.");
    const remaining = layer => scene[layer].filter(piece => !removed.has(piece.id));
    const walls = remaining("walls"), doors = remaining("doors");
    const removedDoors = scene.doors.filter(door => removed.has(door.id));
    const adjacent = walls.filter(wall => removedDoors.some(door => overlapInterval(wall, door)));
    const occupied = [...remaining("tokens"), ...remaining("stairs")].filter(point =>
      removedDoors.some(door => wallContains(point, { ...door, width: WALL_WIDTH.max })));
    assertUnoccupied(occupied, solidWalls({ walls: adjacent, doors }));
    for (const id of groups.tokens ?? []) removeTurn(state.turns, id);
    for (const layer of SCENE_LAYERS) state[layer] = (state[layer] ?? []).filter(piece => !removed.has(piece.id));
    return { level };
  }
  if (body.action === "moveSelection") {
    if (!master) reject(403, "Somente o mestre pode mover elementos em conjunto.");
    moveSelection(state, scene, body);
    return { level };
  }
  if (body.action === "stair" || body.action === "editStair") {
    if (!master) reject(403, "Somente o mestre pode configurar escadas.");
    editStair(state, scene, level, body);
    return { level };
  }
  const createdToken = applyAction(scene, user, master, body);
  for (const layer of SCENE_LAYERS) {
    state[layer] = (state[layer] ?? []).filter(piece => floorOf(piece) !== level);
    for (const piece of scene[layer]) {
      if (level !== 0) piece.floor = level;
      state[layer].push(piece);
    }
  }
  const floor = state.floors.find(item => item.level === level);
  if (floor) {
    floor.fog = scene.fog;
    floor.ambient = scene.ambient;
    if (scene.mapPlacement) floor.mapPlacement = scene.mapPlacement;
  }
  if (level === 0) state.fog = scene.fog;
  return { level, createdToken };
}
