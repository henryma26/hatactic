import { AxialCoord, Tile, Unit } from './types';
import { TERRAIN_META } from './elements';

// Isometric hex geometry constants
export const HEX_RADIUS_X = 44;
export const HEX_RADIUS_Y = 23; // squashed for crisp 2:1 isometric feel
export const HEIGHT_STEP = 14; // vertical pixel extrusion per elevation level

export const HEX_DIRS: AxialCoord[] = [
  { q: 1, r: 0 },
  { q: 1, r: -1 },
  { q: 0, r: -1 },
  { q: -1, r: 0 },
  { q: -1, r: 1 },
  { q: 0, r: 1 }
];

export function coordKey(q: number, r: number): string {
  return `${q},${r}`;
}

export function hexDistance(a: AxialCoord, b: AxialCoord): number {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  const ds = -a.q - a.r - (-b.q - b.r);
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(ds)) / 2;
}

/**
 * Projects axial hex coordinates + elevation into world-space screen pixels (centered at 0,0).
 */
export function axialToWorld(q: number, r: number, height: number): { x: number; y: number } {
  const x = HEX_RADIUS_X * Math.sqrt(3) * (q + r / 2);
  const y = HEX_RADIUS_Y * 1.5 * r - height * HEIGHT_STEP;
  return { x, y };
}

/**
 * Returns the 6 vertices of an isometric pointy-top hexagon centered at (cx, cy).
 */
export function getHexVertices(cx: number, cy: number, rx = HEX_RADIUS_X, ry = HEX_RADIUS_Y): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    pts.push({
      x: cx + rx * Math.cos(angle),
      y: cy + ry * Math.sin(angle)
    });
  }
  return pts;
}

/**
 * Ray-casting point-in-polygon check for accurate elevated hex picking.
 */
export function pointInPolygon(px: number, py: number, poly: Array<{ x: number; y: number }>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * BFS reachable tiles respecting move budget, elevation diff (max 1 step unless flying), and occupied tiles.
 */
export function computeReachableTiles(
  unit: Unit,
  tiles: Map<string, Tile>,
  units: Unit[]
): Map<string, { cost: number; parent: string | null; path?: AxialCoord[] }> {
  const occupied = new Map<string, Unit>();
  for (const u of units) {
    if (u.hp > 0 && u.uid !== unit.uid) {
      occupied.set(coordKey(u.q, u.r), u);
    }
  }

  const startKey = coordKey(unit.q, unit.r);
  const visited = new Map<string, { cost: number; parent: string | null; path?: AxialCoord[] }>();
  visited.set(startKey, { cost: 0, parent: null, path: [{ q: unit.q, r: unit.r }] });

  const queue: Array<{ q: number; r: number; cost: number }> = [{ q: unit.q, r: unit.r, cost: 0 }];

  while (queue.length > 0) {
    queue.sort((a, b) => a.cost - b.cost);
    const cur = queue.shift()!;
    const curKey = coordKey(cur.q, cur.r);
    const curTile = tiles.get(curKey);
    const curEntry = visited.get(curKey);
    if (!curTile || !curEntry) continue;

    for (const d of HEX_DIRS) {
      const nq = cur.q + d.q;
      const nr = cur.r + d.r;
      const nk = coordKey(nq, nr);
      const nextTile = tiles.get(nk);
      if (!nextTile) continue;

      const meta = TERRAIN_META[nextTile.terrain];
      if ((!meta.passable || nextTile.decor) && !unit.flying) continue;

      const heightDiff = Math.abs(nextTile.height - curTile.height);
      if (heightDiff > 1 && !unit.flying) continue;

      const occ = occupied.get(nk);
      if (occ && occ.faction !== unit.faction) continue;

      const stepCost = unit.flying ? 1 : meta.moveCost;
      const newCost = cur.cost + stepCost;
      if (newCost > unit.move) continue;

      const prev = visited.get(nk);
      if (!prev || newCost < prev.cost) {
        visited.set(nk, {
          cost: newCost,
          parent: curKey,
          path: [...(curEntry.path ?? [{ q: cur.q, r: cur.r }]), { q: nq, r: nr }],
        });
        queue.push({ q: nq, r: nr, cost: newCost });
      }
    }
  }

  // Remove tiles occupied by allies so unit can pass through allies but not stop on them.
  // Because each entry keeps its own complete `path`, walking through an ally still animates step-by-step!
  for (const [k, u] of occupied.entries()) {
    if (u.faction === unit.faction && visited.has(k)) {
      visited.delete(k);
    }
  }
  return visited;
}

export function reconstructPath(
  targetKey: string,
  visited: Map<string, { cost: number; parent: string | null; path?: AxialCoord[] }>
): AxialCoord[] {
  const entry = visited.get(targetKey);
  if (entry?.path && entry.path.length > 0) {
    return entry.path;
  }
  const path: AxialCoord[] = [];
  let cur: string | null = targetKey;
  while (cur) {
    const [q, r] = cur.split(',').map(Number);
    path.unshift({ q, r });
    cur = visited.get(cur)?.parent ?? null;
  }
  return path;
}
