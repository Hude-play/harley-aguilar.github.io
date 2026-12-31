export const WIDTH = 24;
export const HEIGHT = 16;
export const WORLD_MIN = -4096;
export const WORLD_MAX = 4096;
export const COLORS = ["#d6f76b", "#79d8e8", "#b69dff", "#ffd078", "#ff8499", "#85dfaf", "#9c76e8", "#d9bbfb"];
export const DICE = [4, 6, 8, 10, 12, 20];
export const WALL_WIDTH = Object.freeze({ min: .10, max: .90, default: .15 });
export const SCENE_GEOMETRY_LIMITS = Object.freeze({ walls: 60, doors: 30 });
export const MAP_SCALE = Object.freeze({ min: .25, max: 12 });
export const MAP_POSITION = Object.freeze({ x: 0, y: 0, scale: 1 });
export const TOKEN_SIZE = Object.freeze({ min: .5, max: 6, normal: .75 });
export const TOKEN_IMAGE = Object.freeze({ pixels: 640, bytes: 240_000 });
export const MAP_IMAGE = Object.freeze({ pixels: 1536, bytes: 750_000 });
export const ROLL_HISTORY_LIMIT = 100;
export const MOVE_PATH_LIMIT = 64;
const EPSILON = 0.00001;
const FULL_CIRCLE = Math.PI * 2;

export function normalizeInviteCode(value) {
  if (typeof value !== "string" || value.length > 32) return "";
  const code = value.replace(/[\s-]/g, "").toUpperCase();
  return /^[A-F0-9]{16}$/.test(code) ? code : "";
}

export function bound(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function tokenArtBounds(token, image) {
  const size = token.size ?? TOKEN_SIZE.normal;
  const scale = image ? size / Math.max(image.width, image.height) : size;
  const w = image ? image.width * scale : size;
  const h = image ? image.height * scale : size;
  return { x: token.x - w / 2, y: token.y - h / 2, w, h };
}

export function sheetVitals(sheet) {
  if (!sheet) return null;
  const { name, level, pv, pvMax, pe, peMax } = sheet;
  return { name, level, pv, pvMax, pe, peMax };
}

export function tokenSheetsFor(visible, tokens, memberSheets, enemySheets, userId, master) {
  const original = new Map(tokens.map(token => [token.id, token]));
  const byMember = new Map(memberSheets.map(sheet => [sheet.memberId, sheet]));
  const byEnemy = new Map(enemySheets.map(sheet => [sheet.tokenId, sheet]));
  return Object.fromEntries(visible.map(({ id }) => {
    const { controller, enemy } = original.get(id);
    if (!master && controller !== userId) return [id, { vitals: null, sheet: null }];
    const summary = enemy ? byEnemy.get(id) : byMember.get(controller);
    const canOpen = enemy ? master : Boolean(controller && (controller === userId || (master && summary)));
    return [id, { vitals: sheetVitals(summary), sheet: canOpen ? (enemy ? "enemy" : "member") : null }];
  }));
}

export function mapImageBounds(width, height, transform = MAP_POSITION) {
  const scale = Math.min(WIDTH / width, HEIGHT / height);
  const w = width * scale;
  const h = height * scale;
  return { x: transform.x + (WIDTH - w) / 2 * transform.scale, y: transform.y + (HEIGHT - h) / 2 * transform.scale,
    w: w * transform.scale, h: h * transform.scale };
}

export function mapPositionFor(placement, map) {
  return map && placement?.map === map ? placement : MAP_POSITION;
}

export function resizeCorners({ x, y, w, h }, padding = 0) {
  return [
    { x: x - padding, y: y - padding, sx: -1, sy: -1 },
    { x: x + w + padding, y: y - padding, sx: 1, sy: -1 },
    { x: x - padding, y: y + h + padding, sx: -1, sy: 1 },
    { x: x + w + padding, y: y + h + padding, sx: 1, sy: 1 },
  ];
}

export function scaleMapAtCorner({ x, y, w, h }, startScale, { sx, sy }, dx, dy) {
  const scale = bound(startScale * (1 + (sx * dx * w + sy * dy * h) / (w * w + h * h)), MAP_SCALE.min, MAP_SCALE.max);
  const change = 1 - scale / startScale;
  return { x: x + (sx < 0 ? w * change : 0), y: y + (sy < 0 ? h * change : 0), scale };
}

export function placedMapSegment(segment, transform) {
  const geometry = segment.imageGeometry;
  if (!geometry || geometry.map !== transform.map) return segment;
  return {
    ...segment,
    a: { x: transform.x + geometry.a.x * transform.scale, y: transform.y + geometry.a.y * transform.scale },
    b: { x: transform.x + geometry.b.x * transform.scale, y: transform.y + geometry.b.y * transform.scale },
    width: bound(geometry.width * transform.scale, WALL_WIDTH.min, WALL_WIDTH.max),
  };
}

export function reshapeMapSegments(scene, transform, attachExisting = false) {
  const source = mapPositionFor(scene.mapPlacement, transform.map);
  const local = point => ({ x: (point.x - source.x) / source.scale, y: (point.y - source.y) / source.scale });
  const reshape = piece => {
    if (attachExisting && piece.imageGeometry?.map !== transform.map) {
      piece = { ...piece, imageGeometry: {
        map: transform.map, a: local(piece.a), b: local(piece.b), width: (piece.width ?? WALL_WIDTH.default) / source.scale,
      } };
    }
    return placedMapSegment(piece, transform);
  };
  return { walls: scene.walls.map(reshape), doors: scene.doors.map(reshape) };
}

function cross(a, b) {
  return a.x * b.y - a.y * b.x;
}

export function vector(a, b) {
  return { x: b.x - a.x, y: b.y - a.y };
}

export function rayHit(start, direction, wall) {
  const sx = wall.b.x - wall.a.x;
  const sy = wall.b.y - wall.a.y;
  const dx = wall.a.x - start.x;
  const dy = wall.a.y - start.y;
  const denominator = direction.x * sy - direction.y * sx;
  if (Math.abs(denominator) < EPSILON) return Infinity;
  const distance = (dx * sy - dy * sx) / denominator;
  const along = (dx * direction.y - dy * direction.x) / denominator;
  return distance >= EPSILON && along >= -EPSILON && along <= 1 + EPSILON ? distance : Infinity;
}

export function blocked(start, end, walls, ignoredDoor = null) {
  const direction = vector(start, end);
  return walls.some(wall => (!ignoredDoor || wall.door !== ignoredDoor) && rayHit(start, direction, wall) <= 1 + EPSILON);
}

function nearestOnSegment(point, { a, b }) {
  const { x, y } = vector(a, b);
  const lengthSquared = x * x + y * y;
  const along = lengthSquared ? bound(((point.x - a.x) * x + (point.y - a.y) * y) / lengthSquared, 0, 1) : 0;
  return { x: a.x + x * along, y: a.y + y * along };
}

function visibleFrom(light, target, walls, ignoredDoor) {
  return (target.x - light.x) ** 2 + (target.y - light.y) ** 2 <= light.radius ** 2
    && !blocked(light, target, walls, ignoredDoor);
}

// Intersect collinear segments in the parameter space of the first segment.
export function overlapInterval(wall, cut) {
  const direction = vector(wall.a, wall.b);
  const from = vector(wall.a, cut.a);
  const to = vector(wall.a, cut.b);
  if (Math.abs(cross(direction, from)) > EPSILON || Math.abs(cross(direction, to)) > EPSILON) return null;
  const lengthSquared = direction.x ** 2 + direction.y ** 2;
  if (lengthSquared < EPSILON) return null;
  const projection = p => (p.x * direction.x + p.y * direction.y) / lengthSquared;
  const left = projection(from);
  const right = projection(to);
  const start = Math.max(0, Math.min(left, right));
  const end = Math.min(1, Math.max(left, right));
  return end - start > EPSILON ? [start, end] : null;
}

export function solidWalls(state) {
  const doors = state.doors ?? [];
  if (!doors.length) return state.walls;
  return state.walls.flatMap(wall => {
    const intervals = doors.map(door => overlapInterval(wall, door)).filter(Boolean).sort((a, b) => a[0] - b[0]);
    if (!intervals.length) return [wall];
    const direction = vector(wall.a, wall.b);
    const at = t => ({ x: wall.a.x + direction.x * t, y: wall.a.y + direction.y * t });
    const pieces = [];
    let cursor = 0;
    for (const [start, end] of intervals) {
      if (start - cursor > EPSILON) pieces.push({ ...wall, a: at(cursor), b: at(start) });
      cursor = Math.max(cursor, end);
    }
    if (1 - cursor > EPSILON) pieces.push({ ...wall, a: at(cursor), b: wall.b });
    return pieces;
  });
}

export function wallContains(point, wall) {
  const direction = vector(wall.a, wall.b);
  const offset = vector(wall.a, point);
  const length = Math.hypot(direction.x, direction.y);
  if (!length) return false;
  const along = (direction.x * offset.x + direction.y * offset.y) / length;
  const fromCenter = Math.abs(cross(direction, offset)) / length;
  return along >= 0 && along <= length && fromCenter <= (wall.width ?? WALL_WIDTH.default) / 2;
}

// The same thickness and openings constrain movement, lights and cameras.
export function occludingSegments(state, sections = solidWalls(state)) {
  const edges = sections.flatMap(wallEdges);
  for (const door of state.doors ?? []) if (!door.open) {
    for (const edge of wallEdges(door)) edges.push({ ...edge, door });
  }
  return edges;
}

function wallEdges(wall) {
  const direction = vector(wall.a, wall.b);
  const length = Math.hypot(direction.x, direction.y);
  if (!length) return [];
  const half = (wall.width ?? WALL_WIDTH.default) / 2;
  const nx = -direction.y / length * half;
  const ny = direction.x / length * half;
  const corners = [
    { x: wall.a.x + nx, y: wall.a.y + ny },
    { x: wall.b.x + nx, y: wall.b.y + ny },
    { x: wall.b.x - nx, y: wall.b.y - ny },
    { x: wall.a.x - nx, y: wall.a.y - ny },
  ];
  return corners.map((a, index) => ({ a, b: corners[(index + 1) % corners.length] }));
}

function physicalBarriers(state) {
  return [...solidWalls(state), ...(state.doors ?? []).filter(door => !door.open)];
}

export function movementBarriers(state) {
  return physicalBarriers(state).map(wall => ({
    wall, edges: wallEdges(wall),
    minX: Math.min(wall.a.x, wall.b.x) - 1, maxX: Math.max(wall.a.x, wall.b.x) + 1,
    minY: Math.min(wall.a.y, wall.b.y) - 1, maxY: Math.max(wall.a.y, wall.b.y) + 1,
  }));
}

export function movementBlocked(start, end, barriers) {
  if (start.x === end.x && start.y === end.y) return false;
  const left = Math.min(start.x, end.x), right = Math.max(start.x, end.x);
  const top = Math.min(start.y, end.y), bottom = Math.max(start.y, end.y);
  // Existing tokens can leave the wall they're in. Other walls still block the path.
  return barriers.some(({ wall, edges, minX, maxX, minY, maxY }) => maxX >= left && minX <= right && maxY >= top && minY <= bottom
    && (wallContains(end, wall) || (!wallContains(start, wall) && blocked(start, end, edges))));
}

export function spawnPoint(state, origin) {
  const barriers = physicalBarriers(state);
  const occupied = new Set([...state.tokens, ...state.stairs].map(point => point.x + "," + point.y));
  // The number of walls and pieces per floor is bounded. Scan nearby rows for a free square.
  for (let radius = 0; radius <= 64; radius++) {
    for (let dy = -radius; dy <= radius; dy++) {
      for (const dx of new Set([-(radius - Math.abs(dy)), radius - Math.abs(dy)])) {
        const point = { x: origin.x + dx, y: origin.y + dy };
        if (!occupied.has(point.x + "," + point.y) && !barriers.some(wall => wallContains(point, wall))) {
          return point;
        }
      }
    }
  }
  return null;
}

export function canUseDoor(state, userId, door, obstacles) {
  return state.tokens.some(token => {
    if (token.hidden || token.controller !== userId) return false;
    const approach = nearestOnSegment(token, door);
    return Math.hypot(token.x - approach.x, token.y - approach.y) <= 1.5
      && !blocked(token, approach, obstacles ??= occludingSegments(state), door);
  });
}

function visiblePoints(source, walls, start, sweep) {
  const samples = Math.max(12, Math.ceil(90 * sweep / FULL_CIRCLE));
  const fullCircle = sweep === FULL_CIRCLE;
  const angles = Array.from({ length: samples + (fullCircle ? 0 : 1) }, (_, index) => index * sweep / samples);
  const nearby = walls.filter(({ a, b }) => Math.max(a.x, b.x) >= source.x - source.radius
    && Math.min(a.x, b.x) <= source.x + source.radius && Math.max(a.y, b.y) >= source.y - source.radius
    && Math.min(a.y, b.y) <= source.y + source.radius);
  const endpoints = new Set();
  const extent = (source.radius * 1.5) ** 2;
  const rays = nearby.map(wall => {
    for (const point of [wall.a, wall.b]) {
      if (endpoints.has(point)) continue;
      endpoints.add(point);
      if ((point.x - source.x) ** 2 + (point.y - source.y) ** 2 > extent) continue;
      const offset = ((Math.atan2(point.y - source.y, point.x - source.x) - start) % FULL_CIRCLE + FULL_CIRCLE) % FULL_CIRCLE;
      if (offset > sweep) continue;
      angles.push(bound(offset - EPSILON, 0, sweep), offset, bound(offset + EPSILON, 0, sweep));
    }
    const sx = wall.b.x - wall.a.x, sy = wall.b.y - wall.a.y;
    const dx = wall.a.x - source.x, dy = wall.a.y - source.y;
    return { sx, sy, dx, dy, numerator: dx * sy - dy * sx };
  });
  angles.sort((a, b) => a - b);
  const polygon = [];
  let previous;
  for (const offset of angles) {
    if (offset === previous) continue;
    previous = offset;
    const angle = start + offset;
    const x = Math.cos(angle), y = Math.sin(angle);
    let distance = source.radius;
    for (const { sx, sy, dx, dy, numerator } of rays) {
      const denominator = x * sy - y * sx;
      if (Math.abs(denominator) < EPSILON) continue;
      const hit = numerator / denominator;
      if (hit < EPSILON || hit >= distance) continue;
      const along = (dx * y - dy * x) / denominator;
      if (along >= -EPSILON && along <= 1 + EPSILON) distance = hit;
    }
    polygon.push({ x: source.x + x * distance, y: source.y + y * distance });
  }
  return polygon;
}

export function lightPolygon(light, walls) {
  return visiblePoints(light, walls, 0, FULL_CIRCLE);
}

export function cameraPolygon(camera, walls) {
  const radians = Math.PI / 180;
  return [camera, ...visiblePoints(camera, walls, (camera.direction - camera.aperture / 2) * radians, camera.aperture * radians)];
}

export function sources(state, viewer = null) {
  return [
    ...state.lights,
    ...state.tokens.filter(token => !token.hidden && token.radius > 0
      && (viewer === null || token.controller === viewer)).map(token => ({ ...token, color: COLORS[7] }))
  ];
}

export function projectRoom(state, user, owner) {
  const rolls = state.rolls.map(({ memberId, ...roll }) => roll);
  const members = state.members.map(member => ({
    name: member.name,
    id: user.id === owner || member.id === user.id ? member.id : undefined,
    role: member.id === owner ? "mestre" : "jogador"
  }));
  if (user.id === owner) return { ...state, rolls, members };

  const sight = state.fog ? sources(state, user.id) : [];
  const sections = solidWalls(state);
  const obstacles = occludingSegments(state, sections);
  const canSee = point => !state.fog || sight.some(light => visibleFrom(light, point, obstacles));
  const { template, fog, ambient, mapPlacement } = state;
  const walls = sections.map(({ a, b, width }) => ({ a, b, width }));
  const doors = [];
  for (const door of state.doors ?? []) {
    const { id, a, b, width, open } = door;
    const reachable = canUseDoor(state, user.id, door, obstacles);
    const visible = !state.fog || reachable
      || sight.some(light => visibleFrom(light, nearestOnSegment(light, door), obstacles, door));
    if (visible) doors.push({ id, a, b, width, open, reachable });
    else if (!open) walls.push({ a, b, width });
  }
  return {
    template, fog, ambient,
    mapPlacement: mapPlacement && { x: mapPlacement.x, y: mapPlacement.y, scale: mapPlacement.scale,
      locked: mapPlacement.locked, map: mapPlacement.map },
    rolls, members, walls, doors, cameras: [],
    lights: state.lights.map(({ x, y, radius, color, intensity }) => ({ x, y, radius, color, intensity })),
    stairs: (state.stairs ?? []).filter(canSee)
      .map(stair => ({ id: stair.id, x: stair.x, y: stair.y, direction: Math.sign(stair.to - floorOf(stair)) })),
    tokens: state.tokens.filter(token => !token.hidden && (token.controller === user.id || canSee(token)))
      .map(({ id, name, x, y, size, color, controller, radius, lockedBy }) => ({
        id, name, x, y, size, color,
        ...(controller === user.id ? { controller, radius, lockedBy } : { controller: null })
      }))
  };
}

export function projectTurns(state, visibleTokens, master) {
  const turns = state.turns;
  if (!turns) return { entries: [], round: 0, active: null };
  const tokens = new Map((master ? state.tokens : visibleTokens).map(token => [token.id, token]));
  const entries = turns.entries.filter(item => tokens.has(item.id)).map(({ id, initiative }) => {
    const token = tokens.get(id);
    return { id, name: token.name, ...(master && { initiative, floor: floorOf(token), hidden: token.hidden }) };
  });
  return { entries, round: turns.round, active: tokens.has(turns.active) ? turns.active : null };
}

export function sampleRoom(owner, player) {
  const wall = (x1, y1, x2, y2) => ({
    id: crypto.randomUUID(), a: { x: x1, y: y1 }, b: { x: x2, y: y2 }
  });
  const token = (name, x, y, color, controller, radius = 0, hidden = false) => ({
    id: crypto.randomUUID(), name, x, y, color, controller, radius, hidden
  });
  return {
    fog: true,
    members: [owner, ...(player ? [player] : [])],
    walls: [
      wall(4, 3, 11, 3), wall(4, 3, 4, 7), wall(4, 9, 4, 13), wall(4, 13, 10, 13),
      wall(11, 3, 11, 6), wall(11, 8, 11, 11), wall(11, 11, 16, 11),
      wall(15, 3, 20, 3), wall(15, 3, 15, 6), wall(15, 8, 15, 10),
      wall(20, 3, 20, 13), wall(14, 13, 20, 13),
      wall(7, 5, 9, 5), wall(7, 5, 7, 7), wall(17, 9, 19, 9)
    ],
    lights: [
      { id: crypto.randomUUID(), x: 6.5, y: 8.5, radius: 5, color: COLORS[7] },
      { id: crypto.randomUUID(), x: 17.5, y: 5.5, radius: 4, color: COLORS[6] }
    ],
    tokens: [
      token("Sentinela", 17.5, 10.5, COLORS[4], null),
      token("Operador", 9.5, 8.5, COLORS[7], player?.id ?? null, 5),
      token("Contato", 17.5, 5.5, COLORS[6], null, 0, true)
    ],
    doors: [],
    cameras: [],
    rolls: []
  };
}

export const SCENE_LAYERS = ["walls", "doors", "cameras", "lights", "tokens", "stairs"];
export const floorOf = piece => piece.floor ?? 0;

export function translatePiece(piece, dx, dy) {
  const shift = point => ({ x: point.x + dx, y: point.y + dy });
  return piece.a ? { ...piece, a: shift(piece.a), b: shift(piece.b) } : { ...piece, ...shift(piece) };
}

export function roomFloors(state) {
  return state.floors ?? [{ level: 0, fog: state.fog, ambient: 0 }];
}

export function availableFloors(state, user, master) {
  const floors = roomFloors(state);
  if (master) return floors;
  const occupied = new Set(state.tokens.filter(token => token.controller === user.id && !token.hidden).map(floorOf));
  return floors.filter(floor => occupied.size ? occupied.has(floor.level) : floor.level === 0);
}

export function floorFor(state, user, master, requested) {
  const floors = availableFloors(state, user, master);
  return floors.find(floor => floor.level === requested)?.level ?? floors[0]?.level ?? 0;
}

export function floorScene(state, level) {
  const floor = roomFloors(state).find(item => item.level === level);
  return {
    template: level === 0 ? state.template : "empty",
    fog: floor?.fog ?? false,
    ambient: floor?.ambient ?? 0,
    mapPlacement: floor?.mapPlacement,
    members: state.members,
    rolls: state.rolls,
    ...Object.fromEntries(SCENE_LAYERS.map(layer => [layer, (state[layer] ?? []).filter(piece => floorOf(piece) === level)])),
  };
}

export function floorLabel(level) {
  return level === 0 ? "Térreo" : level < 0 ? "Subsolo " + Math.abs(level) : level + "º andar";
}
