"use strict";
/* Lantern Labyrinth — seeded maze generation and pathfinding.
   Pure logic, no DOM: every depth is reproducible from its seed. */

// Deterministic PRNG so a depth always rebuilds the same way.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function nextRandom() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleInPlace(list, rng) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = list[i];
    list[i] = list[j];
    list[j] = tmp;
  }
  return list;
}

// Recursive-backtracker maze on an odd-sized grid, then braided:
// a share of dead-end walls are knocked through so wrong turns
// loop back instead of always ending in a cul-de-sac.
function generateMaze(cols, rows, seed) {
  const rng = mulberry32(seed);
  const walls = new Uint8Array(cols * rows).fill(1);
  const at = (x, y) => y * cols + x;
  const stack = [[1, 1]];
  walls[at(1, 1)] = 0;
  const dirs = [[2, 0], [-2, 0], [0, 2], [0, -2]];
  while (stack.length > 0) {
    const [cx, cy] = stack[stack.length - 1];
    const options = dirs.filter(([dx, dy]) => {
      const nx = cx + dx;
      const ny = cy + dy;
      return nx > 0 && ny > 0 && nx < cols - 1 && ny < rows - 1 && walls[at(nx, ny)] === 1;
    });
    if (options.length === 0) {
      stack.pop();
      continue;
    }
    const [dx, dy] = options[Math.floor(rng() * options.length)];
    walls[at(cx + dx / 2, cy + dy / 2)] = 0;
    walls[at(cx + dx, cy + dy)] = 0;
    stack.push([cx + dx, cy + dy]);
  }
  // Braid: open extra loops, more on deeper levels via seed variety.
  let loops = Math.floor(cols * rows * 0.045);
  let guard = 0;
  while (loops > 0 && guard < cols * rows * 4) {
    guard++;
    const x = 1 + Math.floor(rng() * (cols - 2));
    const y = 1 + Math.floor(rng() * (rows - 2));
    if (walls[at(x, y)] !== 1) continue;
    const horizontal = walls[at(x - 1, y)] === 0 && walls[at(x + 1, y)] === 0;
    const vertical = walls[at(x, y - 1)] === 0 && walls[at(x, y + 1)] === 0;
    if (horizontal !== vertical) {
      walls[at(x, y)] = 0;
      loops--;
    }
  }
  return { cols, rows, walls, rng };
}

function isOpen(maze, x, y) {
  return x >= 0 && y >= 0 && x < maze.cols && y < maze.rows && maze.walls[y * maze.cols + x] === 0;
}

// Breadth-first distances from one cell; -1 means unreachable.
function distanceField(maze, sx, sy) {
  const dist = new Int32Array(maze.cols * maze.rows).fill(-1);
  const queue = [sy * maze.cols + sx];
  dist[queue[0]] = 0;
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    const cx = cur % maze.cols;
    const cy = Math.floor(cur / maze.cols);
    const steps = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (const [dx, dy] of steps) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!isOpen(maze, nx, ny)) continue;
      const ni = ny * maze.cols + nx;
      if (dist[ni] !== -1) continue;
      dist[ni] = dist[cur] + 1;
      queue.push(ni);
    }
  }
  return dist;
}

// Shortest cell path between two open cells, or null.
function findPath(maze, sx, sy, tx, ty) {
  if (!isOpen(maze, tx, ty)) return null;
  const prev = new Int32Array(maze.cols * maze.rows).fill(-2);
  const queue = [sy * maze.cols + sx];
  prev[queue[0]] = -1;
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    if (cur === ty * maze.cols + tx) break;
    const cx = cur % maze.cols;
    const cy = Math.floor(cur / maze.cols);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!isOpen(maze, nx, ny)) continue;
      const ni = ny * maze.cols + nx;
      if (prev[ni] !== -2) continue;
      prev[ni] = cur;
      queue.push(ni);
    }
  }
  const target = ty * maze.cols + tx;
  if (prev[target] === -2) return null;
  const path = [];
  for (let cur = target; cur !== -1; cur = prev[cur]) {
    path.push({ x: cur % maze.cols, y: Math.floor(cur / maze.cols) });
  }
  path.reverse();
  return path;
}

// Pick spread-out open cells far from the start for keys and gems.
// Candidates are ranked by distance, then chosen with a minimum
// separation so treasures pull the player across the whole maze.
function pickSpreadCells(maze, dist, count, minDist, separation, rng) {
  const candidates = [];
  for (let y = 1; y < maze.rows - 1; y++) {
    for (let x = 1; x < maze.cols - 1; x++) {
      const d = dist[y * maze.cols + x];
      if (d >= minDist) candidates.push({ x, y, d });
    }
  }
  shuffleInPlace(candidates, rng);
  candidates.sort((a, b) => b.d - a.d);
  const picked = [];
  for (const cand of candidates) {
    if (picked.length >= count) break;
    const tooClose = picked.some(
      (p) => Math.abs(p.x - cand.x) + Math.abs(p.y - cand.y) < separation
    );
    if (!tooClose) picked.push({ x: cand.x, y: cand.y });
  }
  // Relax separation if the maze was too small to satisfy it.
  for (const cand of candidates) {
    if (picked.length >= count) break;
    if (!picked.some((p) => p.x === cand.x && p.y === cand.y)) {
      picked.push({ x: cand.x, y: cand.y });
    }
  }
  return picked;
}

// The exit is the reachable cell farthest from the start:
// the way out is always worth the walk.
function farthestCell(maze, dist) {
  let best = { x: 1, y: 1 };
  let bestDist = -1;
  for (let y = 1; y < maze.rows - 1; y++) {
    for (let x = 1; x < maze.cols - 1; x++) {
      const d = dist[y * maze.cols + x];
      if (d > bestDist) {
        bestDist = d;
        best = { x, y };
      }
    }
  }
  return best;
}
