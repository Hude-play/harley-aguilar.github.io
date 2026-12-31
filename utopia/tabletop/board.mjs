import { WIDTH, HEIGHT, WORLD_MIN, WORLD_MAX, WALL_WIDTH, bound, tokenArtBounds, mapImageBounds, mapPositionFor, reshapeMapSegments, resizeCorners, floorOf, cameraPolygon, lightPolygon, occludingSegments, solidWalls, sources, translatePiece } from "./model.mjs?v=navegacao";

const CELL = 48;
const PIXEL_WIDTH = WIDTH * CELL;
const PIXEL_HEIGHT = HEIGHT * CELL;
const theme = getComputedStyle(document.documentElement);
const color = (name) => theme.getPropertyValue("--utopia-" + name).trim();
const INK = color("ink");
const HIGHLIGHT = color("accent-strong");
const PANEL_COLOR = color("panel");
const LABEL_COLOR = color("text");
const terrain = document.createElement("canvas");
const terrainContext = terrain.getContext("2d", { alpha: false });
const lightLayer = document.createElement("canvas");
const lighting = lightLayer.getContext("2d");
const mask = document.createElement("canvas");
const shadow = mask.getContext("2d");
const actorLayer = document.createElement("canvas");
const actors = actorLayer.getContext("2d");
const floor = document.createElement("canvas");
floor.width = PIXEL_WIDTH;
floor.height = PIXEL_HEIGHT;

function defaultMap() {
  const context = floor.getContext("2d");
  context.fillStyle = "#2d253b";
  context.fillRect(0, 0, PIXEL_WIDTH, PIXEL_HEIGHT);

  context.fillStyle = "#3a304b";
  context.fillRect(CELL, 7 * CELL, (WIDTH - 2) * CELL, 2 * CELL);
  context.fillRect(11 * CELL, 2 * CELL, 4 * CELL, 12 * CELL);
  for (const sector of [
    { x: 4, y: 3, w: 7, h: 10, fill: "#55446b", name: "TERMINAL" },
    { x: 15, y: 3, w: 5, h: 10, fill: "#473957", name: "SUBESTAÇÃO" },
    { x: 11, y: 6, w: 4, h: 5, fill: "#3b304d", name: "PASSAGEM" }
  ]) {
    const x = sector.x * CELL;
    const y = sector.y * CELL;
    context.fillStyle = sector.fill;
    context.fillRect(x, y, sector.w * CELL, sector.h * CELL);
    context.strokeStyle = color("lilac") + "40";
    context.strokeRect(x + 8, y + 8, sector.w * CELL - 16, sector.h * CELL - 16);
    context.font = "600 18px monospace";
    const textWidth = context.measureText(sector.name).width;
    context.fillStyle = INK;
    context.fillRect(x + 12, y + 12, textWidth + 18, 28);
    context.fillStyle = LABEL_COLOR;
    context.fillText(sector.name, x + 21, y + 32);
  }

  // Fixtures read as map features and leave the underlying grid aligned.
  for (const [x, y, w, h] of [[5, 4, 1, 3], [8, 4, 2, 1], [5, 10, 2, 2], [8, 11, 2, 1],
    [16, 4, 1, 2], [18, 6, 1, 2], [16, 11, 3, 1], [1, 3, 2, 3], [21, 9, 2, 3]]) {
    const left = x * CELL + 6;
    const top = y * CELL + 6;
    const width = w * CELL - 12;
    const height = h * CELL - 12;
    context.fillStyle = color("field");
    context.fillRect(left, top, width, height);
    context.strokeStyle = color("line") + "80";
    context.strokeRect(left, top, width, height);
    context.strokeRect(left + 3, top + 3, width - 6, height - 6);
    context.fillStyle = color("line") + "44";
    if (width > height) {
      for (let offset = 14; offset < width - 8; offset += 12) {
        context.fillRect(left + offset, top + 6, 2, height - 12);
      }
    } else {
      for (let offset = 14; offset < height - 8; offset += 12) {
        context.fillRect(left + 6, top + offset, width - 12, 2);
      }
    }
  }

  // Survey ticks sit in the unused perimeter of the printed sample map.
  context.font = "14px monospace";
  context.fillStyle = color("muted");
  context.textAlign = "center";
  for (let x = 0; x < WIDTH; x += 2) {
    const center = (x + .5) * CELL;
    context.fillText(String(x + 1).padStart(2, "0"), center, CELL * .5);
    context.fillRect(center, CELL * .65, 1, 7);
  }
  for (let y = 2; y < HEIGHT; y += 2) {
    const center = (y + .5) * CELL;
    context.fillText(String.fromCharCode(65 + y), CELL * .35, center + 5);
    context.fillRect(CELL * .56, center, 7, 1);
  }
}
defaultMap();

export function boardView(canvas, { x = WIDTH / 2, y = HEIGHT / 2, zoom = 1 } = {}) {
  const { width, height } = canvas;
  const scale = zoom * Math.min(width / PIXEL_WIDTH, height / PIXEL_HEIGHT);
  const halfWidth = width / (2 * CELL * scale);
  const halfHeight = height / (2 * CELL * scale);
  return { scale, width, height, halfWidth, halfHeight,
    left: x - halfWidth, right: x + halfWidth, top: y - halfHeight, bottom: y + halfHeight };
}

function transformView(context, { scale, left, top }) {
  context.setTransform(scale, 0, 0, scale, -left * CELL * scale, -top * CELL * scale);
}

function clearLayer(context, { width, height }) {
  const { canvas } = context;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  context.resetTransform();
  context.clearRect(0, 0, width, height);
}

function grid(context, { left, top, right, bottom }) {
  context.beginPath();
  for (let x = Math.ceil(left); x <= right; x++) {
    context.moveTo(x * CELL, top * CELL);
    context.lineTo(x * CELL, bottom * CELL);
  }
  for (let y = Math.ceil(top); y <= bottom; y++) {
    context.moveTo(left * CELL, y * CELL);
    context.lineTo(right * CELL, y * CELL);
  }
  context.strokeStyle = "#110b1b73";
  context.lineWidth = 3;
  context.stroke();
  context.strokeStyle = "#e5d3ff63";
  context.lineWidth = 1.4;
  context.stroke();
}

function gridMarks(context, { left, top, right, bottom, uiScale }) {
  if (CELL * uiScale < 12) return;
  // Emphasize four-square blocks while keeping the one-square grid intact.
  context.strokeStyle = HIGHLIGHT + "68";
  context.lineWidth = 1;
  context.beginPath();
  for (let x = Math.ceil(left / 4) * 4; x < right; x += 4) {
    for (let y = Math.ceil(top / 4) * 4; y < bottom; y += 4) {
      context.moveTo(x * CELL - 3, y * CELL);
      context.lineTo(x * CELL + 3, y * CELL);
      context.moveTo(x * CELL, y * CELL - 3);
      context.lineTo(x * CELL, y * CELL + 3);
    }
  }
  context.stroke();
}

let geometryCache;
function boardGeometry(room, state, playerView) {
  const floor = room.id + "/" + room.floor + "/" + playerView;
  if (geometryCache?.floor === floor && geometryCache.wallsRef === state.walls && geometryCache.doorsRef === state.doors) {
    return geometryCache;
  }
  const shape = ({ a, b, width }) => [a.x, a.y, b.x, b.y, width];
  const signature = JSON.stringify([state.walls.map(shape), state.doors.map(door => [...shape(door), door.open === true])]);
  if (geometryCache?.floor !== floor || geometryCache.signature !== signature) {
    const walls = solidWalls(state);
    geometryCache = { floor, signature, walls, obstacles: occludingSegments(state, walls), paths: new Map() };
  }
  Object.assign(geometryCache, { wallsRef: state.walls, doorsRef: state.doors });
  return geometryCache;
}

function visibilityPath(geometry, source, camera = false) {
  const position = source.x + "," + source.y + "," + source.radius;
  const id = (camera ? "camera:" : "light:") + (source.id ?? position);
  const signature = camera ? position + "," + source.direction + "," + source.aperture : position;
  let cached = geometry.paths.get(id);
  if (cached?.signature === signature) return cached.path;
  const path = new Path2D();
  const points = camera ? cameraPolygon(source, geometry.obstacles) : lightPolygon(source, geometry.obstacles);
  for (const [index, point] of points.entries()) {
    if (index === 0) path.moveTo(point.x * CELL, point.y * CELL);
    else path.lineTo(point.x * CELL, point.y * CELL);
  }
  path.closePath();
  geometry.paths.set(id, { signature, path });
  if (geometry.paths.size > 128) geometry.paths.delete(geometry.paths.keys().next().value);
  return path;
}

function inView({ x, y }, radius, view) {
  return x + radius >= view.left && x - radius <= view.right && y + radius >= view.top && y - radius <= view.bottom;
}

function segmentInView({ a, b, width }, view, extra = 0) {
  const padding = (width ?? WALL_WIDTH.default) / 2 + extra;
  return Math.max(a.x, b.x) + padding >= view.left && Math.min(a.x, b.x) - padding <= view.right
    && Math.max(a.y, b.y) + padding >= view.top && Math.min(a.y, b.y) - padding <= view.bottom;
}

let terrainCache;
function drawTerrain(context, view, projection, geometry, map, bounds, template, ambient, gridOpacity) {
  const key = [projection, template, ambient, gridOpacity, bounds?.x, bounds?.y, bounds?.w, bounds?.h].join("/");
  if (terrainCache?.key !== key || terrainCache.map !== map || terrainCache.geometry !== geometry) {
    clearLayer(terrainContext, view);
    terrainContext.fillStyle = PANEL_COLOR;
    terrainContext.fillRect(0, 0, view.width, view.height);
    transformView(terrainContext, view);
    if (bounds) {
      const { x, y, w, h } = bounds;
      terrainContext.drawImage(map, x * CELL, y * CELL, w * CELL, h * CELL);
    } else if (template !== "empty") terrainContext.drawImage(floor, 0, 0);
    if (ambient > 0) {
      const level = ambient / 100;
      terrainContext.save();
      terrainContext.resetTransform();
      terrainContext.globalCompositeOperation = "screen";
      terrainContext.globalAlpha = level * (.29 + .16 * level);
      terrainContext.fillStyle = "#fff";
      terrainContext.fillRect(0, 0, view.width, view.height);
      terrainContext.restore();
    }
    if (gridOpacity > 0) {
      terrainContext.save();
      terrainContext.globalAlpha = gridOpacity;
      grid(terrainContext, view);
      gridMarks(terrainContext, view);
      terrainContext.restore();
    }
    drawWalls(terrainContext, geometry.walls, view);
    terrainCache = { key, map, geometry };
  }
  context.resetTransform();
  context.drawImage(terrain, 0, 0);
  transformView(context, view);
}

let lightingCache;
const FOG_COLOR = "#09060e";
function buildLighting(view, projection, geometry, lights, fog) {
  const key = projection + "/" + fog + "/" + lights.map(({ x, y, radius, color, intensity }) =>
    [x, y, radius, color, intensity].join(",")).join("/");
  if (lightingCache?.geometry === geometry && lightingCache.key === key) return;
  clearLayer(lighting, view);
  transformView(lighting, view);
  if (fog) {
    clearLayer(shadow, view);
    shadow.fillStyle = FOG_COLOR;
    shadow.fillRect(0, 0, view.width, view.height);
    transformView(shadow, view);
  }
  for (const light of lights) {
    const path = visibilityPath(geometry, light);
    const x = light.x * CELL;
    const y = light.y * CELL;
    const radius = light.radius * CELL;
    lighting.save();
    lighting.clip(path);
    const tint = lighting.createRadialGradient(x, y, 0, x, y, radius);
    const intensity = (light.intensity ?? 70) / 100;
    const opacity = value => Math.round(value * intensity).toString(16).padStart(2, "0");
    tint.addColorStop(0, light.color + opacity(fog ? 200 : 145));
    tint.addColorStop(.44, light.color + opacity(85));
    tint.addColorStop(.78, light.color + opacity(29));
    tint.addColorStop(1, light.color + "00");
    lighting.fillStyle = tint;
    lighting.globalCompositeOperation = "screen";
    lighting.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    lighting.restore();
    if (!fog) continue;
    shadow.save();
    shadow.clip(path);
    shadow.globalCompositeOperation = "destination-out";
    const opening = shadow.createRadialGradient(x, y, 0, x, y, radius);
    opening.addColorStop(0, "#fff");
    opening.addColorStop(.68, "#fff");
    opening.addColorStop(.87, "#fffc");
    opening.addColorStop(1, "#fff0");
    shadow.fillStyle = opening;
    shadow.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    shadow.restore();
  }
  lightingCache = { geometry, key };
}

function lightEffects(context, view, projection, geometry, lights, fog, tokens, artFor) {
  if (!lights.length) {
    if (!fog) for (const token of tokens) drawTokenArt(context, token, artFor(token));
    else {
      context.save();
      context.resetTransform();
      context.fillStyle = FOG_COLOR;
      context.fillRect(0, 0, view.width, view.height);
      context.restore();
    }
    return;
  }
  buildLighting(view, projection, geometry, lights, fog);
  context.save();
  context.resetTransform();
  context.globalCompositeOperation = "screen";
  context.drawImage(lightLayer, 0, 0);
  context.globalCompositeOperation = "source-over";
  if (tokens.length) {
    clearLayer(actors, view);
    transformView(actors, view);
    for (const token of tokens) drawTokenArt(actors, token, artFor(token));
    actors.save();
    actors.resetTransform();
    actors.globalCompositeOperation = "source-atop";
    actors.globalAlpha = .21;
    actors.drawImage(lightLayer, 0, 0);
    actors.restore();
    context.drawImage(actorLayer, 0, 0);
  }
  if (fog) context.drawImage(mask, 0, 0);
  context.restore();
}

function segment(context, a, b) {
  context.beginPath();
  context.moveTo(a.x * CELL, a.y * CELL);
  context.lineTo(b.x * CELL, b.y * CELL);
  context.stroke();
}

const DOOR_COLOR = "#ffd298";
const CAMERA_COLOR = color("amethyst");

function drawWalls(context, walls, view) {
  context.save();
  context.lineCap = "butt";
  for (const wall of walls) {
    if (!segmentInView(wall, view, .1)) continue;
    context.lineWidth = (wall.width ?? WALL_WIDTH.default) * CELL + 2;
    context.strokeStyle = INK;
    segment(context, wall.a, wall.b);
    context.lineWidth -= 2;
    context.strokeStyle = "#ddc8f8";
    segment(context, wall.a, wall.b);
  }
  context.restore();
}

function doorTip(door, opening = door.open ? 1 : 0) {
  const angle = opening * Math.PI / 2;
  const dx = door.b.x - door.a.x, dy = door.b.y - door.a.y;
  return { x: door.a.x + dx * Math.cos(angle) - dy * Math.sin(angle), y: door.a.y + dx * Math.sin(angle) + dy * Math.cos(angle) };
}

export function distanceToSegment(point, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(point.x - a.x - dx * t, point.y - a.y - dy * t);
}

export function worldPoint(canvas, event, view) {
  const rect = canvas.getBoundingClientRect();
  const { left, top, halfWidth, halfHeight } = boardView(canvas, view);
  const x = left + bound((event.clientX - rect.left) / rect.width, 0, 1) * 2 * halfWidth;
  const y = top + bound((event.clientY - rect.top) / rect.height, 0, 1) * 2 * halfHeight;
  return { x, y };
}

export function doorAt(canvas, event, doors, view, point = worldPoint(canvas, event, view)) {
  let hit = null;
  let nearest = Infinity;
  const { halfWidth } = boardView(canvas, view);
  const touch = event.pointerType === "touch";
  const margin = Math.min(touch ? .8 : .48, (touch ? 26 : 14) * halfWidth / canvas.clientWidth);
  for (const door of doors) {
    const distance = Math.min(distanceToSegment(point, door.a, doorTip(door)), distanceToSegment(point, door.a, door.b));
    if (distance > Math.max(margin, (door.width ?? WALL_WIDTH.default) / 2) || distance >= nearest) continue;
    hit = door;
    nearest = distance;
  }
  return hit;
}

function drawDoors(context, doors, hoveredDoor, positions, view) {
  context.save();
  context.lineCap = "butt";
  for (const door of doors) {
    const opening = positions?.get(door.id) ?? (door.open ? 1 : 0);
    const tip = doorTip(door, opening);
    if (!segmentInView(door, view, .12) && !segmentInView({ a: door.a, b: tip, width: door.width }, view, .12)) continue;
    const active = door.id === hoveredDoor;
    const width = Math.max(3, (door.width ?? WALL_WIDTH.default) * CELL);
    if (opening > .02) {
      context.lineWidth = 1.5;
      context.strokeStyle = DOOR_COLOR + "80";
      context.setLineDash([4, 5]);
      segment(context, door.a, door.b);
      context.setLineDash([]);
    }
    context.lineWidth = width + (active ? 5 : 2);
    context.strokeStyle = INK;
    segment(context, door.a, tip);
    context.lineWidth = width + (4 - width) * opening;
    context.strokeStyle = active ? LABEL_COLOR : DOOR_COLOR;
    segment(context, door.a, tip);
    context.fillStyle = active ? LABEL_COLOR : DOOR_COLOR;
    for (const point of [door.a, door.b]) context.fillRect(point.x * CELL - 3, point.y * CELL - 3, 6, 6);
  }
  context.restore();
}

function drawStairs(context, stairs, view) {
  for (const stair of stairs) {
    if (!inView(stair, .4, view)) continue;
    const direction = stair.direction ?? Math.sign(stair.to - floorOf(stair));
    context.save();
    context.translate(stair.x * CELL, stair.y * CELL);
    context.fillStyle = "#10292e";
    context.strokeStyle = "#a6e9df";
    context.lineWidth = 2;
    context.fillRect(-16, -15, 32, 30);
    context.strokeRect(-16, -15, 32, 30);
    context.beginPath();
    for (const y of [-6, 0, 6]) {
      context.moveTo(-10, y);
      context.lineTo(-2, y);
    }
    context.moveTo(7, 8 * direction);
    context.lineTo(7, -8 * direction);
    context.moveTo(3, -4 * direction);
    context.lineTo(7, -8 * direction);
    context.lineTo(11, -4 * direction);
    context.stroke();
    context.restore();
  }
}

function drawPlacement(context, placement) {
  if (!placement?.start) return;
  const { start, end, type, width } = placement;
  context.save();
  context.fillStyle = context.strokeStyle = type === "door" ? DOOR_COLOR : HIGHLIGHT;
  context.lineWidth = type === "wall" ? Math.max(2, width * CELL) : 3;
  context.globalAlpha = .65;
  context.setLineDash([7, 5]);
  if (end) segment(context, start, end);
  context.fillRect(start.x * CELL - 4, start.y * CELL - 4, 8, 8);
  context.restore();
}

function drawCameras(context, cameras, geometry, showCones, view) {
  for (const camera of cameras) {
    if (!inView(camera, showCones ? camera.radius : .5, view)) continue;
    context.save();
    if (showCones) {
      const path = visibilityPath(geometry, camera, true);
      context.fillStyle = CAMERA_COLOR + "44";
      context.fill(path);
      context.strokeStyle = DOOR_COLOR + "b0";
      context.setLineDash([5, 4]);
      context.lineWidth = 1.5;
      context.stroke(path);
      context.setLineDash([]);
    }
    context.translate(camera.x * CELL, camera.y * CELL);
    context.rotate(camera.direction * Math.PI / 180);
    context.fillStyle = INK;
    context.fillRect(-10, -8, 20, 16);
    context.strokeStyle = DOOR_COLOR;
    context.lineWidth = 2;
    context.strokeRect(-9, -7, 18, 14);
    context.beginPath();
    context.moveTo(-3, -3);
    context.lineTo(4, 0);
    context.lineTo(-3, 3);
    context.closePath();
    context.fillStyle = HIGHLIGHT;
    context.fill();
    context.restore();
  }
}

function drawResizeHandle(context, point, zoom, size) {
  size /= zoom;
  const upper = point.sx !== point.sy;
  const x = point.x * CELL - size / 2;
  const y = point.y * CELL - size / 2;
  context.save();
  context.fillStyle = INK;
  context.strokeStyle = HIGHLIGHT;
  context.lineWidth = 2 / zoom;
  context.fillRect(x, y, size, size);
  context.strokeRect(x, y, size, size);
  context.beginPath();
  context.moveTo(x + size * .26, y + size * (upper ? .74 : .26));
  context.lineTo(x + size * .74, y + size * (upper ? .26 : .74));
  context.stroke();
  context.restore();
}

function drawTokenArt(context, token, art) {
  const box = tokenArtBounds(token, art);
  const x = token.x * CELL;
  const y = token.y * CELL;
  const half = box.w * CELL / 2;
  context.save();
  if (token.hidden) context.globalAlpha = .6;
  if (art) {
    context.beginPath();
    context.ellipse(x, (box.y + box.h) * CELL - 2, Math.max(3, half * .83), Math.max(2, half * .24), 0, 0, Math.PI * 2);
    context.fillStyle = "#09060e87";
    context.fill();
    context.drawImage(art, box.x * CELL, box.y * CELL, box.w * CELL, box.h * CELL);
    context.restore();
    return;
  }
  context.beginPath();
  const corner = half * .55;
  for (const [dx, dy] of [
    [-corner, -half], [corner, -half], [half, -corner], [half, corner],
    [corner, half], [-corner, half], [-half, corner], [-half, -corner],
  ]) context.lineTo(x + dx, y + dy);
  context.closePath();
  context.fillStyle = INK;
  context.fill();
  context.strokeStyle = INK;
  context.lineWidth = 5;
  context.stroke();
  context.lineWidth = 2;
  context.strokeStyle = token.color;
  if (token.hidden) context.setLineDash([4, 3]);
  context.stroke();
  context.font = "bold " + bound(half, 12, 38) + "px monospace";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = LABEL_COLOR;
  context.fillText(Array.from(token.name).slice(0, 2).join("").toUpperCase(), x, y + 1);
  context.restore();
}

function drawTokenFocus(context, token, art, selected, view) {
  const area = tokenArtBounds(token, art);
  const x = token.x * CELL;
  const y = token.y * CELL;
  const unit = 1 / view.uiScale;
  const pad = 5 * unit;
  const left = area.x * CELL - pad, right = (area.x + area.w) * CELL + pad;
  const top = area.y * CELL - pad, bottom = (area.y + area.h) * CELL + pad;
  context.save();
  context.beginPath();
  if (selected) {
    const arm = Math.min(8 * unit, (right - left) / 3);
    for (const [cornerX, cornerY, dx, dy] of [[left, top, 1, 1], [right, top, -1, 1], [right, bottom, -1, -1], [left, bottom, 1, -1]]) {
      context.moveTo(cornerX + dx * arm, cornerY);
      context.lineTo(cornerX, cornerY);
      context.lineTo(cornerX, cornerY + dy * arm);
    }
  } else {
    context.moveTo(x - 7 * unit, bottom);
    context.lineTo(x + 7 * unit, bottom);
  }
  context.lineWidth = 4 * unit;
  context.strokeStyle = INK;
  context.stroke();
  context.lineWidth = (selected ? 2 : 1.5) * unit;
  context.strokeStyle = selected ? LABEL_COLOR : token.color;
  context.stroke();

  if (selected && token.x >= view.left && token.x <= view.right && token.y >= view.top && token.y <= view.bottom) {
    context.font = "600 20px system-ui";
    const width = Math.min(210, Math.ceil(context.measureText(token.name).width)) + 16;
    const labelX = bound(x, view.left * CELL + width / 2 + 3, view.right * CELL - width / 2 - 3);
    const labelOffset = area.h * CELL / 2 + 20;
    const labelY = y > view.bottom * CELL - labelOffset - 10 ? y - labelOffset : y + labelOffset;
    context.fillStyle = "#160d24";
    context.fillRect(labelX - width / 2, labelY - 13, width, 26);
    context.strokeStyle = token.color;
    context.lineWidth = 1.5;
    context.strokeRect(labelX - width / 2, labelY - 13, width, 26);
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = LABEL_COLOR;
    context.fillText(token.name, labelX, labelY + 1, width - 14);
  }
  context.restore();
}

export function drawBoard(canvas, room, options) {
  const { selected, placement, map, mapDraft, tokenDraft, resizeToken, drag, hoveredDoor, playerView, viewer, previewViewer,
    showCameras, doorPositions, group, selectionBox, groupOffset, artFor = () => null, ambient = room.state.ambient ?? 0 } = options;
  const view = boardView(canvas, options.view);
  view.uiScale = view.scale * canvas.clientWidth / view.width;
  const projection = [view.width, view.height, view.scale, view.left, view.top, view.uiScale].join(",");
  const context = canvas.getContext("2d");
  const draft = mapDraft || groupOffset || drag || tokenDraft;
  const state = draft ? { ...room.state } : room.state;
  if (drag || tokenDraft) state.tokens = room.state.tokens.map(token => {
    if (token.id === drag?.id) return { ...token, ...drag.point };
    if (token.id === tokenDraft?.id) return { ...token, size: tokenDraft.size };
    return token;
  });
  if (groupOffset) for (const layer of new Set(group.values())) {
    state[layer] = state[layer].map(piece => group.has(piece.id)
      ? translatePiece(piece, groupOffset.dx, groupOffset.dy) : piece);
  }
  if (mapDraft) Object.assign(state, reshapeMapSegments(state, mapDraft, mapDraft.attachExisting));
  const geometry = boardGeometry(room, state, playerView);
  const imageBounds = map && mapImageBounds(map.width, map.height, mapDraft ?? mapPositionFor(state.mapPlacement, room.map));
  drawTerrain(context, view, projection, geometry, map, imageBounds, state.template, ambient, options.gridOpacity ?? .55);
  const doors = state.doors;
  const fog = playerView && state.fog;
  drawDoors(context, fog ? doors.filter(door => !door.reachable) : doors, hoveredDoor, doorPositions, view);
  drawStairs(context, state.stairs ?? [], view);
  const sightViewer = previewViewer ?? (playerView ? viewer : null);
  const drawingOrder = state.tokens.filter(token => inView(token, (token.size ?? .75) / 2 + .75, view))
    .sort((a, b) => a.y - b.y);
  const visibleLights = sources(state, sightViewer).filter(light => inView(light, light.radius, view));
  lightEffects(context, view, projection, geometry, visibleLights, fog, drawingOrder, artFor);
  if (fog) drawDoors(context, doors.filter(door => door.reachable), hoveredDoor, doorPositions, view);
  if (!playerView) {
    drawPlacement(context, placement);
    drawCameras(context, state.cameras ?? [], geometry, showCameras, view);
    for (const light of state.lights) {
      if (!inView(light, .3, view)) continue;
      const x = light.x * CELL;
      const y = light.y * CELL;
      context.beginPath();
      context.moveTo(x, y - 7);
      context.lineTo(x + 7, y);
      context.lineTo(x, y + 7);
      context.lineTo(x - 7, y);
      context.closePath();
      context.lineWidth = 2;
      context.strokeStyle = INK;
      context.stroke();
      context.fillStyle = light.color;
      context.fill();
    }
    drawSelection(context, state, group, selectionBox, view.uiScale, artFor);
  }
  if (fog) for (const token of drawingOrder) {
    if (token.controller === sightViewer && token.id !== selected) drawTokenFocus(context, token, artFor(token), false, view);
  }
  const selectedToken = state.tokens.find(token => token.id === selected);
  if (selectedToken) {
    const art = artFor(selectedToken);
    drawTokenFocus(context, selectedToken, art, true, view);
    if (resizeToken) for (const corner of resizeCorners(tokenArtBounds(selectedToken, art), .16)) {
      drawResizeHandle(context, corner, view.uiScale, 11);
    }
  }
  if (mapDraft && imageBounds) {
    const { x, y, w, h } = imageBounds;
    context.save();
    context.strokeStyle = HIGHLIGHT;
    context.lineWidth = 2 / view.uiScale;
    context.setLineDash([8 / view.uiScale, 4 / view.uiScale]);
    context.strokeRect(x * CELL, y * CELL, w * CELL, h * CELL);
    context.restore();
    for (const corner of resizeCorners(imageBounds)) drawResizeHandle(context, corner, view.uiScale, 14);
  }
}

function drawSelection(context, state, group, selectionBox, zoom, artFor) {
  if (!group?.size && !selectionBox) return;
  context.save();
  context.lineWidth = 2.5 / zoom;
  context.strokeStyle = HIGHLIGHT;
  for (const layer of new Set(group?.values())) {
    for (const piece of state[layer]) {
      if (!group?.has(piece.id)) continue;
      if (piece.a) {
        context.save();
        context.lineWidth = Math.max(5 / zoom, (piece.width ?? WALL_WIDTH.default) * CELL + 4 / zoom);
        context.globalAlpha = .72;
        segment(context, piece.a, piece.b);
        context.restore();
      } else {
        const { x, y, w, h } = layer === "tokens" ? tokenArtBounds(piece, artFor(piece))
          : { x: piece.x - .37, y: piece.y - .37, w: .74, h: .74 };
        context.strokeRect(x * CELL - 2, y * CELL - 2, w * CELL + 4, h * CELL + 4);
      }
    }
  }
  if (selectionBox) {
    const { a, b } = selectionBox;
    context.globalAlpha = .18;
    context.fillStyle = HIGHLIGHT;
    context.fillRect(a.x * CELL, a.y * CELL, (b.x - a.x) * CELL, (b.y - a.y) * CELL);
    context.globalAlpha = 1;
    context.setLineDash([7 / zoom, 4 / zoom]);
    context.strokeRect(a.x * CELL, a.y * CELL, (b.x - a.x) * CELL, (b.y - a.y) * CELL);
  }
  context.restore();
}

export function pointAt(canvas, event, corners = false, view, offset = { x: 0, y: 0 }) {
  const exact = worldPoint(canvas, event, view);
  const x = exact.x - offset.x;
  const y = exact.y - offset.y;
  if (corners) return { x: bound(Math.round(x), WORLD_MIN, WORLD_MAX), y: bound(Math.round(y), WORLD_MIN, WORLD_MAX) };
  const center = value => bound(Math.floor(value) + .5, WORLD_MIN + .5, WORLD_MAX - .5);
  return { x: center(x), y: center(y) };
}
