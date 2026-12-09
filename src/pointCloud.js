import * as THREE from 'three';
import { componentIndex, board } from './data/board.js';
import { kind } from './palette.js';

/**
 * Deterministic procedural board cloud. Every position is derived from
 * src/data/board.js by an arithmetic rule (grid pitch, equal arc-length spacing,
 * mitered parallel offsets, concentric rings) so the cloud reads as a drawing
 * instead of random noise. aRand is still emitted, but it only drives brightness
 * twinkle in the fragment shader; it never moves a point.
 *
 * Attributes consumed by points.vert.glsl:
 *   aComponent   construction index (-1 for board / traces / vias)
 *   aKind        0 board, 1 trace, 2 component body, 3 pin, 4 via
 *   aTraceDist   arc length from the MCU end (trace light belt)
 *   aTraceSeed   deterministic per-trace phase
 *   aRand        brightness only
 *   aHoverDelay  0..0.45 stagger delay for the explode wave
 *   aLift        0..1 normalised height inside a component (explode lift)
 */

const KIND_NAMES = ['board', 'trace', 'component', 'pin', 'via'];

const PITCH = {
  // FR4 fill: one point per 1.1 x 1.1 board units, axis aligned.
  fill: 1.1,
  fillMargin: 0.8,
  // Outline / hole rings.
  outline: 0.62,
  holeRadii: [
    { radius: 3.55, count: 72 },
    { radius: 4.35, count: 88 },
  ],
  // Component faces.
  box: 0.78,
  boxEdge: 0.62,
  boxSide: 0.82,
  cylinderHeight: 0.58,
  cylinderAngle: 0.55,
  pinLength: 0.4,
  // Trace sampling: points per board unit along each parallel line.
  trace: 0.42,
};

// Two exact parallel offsets per route (±0.33 board units).
const TRACE_OFFSETS = [-0.33, 0.33];

function createRng(seed = 0xdecafbad) {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

function makeBuffers() {
  return {
    positions: [],
    components: [],
    kinds: [],
    traceDists: [],
    traceSeeds: [],
    randoms: [],
    hoverDelays: [],
    lifts: [],
    rigidX: [],
    rigidY: [],
    counts: { board: 0, trace: 0, component: 0, pin: 0, via: 0 },
  };
}

function addPoint(out, rng, x, y, z, component, pointKind, traceDist = 0, traceSeed = 0) {
  out.positions.push(x, y, z);
  out.components.push(component);
  out.kinds.push(pointKind);
  out.traceDists.push(traceDist);
  out.traceSeeds.push(traceSeed);
  out.randoms.push(rng());
  out.hoverDelays.push(0);
  out.lifts.push(0);
  out.rigidX.push(0);
  out.rigidY.push(0);
  out.counts[KIND_NAMES[pointKind]] += 1;
}

/** Evenly divide one straight run, excluding its end (the next run owns it). */
function addEdgeRun(out, rng, x0, y0, x1, y1, z, component, pointKind, spacing) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const length = Math.hypot(dx, dy);
  if (length < 0.0001) return;
  const steps = Math.max(1, Math.round(length / spacing));
  for (let i = 0; i < steps; i += 1) {
    const t = i / steps;
    addPoint(out, rng, x0 + dx * t, y0 + dy * t, z, component, pointKind);
  }
}

/** Even points along a rectangle, corners shared exactly between runs. */
function addRectOutline(out, rng, cx, cy, sx, sy, z, component, pointKind, spacing) {
  const x0 = cx - sx / 2;
  const y0 = cy - sy / 2;
  const x1 = cx + sx / 2;
  const y1 = cy + sy / 2;
  addEdgeRun(out, rng, x0, y0, x1, y0, z, component, pointKind, spacing);
  addEdgeRun(out, rng, x1, y0, x1, y1, z, component, pointKind, spacing);
  addEdgeRun(out, rng, x1, y1, x0, y1, z, component, pointKind, spacing);
  addEdgeRun(out, rng, x0, y1, x0, y0, z, component, pointKind, spacing);
}

function insideComponent(x, y, margin) {
  for (let i = 0; i < board.components.length; i += 1) {
    const c = board.components[i];
    if (
      Math.abs(x - c.position[0]) <= c.size[0] / 2 + margin &&
      Math.abs(y - c.position[1]) <= c.size[1] / 2 + margin
    ) {
      return true;
    }
  }
  return false;
}

function nearHole(x, y, radius) {
  for (let i = 0; i < board.mountingHoles.length; i += 1) {
    const hole = board.mountingHoles[i];
    if (Math.hypot(x - hole[0], y - hole[1]) < radius) return true;
  }
  return false;
}

/**
 * FR4 fill: a regular axis-aligned grid clipped to the outline, mounting holes
 * and component footprints. The pitch is distributed over the usable width so
 * the first and last columns sit exactly one margin inside the board rim.
 */
function addBoardFill(out, rng) {
  const margin = PITCH.fillMargin;
  const usableW = board.width - margin * 2;
  const usableH = board.height - margin * 2;
  const columns = Math.max(2, Math.round(usableW / PITCH.fill) + 1);
  const rows = Math.max(2, Math.round(usableH / PITCH.fill) + 1);
  const stepX = usableW / (columns - 1);
  const stepY = usableH / (rows - 1);
  const x0 = -board.width / 2 + margin;
  const y0 = -board.height / 2 + margin;
  for (let row = 0; row < rows; row += 1) {
    const y = y0 + row * stepY;
    for (let col = 0; col < columns; col += 1) {
      const x = x0 + col * stepX;
      if (nearHole(x, y, 4.9)) continue;
      if (insideComponent(x, y, 2.2)) continue;
      addPoint(out, rng, x, y, -0.02, -1, kind.board);
    }
  }
}

function addBoardOutline(out, rng) {
  const halfW = board.width / 2;
  const halfH = board.height / 2;
  addRectOutline(out, rng, 0, 0, board.width, board.height, 0.045, -1, kind.board, PITCH.outline);

  for (let h = 0; h < board.mountingHoles.length; h += 1) {
    const [hx, hy] = board.mountingHoles[h];
    for (let r = 0; r < PITCH.holeRadii.length; r += 1) {
      const ring = PITCH.holeRadii[r];
      for (let i = 0; i < ring.count; i += 1) {
        const angle = (i / ring.count) * Math.PI * 2;
        addPoint(
          out,
          rng,
          hx + Math.cos(angle) * ring.radius,
          hy + Math.sin(angle) * ring.radius,
          0.06,
          -1,
          kind.board,
        );
      }
    }
  }
}

/**
 * Mitered offset of a polyline. Consecutive segment normals are averaged and
 * scaled by 1/cos(theta/2), so the two parallel lines keep an exact ±offset and
 * the corner vertices stay sharp instead of being rounded or split.
 */
function offsetPolyline(points, offset, buffer) {
  const count = points.length;
  buffer.length = 0;
  for (let i = 0; i < count; i += 1) {
    let nx;
    let ny;
    if (i === 0) {
      const dx = points[1][0] - points[0][0];
      const dy = points[1][1] - points[0][1];
      const length = Math.hypot(dx, dy) || 1;
      nx = -dy / length;
      ny = dx / length;
    } else if (i === count - 1) {
      const dx = points[count - 1][0] - points[count - 2][0];
      const dy = points[count - 1][1] - points[count - 2][1];
      const length = Math.hypot(dx, dy) || 1;
      nx = -dy / length;
      ny = dx / length;
    } else {
      const adx = points[i][0] - points[i - 1][0];
      const ady = points[i][1] - points[i - 1][1];
      const bdx = points[i + 1][0] - points[i][0];
      const bdy = points[i + 1][1] - points[i][1];
      const al = Math.hypot(adx, ady) || 1;
      const bl = Math.hypot(bdx, bdy) || 1;
      const n1x = -ady / al;
      const n1y = adx / al;
      const n2x = -bdy / bl;
      const n2y = bdx / bl;
      let mx = n1x + n2x;
      let my = n1y + n2y;
      const ml = Math.hypot(mx, my);
      if (ml < 0.0001) {
        nx = n1x;
        ny = n1y;
      } else {
        mx /= ml;
        my /= ml;
        const denom = Math.max(0.25, mx * n1x + my * n1y);
        nx = (mx / denom);
        ny = (my / denom);
        // nx/ny now include the miter length factor.
      }
    }
    buffer.push([points[i][0] + nx * offset, points[i][1] + ny * offset]);
  }
  return buffer;
}

/**
 * Exact equal spacing along a straight run, corners preserved. Sampling each
 * run independently means every miter vertex is emitted exactly once and the
 * pitch varies by less than one sample over the whole polyline.
 */
function addTraceLine(out, rng, polyline, seed) {
  let cumulative = 0;
  for (let s = 0; s < polyline.length - 1; s += 1) {
    const a = polyline[s];
    const b = polyline[s + 1];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = Math.hypot(dx, dy);
    if (length < 0.0001) continue;
    const steps = Math.max(1, Math.round(length / PITCH.trace));
    const last = s === polyline.length - 2;
    const count = last ? steps + 1 : steps;
    for (let i = 0; i < count; i += 1) {
      const t = i / steps;
      addPoint(
        out,
        rng,
        a[0] + dx * t,
        a[1] + dy * t,
        0.052,
        -1,
        kind.trace,
        cumulative + length * t,
        seed,
      );
    }
    cumulative += length;
  }
}

const _offsetsA = [];
const _offsetsB = [];

function addTrace(out, rng, trace, traceIndex) {
  const seed = (traceIndex * 0.61803398875 + 0.11) % 1;
  for (let o = 0; o < TRACE_OFFSETS.length; o += 1) {
    const line = o === 0 ? _offsetsA : _offsetsB;
    offsetPolyline(trace.points, TRACE_OFFSETS[o], line);
    addTraceLine(out, rng, line, seed);
  }
}

function addVia(out, rng, x, y) {
  const rings = [
    { radius: 1.15, count: 32 },
    { radius: 0.58, count: 20 },
  ];
  for (let r = 0; r < rings.length; r += 1) {
    const ring = rings[r];
    for (let i = 0; i < ring.count; i += 1) {
      const angle = (i / ring.count) * Math.PI * 2;
      addPoint(
        out,
        rng,
        x + Math.cos(angle) * ring.radius,
        y + Math.sin(angle) * ring.radius,
        0.14,
        -1,
        kind.via,
      );
    }
  }
}

/** Top face on a grid aligned to the component, plus rim and corner edges. */
function addBoxSurface(out, rng, center, size, zBase, height, component, pitch = PITCH.box) {
  const [cx, cy] = center;
  const [sx, sy] = size;
  const topZ = zBase + height;
  const nx = Math.max(1, Math.round(sx / pitch));
  const ny = Math.max(1, Math.round(sy / pitch));
  for (let iy = 0; iy < ny; iy += 1) {
    const y = cy - sy / 2 + ((iy + 0.5) * sy) / ny;
    for (let ix = 0; ix < nx; ix += 1) {
      const x = cx - sx / 2 + ((ix + 0.5) * sx) / nx;
      addPoint(out, rng, x, y, topZ, component, kind.component);
    }
  }

  addRectOutline(out, rng, cx, cy, sx, sy, topZ, component, kind.component, PITCH.boxEdge);
  if (height > 0.45) {
    addRectOutline(out, rng, cx, cy, sx, sy, zBase + 0.06, component, kind.component, PITCH.boxEdge);
    const steps = Math.max(1, Math.round(height / 0.55));
    for (let corner = 0; corner < 4; corner += 1) {
      const x = cx + (corner === 0 || corner === 3 ? -1 : 1) * (sx / 2);
      const y = cy + (corner < 2 ? -1 : 1) * (sy / 2);
      for (let k = 1; k < steps; k += 1) {
        addPoint(out, rng, x, y, zBase + (height * k) / steps, component, kind.component);
      }
    }

    // Vertical faces: a grid of points on all four walls so the boxes read as
    // solid volumes at the stronger camera tilt instead of flat bright tops.
    const zSteps = Math.max(1, Math.round(height / PITCH.boxEdge));
    if (zSteps > 1) {
      for (let side = 0; side < 4; side += 1) {
        const runLength = side % 2 === 0 ? sx : sy;
        const runSteps = Math.max(1, Math.round(runLength / PITCH.boxSide));
        for (let i = 0; i < runSteps; i += 1) {
          const t = (i + 0.5) / runSteps - 0.5;
          for (let k = 1; k < zSteps; k += 1) {
            const z = zBase + (height * k) / zSteps;
            if (side === 0) addPoint(out, rng, cx + t * sx, cy - sy / 2, z, component, kind.component);
            else if (side === 1) addPoint(out, rng, cx + t * sx, cy + sy / 2, z, component, kind.component);
            else if (side === 2) addPoint(out, rng, cx - sx / 2, cy + t * sy, z, component, kind.component);
            else addPoint(out, rng, cx + sx / 2, cy + t * sy, z, component, kind.component);
          }
        }
      }
    }
  }
}

/** Rings stacked at equal height steps plus concentric top rings. */
function addCylinder(out, rng, cx, cy, zBase, radius, height, component) {
  const topZ = zBase + height;
  const ringCount = Math.max(2, Math.round(height / PITCH.cylinderHeight));
  const circumference = Math.PI * 2 * radius;
  const angularCount = Math.max(12, Math.round(circumference / PITCH.cylinderAngle));
  for (let ring = 0; ring <= ringCount; ring += 1) {
    const z = zBase + (height * ring) / ringCount;
    for (let i = 0; i < angularCount; i += 1) {
      const angle = (i / angularCount) * Math.PI * 2;
      addPoint(
        out,
        rng,
        cx + Math.cos(angle) * radius,
        cy + Math.sin(angle) * radius,
        z,
        component,
        kind.component,
      );
    }
  }

  const diskRings = Math.max(1, Math.floor(radius / 0.75));
  for (let disk = 1; disk <= diskRings; disk += 1) {
    const r = (radius * disk) / diskRings;
    const count = Math.max(6, Math.round((Math.PI * 2 * r) / PITCH.cylinderAngle));
    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * Math.PI * 2;
      addPoint(
        out,
        rng,
        cx + Math.cos(angle) * r,
        cy + Math.sin(angle) * r,
        topZ,
        component,
        kind.component,
      );
    }
  }
  addPoint(out, rng, cx, cy, topZ, component, kind.component);
}

/** LQFP / QFN / SOIC leads: uniform pitch, uniform samples along each lead. */
function addPins(out, rng, cx, cy, sx, sy, zBase, height, component, countEach, length = 2.0) {
  const spanX = Math.max(1, sx - 2.2);
  const spanY = Math.max(1, sy - 2.2);
  const steps = Math.max(2, Math.round(length / PITCH.pinLength));
  const z = zBase + height * 0.55;
  for (let side = 0; side < 4; side += 1) {
    for (let i = 0; i < countEach; i += 1) {
      const t = (i + 0.5) / countEach - 0.5;
      for (let p = 0; p <= steps; p += 1) {
        const f = p / steps;
        let x = cx;
        let y = cy;
        if (side === 0) {
          x += t * spanX;
          y += -sy * 0.5 - f * length;
        } else if (side === 1) {
          x += t * spanX;
          y += sy * 0.5 + f * length;
        } else if (side === 2) {
          x += -sx * 0.5 - f * length;
          y += t * spanY;
        } else {
          x += sx * 0.5 + f * length;
          y += t * spanY;
        }
        addPoint(out, rng, x, y, z, component, kind.pin);
      }
    }
  }
}

/** Through-hole header post: pad ring, stacked wall rings and a concentric cap. */
function addPost(out, rng, x, y, zBase, height, component) {
  const padCount = 12;
  for (let i = 0; i < padCount; i += 1) {
    const angle = (i / padCount) * Math.PI * 2;
    addPoint(out, rng, x + Math.cos(angle) * 1.05, y + Math.sin(angle) * 1.05, zBase + 0.12, component, kind.pin);
  }

  const wallRings = Math.max(3, Math.round(height / 0.7));
  for (let ring = 0; ring <= wallRings; ring += 1) {
    const z = zBase + (height * ring) / wallRings;
    for (let i = 0; i < 10; i += 1) {
      const angle = (i / 10) * Math.PI * 2;
      addPoint(out, rng, x + Math.cos(angle) * 0.72, y + Math.sin(angle) * 0.72, z, component, kind.pin);
    }
  }

  const capZ = zBase + height;
  for (let i = 0; i < 6; i += 1) {
    const angle = (i / 6) * Math.PI * 2;
    addPoint(out, rng, x + Math.cos(angle) * 0.32, y + Math.sin(angle) * 0.32, capZ, component, kind.pin);
  }
  for (let i = 0; i < 10; i += 1) {
    const angle = (i / 10) * Math.PI * 2;
    addPoint(out, rng, x + Math.cos(angle) * 0.62, y + Math.sin(angle) * 0.62, capZ, component, kind.pin);
  }
  addPoint(out, rng, x, y, capZ, component, kind.pin);
}

function addHeader(out, rng, c) {
  const [cx, cy] = c.position;
  const [sx, sy] = c.size;
  const zBase = board.surface + 0.04;
  const rows = c.rows ?? 2;
  const columns = Math.ceil(c.pins / rows);
  const pitch = sy / Math.max(1, columns - 1);
  for (let row = 0; row < rows; row += 1) {
    const rowX = cx + (row - (rows - 1) / 2) * pitch;
    for (let i = 0; i < columns; i += 1) {
      const y = cy - sy / 2 + i * pitch;
      addPost(out, rng, rowX, y, zBase, c.height, componentIndex[c.id]);
    }
  }
  addRectOutline(out, rng, cx, cy, sx, sy, zBase, componentIndex[c.id], kind.component, PITCH.boxEdge);
}

/**
 * Assign the explode stagger and lift. The delay is the normalised distance from
 * the component centroid, mapped to [0, 0.45]; lift is the point's height inside
 * the part, so the cloud fans out in layers instead of along a random radius.
 */
function finalizeComponent(out, component, startIndex) {
  const endIndex = out.positions.length / 3;
  const [cx, cy] = component.position;
  let maxRadius = 0.0001;
  for (let i = startIndex; i < endIndex; i += 1) {
    const dx = out.positions[i * 3] - cx;
    const dy = out.positions[i * 3 + 1] - cy;
    const radius = Math.hypot(dx, dy);
    if (radius > maxRadius) maxRadius = radius;
  }
  const maxZ = Math.max(0.5, component.height + 0.25);
  for (let i = startIndex; i < endIndex; i += 1) {
    const dx = out.positions[i * 3] - cx;
    const dy = out.positions[i * 3 + 1] - cy;
    out.hoverDelays[i] = 0.45 * Math.min(1, Math.hypot(dx, dy) / maxRadius);
    const lift = (out.positions[i * 3 + 2] - board.surface) / maxZ;
    out.lifts[i] = lift < 0 ? 0 : lift > 1 ? 1 : lift;
    out.rigidX[i] = cx;
    out.rigidY[i] = cy;
  }
}

function addComponent(out, rng, c) {
  const index = componentIndex[c.id];
  const startIndex = out.positions.length / 3;
  const [cx, cy] = c.position;
  const [sx, sy] = c.size;
  const zBase = board.surface;
  switch (c.type) {
    case 'lqfp':
      addBoxSurface(out, rng, [cx, cy], c.size, zBase, c.height, index, 0.75);
      addPins(out, rng, cx, cy, sx, sy, zBase, c.height, index, 25, 2.0);
      break;
    case 'buck-boost': {
      addBoxSurface(out, rng, [cx - 3, cy], [18, 17], zBase, c.height * 0.66, index, 0.82);
      addCylinder(out, rng, cx - 6, cy + 3, zBase, 7.2, c.height, index);
      for (let i = 0; i < 4; i += 1) {
        const x = cx + 6 + (i % 2) * 6;
        const y = cy - 4 + Math.floor(i / 2) * 7;
        addBoxSurface(out, rng, [x, y], [4.2, 3.6], zBase, 1.55, index, 1.0);
      }
      break;
    }
    case 'capacitor-bank':
      for (let i = 0; i < 4; i += 1) {
        addCylinder(out, rng, cx, cy - 10.5 + i * 7, zBase, 3.05, c.height, index);
      }
      break;
    case 'pin-header':
    case 'debug-header':
      addHeader(out, rng, c);
      break;
    case 'can-interface': {
      const soicX = cx - 7;
      const terminalX = cx + 8;
      addBoxSurface(out, rng, [soicX, cy], [11, 9], zBase, 2.1, index, 0.9);
      addPins(out, rng, soicX, cy, 11, 9, zBase, 2.1, index, 4, 1.5);
      addBoxSurface(out, rng, [terminalX, cy], [6, 9], zBase, c.height, index, 0.9);
      for (let t = 0; t < 2; t += 1) {
        const y = cy + (t === 0 ? -2.1 : 2.1);
        for (let i = 0; i < 12; i += 1) {
          const angle = (i / 12) * Math.PI * 2;
          addPoint(out, rng, terminalX + Math.cos(angle) * 1.05, y + Math.sin(angle) * 1.05, zBase + c.height + 0.04, index, kind.pin);
        }
        for (let i = 0; i < 6; i += 1) {
          const angle = (i / 6) * Math.PI * 2;
          addPoint(out, rng, terminalX + Math.cos(angle) * 0.4, y + Math.sin(angle) * 0.4, zBase + c.height + 0.04, index, kind.pin);
        }
      }
      break;
    }
    case 'usb-c':
      addBoxSurface(out, rng, [cx, cy], c.size, zBase, c.height, index, 0.85);
      addBoxSurface(out, rng, [cx, cy + 0.4], [12, 3.8], zBase + c.height, 0.7, index, 0.85);
      break;
    case 'qfn':
      addBoxSurface(out, rng, [cx, cy], c.size, zBase, c.height, index, 0.62);
      addPins(out, rng, cx, cy, sx, sy, zBase, c.height, index, 5, 1.0);
      break;
    case 'crystal':
      addBoxSurface(out, rng, [cx, cy], c.size, zBase, c.height, index, 0.7);
      break;
    case 'led-row':
      for (let i = 0; i < 3; i += 1) {
        addCylinder(out, rng, cx - 7 + i * 7, cy, zBase, 1.75, c.height, index);
      }
      break;
    default:
      addBoxSurface(out, rng, [cx, cy], c.size, zBase, c.height, index, 0.85);
      break;
  }
  finalizeComponent(out, c, startIndex);
}

export function generatePointCloud() {
  const out = makeBuffers();
  const rng = createRng();

  addBoardFill(out, rng);
  addBoardOutline(out, rng);

  for (let i = 0; i < board.components.length; i += 1) addComponent(out, rng, board.components[i]);

  board.traces.forEach((trace, index) => {
    addTrace(out, rng, trace, index);
    // Every interior vertex is a realistic via at a bend.
    for (let i = 1; i < trace.points.length - 1; i += 1) {
      addVia(out, rng, trace.points[i][0], trace.points[i][1]);
    }
  });

  const count = out.positions.length / 3;
  if (count > 150000) {
    throw new Error(`Point count ${count} exceeds the 150k target`);
  }

  return {
    count,
    counts: out.counts,
    positions: new Float32Array(out.positions),
    components: new Float32Array(out.components),
    kinds: new Float32Array(out.kinds),
    traceDists: new Float32Array(out.traceDists),
    traceSeeds: new Float32Array(out.traceSeeds),
    randoms: new Float32Array(out.randoms),
    hoverDelays: new Float32Array(out.hoverDelays),
    lifts: new Float32Array(out.lifts),
    rigidX: new Float32Array(out.rigidX),
    rigidY: new Float32Array(out.rigidY),
    componentCount: board.components.length,
  };
}

export function createPointGeometry(data) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
  geometry.setAttribute('aComponent', new THREE.BufferAttribute(data.components, 1));
  geometry.setAttribute('aKind', new THREE.BufferAttribute(data.kinds, 1));
  geometry.setAttribute('aTraceDist', new THREE.BufferAttribute(data.traceDists, 1));
  geometry.setAttribute('aTraceSeed', new THREE.BufferAttribute(data.traceSeeds, 1));
  geometry.setAttribute('aRand', new THREE.BufferAttribute(data.randoms, 1));
  geometry.setAttribute('aHoverDelay', new THREE.BufferAttribute(data.hoverDelays, 1));
  geometry.setAttribute('aLift', new THREE.BufferAttribute(data.lifts, 1));
  geometry.setAttribute('aRigidX', new THREE.BufferAttribute(data.rigidX, 1));
  geometry.setAttribute('aRigidY', new THREE.BufferAttribute(data.rigidY, 1));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 120);
  return geometry;
}
