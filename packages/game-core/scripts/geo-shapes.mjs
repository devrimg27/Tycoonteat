/** Map geometry shared by the geography data scripts: simplifying, labels, marker placement, SVG. */

/** Douglas–Peucker simplification of an open polyline. */
export function simplifyLine(points, tolerance) {
  if (points.length < 3) return points;
  const [ax, ay] = points[0];
  const [bx, by] = points[points.length - 1];
  const len = Math.hypot(bx - ax, by - ay) || 1e-9;
  let worst = 0;
  let index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i];
    const d = Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / len;
    if (d > worst) {
      worst = d;
      index = i;
    }
  }
  if (worst <= tolerance) return [points[0], points[points.length - 1]];
  const left = simplifyLine(points.slice(0, index + 1), tolerance);
  const right = simplifyLine(points.slice(index), tolerance);
  return [...left.slice(0, -1), ...right];
}

/** Simplifies a closed ring: split at the point farthest from its start, simplify both halves. */
export function simplifyRing(ring, tolerance) {
  const [x0, y0] = ring[0];
  let far = 0;
  let best = -1;
  for (let i = 1; i < ring.length; i++) {
    const d = Math.hypot(ring[i][0] - x0, ring[i][1] - y0);
    if (d > best) {
      best = d;
      far = i;
    }
  }
  const first = simplifyLine(ring.slice(0, far + 1), tolerance);
  const second = simplifyLine([...ring.slice(far), ring[0]], tolerance);
  return [...first.slice(0, -1), ...second.slice(0, -1)];
}

/** Signed area of a ring (shoelace). */
export function ringArea(ring) {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    area += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  }
  return area / 2;
}

/** Centroid of a ring. */
export function ringCentroid(ring) {
  let x = 0;
  let y = 0;
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const f = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    x += (ring[j][0] + ring[i][0]) * f;
    y += (ring[j][1] + ring[i][1]) * f;
    a += f;
  }
  return { x: x / (3 * a), y: y / (3 * a) };
}

/** Even-odd point-in-polygon test over every ring. */
export function inside(rings, x, y) {
  let hit = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
  }
  return hit;
}

/** The nearest spot inside the rings (a little inland of the coast), or null within 60 units. */
export function nearestInside(rings, x, y) {
  if (inside(rings, x, y)) return { x, y };
  for (let r = 0.25; r < 60; r += 0.25) {
    for (let k = 0; k < 48; k++) {
      const cx = x + r * Math.cos((k * Math.PI) / 24);
      const cy = y + r * Math.sin((k * Math.PI) / 24);
      if (!inside(rings, cx, cy)) continue;
      const ix = cx + ((cx - x) / r) * 0.4;
      const iy = cy + ((cy - y) / r) * 0.4;
      return inside(rings, ix, iy) ? { x: ix, y: iy } : { x: cx, y: cy };
    }
  }
  return null;
}

/** A label point well inside the outline: the centroid of the largest ring, or nearest inside. */
export function labelPoint(rings) {
  const largest = [...rings].sort((a, b) => Math.abs(ringArea(b)) - Math.abs(ringArea(a)))[0];
  const c = ringCentroid(largest);
  return nearestInside([largest], c.x, c.y) ?? { x: largest[0][0], y: largest[0][1] };
}

/**
 * District markers at their real (projected) positions; one that falls in the sea or a neighbour
 * moves to the nearest spot of its province, and markers closer than a small gap are pushed
 * apart (never out of the province) so each stays tappable.
 */
export function placeDistricts(rings, label, projected) {
  const pts = projected.map((p) => nearestInside(rings, p.x, p.y) ?? { ...label });
  const xs = rings.flat().map((p) => p[0]);
  const ys = rings.flat().map((p) => p[1]);
  const boxArea = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
  const minGap = Math.min(4, Math.sqrt(boxArea / pts.length) * 0.22);
  for (let round = 0; round < 60; round++) {
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const a = pts[i];
        const b = pts[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dist = Math.hypot(dx, dy);
        if (dist >= minGap) continue;
        if (dist < 1e-6) {
          dx = Math.cos(i * 7 + j);
          dy = Math.sin(i * 7 + j);
          dist = 1;
        }
        const push = (minGap - dist) / 2 / dist;
        for (const [p, mx, my] of [
          [a, -dx * push, -dy * push],
          [b, dx * push, dy * push],
        ]) {
          if (inside(rings, p.x + mx, p.y + my)) {
            p.x += mx;
            p.y += my;
          }
        }
      }
    }
  }
  return pts.map((p) => [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10]);
}

/** SVG path of rings, one decimal. */
export function ringsPath(rings) {
  const r = (v) => Math.round(v * 10) / 10;
  return rings.map((ring) => `M${ring.map(([x, y]) => `${r(x)} ${r(y)}`).join('L')}Z`).join('');
}
