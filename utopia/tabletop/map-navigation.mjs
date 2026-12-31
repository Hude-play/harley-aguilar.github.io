import { bound } from "./model.mjs?v=navegacao";

export const MIN_ZOOM = .25;
export const MAX_ZOOM = 3;

export function zoomAround(view, requestedZoom, point = view) {
  const zoom = bound(requestedZoom, MIN_ZOOM, MAX_ZOOM);
  const ratio = view.zoom / zoom;
  return {
    x: point.x + (view.x - point.x) * ratio,
    y: point.y + (view.y - point.y) * ratio,
    zoom,
  };
}

export function touchPair(a, b) {
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    distance: Math.max(8, Math.hypot(a.x - b.x, a.y - b.y)),
  };
}

export function pinchView(start, current, xUnits, yUnits) {
  const { view, pair, anchor } = start;
  const next = zoomAround(view, view.zoom * current.distance / pair.distance, anchor);
  const ratio = view.zoom / next.zoom;
  next.x -= (current.x - pair.x) * xUnits * ratio;
  next.y -= (current.y - pair.y) * yUnits * ratio;
  return next;
}
