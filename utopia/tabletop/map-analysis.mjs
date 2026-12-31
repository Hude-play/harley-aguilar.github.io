import { WALL_WIDTH, SCENE_GEOMETRY_LIMITS, bound, mapImageBounds } from "./model.mjs?v=mesa-colaborativa";

const round = value => Math.round(value * 100) / 100;
const profiles = {
  plan: { contrast: 12, coverage: .68, length: .52, proportion: .55, plan: true },
  contour: { contrast: 19, coverage: .78, length: .95, proportion: .65, edge: true },
  balanced: { contrast: 20, coverage: .78, length: .85, proportion: .72 },
  sensitive: { contrast: 11, coverage: .72, length: .62, proportion: .62 },
};
const weight = line => line.strength * Math.sqrt(line.end - line.start);

function luminance(data, useColor) {
  const values = new Float32Array(data.length / 4);
  for (let i = 0; i < values.length; i++) {
    const p = i * 4;
    const alpha = data[p + 3] / 255;
    values[i] = (data[p] * .2126 + data[p + 1] * .7152 + data[p + 2] * .0722) * alpha + 24 * (1 - alpha);
  }
  if (useColor) {
    // Preserve boundaries between saturated colors with similar luminance.
    for (let i = 0; i < values.length; i++) {
      const p = 4 * i;
      values[i] += .4 * (data[p] - data[p+2]) * data[p+3] / 255;
    }
  }
  return values;
}

function findRuns(values, width, height, cell, vertical, profile) {
  const length = vertical ? height : width;
  const breadth = vertical ? width : height;
  const radii = profile.edge ? [1]
    : [0, ...new Set([.035, .065, .105, .17, .25, .36, .48].map(size => Math.max(1, Math.round(cell * size))))];
  const prefix = new Float32Array((breadth + 1) * length);
  for (let across = 0; across < breadth; across++) {
    for (let along = 0; along < length; along++) {
      const pixel = vertical ? along * width + across : across * width + along;
      prefix[(across + 1) * length + along] = prefix[across * length + along] + values[pixel];
    }
  }
  // Use the whole scanline, not individual runs. A grid interrupted by
  // furniture or a thick crossing often produces dozens of short fragments.
  const gridBands = new Uint8Array(breadth);
  const peaks = [], delta = Math.max(3, Math.round(cell * .12));
  for (let i = delta; i < breadth-delta; i++) {
    let hits = 0;
    for (let j = 0; j < length; j++) {
      const k = i*length+j, d = delta*length;
      const v = prefix[k+length]-prefix[k], a = prefix[k-d+length]-prefix[k-d], b = prefix[k+d+length]-prefix[k+d];
      if (Math.max(v-Math.max(a,b), Math.min(a,b)-v) >= 16) hits++;
    }
    if (hits < length * .14) continue;
    const prev=peaks.at(-1);
    if (prev && i-prev.end<=1) prev.end=i;
    else peaks.push({start:i,end:i});
  }
  const thin = peaks.filter(p=>p.end-p.start < Math.max(3,cell*.16));
  for (const [index,p] of thin.entries()) {
    for (const next of thin.slice(index+1,index+4)) {
      const step = next.start-p.start;
      if (step < Math.max(5,cell*.24) || step > cell*3) continue;
      const family = thin.filter(q=>Math.abs(q.start-p.start-Math.round((q.start-p.start)/step)*step)<=1.5);
      if (family.length<4 || family.length*step < breadth*.46 || family.length*step > breadth*1.35) continue;
      // An aligned wall can hide most of a line. Predict missing grid bands.
      if (family.length >= 6 && family.length*step > breadth*.66) {
        for(let n=p.start%step;n<breadth;n+=step)gridBands.fill(1,Math.max(0,n-1),n+3);
      }
      for(const q of family)gridBands.fill(1,Math.max(0,q.start-2),q.end+3);
    }
  }
  const candidates = [];
  const minimumLength = Math.max(9, Math.round(cell * profile.length));
  const minNeighbors = Math.max(3, Math.round(cell * .13));
  for (let across = 3; across < breadth - 3; across++) {
    for (const radius of radii) {
      if (gridBands[across] && radius <= Math.max(2,cell*.09)) continue;
      const wing = Math.min(minNeighbors, Math.floor((Math.min(across, breadth - across - 1) - radius) / 3));
      if (wing < 1) continue;
      const start = across - radius - 3 * wing;
      const end = across + radius + 1 + 3 * wing;
      if (start < 0 || end > breadth) continue;
      const innerStart = (across - radius) * length;
      const innerEnd = (across + radius + 1) * length;
      let first = 0, last = -1, score = 0, hits = 0, polarity = 0;
      const maxGap = Math.max(2, Math.round(radius * .85));
      // Compare a stripe with both flanks to reject lighting edges and one-pixel grids.
      for (let along = 0; along <= length; along++) {
        const stripe = (prefix[innerEnd + along] - prefix[innerStart + along]) / (2 * radius + 1);
        const left = (prefix[innerStart + along] - prefix[(start + 2 * wing) * length + along]) / wing;
        const right = (prefix[(end - 2 * wing) * length + along] - prefix[innerEnd + along]) / wing;
        const outerLeft = (prefix[(start + 2 * wing) * length + along] - prefix[(start + wing) * length + along]) / wing;
        const outerRight = (prefix[(end - wing) * length + along] - prefix[(end - 2 * wing) * length + along]) / wing;
        const farLeft = (prefix[(start + wing) * length + along] - prefix[start * length + along]) / wing;
        const farRight = (prefix[end * length + along] - prefix[(end - wing) * length + along]) / wing;
        const darkFlank = Math.min(left, right, outerLeft, outerRight, farLeft, farRight);
        const lightFlank = Math.max(left, right, outerLeft, outerRight, farLeft, farRight);
        const dark = darkFlank - stripe;
        const light = stripe - lightFlank;
        let contrast = Math.max(dark, light);
        let sign = dark > light ? -1 : 1;
        const center = prefix[(across + 1) * length + along] - prefix[across * length + along];
        const peak = sign < 0 ? darkFlank - center : center - lightFlank;
        const texture = Math.max(Math.abs(left - outerLeft), Math.abs(right - outerRight));
        const threshold = profile.contrast + .25 * texture;
        let hit = along < length && peak >= threshold && contrast >= threshold && contrast >= peak * profile.proportion;
        if (radius === 0) {
          // One-pixel strokes, including images downsampled with antialiasing.
          hit = along < length && peak >= Math.max(18, threshold * 1.25)
            && Math.abs(outerLeft - outerRight) < peak * .85 + 8;
        }
        if (profile.edge) {
          const step = right - left;
          const firstValue = prefix[across * length + along] - prefix[(across - 1) * length + along];
          const lastValue = prefix[(across + 2) * length + along] - prefix[(across + 1) * length + along];
          contrast = Math.abs(step);
          sign = Math.sign(step);
          hit = along < length && contrast >= threshold && (lastValue - firstValue) * sign >= contrast * .55;
        }
        if (hits && (along - last > maxGap + 1 || (hit && sign !== polarity) || along === length)) {
          const span = last - first + 1;
          if (span >= (radius === 0 && !profile.plan ? Math.max(minimumLength, cell * 1.1) : minimumLength) && hits >= span * profile.coverage) {
            candidates.push({ across: across + .5, start: first, end: last + 1, radius, strength: score / hits, polarity });
          }
          hits = 0;
          score = 0;
        }
        if (hit) {
          if (!hits) { first = along; polarity = sign; }
          last = along;
          hits++;
          score += contrast;
        }
      }
    }
  }
  // Keep the strongest centerline when multiple bands cover the same stretch.
  candidates.sort((a, b) => weight(b) - weight(a));
  const walls = [];
  for (const line of candidates) {
    const repeated = walls.some(other => Math.abs(other.across - line.across) <= Math.max(other.radius, line.radius) + 1.5
      && Math.min(other.end, line.end) - Math.max(other.start, line.start) >= (line.end - line.start) * .55);
    if (!repeated) walls.push(line);
    if (walls.length >= SCENE_GEOMETRY_LIMITS.walls * 2) break;
  }
  return excludeGridLines(walls, length, cell);
}

function excludeGridLines(lines, length, cell) {
  const thin = lines.filter(line => line.radius <= Math.max(2, cell * .075) && line.end - line.start >= length * .72)
    .sort((a, b) => a.across - b.across);
  const grid = new Set();
  for (const [index, first] of thin.entries()) {
    for (const second of thin.slice(index + 1, index + 4)) {
      const spacing = second.across - first.across;
      if (second.polarity !== first.polarity || spacing < cell * .35 || spacing > cell * 2.5) continue;
      const repeating = [first, second];
      let next = second.across + spacing;
      for (const line of thin) {
        if (line.across < next - 1.5 || line.polarity !== first.polarity) continue;
        if (line.across > next + 1.5) break;
        repeating.push(line);
        next = first.across + repeating.length * spacing;
      }
      if (repeating.length >= 4) for (const line of repeating) grid.add(line);
    }
  }
  return lines.filter(line => !grid.has(line));
}

function connectCorners(lines, perpendicular, cell) {
  const reach = cell * .28;
  for (const line of lines) {
    for (const end of ["start", "end"]) {
      let nearest = reach;
      const endpoint = line[end];
      for (const cross of perpendicular) {
        const distance = Math.abs(cross.across - endpoint);
        if (distance >= nearest || line.across < cross.start - reach || line.across > cross.end + reach) continue;
        line[end] = cross.across;
        nearest = distance;
      }
    }
  }
}

function findPassages(walls, cell) {
  const gaps = [];
  const tolerance = Math.max(1.5, cell * .13);
  const ordered = walls.slice().sort((a, b) => a.start - b.start);
  for (const left of ordered) {
    const closest = ordered.find(right => right !== left && right.polarity === left.polarity
      && Math.abs(right.across - left.across) <= tolerance && right.start >= left.end);
    if (!closest) continue;
    const gap = closest.start - left.end;
    if (gap < Math.max(cell * .3, left.radius, closest.radius) || gap > cell * 2.25) continue;
    if (ordered.some(line => Math.abs(line.across - left.across) <= tolerance && line.start < closest.start && line.end > left.end)) continue;
    closest.across = left.across;
    gaps.push({ across: left.across, start: left.end, end: closest.start,
      radius: Math.min(left.radius, closest.radius), strength: Math.min(left.strength, closest.strength) });
  }
  return gaps;
}

function diagonalView(values, width, height) {
  const cosine = Math.SQRT1_2;
  const size = Math.ceil((width + height) * cosine);
  const inverse = (x, y) => ({
    x: width / 2 + (x + y - size) * cosine,
    y: height / 2 + (y - x) * cosine,
  });
  const rotated = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const source = inverse(x + .5, y + .5);
      const sx = bound(source.x - .5, 0, width - 1), sy = bound(source.y - .5, 0, height - 1);
      const left = Math.floor(sx), top = Math.floor(sy), right = Math.min(left + 1, width - 1), bottom = Math.min(top + 1, height - 1);
      const dx = sx - left, dy = sy - top;
      rotated[y * size + x] = (values[top * width + left] * (1 - dx) + values[top * width + right] * dx) * (1 - dy)
        + (values[bottom * width + left] * (1 - dx) + values[bottom * width + right] * dx) * dy;
    }
  }
  return { values: rotated, width: size, height: size, inverse };
}

function traceView({ values, width, height, inverse }, cell, profile, inside) {
  const horizontal = findRuns(values, width, height, cell, false, profile);
  const vertical = findRuns(values, width, height, cell, true, profile);
  connectCorners(horizontal, vertical, cell);
  connectCorners(vertical, horizontal, cell);
  const valid = (lines, axis) => lines.filter(line => line.end - line.start >= cell * .22 &&
    [line.start, line.end].every(end => inside(axis ? inverse(line.across, end) : inverse(end, line.across))));
  const rows = valid(horizontal, false), columns = valid(vertical, true);
  const segment = (line, axis) => ({
    a: axis ? inverse(line.across, line.start) : inverse(line.start, line.across),
    b: axis ? inverse(line.across, line.end) : inverse(line.end, line.across),
    width: (line.radius * 2 + 1) / cell,
    weight: weight(line),
  });
  const collect = (rows, columns) => [...rows.map(line => segment(line, false)), ...columns.map(line => segment(line, true))];
  const passages = collect(findPassages(rows, cell), findPassages(columns, cell));
  return { walls: collect(rows, columns), doors: passages };
}

export function detectMapGeometry({ data, width, height }, imageWidth = width, imageHeight = height, sensitivity = "balanced") {
  const bounds = mapImageBounds(imageWidth, imageHeight);
  const scaleX = bounds.w / width;
  const scaleY = bounds.h / height;
  const cell = 2 / (scaleX + scaleY);
  const values = luminance(data, sensitivity === "color");
  const profile = profiles[sensitivity] ?? (sensitivity === "color" ? profiles.sensitive : profiles.balanced);
  const inside = ({ x, y }) => x >= 0 && y >= 0 && x <= width && y <= height;
  const base = { width, height, values, inverse: (x, y) => ({ x, y }) };
  const straight = traceView(base, cell, profile, inside);
  const diagonal = traceView(diagonalView(values, width, height), cell, {
    ...profile, contrast: profile.contrast + 4, coverage: Math.max(.8, profile.coverage), length: profile.length + .12,
  }, inside);
  // Keep long outer contours even on plans with interior partitions.
  const boundary = profile.edge ? { walls: [], doors: [] }
    : traceView(base, cell, { edge: true, contrast: 29, coverage: .87, length: 1.45 }, inside);
  const close = (s, t) => {
    const dx = t.b.x - t.a.x, dy = t.b.y - t.a.y, len = Math.hypot(dx,dy);
    const tolerance = Math.max(2, Math.max(s.width, t.width) * cell * .65 + 1);
    const perpendicular = p => Math.abs((p.x-t.a.x) * dy - (p.y-t.a.y) * dx) / len;
    if (!len || perpendicular(s.a)>tolerance || perpendicular(s.b)>tolerance) return false;
    const along = p => ((p.x-t.a.x)*dx + (p.y-t.a.y)*dy) / len;
    const a = along(s.a), b = along(s.b);
    return Math.min(len,Math.max(a,b))-Math.max(0,Math.min(a,b)) > .55*Math.min(len,Math.abs(b-a));
  };
  for (const layer of ["walls","doors"]) {
    const retained = [];
    for (const s of boundary[layer]) {
      if (![...straight[layer],...retained].some(t => close(s,t))) retained.push(s);
    }
    boundary[layer] = retained;
  }
  const point = ({ x, y }) => ({ x: round(bounds.x + x * scaleX), y: round(bounds.y + y * scaleY) });
  const select = layer => [...straight[layer], ...diagonal[layer], ...boundary[layer]]
    .filter(s => Math.hypot(s.b.x-s.a.x, s.b.y-s.a.y) >= cell * .22)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, SCENE_GEOMETRY_LIMITS[layer])
    .map(segment => ({ a: point(segment.a), b: point(segment.b), width: round(bound(segment.width, WALL_WIDTH.min, WALL_WIDTH.max)) }));
  const result = { walls: select("walls"), doors: select("doors") };
  if (sensitivity === "auto" && !result.walls.length) {
    return detectMapGeometry({ data, width, height }, imageWidth, imageHeight, "plan");
  }
  return result;
}
