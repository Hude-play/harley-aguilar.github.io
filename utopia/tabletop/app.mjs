import {remote} from "/harley-aguilar.github.io/utopia/gateway.mjs";
import { WIDTH, HEIGHT, WORLD_MIN, WORLD_MAX, COLORS, WALL_WIDTH, MAP_POSITION, MAP_SCALE, TOKEN_SIZE, TOKEN_IMAGE, MAP_IMAGE, MOVE_PATH_LIMIT, SCENE_LAYERS, SCENE_GEOMETRY_LIMITS, overlapInterval, bound, vector, rayHit, movementBarriers, movementBlocked, normalizeInviteCode, mapImageBounds, mapPositionFor, placedMapSegment, solidWalls, wallContains, resizeCorners, scaleMapAtCorner, tokenArtBounds, projectRoom, floorLabel } from "./model.mjs?v=revisao";
import { boardView, doorAt, drawBoard, distanceToSegment, pointAt, worldPoint } from "./board.mjs?v=atlas6";
import { MIN_ZOOM, MAX_ZOOM, zoomAround, touchPair, pinchView } from "./map-navigation.mjs?v=navegacao";

const $ = selector => document.querySelector(selector);
const params = new URLSearchParams(location.search);
const canvas = $("#board");
const pieceDialog = $("#piece-dialog");
const pieceForm = $("#piece-form");
const createForm = $("#create-form");
const joinForm = $("#join-form");
const colorNames = ["Verde-lima", "Ciano", "Violeta", "Âmbar", "Rosa", "Menta", "Ametista", "Lilás-claro"];

let session;
let room;
let selected;
let inspected;
const selectedPieces = new Map();
let groupGesture;
let pendingMove;
let pendingGroup;
let tool = "select";
let pendingSegment;
let hoveredDoor;
let hoveredEditor;
let cursor;
let drag;
let pieceSpec;
let map;
let mapKey;
let polling;
let syncing = false;
let writing = false;
let toastTimer;
let animation;
let visionPreview;
let tokenAssetsChanged = false;
const panelVersions = new Map();
let focusedPlayer;
let cameraSpec;
let wallSpec;
let stairSpec;
let mapAnalysis;
let mapDraft;
let pendingMapEdit;
let mapUploading = false;
let objectDrag;
let objectMenuTarget;
let tokenSizeTarget;
let sheetSpec;
let sheetDirty = false;
const notifications = $("#notifications-dialog");
let invitationVersion;
let readingInvitations = false;
const tokenImageCache = new Map();
let imageWrite;
let artTarget;
let ambientDraft = null;
let queuedAmbient = null;
const ambientInput = $("#ambient");
const ambientValue = $("#ambient-value");
const wallWidth = $("#wall-width");
const wallForm = $("#wall-form");
const stairForm = $("#stair-form");
const cameraForm = $("#camera-form");
const analysisDialog = $("#map-analysis-dialog");
const analysisForm = $("#map-analysis-form");
const analysisCanvas = $("#map-analysis-preview");
const analysisSensitivity = $("#analysis-sensitivity");
const analyzeMap = $("#map-analyze");
const mapEditor = $("#map-placement");
const editMapButton = $('[data-tool="map"]');
const mapFile = $("#map-file");
const sceneMapOptions = $("#scene-map-options");
const objectOptions = $("#object-options");
const tokenOptions = $("#token-options");
const tokenSizeDialog = $("#token-size-dialog");
const tokenSizeForm = $("#token-size-form");
const sheetDialog = $("#enemy-dialog");
const sheetFrame = $("#enemy-frame");
const inspector = $("#token-inspector");
const artInput = $("#token-art-file");
const artPick = $("#token-art-pick");

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}
function button(text, action, label) {
  const element = node("button", text);
  element.type = "button";
  if (label) element.setAttribute("aria-label", label);
  element.addEventListener("click", action);
  return element;
}
function status(text) {
  const feedback = document.querySelector("dialog[open] [data-scene-feedback]");
  if (feedback) { feedback.textContent = text; return; }
  const toast = $("#toast");
  toast.textContent = text;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3800);
}
function notice(text = "") {
  $("#lobby-notice").textContent = text;
  $("#lobby-notice").hidden = !text;
}
async function request(path, method = "GET", body) {
  const options = { method };
  if (body instanceof Blob) options.body = body;
  else if (body !== undefined) {
    options.body = JSON.stringify(body);
    options.headers = { "Content-Type": "application/json" };
  }
  const response = await remote(path, options);
  if (response.status === 204) return null;
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error ?? "A conexão com a mesa falhou. Tente novamente.");
    error.status = response.status;
    throw error;
  }
  return result;
}
function inviteCode(input) {
  const value = input.trim();
  const code = normalizeInviteCode(value);
  if (code) return code;
  try { return normalizeInviteCode(new URL(value, location.origin).searchParams.get("convite")); }
  catch { return ""; }
}
function openLogin(invite = "") {
  const search = invite ? "?convite=" + invite : "";
  $("#google-login").href = "/api/google/iniciar" + search;
  $("#sites-login").href = location.href;
  $("#google-login").hidden = !session?.google;
  $("#google-note").hidden = !!session?.google;
  if (!$("#login-dialog").open) $("#login-dialog").showModal();
}
function setupAccount() {
  const user = session?.user;
  $("#account-name").textContent = user?.name ?? "";
  $("#account-action").hidden = !!user && (!session.google || user.provider === "google");
  $("#account-action").textContent = user ? "Vincular Google" : "Entrar na conta";
  $("#google-logout").hidden = user?.provider !== "google";
  $("#site-logout").hidden = user?.provider !== "chatgpt";
  $("#notifications-button").hidden = !user;
}
async function refreshInvitations() {
  if (!session?.user || readingInvitations) return;
  readingInvitations = true;
  const feedback = $("#notification-feedback");
  try {
    const invitations = await request("/api/convites");
    const version = JSON.stringify(invitations);
    if (version === invitationVersion) return;
    invitationVersion = version;
    const count = invitations.length;
    $("#notification-count").textContent = count;
    $("#notification-count").hidden = !count;
    $("#notifications-button").setAttribute("aria-label", count ? "Convites recebidos (" + count + ")" : "Convites recebidos");
    $("#invite-items").replaceChildren(...invitations.map(invitation => {
      const item = node("li");
      const accept = button("Aceitar", async () => {
        accept.disabled = true;
        feedback.textContent = "";
        try {
          await joinTable(invitation.invite);
          notifications.close();
          canvas.focus({ preventScroll: true });
        } catch (error) { feedback.textContent = error.message; }
        finally { accept.disabled = false; }
      }, "Aceitar convite para " + invitation.name);
      item.append(node("strong", invitation.name), accept);
      return item;
    }));
    if (!count) $("#invite-items").append(node("li", "Você não tem convites pendentes.", "quiet"));
  } catch (error) {
    if (notifications.open) feedback.textContent = error.message;
  } finally { readingInvitations = false; }
}
async function listRooms() {
  const list = $("#room-items");
  list.replaceChildren();
  $("#my-rooms").hidden = !session?.user;
  if (!session?.user) return;
  try {
    const rooms = await request("/api/mesas");
    if (!rooms.length) list.append(node("li", "Você ainda não participa de nenhuma mesa.", "quiet"));
    for (const item of rooms) {
      const li = node("li");
      const link = node("a");
      link.href = "/harley-aguilar.github.io/utopia/mesa.html?mesa=" + item.id;
      link.append(node("strong", item.name), node("span", item.role === "mestre" ? "Mestre" : "Jogador", "quiet"));
      link.addEventListener("click", event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        openRoom(item.id);
      });
      li.append(link);
      list.append(li);
    }
  } catch (error) { notice(error.message); }
}

const isMaster = () => room?.role === "mestre";
const viewer = () => session?.user?.id;
const canEditArt = token => token && (isMaster() || (!token.hidden && token.controller === viewer()));
const allowedToMove = token => canEditArt(token) && !token.lockedBy;
const canToggleTokenLock = token => canEditArt(token) && (isMaster() || token.lockedBy !== "mestre");
const canManageMap = () => isMaster() && Boolean(room?.map) && !$("#preview-light").checked;
const isMapLocked = () => mapPositionFor(room?.state.mapPlacement, room?.map).locked === true;
function roomURL(path = "", level = room.floor) {
  const url = new URL("/api/mesas/" + room.id + path, location.origin);
  url.searchParams.set("andar", String(level));
  return url.pathname + url.search;
}

const mapViewport = canvas.parentElement;
const fullscreen = $("#fullscreen");
const importToken = $("#import-token");
const sceneControls = $("#scene-controls");
const sceneToggle = $("#toggle-scene");
const toolMenu = $("#tools");
const toolToggle = $("#toggle-tools");
const viewMenu = $("#view-menu");
const connection = $("#connection");
const mapUpload = $("#map-upload");
const enterMapOnly = $("#enter-map-only");
const exitMapOnly = $("#exit-map-only");
let mapOnly = false;
const floorSelect = $("#active-floor");
const transferSelect = $("#transfer-floor");
const zoomOut = $("#zoom-out");
const zoomIn = $("#zoom-in");
const mapScale = $("#map-scale");
const gridOpacity = $("#grid-opacity");
try { gridOpacity.value = localStorage.getItem("utopia.grade") ?? "55"; } catch {}
$("#grid-number").value = gridOpacity.value + "%";
gridOpacity.addEventListener("input", () => {
  $("#grid-number").value = gridOpacity.value + "%";
  try { localStorage.setItem("utopia.grade", gridOpacity.value); } catch {}
  paint();
});
$("#quick-upload").addEventListener("click", () => mapUpload.click());
const mapOrigin = { x: WIDTH / 2, y: HEIGHT / 2, zoom: 1 };
const mapView = { ...mapOrigin };
let spaceHeld = false;
let mapDrag = null;
let tapGesture = null;
const touchPoints = new Map();
let pinch = null;
let touchNavigation = false;
let touchSelection;
let mapReadoutDirty = true;

function updateMapView() {
  const { halfWidth, halfHeight } = boardView(canvas, mapView);
  mapView.x = bound(mapView.x, WORLD_MIN + halfWidth, WORLD_MAX - halfWidth);
  mapView.y = bound(mapView.y, WORLD_MIN + halfHeight, WORLD_MAX - halfHeight);
  mapReadoutDirty = true;
  const wasHovering = hoveredDoor || hoveredEditor;
  cursor = null;
  hoveredDoor = null;
  hoveredEditor = null;
  canvas.classList.remove("door-interactive", "piece-interactive", "token-interactive", "token-inspectable");
  if (wasHovering) hint();
  paint();
}
function updateMapReadout() {
  if (!mapReadoutDirty) return;
  mapReadoutDirty = false;
  const percent = Math.round(mapView.zoom * 100) + "%";
  if (mapScale.value !== percent) mapScale.value = percent;
  zoomOut.disabled = mapView.zoom <= MIN_ZOOM;
  zoomIn.disabled = mapView.zoom >= MAX_ZOOM;
}
function changeZoom(delta) {
  const zoom = bound(Math.round((mapView.zoom + delta / 4) * 100) / 100, MIN_ZOOM, MAX_ZOOM);
  if (zoom === mapView.zoom) return;
  mapView.zoom = zoom;
  updateMapView();
}
function mapUnits() {
  const rect = canvas.getBoundingClientRect();
  const { halfWidth, halfHeight } = boardView(canvas, mapView);
  return { x: 2 * halfWidth / rect.width, y: 2 * halfHeight / rect.height };
}
function panMap(dx, dy, units = mapUnits()) {
  if (!dx && !dy) return;
  mapView.x += dx * units.x;
  mapView.y += dy * units.y;
  updateMapView();
}
function unitsForPixels(pixels) {
  const { halfWidth } = boardView(canvas, mapView);
  return 2 * pixels * halfWidth / canvas.clientWidth;
}
function resetMapView() {
  Object.assign(mapView, mapOrigin);
  updateMapView();
}
function frameImage() {
  if (!map || !room?.map) { resetMapView(); return; }
  const { x, y, w, h } = currentMapBounds();
  mapView.x = x + w / 2;
  mapView.y = y + h / 2;
  const { halfWidth, halfHeight } = boardView(canvas);
  mapView.zoom = bound(1.8 * Math.min(halfWidth / w, halfHeight / h), MIN_ZOOM, MAX_ZOOM);
  updateMapView();
}
function setSpaceHeld(enabled) {
  if (spaceHeld === enabled) return;
  spaceHeld = enabled;
  if (enabled || mapDrag) stopActiveGesture();
  hoveredDoor = null;
  hoveredEditor = null;
  canvas.classList.remove("door-interactive", "piece-interactive", "token-interactive", "token-inspectable", "panning", "resize-interactive", "resize-up");
  canvas.classList.toggle("pannable", enabled);
  hint();
  paint();
}
zoomOut.addEventListener("click", () => changeZoom(-1));
zoomIn.addEventListener("click", () => changeZoom(1));
$("#map-fit").addEventListener("click", frameImage);
canvas.addEventListener("wheel", event => {
  if (!room || !(event.ctrlKey || event.metaKey)) return;
  event.preventDefault();
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
  const delta = bound(event.deltaY * unit, -200, 200);
  if (!delta) return;
  const next = zoomAround(mapView, mapView.zoom * Math.exp(-delta * .004), worldPoint(canvas, event, mapView));
  if (next.zoom === mapView.zoom) return;
  Object.assign(mapView, next);
  if (mapDrag) mapDrag.units = mapUnits();
  updateMapView();
}, { passive: false });
function clearSceneSelection(landing = null) {
  pendingMapEdit = null;
  closeObjectOptions();
  inspected = inspected && inspected === selected ? landing?.id ?? null : null;
  selected = landing?.id ?? null;
  stopActiveGesture();
  canvas.classList.remove("panning", "token-interactive", "token-inspectable");
  focusedPlayer = null;
  ambientDraft = queuedAmbient = null;
  setTool("select");
  if (landing) {
    mapView.x = landing.x;
    mapView.y = landing.y;
    updateMapView();
  } else resetMapView();
}
async function switchFloor(level) {
  if (!room || room.floor === level || writing) return;
  const id = room.id;
  writing = true;
  try {
    const latest = await request(roomURL("", level));
    if (room?.id !== id) return;
    room = latest;
    clearSceneSelection();
    render();
  } catch (error) { status(error.message); render(); }
  finally { writing = false; void saveAmbient(); }
}
function setFloorOptions(select, levels) {
  if ([...select.options].map(option => option.value).join(",") === levels.join(",")) return;
  select.replaceChildren(...levels.map(level => new Option(floorLabel(level), String(level))));
}
function renderFloors() {
  if (!isMaster()) return;
  setFloorOptions(floorSelect, room.floors);
  floorSelect.value = String(room.floor);
  floorSelect.disabled = room.floors.length < 2;
  $("#floor-above").disabled = $("#floor-below").disabled = room.floors.length >= 12;
  setFloorOptions(transferSelect, room.floors.filter(level => level !== room.floor));
}
floorSelect.addEventListener("change", () => switchFloor(Number(floorSelect.value)));
$("#floor-below").addEventListener("click", () => action({action:"addFloor",step:-1}));
$("#floor-above").addEventListener("click", () => action({action:"addFloor",step:1}));
$("#transfer-token").addEventListener("submit", async event => {
  event.preventDefault();
  const destination = Number(transferSelect.value);
  if (await action({action:"moveFloor",id:selected,to:destination})) status("Token transferido para " + floorLabel(destination) + ".");
});

function fitMap() {
  if (!room) return;
  const { clientWidth, clientHeight } = mapViewport;
  if (!clientWidth || !clientHeight) return;
  const density = Math.min(devicePixelRatio, 2, 2304 / Math.max(clientWidth, clientHeight));
  const width = Math.round(clientWidth * density), height = Math.round(clientHeight * density);
  if (canvas.width === width && canvas.height === height) return;
  canvas.width = width;
  canvas.height = height;
  updateMapView();
}
const mapLayout = new ResizeObserver(fitMap);
mapLayout.observe(mapViewport);
window.addEventListener("resize", fitMap);

function setSceneOpen(open) {
  if (open && (!isMaster() || mapOnly)) return;
  sceneControls.hidden = !open;
  if (room) updateMapControls();
  sceneToggle.setAttribute("aria-expanded", String(open));
  if (!open) return;
  setToolsOpen(false);
  viewMenu.open = false;
  closeInspector();
  renderScene();
}
function setToolsOpen(open) {
  if (open && (toolToggle.hidden || mapOnly)) return;
  toolMenu.hidden = !open;
  if (room) updateMapControls();
  toolToggle.setAttribute("aria-expanded", String(open));
  if (!open) return;
  setSceneOpen(false);
  viewMenu.open = false;
}
sceneToggle.addEventListener("click", event => {
  setSceneOpen(sceneControls.hidden);
  if (event.detail === 0 && !sceneControls.hidden) $("#close-scene").focus({ preventScroll: true });
});
toolToggle.addEventListener("click", () => setToolsOpen(toolMenu.hidden));
$("#close-scene").addEventListener("click", () => {
  setSceneOpen(false);
  sceneToggle.focus({ preventScroll: true });
});
viewMenu.addEventListener("toggle", () => {
  if (!viewMenu.open) return;
  setSceneOpen(false);
  setToolsOpen(false);
});
function syncFullscreen() {
  const active = document.fullscreenElement === document.documentElement;
  fullscreen.textContent = active ? "Sair da tela cheia" : "Tela cheia";
  fullscreen.setAttribute("aria-pressed", String(active));
  fitMap();
}
fullscreen.addEventListener("click", async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    viewMenu.open = false;
    canvas.focus({ preventScroll: true });
  } catch { status("Tela cheia indisponível neste navegador."); }
});
document.addEventListener("fullscreenchange", syncFullscreen);

function setMapOnly(enabled) {
  if (!room || enabled === mapOnly) return;
  if (enabled && (mapDraft || mapUploading)) {
    status("Conclua a edição ou o envio da imagem para entrar na imersão.");
    return;
  }
  mapOnly = enabled;
  document.body.classList.toggle("map-only", enabled);
  exitMapOnly.hidden = !enabled;
  canvas.setAttribute("aria-describedby", enabled ? "map-only-help" : "board-hint");
  if (enabled) {
    setTool("select");
    setSceneOpen(false);
    setToolsOpen(false);
    viewMenu.open = false;
    renderInspector();
    canvas.focus({ preventScroll: true });
  } else {
    renderInspector();
    enterMapOnly.focus({ preventScroll: true });
  }
  fitMap();
}
enterMapOnly.addEventListener("click", () => setMapOnly(true));
exitMapOnly.addEventListener("click", () => setMapOnly(false));

function showRoom(next) {
  setMapOnly(false);
  stopActiveGesture();
  selectedPieces.clear();
  panelVersions.clear();
  tokenAssetsChanged = false;
  visionPreview = null;
  pendingMove = pendingGroup = null;
  setSceneOpen(false);
  setToolsOpen(false);
  viewMenu.open = false;
  pendingMapEdit = null;
  closeObjectOptions();
  clearInterval(polling);
  room = next;
  const bookLink = $(".read-rules");
  bookLink.href = isMaster() ? "/harley-aguilar.github.io/utopia/livro.html" : "/harley-aguilar.github.io/utopia/livro.html?mesa=" + room.id;
  selected = null;
  inspected = null;
  focusedPlayer = null;
  ambientDraft = queuedAmbient = null;
  pendingSegment = null;
  hoveredDoor = null;
  drag = null;
  tool = "select";
  map = null;
  mapKey = null;
  $("#preview-light").checked = false;
  $("#show-cameras").checked = true;
  $("#lobby").hidden = true;
  $("#table").hidden = false;
  document.body.classList.add("room-active");
  setSpaceHeld(false);
  clearTouchNavigation();
  setTool("select");
  resetMapView();
  window.scrollTo(0, 0);
  render();
  fitMap();
  canvas.focus({ preventScroll: true });
  polling = setInterval(refresh, 1400);
}
function leaveRoom() {
  setMapOnly(false);
  stopActiveGesture();
  setSpaceHeld(false);
  clearTouchNavigation();
  selectedPieces.clear();
  pendingMove = pendingGroup = null;
  clearInterval(polling);
  pendingMapEdit = null;
  visionPreview = null;
  closeObjectOptions();
  for (const [id, entry] of tokenImageCache) forgetTokenImage(id, entry);
  room = null;
  if (document.fullscreenElement === document.documentElement) document.exitFullscreen().catch(() => {});
  document.body.classList.remove("room-active");
  $("#table").hidden = true;
  $("#lobby").hidden = false;
  $("#lobby-title").focus();
  joinForm.elements.invite.value = "";
  notice();
  history.replaceState(null, "", "/harley-aguilar.github.io/utopia/mesa.html");
  listRooms();
}
async function openRoom(id) {
  try {
    const next = await request("/api/mesas/" + id);
    history.replaceState(null, "", "/harley-aguilar.github.io/utopia/mesa.html?mesa=" + next.id);
    showRoom(next);
  } catch (error) {
    notice(error.message);
    if (error.status === 401) openLogin();
  }
}
async function refresh(force = false) {
  if (!room || syncing || (!force && (writing || document.hidden))) return;
  const id = room.id;
  const visibleFloor = room.floor;
  syncing = true;
  try {
    const latest = await request(roomURL(force ? "" : "?versao=" + room.revision));
    if (room?.id !== id || room.floor !== visibleFloor) return;
    if (latest && latest.revision >= room.revision
      && (latest.revision !== room.revision || latest.floor !== room.floor)) {
      room = latest;
      if (latest.floor !== visibleFloor) {
        const own = room.state.tokens.find(token => token.id === selected && token.controller === viewer())
          ?? room.state.tokens.find(token => token.controller === viewer());
        clearSceneSelection(own);
      }
      render();
    }
    connection.hidden = true;
  } catch (error) {
    if (room?.id === id) {
      connection.textContent = error.status === 401 ? "Sessão encerrada" : "Reconectando…";
      connection.hidden = false;
    }
  } finally { syncing = false; }
}

async function action(body) {
  if (!room || writing) return false;
  const id = room.id;
  const visibleFloor = room.floor;
  writing = true;
  if (body.action === "move") pendingMove = { id: body.id, point: body.point };
  if (body.action === "moveSelection") pendingGroup = { dx: body.dx, dy: body.dy };
  if (pendingMove || pendingGroup) paint();
  try {
    const latest = await request(roomURL(), "POST", body);
    if (room?.id !== id) return false;
    if (latest.revision >= room.revision) room = latest;
    const { createdToken, usedStair } = latest;
    pendingMove = pendingGroup = null;
    if (room.floor !== visibleFloor) {
      clearSceneSelection(usedStair ? room.state.tokens.find(token => token.id === body.id) : null);
      if (usedStair) status((room.floor > visibleFloor ? "Subiu" : "Desceu") + " para " + floorLabel(room.floor) + ".");
    }
    render();
    return createdToken || true;
  } catch (error) {
    status(error.message);
    if (error.status === 409) await refresh(true);
    return false;
  } finally {
    writing = false;
    pendingMove = pendingGroup = null;
    paint();
    void saveAmbient();
  }
}
const doorMotion = matchMedia("(prefers-reduced-motion: reduce)");
const doorMoves = new Map();
let doorSceneKey;

function animateDoors(now) {
  const key = room.id + "/" + room.floor;
  if (key !== doorSceneKey) { doorMoves.clear(); doorSceneKey = key; }
  const positions = new Map();
  let moving = false;
  for (const door of room.state.doors) {
    const target = door.open ? 1 : 0;
    let move = doorMoves.get(door.id) ?? { from: target, to: target, start: now };
    const progress = bound((now - move.start) / 220, 0, 1);
    const eased = progress * progress * (3 - 2 * progress);
    const position = move.from + (move.to - move.from) * eased;
    if (doorMotion.matches) move = { from: target, to: target, start: now };
    else if (target !== move.to) move = { from: position, to: target, start: now };
    doorMoves.set(door.id, move);
    positions.set(door.id, doorMotion.matches ? target : position);
    if (move.from !== move.to && now - move.start < 220) moving = true;
  }
  for (const id of doorMoves.keys()) if (!positions.has(id)) doorMoves.delete(id);
  return { positions, moving };
}
doorMotion.addEventListener("change", paint);

function paint() {
  if (animation) return;
  animation = requestAnimationFrame(now => {
    animation = null;
    if (!room) return;
    updateMapReadout();
    if (tokenAssetsChanged) {
      tokenAssetsChanged = false;
      renderTokens();
      renderInspector();
    }
    const preview = isMaster() && $("#preview-light").checked;
    const previewViewer = preview ? focusedPlayer ?? room.state.members.find(member => member.role === "jogador")?.id ?? "" : null;
    if (preview && (visionPreview?.source !== room || visionPreview.viewer !== previewViewer)) {
      visionPreview = { source: room, viewer: previewViewer, room: { ...room, state: projectRoom(room.state, { id: previewViewer }, viewer()) } };
    }
    const visibleRoom = preview ? visionPreview.room : room;
    const doors = animateDoors(now);
    drawBoard(canvas, visibleRoom, {
      gridOpacity: gridOpacity.valueAsNumber / 100,
      selected: selectedPieces.size > 1 ? null : selected, map, mapDraft, drag: drag ?? pendingMove, hoveredDoor, view: mapView,
      playerView: !isMaster() || preview, group: selectedPieces, selectionBox: groupGesture?.box,
      groupOffset: groupGesture?.offset ?? pendingGroup,
      tokenDraft: objectDrag?.token ? { id: objectDrag.token.id, size: objectDrag.size } : null,
      resizeToken: canResizeToken() && !preview && !drag && !pendingMove,
      artFor: tokenImage,
      placement: pendingSegment && { start: pendingSegment, end: cursor, type: tool, width: wallWidth.valueAsNumber || WALL_WIDTH.default },
      viewer: viewer(), previewViewer, showCameras: $("#show-cameras").checked, doorPositions: doors.positions,
      ambient: ambientDraft ?? visibleRoom.state.ambient ?? 0,
    });
    if (doors.moving) paint();
  });
}
function loadMap() {
  const key = room.map ? room.id + "/" + room.map : null;
  if (mapKey === key) return;
  mapKey = key;
  map = null;
  if (!key) return;
  const image = new Image();
  image.onload = () => {
    if (mapKey !== key) return;
    map = image;
    updateMapControls();
    selectUploadedMap();
    paint();
  };
  image.onerror = () => {
    if (!room || mapKey !== key) return;
    mapKey = null;
    status("Falha ao carregar o mapa. Tentando novamente…");
    setTimeout(() => { if (room && !mapKey && room.id + "/" + room.map === key && !document.hidden) loadMap(); }, 7500);
  };
  remote(roomURL("/mapa?id=" + room.map)).then(r=>{if(!r.ok)throw Error();return r.blob()}).then(blob=>{if(mapKey!==key)return;const link=URL.createObjectURL(blob);for(const event of ["load","error"])image.addEventListener(event,()=>URL.revokeObjectURL(link),{once:true});image.src=link}).catch(()=>image.onerror());
}

function tokenArtSource(token) {
  return token.image ? roomURL("/tokens/" + token.id + "/imagem?id=" + token.image) : null;
}
function forgetTokenImage(id, entry) {
  entry.request.abort();
  if (entry.objectURL) URL.revokeObjectURL(entry.objectURL);
  tokenImageCache.delete(id);
}
function tokenImage(token) {
  const asset = tokenImageCache.get(token.id);
  return asset?.version === token.image ? asset?.image ?? null : null;
}
function tokenPreview(token) {
  const asset = tokenImageCache.get(token.id);
  return asset?.version === token.image && asset?.image ? asset.image.src : null;
}
function syncTokenImages() {
  const wanted = new Map(room.state.tokens.map(token => [token.id, tokenArtSource(token)]));
  for (const [id, entry] of tokenImageCache) if (wanted.get(id) !== entry.source) forgetTokenImage(id, entry);
  for (const token of room.state.tokens) {
    const source = wanted.get(token.id);
    if (!source || tokenImageCache.has(token.id)) continue;
    const entry = { source, version: token.image, request: new AbortController() };
    tokenImageCache.set(token.id, entry);
    loadTokenImage(token.id, entry);
  }
}
async function loadTokenImage(id, entry) {
  try {
    let source = entry.source;
    if (source.startsWith("/api/")) {
      const response = await remote(source, { signal: entry.request.signal });
      if (!response.ok) return;
      const blob = await response.blob();
      if (entry.request.signal.aborted) return;
      source = entry.objectURL = URL.createObjectURL(blob);
    }
    const image = new Image();
    image.src = source;
    await image.decode();
    if (tokenImageCache.get(id) !== entry) return;
    entry.image = image;
    tokenAssetsChanged = true;
    paint();
  } catch {}
}

const initials = token => Array.from(token.name).slice(0, 2).join("").toUpperCase();
function inspectToken(token) {
  if (mapOnly || !canEditArt(token)) return;
  if (!room.state.tokens.some(piece => piece.id === token?.id)) return;
  selected = inspected = token.id;
  if (canSelectScene()) setSelectedPiece("tokens", token.id);
  setSceneOpen(false);
  if (isMaster() && token.controller && token.controller !== viewer()) focusedPlayer = token.controller;
  else focusedPlayer = null;
  renderTokens();
  renderInspector();
  updateMovement();
  hint();
  paint();
}
function writeVitals(valueId, barId, current, maximum) {
  const value = maximum > 0 ? dimension.format(current) + " / " + dimension.format(maximum) : dimension.format(current);
  if ($(valueId).textContent !== value) $(valueId).textContent = value;
  $(barId).style.width = (maximum > 0 ? bound(current / maximum, 0, 1) * 100 : 0) + "%";
}
function panelChanged(id, data) {
  const next = JSON.stringify(data);
  if (panelVersions.get(id) === next) return false;
  panelVersions.set(id, next);
  return true;
}
function renderInspector() {
  if (!room) return;
  const token = room.state.tokens.find(piece => piece.id === inspected);
  const restricted = isMaster() && $("#preview-light").checked;
  inspector.hidden = mapOnly || !canEditArt(token) || restricted;
  if (inspector.hidden) return;
  const { vitals, sheet } = room.tokenSheets?.[token.id] ?? {};
  const own = token.controller === viewer();
  const source = tokenPreview(token);
  if (!panelChanged("inspector", [token.id, token.name, token.enemy, token.lockedBy, token.image, own, isMaster(),
    source, vitals, sheet, imageWrite?.id])) return;
  const portrait = $("#token-portrait-image");
  if (source && portrait.getAttribute("src") !== source) portrait.src = source;
  if (!source) portrait.removeAttribute("src");
  portrait.hidden = !source;
  $("#token-portrait-label").hidden = Boolean(source);
  $("#token-portrait-label").textContent = initials(token);
  $("#token-inspector-name").textContent = vitals?.name || token.name;
  const detail = [own && !isMaster() ? "Seu token" : token.enemy ? "Inimigo" : "",
    vitals?.level > 0 ? "Nível " + vitals.level : "", token.lockedBy ? "Travado" : ""].filter(Boolean);
  $("#token-inspector-detail").textContent = detail.join(" · ");
  $("#token-inspector-detail").hidden = !detail.length;
  $("#token-vitals").hidden = !vitals;
  if (vitals) {
    writeVitals("#token-health", "#token-health-bar", vitals.pv ?? 0, vitals.pvMax ?? 0);
    writeVitals("#token-energy", "#token-energy-bar", vitals.pe ?? 0, vitals.peMax ?? 0);
  }
  $("#token-no-vitals").hidden = Boolean(vitals) || (!isMaster() && !own);
  $("#token-no-vitals").textContent = sheet ? "Abra a ficha para definir Vida e Energia." : "Resumo de ficha indisponível.";
  $("#token-open-sheet").hidden = !sheet;
  $("#token-open-sheet").textContent = !vitals && own ? "Adicionar ficha" : "Abrir ficha";
  $("#token-art-controls").hidden = !canEditArt(token);
  artPick.textContent = token.image ? "Trocar PNG" : "Enviar PNG";
  $("#token-art-remove").hidden = !token.image;
  artPick.disabled = $("#token-art-remove").disabled = Boolean(imageWrite);
  const feedback = $("#token-art-feedback");
  feedback.hidden = imageWrite?.id !== token.id;
  feedback.textContent = feedback.hidden ? "" : "Atualizando imagem…";
}

function renderTokens() {
  if (sceneControls.hidden || !$("#token-list").open) return;
  const master = isMaster();
  const entries = room.state.tokens.map(token => ({ token, source: tokenPreview(token) }));
  if (!panelChanged("tokens", [master, inspected, entries.map(({ token, source }) =>
    [token.id, token.name, token.color, token.enemy, token.hidden, token.lockedBy, source])])) return;
  const list = $("#token-items");
  list.replaceChildren();
  if (!room.state.tokens.length) list.append(node("li", "Nenhum token visível.", "quiet"));
  for (const { token, source } of entries) {
    const item = node("li");
    const label = token.name + (token.enemy ? " · Inimigo" : "") + (token.hidden ? " · Oculto" : "") + (token.lockedBy ? " · Travado" : "");
    const currentToken = () => room.state.tokens.find(piece => piece.id === token.id);
    const symbol = source ? node("img", null, "token-thumb") : node("span", initials(token), "token-thumb");
    if (source) { symbol.src = source; symbol.alt = ""; }
    else { symbol.style.color = token.color; symbol.setAttribute("aria-hidden", "true"); }
    const name = node("span", label, "token-label");
    name.prepend(symbol);
    const select = button("", () => {
      setTool("select");
      $("#preview-light").checked = false;
      updateToolControls();
      inspectToken(currentToken());
      canvas.focus({ preventScroll: true });
    });
    select.classList.add("token-items-label");
    select.setAttribute("aria-pressed", token.id === inspected);
    select.append(name);
    item.append(select);
    if (master) {
      if (token.enemy) item.append(button("Ficha", () => openEnemy(currentToken()), "Ficha de " + token.name));
      item.append(button("Editar", () => { const piece = currentToken(); if (piece) choosePiece("editToken", null, piece); }, "Editar " + token.name));
      item.append(button("×", () => action({ action: "remove", layer: "tokens", id: token.id }), "Remover " + token.name));
    }
    list.append(item);
  }
}
const dimension = new Intl.NumberFormat("pt-BR",{ maximumFractionDigits: 2 });
const pointLabel = point => "(" + dimension.format(point.x) + " · " + dimension.format(point.y) + ")";
const segmentLabel = piece => pointLabel(piece.a) + " a " + pointLabel(piece.b);

function renderLayer(id, pieces, layer, empty, description, controls = () => []) {
  const list = $(id);
  if (!list.closest("details").open || !panelChanged(id, [room.floor, pieces])) return;
  list.replaceChildren(...pieces.map(piece => {
    const label = description(piece);
    const item = node("li");
    const actions = node("div", "", "layer-actions");
    actions.append(...controls(piece), button("Remover", () => action({ action:"remove", layer, id:piece.id }), "Remover " + label));
    item.append(node("span", label), actions);
    return item;
  }));
  if (!list.children.length) list.append(node("li", empty, "quiet"));
}

function renderLayers() {
  const {walls, doors, cameras, lights, stairs} = room.state;
  renderLayer("#wall-items", walls, "walls", "Nenhuma parede.", wall => {
    return segmentLabel(wall) + " · " + dimension.format(wall.width ?? WALL_WIDTH.default) + " quadrado";
  }, wall => [button("Espessura", () => editWall(wall))]);
  renderLayer("#door-items", doors, "doors", "Nenhuma porta.", door => {
    return segmentLabel(door) + (door.open ? " · Aberta" : " · Fechada");
  }, door => [button(door.open ? "Fechar porta" : "Abrir porta", () => toggleDoor(door))]);
  renderLayer("#stair-items", stairs ?? [], "stairs", "Nenhuma escada neste andar.", stair => {
    return pointLabel(stair) + " " + (stair.to > room.floor ? "↑" : "↓") + " " + floorLabel(stair.to) + " " + pointLabel(stair.landing);
  }, stair => [button("Editar", () => chooseStair(stair, stair), "Editar escada em " + pointLabel(stair))]);
  renderLayer("#camera-items", cameras, "cameras", "Nenhuma câmera.", camera => camera.name,
    camera => [button("Editar", () => chooseCamera(camera, camera), "Editar " + camera.name)]);
  renderLayer("#light-items", lights, "lights", "Nenhuma luz.", light => "Luz " + pointLabel(light) + " · " + (light.intensity ?? 70) + "%",
    light => [button("Editar", () => choosePiece("editLight", null, light), "Editar luz em " + pointLabel(light))]);
}

function renderParticipants() {
  if (!panelChanged("participants", [room.state.members, room.characterSheets, viewer()])) return;
  const sheets = new Map((room.characterSheets ?? []).map(sheet => [sheet.memberId, sheet]));
  $("#member-items").replaceChildren(...room.state.members.map(member => {
    const item = node("li");
    const info = node("div", "", "participant-info");
    const sheet = sheets.get(member.id);
    info.append(node("strong", member.name), node("small", member.role === "mestre" ? "Mestre" : "Jogador", "quiet"));
    if (sheet) {
      info.append(node("span", sheet.name, "participant-character"),
        node("small", "PV " + sheet.pv + "/" + sheet.pvMax + " · PE " + sheet.pe + "/" + sheet.peMax, "quiet"));
      const control = button("Ficha", () => openMemberSheet(member.id, sheet.name), "Abrir ficha de " + sheet.name);
      item.append(info, control);
    } else item.append(info);
    return item;
  }));
}

function renderScene() {
  if (!room || sceneControls.hidden || !isMaster() || mapOnly) return;
  renderLayers();
  renderTokens();
  if ($("#people-list").open) renderParticipants();
}
for (const layer of document.querySelectorAll("#master-controls .scene-layer")) {
  if (layer.querySelector(".side-list")) layer.addEventListener("toggle", () => { if (layer.open) renderScene(); });
}

function updateMovement() {
  const token = room.state.tokens.find(piece => piece.id === selected);
  const editable = canEditArt(token) && !$("#preview-light").checked;
  importToken.disabled = !editable || Boolean(imageWrite);
  importToken.title = editable ? "Importar PNG para " + token.name : "Selecione um token para importar o PNG";
  $("#transfer-token").hidden = !isMaster() || !allowedToMove(token) || room.floors.length < 2;
}
function updateMapControls() {
  const locked = isMapLocked();
  const hasMap = Boolean(room.map);
  editMapButton.hidden = !hasMap;
  editMapButton.disabled = !map;
  editMapButton.querySelector("span").textContent = locked ? "Imagem travada" : "Editar imagem";
  sceneMapOptions.hidden = !canManageMap();
  sceneMapOptions.disabled = !map;
  $("#map-reset").hidden = !isMaster() || !hasMap;
  $("#map-reset").disabled = locked || mapUploading;
  $("#scene-map-lock-note").hidden = !locked;
  mapUpload.disabled = mapFile.disabled = !isMaster() || locked || mapUploading;
  analyzeMap.hidden = $("#map-reset").hidden;
  analyzeMap.disabled = !map || mapUploading || Boolean(mapDraft);
  mapUpload.textContent = mapUploading ? "Enviando mapa…" : hasMap ? "Trocar imagem" : "Enviar mapa";
  $("#quick-upload").hidden = !isMaster() || hasMap || room.state.template !== "empty" || mapUploading
    || $("#preview-light").checked || room.state.tokens.length > 0 || room.state.walls.length > 0 || tool !== "select" || !sceneControls.hidden || !toolMenu.hidden;
}
function updateToolControls() {
  toolToggle.hidden = !isMaster() || $("#preview-light").checked;
  if (toolToggle.hidden) setToolsOpen(false);
  $("#wall-placement").hidden = toolToggle.hidden || tool !== "wall";
}
function render() {
  if (!room) return;
  connection.hidden = true;
  sceneToggle.hidden = !isMaster();
  $("#invite-button").hidden = !room.invite;
  updateToolControls();
  renderFloors();
  $("#fog").checked = room.state.fog;
  renderAmbient();
  if (mapDraft && (mapDraft.map !== room.map || isMapLocked())) setTool("select");
  if (objectDrag?.token) {
    const liveToken = room.state.tokens.find(piece => piece.id === objectDrag.token.id);
    if (!allowedToMove(liveToken)) stopActiveGesture();
  }
  if (drag && !allowedToMove(room.state.tokens.find(piece => piece.id === drag.id))) stopActiveGesture();
  if (!room.state.tokens.some(token => token.id === selected) && !isMaster()) {
    selected = room.state.tokens.find(token => token.controller === viewer())?.id ?? null;
  }
  if (!room.state.tokens.some(token => token.id === inspected)) inspected = null;
  for (const [id, layer] of selectedPieces) {
    if (!room.state[layer].some(piece => piece.id === id)) selectedPieces.delete(id);
  }
  renderSelection();
  syncTokenImages();
  renderInspector();
  renderScene();
  loadMap();
  updateMapControls();
  selectUploadedMap();
  renderObjectOptions();
  updateMovement();
  hint();
  paint();
}
function interactiveDoor(event, point) {
  if (spaceHeld || touchNavigation || $("#preview-light").checked || pendingSegment || !["select", "door"].includes(tool)) return null;
  return doorAt(canvas, event, room.state.doors, mapView, point);
}
async function toggleDoor(door) {
  const latest = room.state.doors.find(piece => piece.id === door.id);
  if (!latest) return;
  if (!isMaster() && !latest.reachable) { status("Aproxime seu token da porta para interagir."); return; }
  const open = !latest.open;
  if (await action({ action: "doorState", id: door.id, open })) {
    status(open ? "Porta aberta." : "Porta fechada.");
  }
}
function hint() {
  const hints = {
    select: "",
    wall: pendingSegment ? "Clique na outra extremidade da parede." : "Clique em uma interseção da grade para começar a parede.",
    map: "Arraste a imagem ou puxe qualquer canto. Salve ou salve e trave ao terminar.",
    light: "Clique em uma luz para editar ou em um ponto livre para criar.",
    token: "Clique no mapa para posicionar o novo token.",
    enemy: "Clique no mapa para posicionar o inimigo e abrir sua ficha.",
    camera: "Clique no mapa para posicionar a câmera de vigilância.",
    stair: (room?.floors.length ?? 0) < 2 ? "Crie um andar acima ou abaixo para instalar uma escada."
      : "Clique em um quadrado para configurar uma escada.",
    door: pendingSegment ? "Clique na outra extremidade da porta." : "Dois pontos criam a porta. Clique numa porta para abrir ou fechar.",
  };
  const door = room?.state.doors.find(piece => piece.id === hoveredDoor);
  const choice = toolMenu.querySelector("[aria-pressed=true]");
  const toolLabel = choice?.textContent.replace(/([a-záãéô])([A-Z])$/,"$1") || "Ponteiro";
  const label = spaceHeld || touchNavigation ? "Navegar" : tool === "select" ? "" : toolLabel;
  let message = hints[tool];
  if (tool === "select" && selectedPieces.size > 1) message = "Arraste qualquer peça selecionada para mover o grupo.";
  if (door) message = !isMaster() && !door.reachable ? "Aproxime seu token da porta para interagir."
    : door.open ? "Clique para fechar a porta." : "Clique para abrir a porta.";
  if (hoveredEditor) message = hoveredEditor.layer === "lights" ? "Clique para editar a luz." : "Clique para editar a escada.";
  if (spaceHeld) message = "Arraste o mapa enquanto segura Espaço.";
  if (touchNavigation) message = "Deslize ou aproxime dois dedos para navegar.";
  const activeTool = $("#active-tool");
  if (activeTool.textContent !== label) activeTool.textContent = label;
  activeTool.hidden = !label;
  const touchTip = $("#touch-map-tip");
  const touchText = tool === "select" && !touchNavigation && selectedPieces.size <= 1 ? "" : message;
  if (touchTip.textContent !== touchText) touchTip.textContent = touchText;
  if ($("#board-hint").textContent !== message) $("#board-hint").textContent = message;
}
function setTool(value) {
  if (value === "map" && (!canManageMap() || !map || isMapLocked() || mapDraft)) return;
  closeObjectOptions();
  stopActiveGesture();
  selectedPieces.clear();
  tool = value;
  if (value === "map") mapDraft = { ...mapPositionFor(room.state.mapPlacement, room.map), map: room.map };
  else mapDraft = null;
  mapEditor.hidden = value !== "map";
  if (mapDraft) {
    if (inspected) { closeInspector(); renderTokens(); }
    mapEditor.elements.attachExisting.checked = false;
    syncMapFields();
  }
  hoveredDoor = null;
  hoveredEditor = null;
  canvas.classList.remove("door-interactive", "piece-interactive", "token-interactive", "token-inspectable", "resize-interactive", "resize-up");
  canvas.classList.toggle("scene-select", value === "select");
  canvas.classList.toggle("edit-map", value === "map");
  renderSelection();
  updateToolControls();
  pendingSegment = null;
  cursor = null;
  document.querySelectorAll("[data-tool]").forEach(element => {
    element.setAttribute("aria-pressed", element.dataset.tool === tool);
  });
  if (room) { updateMovement(); updateMapControls(); }
  hint();
  if (mapDraft) {
    const { x, y, w, h } = currentMapBounds();
    const { left, right, top, bottom } = boardView(canvas, mapView);
    const margin = .25 / mapView.zoom;
    if (x < left + margin || x + w > right - margin || y < top + margin || y + h > bottom - margin) frameImage();
  }
  paint();
}
function choosePiece(kind, point, token) {
  const isLight = kind === "light" || kind === "editLight";
  const enemy = kind === "enemy" || token?.enemy;
  const name = pieceForm.elements.name;
  const controller = pieceForm.elements.controller;
  pieceSpec = { kind, point, token };
  const title = isLight ? (token ? "Editar luz" : "Adicionar luz") : enemy ? (token ? "Editar inimigo" : "Adicionar inimigo") : (token ? "Editar token" : "Adicionar token");
  $("#piece-title").textContent = title;
  $("#token-name-label").hidden = isLight;
  $("#token-size-label").hidden = isLight;
  pieceForm.elements.size.disabled = isLight || Boolean(token?.lockedBy);
  pieceForm.elements.size.value = token?.size ?? TOKEN_SIZE.normal;
  $("#intensity-label").hidden = !isLight;
  pieceForm.elements.intensity.value = token?.intensity ?? 70;
  $("#intensity-value").value = pieceForm.elements.intensity.value + "%";
  $("#token-controller-label").hidden = isLight || enemy;
  $("#token-hidden-label").hidden = isLight;
  name.required = !isLight;
  name.value = token?.name ?? "";
  controller.replaceChildren(new Option("Mestre", ""), new Option("Mestre · minha ficha", viewer()), ...room.state.members.filter(member => member.role === "jogador")
    .map(member => new Option(member.name, member.id)));
  controller.value = token?.controller ?? "";
  pieceForm.elements.hidden.checked = token?.hidden ?? false;
  pieceForm.elements.radius.min = isLight ? "1" : "0";
  pieceForm.elements.radius.value = token?.radius ?? (isLight ? 4 : 0);
  pieceForm.elements.color.value = token?.color ?? (isLight ? COLORS[6] : enemy ? COLORS[4] : COLORS[2]);
  pieceDialog.querySelector("[data-scene-feedback]").textContent = "";
  pieceDialog.showModal();
}
function editWall(wall) {
  wallSpec = wall;
  wallForm.elements.width.value = wall.width ?? WALL_WIDTH.default;
  wallForm.querySelector("[data-scene-feedback]").textContent = "";
  $("#wall-dialog").showModal();
}
function chooseStair(point, stair = null) {
  const levels = room.floors.filter(level => level !== room.floor);
  if (!levels.length) { status("Crie outro andar para instalar uma escada."); return; }
  stairSpec = { point, id: stair?.id };
  $("#stair-title").textContent = stair ? "Editar escada" : "Adicionar escada";
  const { destination, x, y } = stairForm.elements;
  setFloorOptions(destination, levels);
  destination.value = String(stair?.to ?? levels.find(level => level > room.floor) ?? levels.at(-1));
  x.value = stair?.landing.x ?? point.x;
  y.value = stair?.landing.y ?? point.y;
  stairForm.querySelector("[data-scene-feedback]").textContent = "";
  $("#stair-dialog").showModal();
}
function chooseCamera(point, camera) {
  cameraSpec = { point, id: camera?.id };
  $("#camera-title").textContent = camera ? "Editar câmera" : "Adicionar câmera de vigilância";
  cameraForm.elements.name.value = camera?.name ?? "";
  cameraForm.elements.direction.value = camera?.direction ?? 0;
  cameraForm.elements.aperture.value = camera?.aperture ?? 75;
  cameraForm.elements.radius.value = camera?.radius ?? 6;
  cameraForm.querySelector("[data-scene-feedback]").textContent = "";
  $("#camera-dialog").showModal();
}

function openEnemy(token) {
  if (!isMaster() || !token?.enemy) return;
  openSheet("enemy", token.id, token.name);
}
function openMemberSheet(memberId, title) {
  if (!memberId || (memberId !== viewer() && !isMaster())) return;
  openSheet("member", memberId, title);
}
function openSheet(kind, id, title) {
  sheetSpec = { kind, id, roomId: room.id };
  sheetDirty = false;
  $("#enemy-close-confirm").hidden = true;
  $("#enemy-dialog-title").textContent = title;
  sheetFrame.title = "Ficha de " + title;
  const query = new URLSearchParams({ mesa: room.id });
  if (kind === "enemy") query.set("token", id);
  else { query.set("pessoa", id); query.set("embutida", "1"); }
  sheetFrame.src = (kind === "enemy" ? "/harley-aguilar.github.io/utopia/ficha-inimigo.html?" : "/harley-aguilar.github.io/utopia/ficha-da-mesa.html?") + query;
  sheetDialog.showModal();
}

function tryCloseSheet() {
  if (!sheetDirty) { sheetDialog.close(); return; }
  $("#enemy-close-confirm").hidden = false;
  $("#keep-editing").focus();
}

window.addEventListener("message", event => {
  if (event.origin !== location.origin || event.source !== sheetFrame.contentWindow || !sheetSpec) return;
  const { type, roomId, tokenId, memberId, dirty } = event.data ?? {};
  const { kind, id: target } = sheetSpec;
  const enemy = kind === "enemy";
  if (roomId !== room?.id || roomId !== sheetSpec.roomId || (enemy ? tokenId : memberId) !== target) return;
  if (enemy && !isMaster()) return;
  const prefix = "utopia:" + kind + "-";
  if (type === prefix + "dirty") {
    sheetDirty = dirty === true;
    if (!sheetDirty) $("#enemy-close-confirm").hidden = true;
    return;
  }
  if (type === prefix + "saved") refresh(true);
});

$("#token-open-sheet").addEventListener("click", () => {
  const token = room.state.tokens.find(piece => piece.id === inspected);
  const summary = room.tokenSheets?.[token?.id];
  if (summary?.sheet === "enemy") openEnemy(token);
  if (summary?.sheet === "member") openMemberSheet(token.controller, summary.vitals?.name || token.name);
});
$("#my-session-sheet").addEventListener("click", () => openMemberSheet(viewer(), "Minha ficha"));
function closeInspector() {
  inspected = null;
  renderInspector();
}
$("#token-inspector-close").addEventListener("click", () => { closeInspector(); canvas.focus({ preventScroll: true }); });
$("#close-enemy").addEventListener("click", tryCloseSheet);
$("#keep-editing").addEventListener("click", () => {
  $("#enemy-close-confirm").hidden = true;
  sheetFrame.focus();
});
$("#discard-enemy").addEventListener("click", () => sheetDialog.close());
sheetDialog.addEventListener("cancel", event => {
  event.preventDefault();
  tryCloseSheet();
});
sheetDialog.addEventListener("close", () => {
  sheetSpec = null;
  sheetDirty = false;
  sheetFrame.removeAttribute("src");
  refresh(true);
});

document.querySelectorAll("[data-close-dialog]").forEach(control => {
  control.addEventListener("click", () => control.closest("dialog").close());
});
wallForm.addEventListener("submit", async event => {
  event.preventDefault();
  const ok = await action({ action: "editWall", id: wallSpec.id, width: wallForm.elements.width.valueAsNumber });
  if (ok) $("#wall-dialog").close();
});
for (const input of stairForm.querySelectorAll('input[type="number"]')) {
  input.min = WORLD_MIN + .5;
  input.max = WORLD_MAX - .5;
}
stairForm.addEventListener("submit", async event => {
  event.preventDefault();
  const { destination, x, y } = stairForm.elements;
  const { point, id } = stairSpec;
  if (await action({
    action: id ? "editStair" : "stair", id, point,
    to: Number(destination.value), landing: { x: x.valueAsNumber, y: y.valueAsNumber },
  })) {
    $("#stair-dialog").close();
    status(id ? "Escada e retorno atualizados." : "Escada criada nos dois andares.");
  }
});
cameraForm.addEventListener("submit", async event => {
  event.preventDefault();
  const ok = await action({
    action: cameraSpec.id ? "editCamera" : "camera", id: cameraSpec.id, point: cameraSpec.point,
    name: cameraForm.elements.name.value, direction: cameraForm.elements.direction.valueAsNumber,
    aperture: cameraForm.elements.aperture.valueAsNumber, radius: cameraForm.elements.radius.valueAsNumber,
  });
  if (ok) {
    $("#show-cameras").checked = true;
    $("#camera-dialog").close();
    paint();
  }
});

async function moveStep(dx, dy) {
  const token = room?.state.tokens.find(piece => piece.id === selected);
  if (!allowedToMove(token)) return;
  const point = { x: bound(token.x + dx, WORLD_MIN + .5, WORLD_MAX - .5), y: bound(token.y + dy, WORLD_MIN + .5, WORLD_MAX - .5) };
  if (point.x === token.x && point.y === token.y) return;
  const floor = room.floor;
  if (await action({ action: "move", id: token.id, from: { x: token.x, y: token.y }, point })
      && selected === token.id && room.floor === floor) {
    const { halfWidth, halfHeight } = boardView(canvas, mapView);
    if (Math.abs(point.x - mapView.x) >= halfWidth - .5 || Math.abs(point.y - mapView.y) >= halfHeight - .5) {
      Object.assign(mapView, point);
      updateMapView();
    }
  }
}

$("#account-action").addEventListener("click", () => openLogin(inviteCode(joinForm.elements.invite.value)));
$("#back").addEventListener("click", leaveRoom);
createForm.addEventListener("submit", async event => {
  event.preventDefault();
  const body = Object.fromEntries(new FormData(createForm));
  if (!session?.user) {
    try { sessionStorage.setItem("utopia-mesa-draft", JSON.stringify(body)); } catch {}
    openLogin();
    return;
  }
  const submit = createForm.querySelector("button");
  submit.disabled = true;
  try {
    const next = await request("/api/mesas", "POST", body);
    history.replaceState(null, "", "/harley-aguilar.github.io/utopia/mesa.html?mesa=" + next.id);
    createForm.reset();
    try { sessionStorage.removeItem("utopia-mesa-draft"); } catch {}
    showRoom(next);
  } catch (error) { notice(error.message); }
  finally { submit.disabled = false; }
});
async function joinTable(invite) {
  const next = await request("/api/mesas/entrar", "POST", { invite });
  history.replaceState(null, "", "/harley-aguilar.github.io/utopia/mesa.html?mesa=" + next.id);
  showRoom(next);
  refreshInvitations();
}
joinForm.addEventListener("submit", async event => {
  event.preventDefault();
  const invite = inviteCode(joinForm.elements.invite.value);
  if (!invite) { notice("Cole um link de convite ou um código válido."); return; }
  if (!session?.user) { openLogin(invite); return; }
  const submit = joinForm.querySelector("button");
  submit.disabled = true;
  try {
    await joinTable(invite);
  } catch (error) { notice(error.message); }
  finally { submit.disabled = false; }
});

$("#notifications-button").addEventListener("click", () => {
  $("#notification-feedback").textContent = "";
  notifications.showModal();
  refreshInvitations();
});

$("#invite-button").addEventListener("click", () => {
  $("#invite-code").value = room.invite.match(/.{4}/g).join("-");
  $("#invite-feedback").textContent = "";
  $("#invite-dialog").showModal();
});
$("#send-invite-form").addEventListener("submit", async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const submit = form.querySelector("button");
  const feedback = $("#invite-feedback");
  submit.disabled = true;
  try {
    await request(roomURL("/convite"), "POST", { email: form.elements.email.value });
    form.reset();
    feedback.textContent = "Notificação enviada.";
  } catch (error) { feedback.textContent = error.message; }
  finally { submit.disabled = false; }
});
$("#copy-code").addEventListener("click", async () => {
  const field = $("#invite-code");
  try {
    await navigator.clipboard.writeText(field.value);
    $("#invite-feedback").textContent = "Código copiado.";
  } catch {
    field.focus();
    field.select();
  }
});
$("#copy-invite").addEventListener("click", async () => {
  const url = new URL("/harley-aguilar.github.io/utopia/mesa.html?convite=" + room.invite, location.origin).href;
  try {
    await navigator.clipboard.writeText(url);
    $("#invite-feedback").textContent = "Link copiado.";
  } catch {
    $("#invite-feedback").textContent = "Compartilhe o código exibido acima.";
  }
});
toolMenu.addEventListener("click", event => {
  const control = event.target.closest("[data-tool]");
  if (!control) return;
  setToolsOpen(false);
  if (control.dataset.tool === "map" && isMapLocked()) showObjectOptions("map", room.map, { trigger: toolToggle });
  else {
    setTool(control.dataset.tool);
    canvas.focus({ preventScroll: true });
  }
});
$("#fog").addEventListener("change", async event => {
  if (!await action({ action: "fog", enabled: event.target.checked })) render();
});
$("#preview-light").addEventListener("change", () => { setTool("select"); render(); });
$("#show-cameras").addEventListener("change", paint);
function renderAmbient() {
  const value = String(ambientDraft ?? room.state.ambient ?? 0);
  if (ambientInput.value !== value) ambientInput.value = value;
  if (ambientValue.value !== value + "%") ambientValue.value = value + "%";
}
async function saveAmbient() {
  if (!room || writing || queuedAmbient === null) return;
  const value = queuedAmbient;
  queuedAmbient = null;
  const scene = roomURL();
  const saved = value === room.state.ambient || await action({ action: "ambient", value });
  if (room && roomURL() === scene && queuedAmbient === null && ambientDraft === value) {
    ambientDraft = null;
    if (!saved) { renderAmbient(); paint(); }
  }
}
ambientInput.addEventListener("input", () => {
  ambientDraft = ambientInput.valueAsNumber;
  renderAmbient();
  paint();
});
ambientInput.addEventListener("change", () => {
  queuedAmbient = ambientInput.valueAsNumber;
  void saveAmbient();
});
pieceForm.elements.intensity.addEventListener("input", event => { $("#intensity-value").value = event.target.value + "%"; });
wallWidth.addEventListener("input", paint);
$("#cancel-piece").addEventListener("click", () => pieceDialog.close());
pieceForm.elements.color.replaceChildren(...COLORS.map((color, index) => new Option(colorNames[index], color)));
pieceForm.addEventListener("submit", async event => {
  event.preventDefault();
  const data = new FormData(pieceForm);
  const { kind, point, token } = pieceSpec;
  const ok = await action({
    action: kind, point, id: token?.id, name: data.get("name").trim(), color: data.get("color"), radius: Number(data.get("radius")),
    controller: data.get("controller") || null, hidden: data.has("hidden"), intensity: Number(data.get("intensity")),
    size: data.has("size") ? Number(data.get("size")) : undefined
  });
  if (ok) {
    pieceDialog.close();
    if (kind === "token" || kind === "enemy") {
      setTool("select");
      inspectToken(room.state.tokens.find(piece => piece.id === ok));
    }
  }
});

function tokenAt(point, preferOwn = false, touch = false) {
  let closest = null;
  let nearest = Infinity;
  if (isMaster() && $("#preview-light").checked) return null;
  const minSize = touch ? bound(unitsForPixels(18), 1, 2.4) : 1;
  const owner = preferOwn ? viewer() : null;
  for (const token of room.state.tokens) {
    const box = tokenArtBounds(token, tokenImage(token));
    const width = Math.max(minSize, box.w + .12) / 2;
    const height = Math.max(minSize, box.h + .12) / 2;
    const distance = Math.hypot(token.x - point.x, token.y - point.y);
    const score = owner && token.controller === owner ? distance - .5 : distance;
    if (score <= nearest && Math.abs(token.x - point.x) <= width && Math.abs(token.y - point.y) <= height) {
      nearest = score;
      closest = token;
    }
  }
  return closest;
}
const canResizeToken = () => Boolean(!mapOnly && selected && selected === inspected && tool === "select" && !spaceHeld && !touchNavigation &&
  !$("#preview-light").checked && allowedToMove(room?.state.tokens.find(piece => piece.id === selected)));

function currentMapBounds() {
  return mapImageBounds(map.width, map.height, mapDraft ?? mapPositionFor(room.state.mapPlacement, room.map));
}

function syncMapFields() {
  const { x, y, w } = currentMapBounds();
  mapEditor.elements.width.value = w.toFixed(2);
  mapEditor.elements.x.value = x.toFixed(2);
  mapEditor.elements.y.value = y.toFixed(2);
}

function placeDraftImage(x, y, scale) {
  const base = mapImageBounds(map.width, map.height);
  const size = bound(scale, MAP_SCALE.min, MAP_SCALE.max);
  mapDraft = {
    ...mapDraft, scale: size,
    x: bound(x - base.x * size, WORLD_MIN, WORLD_MAX - WIDTH * size),
    y: bound(y - base.y * size, WORLD_MIN, WORLD_MAX - HEIGHT * size),
  };
  paint();
}

mapEditor.addEventListener("input", event => {
  if (!mapDraft) return;
  if (event.target === mapEditor.elements.attachExisting) {
    mapDraft.attachExisting = event.target.checked;
    paint();
    return;
  }
  if (!Number.isFinite(event.target.valueAsNumber)) return;
  const current = currentMapBounds();
  const { width, x, y } = mapEditor.elements;
  placeDraftImage(event.target === x ? x.valueAsNumber : current.x, event.target === y ? y.valueAsNumber : current.y,
    event.target === width ? width.valueAsNumber / mapImageBounds(map.width, map.height).w : mapDraft.scale);
});
mapEditor.addEventListener("change", () => { if (mapDraft) syncMapFields(); });
async function saveMapDraft(locked = false) {
  if (!mapDraft || !mapEditor.reportValidity()) return;
  if (await action({ action: "mapPlacement", ...mapDraft, locked })) {
    setTool("select");
    status(locked ? "Imagem salva e travada neste andar." : "Tamanho e posição da imagem salvos.");
  }
}
mapEditor.addEventListener("submit", event => {
  event.preventDefault();
  saveMapDraft(event.submitter?.value === "lock");
});
$("#map-original").addEventListener("click", () => {
  if (!mapDraft) return;
  mapDraft = { ...mapDraft, ...MAP_POSITION };
  syncMapFields();
  frameImage();
});
$("#map-cancel").addEventListener("click", () => setTool("select"));

function mapContainsPoint(point) {
  if (!map || !canManageMap()) return false;
  const { x, y, w, h } = currentMapBounds();
  return point.x >= x && point.x <= x + w && point.y >= y && point.y <= y + h;
}

function nearestCorner(point, bounds, padding = 0, range = 14) {
  let hit = null;
  let distance = unitsForPixels(range);
  for (const corner of resizeCorners(bounds, padding)) {
    const current = Math.hypot(point.x - corner.x, point.y - corner.y);
    if (current > distance) continue;
    hit = corner;
    distance = current;
  }
  return hit;
}

function updateResizeCursor(corner) {
  const ascending = Boolean(corner && corner.sx !== corner.sy);
  canvas.classList.toggle("resize-interactive", Boolean(corner) && !ascending);
  canvas.classList.toggle("resize-up", ascending);
}

function tokenAtHandle(point) {
  if (!canResizeToken()) return null;
  const token = room.state.tokens.find(piece => piece.id === selected);
  const bounds = tokenArtBounds(token, tokenImage(token));
  if (Math.abs(point.x - token.x) < bounds.w * .3 || Math.abs(point.y - token.y) < bounds.h * .3) return null;
  const corner = nearestCorner(point, bounds, .16, 11);
  return corner && { token, bounds, corner };
}

function closeObjectOptions(restoreFocus = false) {
  const target = objectMenuTarget;
  if (!target) return;
  objectMenuTarget = null;
  objectOptions.hidden = true;
  target.trigger?.setAttribute("aria-expanded", "false");
  if (restoreFocus) (target.trigger ?? canvas).focus({ preventScroll: true });
}

function renderObjectOptions() {
  if (!objectMenuTarget) return;
  const { kind, id } = objectMenuTarget;
  const isMap = kind === "map";
  const token = isMap ? null : room.state.tokens.find(piece => piece.id === id);
  if (isMap ? !canManageMap() || id !== room.map : !token) { closeObjectOptions(); return; }
  const locked = isMap ? isMapLocked() : Boolean(token.lockedBy);
  const lockDetail = $("#object-lock-detail");
  $("#object-title").textContent = isMap ? "Imagem do mapa" : token.name;
  lockDetail.hidden = !locked;
  lockDetail.textContent = !isMap && !isMaster() && token.lockedBy === "mestre" ? "Travado pelo mestre." : "Posição e tamanho travados.";
  const edit = $("#object-edit");
  edit.textContent = isMap ? "Editar posição e escala" : "Ajustar tamanho";
  edit.hidden = locked || (!isMap && !allowedToMove(token));
  const lock = $("#object-lock");
  lock.textContent = (locked ? "Destravar " : "Travar ") + (isMap ? "imagem" : "token");
  lock.hidden = !isMap && !canToggleTokenLock(token);
  $("#object-frame").hidden = !isMap;
  const remove = $("#object-delete");
  remove.hidden = !isMaster() || (isMap && locked);
  remove.textContent = isMap ? "Excluir imagem" : "Excluir token";
}

function showObjectOptions(kind, id, { trigger = null, x, y } = {}) {
  const sameTrigger = trigger && objectMenuTarget?.trigger === trigger;
  closeObjectOptions();
  if (sameTrigger) return;
  objectMenuTarget = { kind, id, trigger };
  renderObjectOptions();
  if (!objectMenuTarget) return;
  const anchor = (trigger ?? canvas).getBoundingClientRect();
  objectOptions.hidden = false;
  objectOptions.style.left = Math.max(8, Math.min(x ?? anchor.left, window.innerWidth - objectOptions.offsetWidth - 8)) + "px";
  objectOptions.style.top = Math.max(8, Math.min(y ?? anchor.bottom + 5, window.innerHeight - objectOptions.offsetHeight - 8)) + "px";
  trigger?.setAttribute("aria-expanded", "true");
  (objectOptions.querySelector(".object-options-actions button:not([hidden])") ??
    $("#object-options-close")).focus({ preventScroll: true });
}

sceneMapOptions.addEventListener("click", () => showObjectOptions("map", room.map, { trigger: sceneMapOptions }));
tokenOptions.addEventListener("click", () => showObjectOptions("token", inspected, { trigger: tokenOptions }));
$("#object-options-close").addEventListener("click", () => closeObjectOptions(true));
document.addEventListener("pointerdown", event => {
  if (objectMenuTarget && !objectOptions.contains(event.target) && !objectMenuTarget.trigger?.contains(event.target)) closeObjectOptions();
});
window.addEventListener("resize", () => closeObjectOptions());
window.addEventListener("scroll", () => closeObjectOptions(), { passive: true });

$("#object-edit").addEventListener("click", () => {
  const { kind, id } = objectMenuTarget;
  closeObjectOptions();
  if (kind === "map") { setTool("map"); return; }
  const token = room.state.tokens.find(piece => piece.id === id);
  if (!allowedToMove(token)) return;
  tokenSizeTarget = token.id;
  tokenSizeForm.elements.size.value = token.size ?? TOKEN_SIZE.normal;
  tokenSizeForm.querySelector("[data-scene-feedback]").textContent = "";
  tokenSizeDialog.showModal();
});
$("#object-lock").addEventListener("click", async () => {
  const { kind, id } = objectMenuTarget;
  closeObjectOptions(true);
  if (kind === "map") {
    const locked = !isMapLocked();
    if (locked && mapDraft) { await saveMapDraft(true); return; }
    if (await action({ action: "mapLock", map: id, locked })) {
      status(locked ? "Imagem travada neste andar." : "Imagem destravada.");
    }
  } else {
    const token = room.state.tokens.find(piece => piece.id === id);
    if (!canToggleTokenLock(token)) return;
    const locked = !token.lockedBy;
    if (await action({ action: "tokenLock", id, locked })) status(locked ? "Token travado." : "Token destravado.");
  }
});
$("#object-frame").addEventListener("click", () => {
  if (objectMenuTarget?.kind !== "map") return;
  closeObjectOptions();
  frameImage();
});
$("#object-delete").addEventListener("click", () => {
  if (!objectMenuTarget || !isMaster()) return;
  const { kind, id } = objectMenuTarget;
  closeObjectOptions();
  if (kind === "map") removeMapImage();
  else if(confirm("Excluir este token da mesa?")) action({ action: "remove", layer: "tokens", id });
});
tokenSizeForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (await action({ action: "tokenSize", id: tokenSizeTarget, size: tokenSizeForm.elements.size.valueAsNumber })) {
    tokenSizeDialog.close();
    canvas.focus({ preventScroll: true });
  }
});

function stopActiveGesture(releaseCapture = true) {
  const pointer = objectDrag?.pointer ?? drag?.pointer ?? mapDrag?.pointer ?? groupGesture?.pointer ?? tapGesture?.pointer;
  if (objectDrag?.initial && mapDraft) {
    mapDraft = objectDrag.initial;
    syncMapFields();
  }
  objectDrag = drag = mapDrag = groupGesture = tapGesture = null;
  canvas.classList.remove("panning", "moving-group");
  if (releaseCapture && pointer !== undefined && canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
}

function promptBoardOptions(event, point) {
  if (mapOnly) { event.preventDefault(); return; }
  if (!room || $("#preview-light").checked) return;
  const token = point ? !mapDraft && tokenAt(point) : room.state.tokens.find(piece => piece.id === selected);
  if (!token && !(point ? mapContainsPoint(point) : canManageMap() && map)) return;
  event.preventDefault();
  stopActiveGesture();
  if (token) {
    setTool("select");
    inspectToken(token);
  }
  showObjectOptions(token ? "token" : "map", token ? token.id : room.map,
    point ? { x: event.clientX, y: event.clientY } : { x: canvas.getBoundingClientRect().left + 16, y: canvas.getBoundingClientRect().top + 16 });
}

canvas.addEventListener("contextmenu", event => {
  if (spaceHeld || touchPoints.size || event.pointerType === "touch") { event.preventDefault(); return; }
  promptBoardOptions(event, worldPoint(canvas, event, mapView));
});

function startObjectDrag(event, spec) {
  event.preventDefault();
  objectDrag = { ...spec, pointer: event.pointerId, start: worldPoint(canvas, event, mapView) };
  canvas.setPointerCapture(event.pointerId);
  canvas.focus({ preventScroll: true });
}

function capturePointer(event) {
  event.preventDefault();
  canvas.setPointerCapture(event.pointerId);
  canvas.focus({ preventScroll: true });
}

function startMapDrag(event) {
  mapDrag = { pointer: event.pointerId, x: event.clientX, y: event.clientY, units: mapUnits() };
  canvas.classList.add("panning");
  capturePointer(event);
}

function startBoardTap(event, activate) {
  tapGesture = { pointer: event.pointerId, x: event.clientX, y: event.clientY, activate };
  capturePointer(event);
}

function setPinchAnchor() {
  if (touchPoints.size < 2) {
    pinch = null;
    canvas.classList.remove("panning");
    return;
  }
  const ids = [...touchPoints.keys()].slice(0, 2);
  const pair = touchPair(touchPoints.get(ids[0]), touchPoints.get(ids[1]));
  const anchor = worldPoint(canvas, { clientX: pair.x, clientY: pair.y }, mapView);
  pinch = { ids, view: { ...mapView }, pair, anchor, units: mapUnits() };
  canvas.classList.add("panning");
}

function beginTouch(event) {
  touchPoints.set(event.pointerId, { x: event.clientX, y: event.clientY });
  canvas.setPointerCapture(event.pointerId);
  if (touchPoints.size === 1 && !touchNavigation) {
    touchSelection = { selected, inspected, focusedPlayer, pieces: [...selectedPieces] };
    return false;
  }
  event.preventDefault();
  if (!touchNavigation) {
    touchNavigation = true;
    stopActiveGesture(false);
    if (touchSelection) {
      ({ selected, inspected, focusedPlayer } = touchSelection);
      selectedPieces.clear();
      for (const [id, layer] of touchSelection.pieces) {
        if (room.state[layer].some(piece => piece.id === id)) selectedPieces.set(id, layer);
      }
      touchSelection = null;
      renderSelection();
      renderInspector();
      updateMovement();
    }
    hoveredDoor = hoveredEditor = null;
    hint();
  }
  if (touchPoints.size === 2) setPinchAnchor();
  paint();
  return true;
}

function moveTouch(event) {
  const point = touchPoints.get(event.pointerId);
  if (point) Object.assign(point, { x: event.clientX, y: event.clientY });
  if (!touchNavigation) return false;
  if (point && pinch?.ids.includes(event.pointerId)) {
    const current = touchPair(touchPoints.get(pinch.ids[0]), touchPoints.get(pinch.ids[1]));
    Object.assign(mapView, pinchView(pinch, current, pinch.units.x, pinch.units.y));
    updateMapView();
  }
  return true;
}

function finishTouch(event) {
  if (!touchPoints.delete(event.pointerId)) return false;
  if (!touchPoints.size) touchSelection = null;
  if (!touchNavigation) return false;
  if (touchPoints.size) {
    if (pinch?.ids.includes(event.pointerId)) setPinchAnchor();
  } else {
    touchNavigation = false;
    setPinchAnchor();
    hint();
  }
  return true;
}

function clearTouchNavigation() {
  touchSelection = null;
  const ids = [...touchPoints.keys()];
  touchPoints.clear();
  if (touchNavigation) {
    touchNavigation = false;
    setPinchAnchor();
  }
  for (const id of ids) if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
}

function markerAt(point, layers) {
  if (!isMaster() || $("#preview-light").checked || spaceHeld || touchNavigation) return null;
  const hitSize = bound(unitsForPixels(10), .36, .58);
  let nearest = hitSize;
  let hit = null;
  for (const layer of layers) {
    for (const piece of room.state[layer]) {
      const distance = Math.hypot(piece.x - point.x, piece.y - point.y);
      if (distance > nearest) continue;
      nearest = distance;
      hit = { layer, piece };
    }
  }
  return hit;
}

function editMarker({ layer, piece }) {
  if (mapOnly) return;
  if (layer === "lights") choosePiece("editLight", null, piece);
  if (layer === "stairs") chooseStair(piece, piece);
  if (layer === "cameras") chooseCamera(piece, piece);
}

function selectionTarget(event, point) {
  const touch = event.pointerType === "touch";
  const token = tokenAt(point, false, touch);
  if (token) return { layer: "tokens", piece: token };
  const marker = markerAt(point, ["lights", "stairs", "cameras"]);
  if (marker) return marker;
  const door = doorAt(canvas, event, room.state.doors, mapView, point);
  if (door) return { layer: "doors", piece: door };
  let hit = null;
  let nearest = Math.min(touch ? .8 : .45, unitsForPixels(touch ? 14 : 8));
  for (const piece of room.state.walls) {
    const distance = distanceToSegment(point, piece.a, piece.b);
    if (distance > Math.max(nearest, (piece.width ?? WALL_WIDTH.default) / 2)
        || (hit && distance >= nearest)) continue;
    hit = { layer: "walls", piece };
    nearest = distance;
  }
  return hit;
}

function canSelectScene() {
  return room && isMaster() && !$("#preview-light").checked && tool === "select";
}
function setSelectedPiece(layer, id) {
  selectedPieces.clear();
  if (id) selectedPieces.set(id, layer);
  renderSelection();
}
function renderSelection() {
  const count = selectedPieces.size;
  $("#selection-bar").hidden = !canSelectScene() || !count;
  const description = count ? count + (count === 1 ? " selecionado" : " selecionados") : "";
  if ($("#selection-count").value !== description) $("#selection-count").value = description;
  $("#undo-edit").disabled = !room?.history?.undo || $("#preview-light").checked;
  $("#redo-edit").disabled = !room?.history?.redo || $("#preview-light").checked;
}

async function editHistory(redo) {
  if (!room?.history?.[redo ? "redo" : "undo"] || $("#preview-light").checked || mapUploading || writing) return;
  stopActiveGesture();
  if (mapDraft) setTool("select");
  if (await action({ action: redo ? "redo" : "undo" })) status(redo ? "Edição refeita." : "Edição desfeita.");
}
$("#undo-edit").addEventListener("click", () => editHistory(false));
$("#redo-edit").addEventListener("click", () => editHistory(true));
function selectionGroups() {
  const groups = {};
  for (const [id, layer] of selectedPieces) (groups[layer] ??= []).push(id);
  return groups;
}
async function deleteSelection() {
  if (!isMaster() || !room || $("#preview-light").checked || writing) return;
  if (mapDraft) { await removeMapImage(); return; }
  if (!selectedPieces.size) return;
  const count = selectedPieces.size;
  if(!confirm(count===1?"Excluir o elemento selecionado?":"Excluir os "+count+" elementos selecionados?"))return;
  if (await action({ action: "removeSelection", groups: selectionGroups() })) {
    status(count === 1 ? "Elemento excluído." : count + " elementos excluídos.");
  }
}
$("#delete-selection").addEventListener("click", deleteSelection);
$("#clear-selection").addEventListener("click", () => {
  if (selectedPieces.has(selected)) releaseTokenFocus();
  selectedPieces.clear();
  stopActiveGesture();
  renderSelection();
  hint();
  paint();
});

function releaseTokenFocus() {
  selected = null;
  focusedPlayer = null;
  closeInspector();
  renderTokens();
  updateMovement();
}

function startGroupGesture(event, point, target, additive) {
  const moving = target && !additive;
  if (moving && !selectedPieces.has(target.piece.id)) setSelectedPiece(target.layer, target.piece.id);
  groupGesture = { pointer: event.pointerId, start: point, target, moving, additive,
    clientX: event.clientX, clientY: event.clientY };
  event.preventDefault();
  canvas.setPointerCapture(event.pointerId);
  canvas.focus({ preventScroll: true });
}

function updateGroupGesture(event) {
  const gesture = groupGesture;
  if (!gesture.moved && Math.hypot(event.clientX - gesture.clientX, event.clientY - gesture.clientY) < 5) return;
  gesture.moved = true;
  const point = worldPoint(canvas, event, mapView);
  if (gesture.moving) {
    const offset = { dx: Math.round(point.x - gesture.start.x), dy: Math.round(point.y - gesture.start.y) };
    if (gesture.offset?.dx === offset.dx && gesture.offset?.dy === offset.dy) return;
    gesture.offset = offset;
    canvas.classList.add("moving-group");
  } else gesture.box = { a: gesture.start, b: point };
  paint();
}

function selectInBox({ a, b }) {
  const left = Math.min(a.x, b.x), right = Math.max(a.x, b.x);
  const top = Math.min(a.y, b.y), bottom = Math.max(a.y, b.y);
  const inside = point => point.x >= left && point.x <= right && point.y >= top && point.y <= bottom;
  const corners = [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }];
  const edges = corners.map((a, index) => ({ a, b: corners[(index + 1) % corners.length] }));
  for (const layer of SCENE_LAYERS) for (const piece of room.state[layer]) {
    let included = inside(piece);
    if (piece.a) {
      const direction = vector(piece.a, piece.b);
      included = inside(piece.a) || inside(piece.b) || edges.some(edge => rayHit(piece.a, direction, edge) <= 1);
    } else if (layer === "tokens") {
      const { x, y, w, h } = tokenArtBounds(piece, tokenImage(piece));
      included = x <= right && x + w >= left && y <= bottom && y + h >= top;
    }
    if (included) selectedPieces.set(piece.id, layer);
  }
}

function moveGroup(dx, dy) {
  if (!dx && !dy) return;
  if (room.state.tokens.some(token => selectedPieces.has(token.id) && token.lockedBy)) {
    status("Destrave o token ou retire-o da seleção para mover o grupo.");
    return;
  }
  action({ action: "moveSelection", groups: selectionGroups(), dx, dy });
}

function finishGroupGesture(event) {
  updateGroupGesture(event);
  const { target, offset, box, additive } = groupGesture;
  const hadToken = selectedPieces.has(selected);
  groupGesture = null;
  canvas.classList.remove("moving-group");
  if (offset) moveGroup(offset.dx, offset.dy);
  else if (box) {
    if (!additive) selectedPieces.clear();
    selectInBox(box);
  } else if (target && additive) {
    const { layer, piece } = target;
    if (!selectedPieces.delete(piece.id)) selectedPieces.set(piece.id, layer);
  } else if (target && selectedPieces.size === 1) {
    if (target.layer === "doors") toggleDoor(target.piece);
    else if (target.layer === "tokens") inspectToken(target.piece);
    else editMarker(target);
  } else if (!target && !additive) selectedPieces.clear();
  if (selectedPieces.size === 1 && selectedPieces.values().next().value === "tokens") {
    const token = selectedPieces.keys().next().value;
    if (hadToken && token !== selected) releaseTokenFocus();
    selected = token;
    updateMovement();
  } else if (hadToken && !selectedPieces.has(selected)) releaseTokenFocus();
  renderSelection();
  hint();
  paint();
}

function updateTokenDrag(event) {
  if (!drag.moved && Math.hypot(event.clientX - drag.clientX, event.clientY - drag.clientY) < 5) return false;
  drag.moved = true;
  const point = pointAt(canvas, event, false, mapView, drag.offset);
  if (point.x === drag.point.x && point.y === drag.point.y) { drag.blocked = false; return false; }
  if (isMaster()) { drag.point = point; return true; }
  if (movementBlocked(drag.point, point, drag.barriers)) { drag.blocked = true; return false; }
  const previous = drag.path.at(-2) ?? drag.start;
  if (point.x === previous.x && point.y === previous.y) drag.path.pop();
  else if (drag.path.length && !movementBlocked(previous, point, drag.barriers)) drag.path[drag.path.length - 1] = point;
  else if (drag.path.length < MOVE_PATH_LIMIT) drag.path.push(point);
  else return false;
  drag.point = point;
  drag.blocked = false;
  return true;
}

function placeBoardPiece(event, exact) {
  const segmentTool = tool === "wall" || tool === "door";
  const point = pointAt(canvas, event, segmentTool, mapView);
  if (segmentTool) {
    if (tool === "wall" && !wallWidth.reportValidity()) return;
    if (!pendingSegment) { pendingSegment = point; hint(); paint(); return; }
    if (pendingSegment.x === point.x && pendingSegment.y === point.y) return;
    const a = pendingSegment;
    pendingSegment = null;
    cursor = null;
    action({ action: tool, a, b: point, width: wallWidth.valueAsNumber });
    hint();
    paint();
  } else if (tool === "camera") chooseCamera(point);
  else if (tool === "stair") {
    const existing = markerAt(exact, ["stairs"]);
    if (existing) editMarker(existing);
    else chooseStair(point);
  } else if (tool === "light") {
    const existing = markerAt(exact, ["lights"]);
    if (existing) editMarker(existing);
    else choosePiece("light", point);
  } else if (tool === "token" || tool === "enemy") choosePiece(tool, point);
}

canvas.addEventListener("pointerdown", event => {
  if (!room || event.button !== 0) return;
  if (!sceneControls.hidden) setSceneOpen(false);
  if (!toolMenu.hidden) setToolsOpen(false);
  if (viewMenu.open) viewMenu.open = false;
  const touch = event.pointerType === "touch";
  if (touch && beginTouch(event)) return;
  if (mapDrag || drag || objectDrag || groupGesture || tapGesture) return;
  if (spaceHeld && !touch) {
    startMapDrag(event);
    return;
  }
  if (writing) return;
  const exact = worldPoint(canvas, event, mapView);
  const resizing = event.shiftKey ? null : tokenAtHandle(exact);
  if (!resizing && canSelectScene()) {
    const target = selectionTarget(event, exact);
    const groupTarget = target && (target.layer !== "tokens" || (selectedPieces.size > 1 && selectedPieces.has(target.piece.id)));
    if (event.shiftKey || !target || groupTarget) {
      startGroupGesture(event, exact, target, event.shiftKey);
      return;
    }
  }
  if (mapDraft) {
    const bounds = currentMapBounds();
    const { x, y, w, h } = bounds;
    const corner = nearestCorner(exact, bounds);
    if (corner || (exact.x >= x && exact.x <= x + w && exact.y >= y && exact.y <= y + h)) {
      startObjectDrag(event, { bounds, scale: mapDraft.scale, corner, initial: mapDraft });
    }
    return;
  }
  if (resizing) {
    const { token, bounds: { w, h }, corner: { sx, sy } } = resizing;
    const size = token.size ?? TOKEN_SIZE.normal;
    startObjectDrag(event, { token, size, rx: sx * w / (2 * size), ry: sy * h / (2 * size) });
    return;
  }
  const token = tool === "select" ? tokenAt(exact, !isMaster(), touch) : null;
  const editor = tool === "select" ? markerAt(exact, ["lights", "stairs"]) : null;
  if (editor) { startBoardTap(event, () => editMarker(editor)); return; }
  const door = token && Math.hypot(token.x - exact.x, token.y - exact.y) < .33 ? null : interactiveDoor(event, exact);
  if (door) {
    startBoardTap(event, () => toggleDoor(door));
    return;
  }
  if (isMaster() && tool !== "select" && !$("#preview-light").checked) {
    startBoardTap(event, () => placeBoardPiece(event, exact));
    return;
  }
  if (touch && !token && tool === "select") {
    startMapDrag(event);
    return;
  }
  if (!allowedToMove(token)) {
    startBoardTap(event, () => {
      if (token) inspectToken(token);
      else if (canSelectScene()) {
        setSelectedPiece(null, null);
        paint();
      }
    });
    return;
  }
  selected = token.id;
  if (canSelectScene()) setSelectedPiece("tokens", token.id);
  if (inspected && inspected !== selected) closeInspector();
  if (isMaster() && token.controller) focusedPlayer = token.controller;
  const start = { x: token.x, y: token.y };
  drag = { id: token.id, pointer: event.pointerId, point: start, start, clientX: event.clientX, clientY: event.clientY,
    offset: { x: exact.x - token.x, y: exact.y - token.y }, path: [],
    barriers: isMaster() ? [] : movementBarriers(room.state) };
  capturePointer(event);
  renderTokens();
  updateMovement();
  hint();
  paint();
});
canvas.addEventListener("pointermove", event => {
  if (event.pointerType === "touch" && moveTouch(event)) return;
  if (groupGesture) {
    if (event.pointerId === groupGesture.pointer) updateGroupGesture(event);
    return;
  }
  if (objectDrag) {
    if (event.pointerId !== objectDrag.pointer) return;
    const point = worldPoint(canvas, event, mapView);
    const dx = point.x - objectDrag.start.x;
    const dy = point.y - objectDrag.start.y;
    if (objectDrag.token) {
      const size = objectDrag.token.size ?? TOKEN_SIZE.normal;
      const { rx, ry } = objectDrag;
      const nextSize = bound(Math.round((size + (dx * rx + dy * ry) / (rx * rx + ry * ry)) * 100) / 100, TOKEN_SIZE.min, TOKEN_SIZE.max);
      if (objectDrag.size === nextSize) return;
      objectDrag.size = nextSize;
      paint();
    } else {
      const { bounds, scale, corner } = objectDrag;
      const next = corner ? scaleMapAtCorner(bounds, scale, corner, dx, dy)
        : { x: bounds.x + dx, y: bounds.y + dy, scale };
      placeDraftImage(next.x, next.y, next.scale);
      syncMapFields();
    }
    return;
  }
  if (mapDrag) {
    if (event.pointerId !== mapDrag.pointer) return;
    panMap(mapDrag.x - event.clientX, mapDrag.y - event.clientY, mapDrag.units);
    Object.assign(mapDrag, { x: event.clientX, y: event.clientY });
    return;
  }
  if (tapGesture) {
    if (event.pointerId === tapGesture.pointer && Math.hypot(event.clientX - tapGesture.x, event.clientY - tapGesture.y) >= 6) tapGesture.cancelled = true;
    return;
  }
  if (drag) {
    if (event.pointerId !== drag.pointer) return;
    if (updateTokenDrag(event)) paint();
    return;
  }
  if (!room || spaceHeld || event.pointerType === "touch") return;
  if (pendingSegment) {
    const next = pointAt(canvas, event, true, mapView);
    if (cursor?.x === next.x && cursor?.y === next.y) return;
    cursor = next;
  }
  else {
    const exact = worldPoint(canvas, event, mapView);
    if (mapDraft) {
      updateResizeCursor(nearestCorner(exact, currentMapBounds()));
      return;
    }
    const resizing = tokenAtHandle(exact);
    updateResizeCursor(resizing?.corner);
    const token = !resizing && tool === "select" ? tokenAt(exact, !isMaster()) : null;
    const editor = !resizing && tool === "select" ? markerAt(exact, ["lights", "stairs"]) : null;
    const centered = token && Math.hypot(token.x - exact.x, token.y - exact.y) < .33;
    const door = centered || editor || resizing ? null : interactiveDoor(event, exact);
    canvas.classList.toggle("token-interactive", !door && !editor && Boolean(allowedToMove(token)));
    canvas.classList.toggle("token-inspectable", !mapOnly && !door && !editor && Boolean(canEditArt(token) && !allowedToMove(token)));
    const id = door?.id ?? null;
    if (id === hoveredDoor && editor?.piece.id === hoveredEditor?.piece.id) return;
    hoveredDoor = id;
    hoveredEditor = editor;
    canvas.classList.toggle("door-interactive", Boolean(door));
    canvas.classList.toggle("piece-interactive", Boolean(editor));
    hint();
  }
  paint();
});
canvas.addEventListener("pointerleave", () => {
  canvas.classList.remove("token-interactive", "token-inspectable", "resize-interactive", "resize-up", "piece-interactive");
  if (!hoveredDoor && !hoveredEditor) return;
  hoveredDoor = null;
  hoveredEditor = null;
  canvas.classList.remove("door-interactive");
  hint();
  paint();
});
canvas.addEventListener("pointerup", event => {
  if (event.pointerType === "touch" && finishTouch(event)) return;
  if (event.pointerId === groupGesture?.pointer) { finishGroupGesture(event); return; }
  if (event.pointerId === objectDrag?.pointer) {
    const { token, size } = objectDrag;
    objectDrag = null;
    if (token && size !== (token.size ?? TOKEN_SIZE.normal)) action({ action: "tokenSize", id: token.id, size });
    paint();
    return;
  }
  if (event.pointerId === mapDrag?.pointer) {
    mapDrag = null;
    canvas.classList.remove("panning");
    return;
  }
  if (event.pointerId === tapGesture?.pointer) {
    const { x, y, cancelled, activate } = tapGesture;
    tapGesture = null;
    if (!writing && !cancelled && Math.hypot(event.clientX - x, event.clientY - y) < 6) activate();
    return;
  }
  if (event.pointerId !== drag?.pointer) return;
  updateTokenDrag(event);
  const { id, start, point, path, moved, blocked } = drag;
  drag = null;
  if (!moved) inspectToken(room.state.tokens.find(token => token.id === id));
  else if (point.x !== start.x || point.y !== start.y) {
    action({ action: "move", id, from: start, point, ...(isMaster() ? {} : { path: path.slice(0, -1) }) });
  } else if (blocked) status("Uma parede ou porta fechada bloqueia esse caminho.");
  paint();
});
function cancelBoardPointer(event) {
  if (event.pointerType === "touch" && finishTouch(event)) return;
  if ([groupGesture, objectDrag, mapDrag, tapGesture, drag].some(gesture => gesture?.pointer === event.pointerId)) {
    stopActiveGesture(false);
    paint();
  }
}
canvas.addEventListener("pointercancel", cancelBoardPointer);
canvas.addEventListener("lostpointercapture", cancelBoardPointer);
const arrowKeys = { ArrowUp: [0, -1], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowRight: [1, 0] };
canvas.addEventListener("keydown", event => {
  if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
    promptBoardOptions(event);
    return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (["+", "=", "-", "0"].includes(event.key)) {
    event.preventDefault();
    if (event.key === "0") frameImage();
    else changeZoom(event.key === "-" ? -1 : 1);
  }
  if (arrowKeys[event.key]) {
    event.preventDefault();
    const [x, y] = arrowKeys[event.key];
    if (spaceHeld) panMap(x * 45, y * 45);
    else if (canSelectScene() && selectedPieces.size) moveGroup(x, y);
    else if (tool === "select") moveStep(x, y);
  }
});

function sampleMap(image) {
  const sample = document.createElement("canvas");
  const ratio = Math.min(1, 1100 / Math.max(image.width, image.height));
  sample.width = Math.max(1, Math.round(image.width * ratio));
  sample.height = Math.max(1, Math.round(image.height * ratio));
  sample.getContext("2d", { willReadFrequently: true }).drawImage(image, 0, 0, sample.width, sample.height);
  return sample;
}

function reviewMap(sample, width, height, mapId, selectAfterClose = false) {
  mapAnalysis = { sample, width, height, bounds: mapImageBounds(width, height), entries: [],
    id: room.id, floor: room.floor, mapId, selectAfterClose };
  $("#replace-traces").checked=false;
  $("#old-traces").hidden=![...room.state.walls,...room.state.doors].some(p=>p.imageGeometry && p.imageGeometry.map!==mapId);
  analysisSensitivity.value = "auto";
  mapAnalysis.custom = [];
  reviewTool("select");
  analysisDialog.showModal();
  analyzeSample();
}

function analyzeSample() {
  const analysis = mapAnalysis;
  if (!analysis) return;
  analysis.worker?.terminate();
  clearTimeout(analysis.timeout);
  analysis.origin = null;
  const run = Symbol();
  const { sample, width, height } = analysis;
  const sensitivity = analysisSensitivity.value;
  Object.assign(analysis, { run, entries: [], running: true, failed: false });
  $("#map-analysis-items").replaceChildren();
  $("#map-analysis-details").open = false;
  analysisForm.querySelector("[data-scene-feedback]").textContent = "";
  renderMapAnalysis();

  const getPixels = () => sample.getContext("2d").getImageData(0, 0, sample.width, sample.height);
  const current = () => mapAnalysis === analysis && analysis.run === run;
  const finish = geometry => {
    if (!current()) return;
    if (room?.id!==analysis.id || room.map!==analysis.mapId || room.floor!==analysis.floor) {
      analysisDialog.close();status("O mapa mudou. Reabra a análise neste andar.");return;
    }
    clearTimeout(analysis.timeout);
    analysis.running = false;
    analysis.geometry = geometry ?? { walls: [], doors: [] };
    analysis.failed = !geometry;
    setMapSuggestions(analysis, analysis.geometry);
    renderMapAnalysis();
  };
  const fallback = async () => {
    try {
      const { detectMapGeometry } = await import("./map-analysis.mjs?v=atlas6");
      if (current()) finish(detectMapGeometry(getPixels(), width, height, sensitivity));
    } catch { finish(null); }
  };
  try {
    const worker = new Worker(new URL("./map-analysis-worker.mjs?v=atlas6", import.meta.url), { type: "module" });
    analysis.worker = worker;
    worker.onmessage = event => { worker.terminate(); finish(event.data); };
    worker.onerror = worker.onmessageerror = () => {
      worker.terminate();
      clearTimeout(analysis.timeout);
      if (current()) fallback();
    };
    analysis.timeout = setTimeout(() => { worker.terminate(); finish(null); }, 25000);
    const image = getPixels();
    worker.postMessage({ image, width, height, sensitivity }, [image.data.buffer]);
  } catch { analysis.worker?.terminate(); fallback(); }
}

function existingTraces(layer){
  if(!$("#replace-traces").checked)return room.state[layer];
  return room.state[layer].filter(p=>!p.imageGeometry || p.imageGeometry.map===room.map);
}
function setMapSuggestions(analysis, geometry) {
  if (room?.id !== analysis.id || room.floor !== analysis.floor || room.map !== analysis.mapId) return;
  const transform = { ...mapPositionFor(room.state.mapPlacement, analysis.mapId), map: analysis.mapId };
  const onMap = segment => placedMapSegment({ ...segment, imageGeometry: { ...segment, map: analysis.mapId } }, transform);
  const groups = Object.fromEntries(["walls","doors"].map(layer => [layer,
    [...analysis.custom.filter(e=>e.layer===layer).map(e=>e.segment),...geometry[layer]].filter(segment=>{
      const placed = onMap(segment);
      return !existingTraces(layer).some(previous => {
        const overlap = overlapInterval(placed, previous);
        return overlap && (layer === "doors" || overlap[1] - overlap[0] > .95);
      });
    })
  ]));
  const doors = [...existingTraces("doors"), ...groups.doors.map(onMap)];
  const occupied = [...room.state.tokens, ...(room.state.stairs ?? [])];
  const available = {walls:SCENE_GEOMETRY_LIMITS.walls-existingTraces("walls").length, doors:SCENE_GEOMETRY_LIMITS.doors-existingTraces("doors").length};
  const checked = new Map(analysis.entries.map(e=>[e.segment,e.checkbox.checked]));
  const entries = ["walls", "doors"].flatMap(layer => groups[layer].map((segment, index) => {
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    const blocked = layer === "walls" && solidWalls({ walls: [onMap(segment)], doors })
      .some(wall => occupied.some(point => wallContains(point, wall)));
    checkbox.checked = !blocked && (checked.get(segment) ?? true) && available[layer] > 0;
    if (checkbox.checked) available[layer]--;
    checkbox.disabled = blocked;
    const title = (layer === "walls" ? "Parede " : "Passagem ") + (index + 1) + " · " + segmentLabel(segment)
      + (blocked ? " · Quadrado ocupado" : "");
    const label = node("label", null, "check");
    label.append(checkbox, document.createTextNode(title));
    const item = node("li");
    item.append(label);
    return { layer, segment, checkbox, item, blocked };
  }));
  analysis.entries = entries;
  $("#map-analysis-items").replaceChildren(...entries.map(entry => entry.item));
}

function renderMapAnalysis() {
  const { sample, bounds, entries, running, failed, custom, origin, tool:mode } = mapAnalysis;
  $("#review-back").disabled = running || (!origin && !custom.length);
  analysisCanvas.classList.toggle("drawing", mode !== "select");
  const context = analysisCanvas.getContext("2d");
  const scale = analysisCanvas.width / WIDTH;
  context.clearRect(0, 0, analysisCanvas.width, analysisCanvas.height);
  context.drawImage(sample, bounds.x * scale, bounds.y * scale, bounds.w * scale, bounds.h * scale);
  context.lineCap = "round";
  for (const { layer, segment, checkbox } of entries) {
    context.globalAlpha = checkbox.checked ? 1 : .27;
    context.beginPath();
    context.moveTo(segment.a.x * scale, segment.a.y * scale);
    context.lineTo(segment.b.x * scale, segment.b.y * scale);
    context.setLineDash(layer === "doors" ? [6, 4] : []);
    context.strokeStyle = "#180d24";
    context.lineWidth = 6;
    context.stroke();
    context.strokeStyle = layer === "walls" ? "#bf91ff" : "#62ebdb";
    context.lineWidth = 3;
    context.stroke();
  }
  context.globalAlpha = 1;
  if (origin) {
    context.fillStyle = "#fff"; context.beginPath(); context.arc(origin.x*scale,origin.y*scale,8,0,Math.PI*2);context.fill();
    context.strokeStyle="#8238ed"; context.setLineDash([]);context.stroke();
  }
  analysisCanvas.classList.toggle("has-suggestions", Boolean(entries.length));
  const [walls, doors] = [...analysisForm.querySelectorAll("[data-map-layer]")].map(control => {
    const group = entries.filter(entry => entry.layer === control.dataset.mapLayer && !entry.blocked);
    const checked = group.filter(entry => entry.checkbox.checked).length;
    control.disabled = !group.length;
    control.checked = group.length > 0 && checked === group.length;
    control.indeterminate = checked > 0 && checked < group.length;
    return checked;
  });
  $("#map-analysis-details").hidden = !entries.length;
  analysisForm.querySelector("fieldset").hidden = !entries.length;
  let summary = entries.length
    ? walls + (walls === 1 ? " parede e " : " paredes e ") + doors + (doors === 1 ? " passagem selecionada." : " passagens selecionadas.")
    : "Nenhum traço novo. Tente outra sensibilidade ou marque dois pontos com + Parede.";
  if (entries.length) summary += " Clique nos traços para revisar a seleção.";
  if (entries.some(entry => entry.blocked && !entry.checkbox.checked)) summary += " Os trechos que cruzam um token ou uma escada ficam desmarcados.";
  if (failed) summary = "Não foi possível concluir a análise. Você ainda pode traçar manualmente.";
  if (mode !== "select") summary = (origin ? "Marque o fim" : "Marque o início") + (mode === "walls" ? " da parede." : " da passagem.");
  const over = walls+existingTraces("walls").length > SCENE_GEOMETRY_LIMITS.walls || doors+existingTraces("doors").length > SCENE_GEOMETRY_LIMITS.doors;
  if (over) summary = "Selecione menos traços. Cada andar comporta 60 paredes e 30 passagens.";
  if (running) summary = "Reconhecendo paredes e passagens…";
  $("#map-analysis-summary").textContent = summary;
  $("#map-analysis-apply").disabled = running || over || walls + doors === 0;
}

function reviewTool(mode) {
  mapAnalysis.tool = mode;
  mapAnalysis.origin = null;
  analysisForm.querySelectorAll("[data-review]").forEach(el=>el.setAttribute("aria-pressed",String(el.dataset.review===mode)));
}
analysisForm.querySelectorAll("[data-review]").forEach(el=>el.addEventListener("click",()=>{
  reviewTool(el.dataset.review); renderMapAnalysis();
}));
$("#review-back").addEventListener("click",()=>{
  if(mapAnalysis.origin) mapAnalysis.origin=null;
  else mapAnalysis.custom.shift();
  setMapSuggestions(mapAnalysis,mapAnalysis.geometry); renderMapAnalysis();
});
analysisSensitivity.addEventListener("change", analyzeSample);
analysisCanvas.addEventListener("click", event => {
  if (!mapAnalysis || mapAnalysis.running) return;
  const rect = analysisCanvas.getBoundingClientRect();
  const point = { x: WIDTH * (event.clientX - rect.left) / rect.width, y: HEIGHT * (event.clientY - rect.top) / rect.height };
  if (mapAnalysis.tool !== "select") {
    const { bounds, origin, tool:layer } = mapAnalysis;
    const round = n=>Math.round(n*100)/100;
    point.x = round(bound(point.x,bounds.x,bounds.x+bounds.w));
    point.y = round(bound(point.y,bounds.y,bounds.y+bounds.h));
    if (!origin) mapAnalysis.origin = point;
    else {
      if (Math.abs(point.x-origin.x)<.12) point.x=origin.x;
      if (Math.abs(point.y-origin.y)<.12) point.y=origin.y;
      if (layer==="doors") {
        const wall = mapAnalysis.entries.find(e=>e.layer==="walls" && e.checkbox.checked && [origin,point].every(p=>distanceToSegment(p,e.segment.a,e.segment.b)<.24))?.segment;
        if (wall && wall.a.x===wall.b.x) origin.x=point.x=wall.a.x;
        if (wall && wall.a.y===wall.b.y) origin.y=point.y=wall.a.y;
      }
      if (Math.hypot(origin.x-point.x,origin.y-point.y)<.21) {status("Escolha um ponto mais distante.");return;}
      mapAnalysis.custom.unshift({layer,segment:{a:origin,b:point,width:WALL_WIDTH.default}});
      mapAnalysis.origin=null;
      setMapSuggestions(mapAnalysis,mapAnalysis.geometry);
    }
    renderMapAnalysis();return;
  }
  let nearest = 8 * WIDTH / rect.width;
  let hit;
  for (const entry of mapAnalysis.entries) {
    const distance = distanceToSegment(point, entry.segment.a, entry.segment.b);
    if (distance >= nearest) continue;
    hit = entry;
    nearest = distance;
  }
  if (hit && !hit.blocked) {
    hit.checkbox.checked = !hit.checkbox.checked;
    renderMapAnalysis();
  }
});
analysisForm.addEventListener("change", event => {
  if (!mapAnalysis || event.target === analysisSensitivity) return;
  if(event.target.id==="replace-traces" && !mapAnalysis.running) setMapSuggestions(mapAnalysis,mapAnalysis.geometry);
  const layer = event.target.dataset.mapLayer;
  if (layer) for (const entry of mapAnalysis.entries) {
    if (entry.layer === layer && (!entry.blocked || !event.target.checked)) entry.checkbox.checked = event.target.checked;
  }
  renderMapAnalysis();
});
analysisForm.addEventListener("submit", async event => {
  event.preventDefault();
  const analysis = mapAnalysis;
  if (!analysis || !isMaster()) return;
  if (room.id !== analysis.id || room.floor !== analysis.floor || room.map !== analysis.mapId) {
    status("A imagem do mapa mudou. Abra a análise novamente.");
    return;
  }
  const segments = layer => analysis.entries.filter(entry => entry.layer === layer && entry.checkbox.checked).map(entry => entry.segment);
  $("#map-analysis-apply").disabled = true;
  if (await action({ action: "mapGeometry", map: analysis.mapId, replacePrior: $("#replace-traces").checked, walls: segments("walls"), doors: segments("doors") })) {
    analysisDialog.close();
    status("Paredes e passagens selecionadas aplicadas à cena.");
  } else if (mapAnalysis === analysis) renderMapAnalysis();
});
function selectUploadedMap() {
  if (!pendingMapEdit) return;
  const { id, floor, mapId } = pendingMapEdit;
  if (room?.id !== id || room.floor !== floor || room.map !== mapId || !canManageMap() || isMapLocked()) {
    pendingMapEdit = null;
  } else if (map && !analysisDialog.open) {
    pendingMapEdit = null;
    setTool("map");
  }
}
analysisDialog.addEventListener("close", () => {
  clearTimeout(mapAnalysis?.timeout);
  mapAnalysis?.worker?.terminate();
  if (mapAnalysis?.selectAfterClose) pendingMapEdit = mapAnalysis;
  mapAnalysis = null;
  selectUploadedMap();
});
analyzeMap.addEventListener("click", () => {
  if (isMaster() && map && !mapDraft) reviewMap(sampleMap(map), map.width, map.height, room.map);
});

async function encodeWebP(canvas, limit) {
  for (const quality of [.88, .74, .58, .42, .28]) {
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/webp", quality));
    if (blob?.size <= limit && blob.type === "image/webp") return blob;
  }
  return null;
}
async function compressTokenPNG(file) {
  if (file.size > 16_000_000) throw new Error("Escolha um PNG de até 16 MB.");
  const header = new DataView(await file.slice(0, 24).arrayBuffer());
  if (header.byteLength < 24 || header.getUint32(0) !== 0x89504e47 || header.getUint32(4) !== 0x0d0a1a0a ||
    header.getUint32(12) !== 0x49484452) throw new Error("Escolha um arquivo PNG.");
  const w = header.getUint32(16), h = header.getUint32(20);
  if (!w || !h || w > 8192 || h > 8192 || w * h > 20_000_000) throw new Error("Escolha um PNG com resolução menor.");
  const bitmap = await createImageBitmap(file);
  const sample = document.createElement("canvas");
  const output = document.createElement("canvas");
  try {
    const scale = Math.min(1, TOKEN_IMAGE.pixels / Math.max(bitmap.width, bitmap.height));
    sample.width = Math.max(1, Math.round(bitmap.width * scale));
    sample.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = sample.getContext("2d", { willReadFrequently: true });
    context.drawImage(bitmap, 0, 0, sample.width, sample.height);
    const { data } = context.getImageData(0, 0, sample.width, sample.height);
    let left = sample.width, top = sample.height, right = -1, bottom = -1;
    for (let y = 0; y < sample.height; y++) for (let x = 0; x < sample.width; x++) {
      if (data[(y * sample.width + x) * 4 + 3] < 8) continue;
      left = Math.min(x, left);
      top = Math.min(y, top);
      right = Math.max(x, right);
      bottom = Math.max(y, bottom);
    }
    if (right < left) throw new Error("O PNG está totalmente transparente.");
    left = Math.max(0, left - 1);
    top = Math.max(0, top - 1);
    right = Math.min(sample.width, right + 2);
    bottom = Math.min(sample.height, bottom + 2);
    const sx = bitmap.width / sample.width, sy = bitmap.height / sample.height;
    const width = (right - left) * sx, height = (bottom - top) * sy;
    const fit = Math.min(1, TOKEN_IMAGE.pixels / Math.max(width, height));
    output.width = Math.max(1, Math.round(width * fit));
    output.height = Math.max(1, Math.round(height * fit));
    output.getContext("2d").drawImage(bitmap, left * sx, top * sy, width, height, 0, 0, output.width, output.height);
  } finally { bitmap.close(); }
  const blob = await encodeWebP(output, TOKEN_IMAGE.bytes);
  if (!blob) throw new Error("A imagem ficou grande para o token. Escolha um PNG menor.");
  return blob;
}

function pickTokenArt(tokenId) {
  const token = room?.state.tokens.find(piece => piece.id === tokenId);
  if (!canEditArt(token) || imageWrite || $("#preview-light").checked) return;
  artTarget = { tokenId, roomId: room.id, floor: room.floor };
  artInput.click();
}
async function changeTokenArt(file, tokenId = inspected) {
  const token = room?.state.tokens.find(piece => piece.id === tokenId);
  if (!canEditArt(token) || imageWrite) return;
  const { id, floor } = room;
  const activeRoom = () => room?.id === id && room.floor === floor;
  imageWrite = { id: token.id };
  updateMovement();
  renderInspector();
  try {
    const blob = file ? await compressTokenPNG(file) : null;
    if (!activeRoom()) return;
    await request(roomURL("/tokens/" + token.id + "/imagem"), blob ? "PUT" : "DELETE", blob ?? undefined);
    if (activeRoom()) await refresh(true);
    if (activeRoom()) status(blob ? "PNG do token atualizado." : "Imagem removida do token.");
  } catch (error) {
    if (activeRoom()) status(error.message);
  } finally {
    imageWrite = null;
    if (room) {
      renderInspector();
      updateMovement();
    }
  }
}
artPick.addEventListener("click", () => pickTokenArt(inspected));
importToken.addEventListener("click", () => pickTokenArt(selected));
artInput.addEventListener("change", () => {
  const target = artTarget;
  artTarget = null;
  const file = artInput.files[0];
  artInput.value = "";
  if (file && target && room?.id === target.roomId && room.floor === target.floor) {
    changeTokenArt(file, target.tokenId);
  }
});
artInput.addEventListener("cancel", () => { artTarget = null; });
$("#token-art-remove").addEventListener("click", () => changeTokenArt(null));
inspector.addEventListener("dragover", event => {
  const token = room?.state.tokens.find(piece => piece.id === inspected);
  if (!canEditArt(token) || !event.dataTransfer.types.includes("Files")) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "copy";
  inspector.classList.add("is-drop-target");
});
inspector.addEventListener("dragleave", event => {
  if (!inspector.contains(event.relatedTarget)) inspector.classList.remove("is-drop-target");
});
inspector.addEventListener("drop", event => {
  if (!inspector.classList.contains("is-drop-target")) return;
  event.preventDefault();
  inspector.classList.remove("is-drop-target");
  if (event.dataTransfer.files[0]) changeTokenArt(event.dataTransfer.files[0]);
});

async function compressMap(file) {
  if (file.size > 20_000_000) throw new Error("Escolha uma imagem de até 20 MB.");
  const image = await createImageBitmap(file);
  const output = document.createElement("canvas");
  let sample;
  try {
    sample = sampleMap(image);
    const ratio = Math.min(1, MAP_IMAGE.pixels / Math.max(image.width, image.height));
    output.width = Math.max(1, Math.round(image.width * ratio));
    output.height = Math.max(1, Math.round(image.height * ratio));
    output.getContext("2d").drawImage(image, 0, 0, output.width, output.height);
  } finally { image.close(); }
  const blob = await encodeWebP(output, MAP_IMAGE.bytes);
  if (blob) return { blob, sample, width: output.width, height: output.height };
  throw new Error("A imagem ficou grande para a mesa. Escolha uma imagem menor.");
}
mapFile.addEventListener("change", async event => {
  const input = event.currentTarget;
  const file = input.files[0];
  input.value = "";
  if (file) await uploadMap(file);
});
mapUpload.addEventListener("click", () => { if (isMaster()) mapFile.click(); });

async function uploadMap(file) {
  if (!isMaster() || mapUploading || writing) return;
  if (isMapLocked()) { status("Destrave a imagem do mapa para trocar o arquivo."); return; }
  if (file.type && !["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    status("Escolha uma imagem PNG, JPEG ou WebP.");
    return;
  }
  const id = room.id;
  const floor = room.floor;
  mapUploading = true;
  updateMapControls();
  try {
    const { blob, sample, width, height } = await compressMap(file);
    if (mapDraft) setTool("select");
    if (room?.id !== id || room.floor !== floor || isMapLocked()) return;
    const previous=room.map;
    let uploaded;
    try { ({map:uploaded}=await request(roomURL("/mapa"),"PUT",blob)); }
    catch(error) {
      if (error.status!==409 || room?.id!==id || room.floor!==floor) throw error;
      const live=await request(roomURL());
      if (live.map!==previous || room?.id!==id || room.floor!==floor || live.floor!==floor || live.state.mapPlacement?.locked) throw error;
      ({map:uploaded}=await request(roomURL("/mapa"),"PUT",blob));
    }
    if (room?.id !== id || room.floor !== floor) return;
    const latest = await request(roomURL());
    if (room?.id !== id || room.floor !== floor || latest.floor !== floor) return;
    if (latest.revision >= room.revision) room = latest;
    render();
    if (sample && isMaster() && room.map === uploaded) {
      setSceneOpen(false);
      setToolsOpen(false);
      reviewMap(sample, width, height, uploaded, true);
    }
    if (!analysisDialog.open) status("Mapa atualizado.");
  } catch (error) {
    status(error.message);
    if (error.status === 409) await refresh(true);
  } finally {
    mapUploading = false;
    if (room) updateMapControls();
  }
}
const mapDropHint = $("#map-drop-hint");
const mapOverlays = ".room-controls, .room-tools, .scene-controls, .token-inspector, .board-hud";
mapViewport.addEventListener("dragover", event => {
  if (!room || event.defaultPrevented || !event.dataTransfer.types.includes("Files")) return;
  event.preventDefault();
  const allowed = isMaster() && !event.target.closest(mapOverlays) && !mapOnly && !isMapLocked() && !mapUploading && !writing;
  event.dataTransfer.dropEffect = allowed ? "copy" : "none";
  mapDropHint.hidden = !allowed;
});
mapViewport.addEventListener("dragleave", event => {
  if (!mapViewport.contains(event.relatedTarget) || event.relatedTarget?.closest(mapOverlays)) mapDropHint.hidden = true;
});
mapViewport.addEventListener("drop", event => {
  if (!room || !event.dataTransfer.types.includes("Files")) return;
  event.preventDefault();
  mapDropHint.hidden = true;
  if (!isMaster() || mapOnly || event.target.closest(mapOverlays)) return;
  const [file] = event.dataTransfer.files;
  if (file) uploadMap(file);
});

async function removeMapImage() {
  if (!isMaster() || !room?.map || mapUploading || writing) return;
  if (isMapLocked()) { status("Destrave a imagem antes de excluir."); return; }
  if(!confirm("Excluir a imagem deste andar?"))return;
  const { id, floor } = room;
  mapUploading = true;
  try {
    await request(roomURL("/mapa"), "DELETE");
    if (room?.id !== id || room.floor !== floor) return;
    const latest = await request(roomURL());
    if (room?.id !== id || room.floor !== floor) return;
    if (latest.revision >= room.revision) room = latest;
    setTool("select");
    render();
    status("Imagem excluída.");
  } catch (error) { status(error.message); }
  finally { mapUploading = false; if (room) updateMapControls(); }
}
$("#map-reset").addEventListener("click", removeMapImage);
function releaseNavigation() {
  setSpaceHeld(false);
  if (touchPoints.size) {
    stopActiveGesture(false);
    clearTouchNavigation();
    hint();
    paint();
  }
}
window.addEventListener("blur", releaseNavigation);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) releaseNavigation();
  else { if (room && !mapKey && room.map) loadMap(); refresh(); refreshInvitations(); }
});
window.addEventListener("keyup", event => {
  if (event.code === "Space" || event.key === " ") setSpaceHeld(false);
});
window.addEventListener("keydown", event => {
  if (!room || document.querySelector("dialog[open]") || event.target.closest?.("input, textarea, select, [contenteditable]")) return;
  if (event.key === "Escape" && mapOnly) {
    event.preventDefault();
    setMapOnly(false);
    return;
  }
  const key = event.key.toLowerCase();
  if (!event.ctrlKey && !event.metaKey && !event.altKey && (event.code === "Space" || key === " ")) {
    const onControl = event.target.closest?.("button, summary, a");
    if (onControl && !canvas.matches(":hover")) return;
    event.preventDefault();
    setSpaceHeld(true);
    return;
  }
  if (isMaster() && !mapOnly && !$("#preview-light").checked && !event.ctrlKey && !event.metaKey && !event.altKey && !event.repeat) {
    const choice = {v:"select", p:"wall", d:"door", l:"light", t:"token", c:"camera", e:"stair", i:"enemy"}[key];
    if (choice && !mapDraft) { event.preventDefault(); setToolsOpen(false); setSceneOpen(false); setTool(choice); canvas.focus(); return; }
  }
  if ((event.ctrlKey || event.metaKey) && !event.altKey && ["+", "=", "-", "_", "0"].includes(key)) {
    event.preventDefault();
    if (key === "0") frameImage();
    else changeZoom(key === "-" || key === "_" ? -1 : 1);
    return;
  }
  if ((event.ctrlKey || event.metaKey) && !event.altKey && ["z", "y"].includes(key)) {
    event.preventDefault();
    if (!event.repeat) editHistory(key === "y" || event.shiftKey);
    return;
  }
  if (key === "delete" && !event.ctrlKey && !event.metaKey && !event.altKey && (selectedPieces.size || mapDraft)) {
    event.preventDefault();
    if (!event.repeat) deleteSelection();
    return;
  }
  if (event.key !== "Escape" || !room || document.querySelector("dialog[open]")) return;
  if (objectMenuTarget) { closeObjectOptions(true); return; }
  if (viewMenu.open) { viewMenu.open = false; viewMenu.querySelector("summary").focus(); return; }
  if (!sceneControls.hidden) { setSceneOpen(false); sceneToggle.focus({ preventScroll: true }); return; }
  if (!toolMenu.hidden) { setToolsOpen(false); toolToggle.focus({ preventScroll: true }); return; }
  closeInspector();
  setTool("select");
});

async function start() {
  try {
    const draft = JSON.parse(sessionStorage.getItem("utopia-mesa-draft"));
    if (draft?.name) {
      createForm.elements.name.value = draft.name;
      createForm.elements.template.value = draft.template;
    }
  } catch {}
  if (params.get("acao") === "criar") createForm.elements.name.focus();
  try { session = await request("/api/sessao"); }
  catch { notice("Não foi possível verificar sua sessão."); }
  setupAccount();
  if (session?.user) {
    refreshInvitations();
    setInterval(() => { if (!document.hidden) refreshInvitations(); }, 10000);
  }
  const oauth = params.get("auth");
  if (oauth) notice(oauth === "indisponivel" ? "O login com Google aguarda configuração." : "O login com Google não foi concluído. Tente novamente.");
  const invite = inviteCode(params.get("convite") ?? "");
  if (invite) {
    joinForm.elements.invite.value = invite;
    if (!oauth) notice("Convite recebido. Selecione Entrar na mesa para aceitar.");
  }
  const roomId = params.get("mesa");
  if (/^[0-9a-f-]{36}$/.test(roomId ?? "")) {
    await openRoom(roomId);
    return;
  }
  await listRooms();
}
start();
