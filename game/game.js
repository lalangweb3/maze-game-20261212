"use strict";
/* Lantern Labyrinth — a timed, counted maze run through 5 depths.
   Find 3 keys on every depth to open the exit gate, gather 40 gems,
   dodge spike traps and patrolling wraiths, and let the fog-map
   fill in as your lantern explores. Keyboard + mouse, fully offline. */

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const W = 1280;
const H = 720;
const MAZE_AREA = { x: 24, y: 92, w: 856, h: 604 };
const PANEL = { x: 896, y: 92, w: 360, h: 604 };
const DEPTHS = [
  { cols: 21, rows: 15, wraiths: 2, spikes: 4 },
  { cols: 25, rows: 17, wraiths: 3, spikes: 6 },
  { cols: 27, rows: 19, wraiths: 3, spikes: 8 },
  { cols: 31, rows: 21, wraiths: 4, spikes: 10 },
  { cols: 35, rows: 23, wraiths: 5, spikes: 12 },
];
const KEYS_PER_DEPTH = 3;
const GEMS_PER_DEPTH = 8;
const COLORS = {
  bg: "#081226", panel: "#0c1c38", panelEdge: "#1d4e6e",
  floorA: "#14335c", floorB: "#112a4e", wall: "#1c7a72", wallTop: "#35c4b5",
  wallDark: "#0e3a44", fog: "#050b18", gold: "#fbbf24", goldSoft: "#fde68a",
  teal: "#2dd4bf", cyan: "#67e8f9", magenta: "#e879f9", pink: "#f472b6",
  ink: "#e8f6ff", muted: "#93b8d8", danger: "#fb7185",
};

const game = {
  state: "title", // title | play | pause | banner | win
  depth: 1,
  maze: null,
  cell: 32,
  originX: 0,
  originY: 0,
  explored: null,
  player: { x: 1.5, y: 1.5, vx: 0, vy: 0, face: 1, invuln: 0, cellX: 1, cellY: 1 },
  keys: [],
  gems: [],
  spikes: [],
  wraiths: [],
  portals: [],
  gate: { x: 1, y: 1, open: false },
  keysHeld: 0,
  gemsHeld: 0,
  hearts: 3,
  score: 0,
  steps: 0,
  timeMs: 0,
  runSeed: 1,
  autoPath: [],
  particles: [],
  bannerText: "",
  bannerUntil: 0,
  message: "",
  messageUntil: 0,
  portalCooldown: 0,
  spikeCooldown: 0,
  showcaseFreeze: false,
  bestMs: Number(localStorage.getItem("lantern-labyrinth-best") || 0),
};

const keysDown = new Set();
let lastFrame = performance.now();
let animTime = 0;

// ---------- run setup ----------

function startRun(seed) {
  game.runSeed = seed >>> 0;
  game.depth = 1;
  game.keysHeld = 0;
  game.gemsHeld = 0;
  game.hearts = 3;
  game.score = 0;
  game.steps = 0;
  game.timeMs = 0;
  loadDepth(1);
  game.state = "play";
  showBanner("DEPTH 1 — FIND 3 KEYS");
}

function loadDepth(depth) {
  const spec = DEPTHS[depth - 1];
  const seed = (game.runSeed + depth * 7919) >>> 0;
  const maze = generateMaze(spec.cols, spec.rows, seed);
  game.maze = maze;
  game.depth = depth;
  game.cell = Math.floor(Math.min(MAZE_AREA.w / spec.cols, MAZE_AREA.h / spec.rows));
  game.originX = MAZE_AREA.x + Math.floor((MAZE_AREA.w - game.cell * spec.cols) / 2);
  game.originY = MAZE_AREA.y + Math.floor((MAZE_AREA.h - game.cell * spec.rows) / 2);
  game.explored = new Uint8Array(spec.cols * spec.rows);
  const dist = distanceField(maze, 1, 1);
  game.gate = { ...farthestCell(maze, dist), open: false };
  const rng = maze.rng;
  const used = new Set(["1,1", game.gate.x + "," + game.gate.y]);
  const claim = (cells) => cells.filter((c) => {
    const id = c.x + "," + c.y;
    if (used.has(id)) return false;
    used.add(id);
    return true;
  });
  game.keys = claim(pickSpreadCells(maze, dist, KEYS_PER_DEPTH + 3, 8, 7, rng))
    .slice(0, KEYS_PER_DEPTH)
    .map((c) => ({ ...c, taken: false }));
  game.gems = claim(pickSpreadCells(maze, dist, GEMS_PER_DEPTH + 6, 4, 4, rng))
    .slice(0, GEMS_PER_DEPTH)
    .map((c, i) => ({ ...c, taken: false, hue: i % 2 }));
  game.spikes = claim(pickSpreadCells(maze, dist, spec.spikes + 6, 6, 5, rng))
    .slice(0, spec.spikes)
    .map((c) => ({ ...c }));
  game.portals = claim(pickSpreadCells(maze, dist, 6, 10, 12, rng))
    .slice(0, 2)
    .map((c) => ({ ...c }));
  game.wraiths = claim(pickSpreadCells(maze, dist, spec.wraiths + 4, 9, 6, rng))
    .slice(0, spec.wraiths)
    .map((c) => ({
      x: c.x + 0.5, y: c.y + 0.5, homeX: c.x, homeY: c.y,
      path: [], repath: Math.random() * 0.5, phase: Math.random() * 6.28,
    }));
  game.player.x = 1.5;
  game.player.y = 1.5;
  game.player.cellX = 1;
  game.player.cellY = 1;
  game.player.invuln = 0;
  game.keysHeld = 0;
  game.autoPath = [];
  game.particles = [];
  revealAround(game.player.x, game.player.y, 3.4);
}

function revealAround(px, py, radius) {
  const { cols, rows } = game.maze;
  const x0 = Math.max(0, Math.floor(px - radius));
  const x1 = Math.min(cols - 1, Math.ceil(px + radius));
  const y0 = Math.max(0, Math.floor(py - radius));
  const y1 = Math.min(rows - 1, Math.ceil(py + radius));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - px;
      const dy = y + 0.5 - py;
      if (dx * dx + dy * dy <= radius * radius) game.explored[y * cols + x] = 1;
    }
  }
}

function exploredShare() {
  let seen = 0;
  for (const v of game.explored) seen += v;
  return seen / game.explored.length;
}

// ---------- helpers ----------

function formatTime(ms) {
  const total = Math.floor(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m + ":" + String(s).padStart(2, "0");
}

function showBanner(text) {
  game.bannerText = text;
  game.bannerUntil = animTime + 2.2;
}

function showMessage(text) {
  game.message = text;
  game.messageUntil = animTime + 2.4;
}

function burst(cx, cy, color, count) {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 0.6 + Math.random() * 2.2;
    game.particles.push({
      x: cx, y: cy,
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 0.6,
      life: 0.55 + Math.random() * 0.4, age: 0, color,
    });
  }
}

function cellCenterPx(cx, cy) {
  return {
    x: game.originX + (cx + 0.5) * game.cell,
    y: game.originY + (cy + 0.5) * game.cell,
  };
}

// ---------- update ----------

function circleHitsWall(px, py, radius) {
  const x0 = Math.floor(px - radius);
  const x1 = Math.floor(px + radius);
  const y0 = Math.floor(py - radius);
  const y1 = Math.floor(py + radius);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (isOpen(game.maze, x, y)) continue;
      const nearX = Math.max(x, Math.min(px, x + 1));
      const nearY = Math.max(y, Math.min(py, y + 1));
      const dx = px - nearX;
      const dy = py - nearY;
      if (dx * dx + dy * dy < radius * radius) return true;
    }
  }
  return false;
}

function updatePlayer(dt) {
  const p = game.player;
  let mx = 0;
  let my = 0;
  if (keysDown.has("left")) mx -= 1;
  if (keysDown.has("right")) mx += 1;
  if (keysDown.has("up")) my -= 1;
  if (keysDown.has("down")) my += 1;
  if (mx !== 0 || my !== 0) game.autoPath = [];
  if (mx === 0 && my === 0 && game.autoPath.length > 0) {
    const target = game.autoPath[0];
    const dx = target.x + 0.5 - p.x;
    const dy = target.y + 0.5 - p.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.08) game.autoPath.shift();
    else { mx = dx / len; my = dy / len; }
  }
  const len = Math.hypot(mx, my);
  if (len > 0) {
    mx /= len;
    my /= len;
    if (mx !== 0) p.face = mx > 0 ? 1 : -1;
    const speed = 4.7;
    const radius = 0.31;
    const nx = p.x + mx * speed * dt;
    if (!circleHitsWall(nx, p.y, radius)) p.x = nx;
    const ny = p.y + my * speed * dt;
    if (!circleHitsWall(p.x, ny, radius)) p.y = ny;
    if (Math.random() < dt * 7) {
      game.particles.push({
        x: p.x - mx * 0.3, y: p.y - my * 0.3 + 0.25,
        vx: -mx * 0.3, vy: -0.25, life: 0.4, age: 0, color: COLORS.goldSoft,
      });
    }
  }
  const cellX = Math.floor(p.x);
  const cellY = Math.floor(p.y);
  if (cellX !== p.cellX || cellY !== p.cellY) {
    p.cellX = cellX;
    p.cellY = cellY;
    game.steps++;
    if (game.steps % 2 === 0) LanternAudio.step();
  }
  revealAround(p.x, p.y, 3.4);
  if (p.invuln > 0) p.invuln -= dt;
  collectAt(cellX, cellY);
}

function collectAt(cellX, cellY) {
  for (const key of game.keys) {
    if (!key.taken && key.x === cellX && key.y === cellY) {
      key.taken = true;
      game.keysHeld++;
      game.score += 250;
      LanternAudio.key();
      burst(cellX + 0.5, cellY + 0.5, COLORS.gold, 22);
      if (game.keysHeld >= KEYS_PER_DEPTH) {
        game.gate.open = true;
        LanternAudio.gateOpen();
        showBanner("GATE OPEN — REACH THE EXIT!");
        revealAround(game.gate.x + 0.5, game.gate.y + 0.5, 2.2);
      } else {
        showMessage("Key " + game.keysHeld + " of 3 — the gate still holds");
      }
    }
  }
  for (const gem of game.gems) {
    if (!gem.taken && gem.x === cellX && gem.y === cellY) {
      gem.taken = true;
      game.gemsHeld++;
      game.score += 100;
      LanternAudio.gem();
      burst(cellX + 0.5, cellY + 0.5, gem.hue ? COLORS.magenta : COLORS.cyan, 14);
    }
  }
  if (game.portalCooldown <= 0 && game.portals.length === 2) {
    const idx = game.portals.findIndex((pt) => pt.x === cellX && pt.y === cellY);
    if (idx >= 0) {
      const other = game.portals[1 - idx];
      game.player.x = other.x + 0.5;
      game.player.y = other.y + 0.5;
      game.player.cellX = other.x;
      game.player.cellY = other.y;
      game.autoPath = [];
      game.portalCooldown = 1.2;
      LanternAudio.portal();
      burst(other.x + 0.5, other.y + 0.5, COLORS.magenta, 26);
      revealAround(game.player.x, game.player.y, 3.4);
      showMessage("Portal! The labyrinth folds around you");
    }
  }
  if (game.spikeCooldown <= 0 && game.spikes.some((s) => s.x === cellX && s.y === cellY)) {
    game.spikeCooldown = 1.0;
    hurtPlayer("Spike trap!");
  }
  if (cellX === game.gate.x && cellY === game.gate.y) {
    if (game.gate.open) descend();
    else if (game.spikeCooldown <= 0) {
      game.spikeCooldown = 1.2;
      LanternAudio.denied();
      showMessage("Locked — " + (KEYS_PER_DEPTH - game.keysHeld) + " key(s) still hidden");
    }
  }
}

function hurtPlayer(why) {
  if (game.player.invuln > 0 || game.state !== "play") return;
  game.hearts--;
  game.player.invuln = 1.6;
  game.score = Math.max(0, game.score - 150);
  LanternAudio.hurt();
  burst(game.player.x, game.player.y, COLORS.danger, 20);
  if (game.hearts <= 0) {
    game.timeMs += 10000;
    game.hearts = 3;
    const gemsBefore = game.gemsHeld;
    loadDepth(game.depth);
    game.gemsHeld = gemsBefore - game.gems.filter((g) => g.taken).length;
    showBanner("LANTERN OUT! +0:10 — DEPTH RESTARTS");
  } else {
    showMessage(why + " −1 heart");
  }
}

function descend() {
  game.score += 500 + game.depth * 100;
  burst(game.gate.x + 0.5, game.gate.y + 0.5, COLORS.gold, 40);
  if (game.depth >= DEPTHS.length) {
    game.state = "win";
    game.score += Math.max(0, 3000 - Math.floor(game.timeMs / 1000) * 5);
    if (!game.bestMs || game.timeMs < game.bestMs) {
      game.bestMs = game.timeMs;
      localStorage.setItem("lantern-labyrinth-best", String(game.bestMs));
    }
    LanternAudio.win();
    return;
  }
  LanternAudio.descend();
  game.hearts = Math.min(5, game.hearts + 1);
  loadDepth(game.depth + 1);
  showBanner("DEPTH " + game.depth + " — BIGGER, DARKER, 3 KEYS");
}

function updateWraiths(dt) {
  const p = game.player;
  for (const w of game.wraiths) {
    w.repath -= dt;
    const distToPlayer = Math.hypot(p.x - w.x, p.y - w.y);
    if (w.repath <= 0) {
      w.repath = 0.45;
      const wx = Math.floor(w.x);
      const wy = Math.floor(w.y);
      if (distToPlayer < 5.2) {
        const path = findPath(game.maze, wx, wy, Math.floor(p.x), Math.floor(p.y));
        if (path) w.path = path.slice(1);
      } else if (w.path.length === 0) {
        const rng = Math.random;
        const tx = 1 + Math.floor(rng() * (game.maze.cols - 2));
        const ty = 1 + Math.floor(rng() * (game.maze.rows - 2));
        if (isOpen(game.maze, tx, ty)) {
          const path = findPath(game.maze, wx, wy, tx, ty);
          if (path) w.path = path.slice(1, 14);
        }
      }
    }
    if (w.path.length > 0) {
      const target = w.path[0];
      const dx = target.x + 0.5 - w.x;
      const dy = target.y + 0.5 - w.y;
      const len = Math.hypot(dx, dy);
      const speed = distToPlayer < 5.2 ? 2.15 + game.depth * 0.14 : 1.35;
      if (len < 0.07) w.path.shift();
      else {
        w.x += (dx / len) * speed * dt;
        w.y += (dy / len) * speed * dt;
      }
    }
    if (distToPlayer < 0.52) hurtPlayer("A wraith caught you!");
  }
}

function updateParticles(dt) {
  for (const pt of game.particles) {
    pt.age += dt;
    pt.x += pt.vx * dt;
    pt.y += pt.vy * dt;
    pt.vy -= 0.7 * dt;
  }
  game.particles = game.particles.filter((pt) => pt.age < pt.life);
}

function update(dt) {
  animTime += dt;
  if (game.state === "play" && !game.showcaseFreeze) {
    game.timeMs += dt * 1000;
    if (game.portalCooldown > 0) game.portalCooldown -= dt;
    if (game.spikeCooldown > 0) game.spikeCooldown -= dt;
    updatePlayer(dt);
    updateWraiths(dt);
  }
  updateParticles(dt);
}

// ---------- drawing ----------

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawMaze() {
  const { cols, rows } = game.maze;
  const cell = game.cell;
  ctx.fillStyle = COLORS.fog;
  ctx.fillRect(MAZE_AREA.x, MAZE_AREA.y, MAZE_AREA.w, MAZE_AREA.h);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const px = game.originX + x * cell;
      const py = game.originY + y * cell;
      const seen = game.explored[y * cols + x] === 1;
      if (!seen) {
        ctx.fillStyle = (x + y) % 2 ? "#060f20" : "#071224";
        ctx.fillRect(px, py, cell, cell);
        continue;
      }
      if (isOpen(game.maze, x, y)) {
        ctx.fillStyle = (x + y) % 2 ? COLORS.floorA : COLORS.floorB;
        ctx.fillRect(px, py, cell, cell);
        ctx.strokeStyle = "rgba(103,232,249,0.07)";
        ctx.strokeRect(px + 0.5, py + 0.5, cell - 1, cell - 1);
      } else {
        const shade = ((x * 31 + y * 17) % 5) / 5;
        ctx.fillStyle = shade > 0.6 ? "#229186" : COLORS.wall;
        roundRect(px + 1, py + 1, cell - 2, cell - 2, Math.min(6, cell / 4));
        ctx.fill();
        ctx.fillStyle = COLORS.wallTop;
        roundRect(px + 2, py + 2, cell - 4, Math.max(3, cell * 0.22), 4);
        ctx.fill();
        ctx.fillStyle = "rgba(4,20,28,0.35)";
        ctx.fillRect(px + 2, py + cell - Math.max(3, cell * 0.18), cell - 4, Math.max(2, cell * 0.14));
      }
    }
  }
  drawAutoPath();
  drawEntities();
  drawGateBeacon();
  drawPlayer();
  drawLanternLight();
  drawParticles();
  ctx.strokeStyle = COLORS.panelEdge;
  ctx.lineWidth = 2;
  ctx.strokeRect(MAZE_AREA.x, MAZE_AREA.y, MAZE_AREA.w, MAZE_AREA.h);
}

function drawAutoPath() {
  ctx.fillStyle = "rgba(251,191,36,0.75)";
  for (const step of game.autoPath) {
    const c = cellCenterPx(step.x, step.y);
    ctx.beginPath();
    ctx.arc(c.x, c.y, Math.max(2.5, game.cell * 0.09), 0, Math.PI * 2);
    ctx.fill();
  }
}

function cellSeen(x, y) {
  return game.explored[y * game.maze.cols + x] === 1;
}

function drawEntities() {
  const cell = game.cell;
  for (const spike of game.spikes) {
    if (!cellSeen(spike.x, spike.y)) continue;
    const px = game.originX + spike.x * cell;
    const py = game.originY + spike.y * cell;
    ctx.fillStyle = "rgba(244,114,182,0.28)";
    ctx.fillRect(px + 2, py + 2, cell - 4, cell - 4);
    ctx.fillStyle = "#cbd5e1";
    for (let i = 0; i < 3; i++) {
      const bx = px + cell * (0.2 + i * 0.3);
      ctx.beginPath();
      ctx.moveTo(bx - cell * 0.11, py + cell * 0.82);
      ctx.lineTo(bx, py + cell * 0.22);
      ctx.lineTo(bx + cell * 0.11, py + cell * 0.82);
      ctx.closePath();
      ctx.fill();
    }
  }
  for (const portal of game.portals) {
    if (!cellSeen(portal.x, portal.y)) continue;
    const c = cellCenterPx(portal.x, portal.y);
    const pulse = 1 + Math.sin(animTime * 4) * 0.1;
    ctx.strokeStyle = COLORS.magenta;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(c.x, c.y, cell * 0.34 * pulse, animTime * 2, animTime * 2 + 4.4);
    ctx.stroke();
    ctx.strokeStyle = COLORS.cyan;
    ctx.beginPath();
    ctx.arc(c.x, c.y, cell * 0.2 * pulse, -animTime * 3, -animTime * 3 + 4.4);
    ctx.stroke();
  }
  for (const gem of game.gems) {
    if (gem.taken || !cellSeen(gem.x, gem.y)) continue;
    const c = cellCenterPx(gem.x, gem.y);
    const bob = Math.sin(animTime * 3 + gem.x) * cell * 0.05;
    const r = cell * 0.26;
    ctx.save();
    ctx.translate(c.x, c.y + bob);
    ctx.shadowColor = gem.hue ? COLORS.magenta : COLORS.cyan;
    ctx.shadowBlur = 12;
    ctx.fillStyle = gem.hue ? COLORS.magenta : COLORS.cyan;
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.72, 0);
    ctx.lineTo(0, r);
    ctx.lineTo(-r * 0.72, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.36, 0);
    ctx.lineTo(0, r * 0.3);
    ctx.lineTo(-r * 0.36, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  for (const key of game.keys) {
    if (key.taken || !cellSeen(key.x, key.y)) continue;
    drawKey(cellCenterPx(key.x, key.y), cell * 0.34);
  }
  drawGate();
  for (const w of game.wraiths) {
    if (!cellSeen(Math.floor(w.x), Math.floor(w.y))) continue;
    drawWraith(w);
  }
}

function drawKey(c, r) {
  ctx.save();
  ctx.translate(c.x, c.y + Math.sin(animTime * 3.4 + c.x) * 2);
  ctx.rotate(-0.6);
  ctx.shadowColor = COLORS.gold;
  ctx.shadowBlur = 14;
  ctx.strokeStyle = COLORS.gold;
  ctx.lineWidth = Math.max(3, r * 0.3);
  ctx.beginPath();
  ctx.arc(-r * 0.45, 0, r * 0.42, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-r * 0.05, 0);
  ctx.lineTo(r * 0.95, 0);
  ctx.moveTo(r * 0.62, 0);
  ctx.lineTo(r * 0.62, r * 0.45);
  ctx.moveTo(r * 0.95, 0);
  ctx.lineTo(r * 0.95, r * 0.55);
  ctx.stroke();
  ctx.restore();
}

function drawGate() {
  const cell = game.cell;
  const px = game.originX + game.gate.x * cell;
  const py = game.originY + game.gate.y * cell;
  const open = game.gate.open;
  ctx.save();
  ctx.shadowColor = open ? COLORS.gold : COLORS.magenta;
  ctx.shadowBlur = 18;
  ctx.fillStyle = open ? "#fef3c7" : "#3b1030";
  roundRect(px + 2, py + 1, cell - 4, cell - 2, cell * 0.32);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = open ? COLORS.gold : COLORS.magenta;
  ctx.lineWidth = 3;
  roundRect(px + 2, py + 1, cell - 4, cell - 2, cell * 0.32);
  ctx.stroke();
  if (!open) {
    ctx.strokeStyle = "#e879f9";
    ctx.lineWidth = Math.max(2, cell * 0.08);
    for (let i = 1; i <= 3; i++) {
      ctx.beginPath();
      ctx.moveTo(px + (cell * i) / 4, py + 4);
      ctx.lineTo(px + (cell * i) / 4, py + cell - 4);
      ctx.stroke();
    }
  } else {
    ctx.fillStyle = "#92400e";
    ctx.font = "900 " + Math.max(11, cell * 0.34) + "px 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("EXIT", px + cell / 2, py + cell / 2);
  }
  ctx.restore();
}

// A faint beacon always marks the way out, even through fog:
// the exit is worth finding, and you can always see where it glows.
function drawGateBeacon() {
  const c = cellCenterPx(game.gate.x, game.gate.y);
  const pulse = 0.55 + Math.sin(animTime * 2.6) * 0.2;
  const grad = ctx.createRadialGradient(c.x, c.y, 2, c.x, c.y, game.cell * 1.7);
  const rgb = game.gate.open ? "251,191,36" : "232,121,249";
  grad.addColorStop(0, "rgba(" + rgb + "," + pulse + ")");
  grad.addColorStop(1, "rgba(" + rgb + ",0)");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(c.x, c.y, game.cell * 1.7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = game.gate.open ? COLORS.goldSoft : "#f5d0fe";
  ctx.font = "900 13px 'Segoe UI', sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(game.gate.open ? "EXIT ▸ OPEN" : "EXIT ▸ LOCKED", c.x, c.y - game.cell * 0.85);
}

function drawWraith(w) {
  const px = game.originX + w.x * game.cell;
  const py = game.originY + w.y * game.cell + Math.sin(animTime * 5 + w.phase) * 2;
  const r = game.cell * 0.36;
  ctx.save();
  ctx.translate(px, py);
  ctx.shadowColor = COLORS.magenta;
  ctx.shadowBlur = 16;
  ctx.fillStyle = "#581c4d";
  ctx.beginPath();
  ctx.moveTo(-r, r * 0.9);
  ctx.quadraticCurveTo(-r * 1.05, -r * 0.9, 0, -r * 1.05);
  ctx.quadraticCurveTo(r * 1.05, -r * 0.9, r, r * 0.9);
  ctx.lineTo(r * 0.55, r * 0.55);
  ctx.lineTo(r * 0.2, r * 0.95);
  ctx.lineTo(-r * 0.2, r * 0.55);
  ctx.lineTo(-r * 0.55, r * 0.95);
  ctx.closePath();
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#fdf4ff";
  ctx.beginPath();
  ctx.arc(-r * 0.34, -r * 0.25, r * 0.16, 0, Math.PI * 2);
  ctx.arc(r * 0.34, -r * 0.25, r * 0.16, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#a21caf";
  ctx.beginPath();
  ctx.arc(-r * 0.34, -r * 0.25, r * 0.07, 0, Math.PI * 2);
  ctx.arc(r * 0.34, -r * 0.25, r * 0.07, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawPlayer() {
  const p = game.player;
  const px = game.originX + p.x * game.cell;
  const py = game.originY + p.y * game.cell;
  const r = game.cell * 0.4;
  if (p.invuln > 0 && Math.floor(animTime * 12) % 2 === 0) ctx.globalAlpha = 0.45;
  // Lantern glow halo so the hero reads at a glance.
  const glow = ctx.createRadialGradient(px, py, 2, px, py, game.cell * 1.5);
  glow.addColorStop(0, "rgba(251,191,36,0.5)");
  glow.addColorStop(1, "rgba(251,191,36,0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(px, py, game.cell * 1.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.translate(px, py);
  ctx.scale(p.face, 1);
  // Cloak
  ctx.fillStyle = "#0f766e";
  ctx.strokeStyle = "#99f6e4";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-r * 0.85, r * 0.95);
  ctx.quadraticCurveTo(-r * 0.95, -r * 0.55, 0, -r * 1.05);
  ctx.quadraticCurveTo(r * 0.95, -r * 0.55, r * 0.85, r * 0.95);
  ctx.quadraticCurveTo(0, r * 0.7, -r * 0.85, r * 0.95);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Hood + face
  ctx.fillStyle = "#134e4a";
  ctx.beginPath();
  ctx.arc(0, -r * 0.42, r * 0.58, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fde68a";
  ctx.beginPath();
  ctx.arc(r * 0.08, -r * 0.36, r * 0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#1e293b";
  ctx.beginPath();
  ctx.arc(r * 0.24, -r * 0.42, r * 0.09, 0, Math.PI * 2);
  ctx.fill();
  // Magenta scarf
  ctx.fillStyle = COLORS.magenta;
  roundRect(-r * 0.5, -r * 0.05, r * 1.0, r * 0.3, r * 0.15);
  ctx.fill();
  // Lantern in hand
  const lx = r * 0.95;
  const ly = r * 0.35 + Math.sin(animTime * 6) * 1.5;
  ctx.strokeStyle = "#92400e";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(r * 0.45, r * 0.25);
  ctx.lineTo(lx, ly - r * 0.3);
  ctx.stroke();
  ctx.fillStyle = COLORS.gold;
  ctx.shadowColor = COLORS.gold;
  ctx.shadowBlur = 18;
  roundRect(lx - r * 0.26, ly - r * 0.3, r * 0.52, r * 0.66, 4);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#fff7ed";
  roundRect(lx - r * 0.13, ly - r * 0.14, r * 0.26, r * 0.36, 3);
  ctx.fill();
  ctx.restore();
  ctx.globalAlpha = 1;
}

function drawLanternLight() {
  const px = game.originX + game.player.x * game.cell;
  const py = game.originY + game.player.y * game.cell;
  ctx.save();
  ctx.beginPath();
  ctx.rect(MAZE_AREA.x, MAZE_AREA.y, MAZE_AREA.w, MAZE_AREA.h);
  ctx.clip();
  const grad = ctx.createRadialGradient(px, py, game.cell * 1.2, px, py, game.cell * 5.2);
  grad.addColorStop(0, "rgba(3,6,16,0)");
  grad.addColorStop(0.55, "rgba(3,6,16,0.10)");
  grad.addColorStop(1, "rgba(3,6,16,0.36)");
  ctx.fillStyle = grad;
  ctx.fillRect(MAZE_AREA.x, MAZE_AREA.y, MAZE_AREA.w, MAZE_AREA.h);
  ctx.restore();
}

function drawParticles() {
  for (const pt of game.particles) {
    const px = game.originX + pt.x * game.cell;
    const py = game.originY + pt.y * game.cell;
    ctx.globalAlpha = 1 - pt.age / pt.life;
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(px, py, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

// ---------- HUD and side panel ----------

function hudStat(x, label, value, color) {
  ctx.textAlign = "left";
  ctx.fillStyle = COLORS.muted;
  ctx.font = "700 13px 'Segoe UI', sans-serif";
  ctx.fillText(label, x, 30);
  ctx.fillStyle = color;
  ctx.font = "900 34px 'Segoe UI', sans-serif";
  ctx.fillText(value, x, 66);
}

function drawHud() {
  ctx.fillStyle = COLORS.panel;
  ctx.fillRect(0, 0, W, 78);
  ctx.fillStyle = COLORS.teal;
  ctx.fillRect(0, 78, W, 3);
  ctx.textAlign = "left";
  ctx.fillStyle = COLORS.goldSoft;
  ctx.font = "900 25px 'Segoe UI', sans-serif";
  ctx.fillText("🏮 LANTERN LABYRINTH", 24, 38);
  ctx.fillStyle = COLORS.muted;
  ctx.font = "700 14px 'Segoe UI', sans-serif";
  ctx.fillText("5 depths · 3 keys · 40 gems · fog-map", 24, 62);
  hudStat(430, "⏱ TIME", formatTime(game.timeMs), COLORS.ink);
  hudStat(565, "👣 STEPS", String(game.steps), COLORS.ink);
  hudStat(705, "DEPTH", game.depth + " / 5", COLORS.cyan);
  hudStat(825, "🔑 KEYS", game.keysHeld + " / 3", COLORS.gold);
  hudStat(945, "💎 GEMS", game.gemsHeld + " / 40", COLORS.magenta);
  hudStat(1085, "SCORE", String(game.score), COLORS.teal);
}

function drawMinimap() {
  const { cols, rows } = game.maze;
  const boxX = PANEL.x + 18;
  const boxY = PANEL.y + 52;
  const boxW = PANEL.w - 36;
  const boxH = 236;
  const scale = Math.min(boxW / cols, boxH / rows);
  const ox = boxX + (boxW - cols * scale) / 2;
  const oy = boxY + (boxH - rows * scale) / 2;
  ctx.fillStyle = "#06101f";
  roundRect(boxX - 6, boxY - 6, boxW + 12, boxH + 12, 10);
  ctx.fill();
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (!cellSeen(x, y)) continue;
      ctx.fillStyle = isOpen(game.maze, x, y) ? "#1d4e6e" : "#2a9d8f";
      ctx.fillRect(ox + x * scale, oy + y * scale, Math.ceil(scale), Math.ceil(scale));
    }
  }
  const dot = (cx, cy, color, r) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(ox + (cx + 0.5) * scale, oy + (cy + 0.5) * scale, r, 0, Math.PI * 2);
    ctx.fill();
  };
  for (const gem of game.gems) if (!gem.taken && cellSeen(gem.x, gem.y)) dot(gem.x, gem.y, COLORS.magenta, 3);
  for (const key of game.keys) if (!key.taken && cellSeen(key.x, key.y)) dot(key.x, key.y, COLORS.gold, 4.5);
  dot(game.gate.x, game.gate.y, game.gate.open ? COLORS.gold : COLORS.pink, 5.5);
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(ox + game.player.x * scale, oy + game.player.y * scale, 5.5, 0, Math.PI * 2);
  ctx.stroke();
  dot(Math.floor(game.player.x), Math.floor(game.player.y), "#ffffff", 3);
  ctx.fillStyle = COLORS.muted;
  ctx.font = "700 14px 'Segoe UI', sans-serif";
  ctx.textAlign = "left";
  ctx.fillText("Explored " + Math.round(exploredShare() * 100) + "% of depth " + game.depth, boxX, boxY + boxH + 27);
}

function objectiveTarget() {
  if (game.gate.open) return { x: game.gate.x, y: game.gate.y, label: "EXIT GATE" };
  let best = null;
  let bestDist = Infinity;
  for (const key of game.keys) {
    if (key.taken) continue;
    const d = Math.hypot(key.x - game.player.x, key.y - game.player.y);
    if (d < bestDist) { bestDist = d; best = key; }
  }
  return best ? { x: best.x, y: best.y, label: "NEAREST KEY" } : { x: game.gate.x, y: game.gate.y, label: "EXIT GATE" };
}

function drawPanel() {
  ctx.fillStyle = COLORS.panel;
  roundRect(PANEL.x, PANEL.y, PANEL.w, PANEL.h, 14);
  ctx.fill();
  ctx.strokeStyle = COLORS.panelEdge;
  ctx.lineWidth = 2;
  roundRect(PANEL.x, PANEL.y, PANEL.w, PANEL.h, 14);
  ctx.stroke();
  ctx.textAlign = "left";
  ctx.fillStyle = COLORS.ink;
  ctx.font = "900 21px 'Segoe UI', sans-serif";
  ctx.fillText("🗺 FOG MAP", PANEL.x + 18, PANEL.y + 34);
  ctx.fillStyle = COLORS.muted;
  ctx.font = "600 14px 'Segoe UI', sans-serif";
  ctx.fillText("fills as you explore", PANEL.x + 158, PANEL.y + 34);
  drawMinimap();

  let y = PANEL.y + 346;
  ctx.fillStyle = COLORS.goldSoft;
  ctx.font = "900 19px 'Segoe UI', sans-serif";
  const objective = game.gate.open
    ? "➤ GATE OPEN — reach the EXIT!"
    : "➤ Find " + (KEYS_PER_DEPTH - game.keysHeld) + " more key(s) for the gate";
  ctx.fillText(objective, PANEL.x + 18, y);
  y += 30;
  // Compass toward the current objective.
  const target = objectiveTarget();
  const angle = Math.atan2(target.y + 0.5 - game.player.y, target.x + 0.5 - game.player.x);
  const cx = PANEL.x + 42;
  const cy = y + 16;
  ctx.strokeStyle = COLORS.panelEdge;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 24, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = game.gate.open ? COLORS.gold : COLORS.magenta;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(19, 0);
  ctx.lineTo(-9, -8);
  ctx.lineTo(-4, 0);
  ctx.lineTo(-9, 8);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = COLORS.ink;
  ctx.font = "800 16px 'Segoe UI', sans-serif";
  ctx.fillText(target.label + " that way", PANEL.x + 80, cy - 2);
  ctx.fillStyle = COLORS.muted;
  ctx.font = "600 14px 'Segoe UI', sans-serif";
  ctx.fillText("hearts " + "♥".repeat(Math.max(0, game.hearts)) + "   best " + (game.bestMs ? formatTime(game.bestMs) : "—"), PANEL.x + 80, cy + 20);

  y += 66;
  ctx.fillStyle = COLORS.ink;
  ctx.font = "800 15px 'Segoe UI', sans-serif";
  const legend = [
    ["🔑 gold key ×3", "opens the exit gate"],
    ["💎 gem ×8 / depth", "+100 score each"],
    ["🌀 portal pair", "folds the maze"],
    ["▲ spike trap", "costs a heart"],
    ["👻 wraith patrol", "chases your lantern"],
  ];
  for (const [name, note] of legend) {
    ctx.fillStyle = COLORS.ink;
    ctx.fillText(name, PANEL.x + 18, y);
    ctx.fillStyle = COLORS.muted;
    ctx.fillText(note, PANEL.x + 178, y);
    y += 22;
  }
  y += 6;
  ctx.fillStyle = COLORS.cyan;
  ctx.font = "700 15px 'Segoe UI', sans-serif";
  ctx.fillText("WASD/arrows move · click corridor = walk", PANEL.x + 18, y);
  y += 23;
  ctx.fillText("P pause · R restart · M sound " + (LanternAudio.isMuted() ? "off" : "on"), PANEL.x + 18, y);
}

// ---------- overlays ----------

function drawBannerAndMessage() {
  if (animTime < game.bannerUntil && game.bannerText) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, (game.bannerUntil - animTime) / 0.5);
    ctx.fillStyle = "rgba(5,11,24,0.82)";
    const w = 620;
    roundRect(MAZE_AREA.x + (MAZE_AREA.w - w) / 2, MAZE_AREA.y + 26, w, 58, 14);
    ctx.fill();
    ctx.strokeStyle = COLORS.gold;
    ctx.lineWidth = 2;
    roundRect(MAZE_AREA.x + (MAZE_AREA.w - w) / 2, MAZE_AREA.y + 26, w, 58, 14);
    ctx.stroke();
    ctx.fillStyle = COLORS.goldSoft;
    ctx.font = "900 27px 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(game.bannerText, MAZE_AREA.x + MAZE_AREA.w / 2, MAZE_AREA.y + 56);
    ctx.restore();
  }
  if (animTime < game.messageUntil && game.message) {
    ctx.fillStyle = "rgba(5,11,24,0.85)";
    const w = 560;
    roundRect(MAZE_AREA.x + (MAZE_AREA.w - w) / 2, MAZE_AREA.y + MAZE_AREA.h - 64, w, 44, 12);
    ctx.fill();
    ctx.fillStyle = COLORS.ink;
    ctx.font = "800 19px 'Segoe UI', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(game.message, MAZE_AREA.x + MAZE_AREA.w / 2, MAZE_AREA.y + MAZE_AREA.h - 41);
  }
  ctx.textBaseline = "alphabetic";
}

const startButton = { x: 340, y: 566, w: 600, h: 74 };

function drawTitle() {
  ctx.fillStyle = "rgba(4,9,20,0.72)";
  ctx.fillRect(0, 81, W, H - 81);
  ctx.textAlign = "center";
  ctx.fillStyle = COLORS.gold;
  ctx.font = "900 76px 'Segoe UI', sans-serif";
  ctx.shadowColor = "rgba(251,191,36,0.65)";
  ctx.shadowBlur = 30;
  ctx.fillText("🏮 LANTERN LABYRINTH", W / 2, 196);
  ctx.shadowBlur = 0;
  ctx.fillStyle = COLORS.cyan;
  ctx.font = "800 27px 'Segoe UI', sans-serif";
  ctx.fillText("5 depths · 3 keys a depth · 40 gems · a fog-map that fills as you go", W / 2, 242);
  ctx.fillStyle = COLORS.ink;
  ctx.font = "600 22px 'Segoe UI', sans-serif";
  const lines = [
    "Your lantern reveals the maze — the map remembers every corridor.",
    "Grab all 3 gold keys to unlock the glowing EXIT gate, then descend.",
    "Wraiths hunt your light and spike traps bite: a wrong turn costs hearts,",
    "time and score. Every run is timed and every step is counted.",
  ];
  lines.forEach((line, i) => ctx.fillText(line, W / 2, 300 + i * 34));
  ctx.fillStyle = COLORS.goldSoft;
  ctx.font = "800 21px 'Segoe UI', sans-serif";
  ctx.fillText("WASD / arrow keys to move  ·  click a corridor to walk there  ·  P pause  ·  M sound", W / 2, 472);
  if (game.bestMs) {
    ctx.fillStyle = COLORS.teal;
    ctx.fillText("Best escape: " + formatTime(game.bestMs), W / 2, 512);
  }
  ctx.fillStyle = COLORS.gold;
  roundRect(startButton.x, startButton.y, startButton.w, startButton.h, 16);
  ctx.fill();
  ctx.fillStyle = "#451a03";
  ctx.font = "900 32px 'Segoe UI', sans-serif";
  ctx.fillText("▶  LIGHT THE LANTERN — START", W / 2, startButton.y + 50);
}

function drawWin() {
  ctx.fillStyle = "rgba(4,9,20,0.78)";
  ctx.fillRect(0, 81, W, H - 81);
  ctx.textAlign = "center";
  ctx.fillStyle = COLORS.gold;
  ctx.font = "900 68px 'Segoe UI', sans-serif";
  ctx.shadowColor = "rgba(251,191,36,0.7)";
  ctx.shadowBlur = 32;
  ctx.fillText("🏮 YOU ESCAPED THE LABYRINTH!", W / 2, 210);
  ctx.shadowBlur = 0;
  ctx.fillStyle = COLORS.cyan;
  ctx.font = "800 26px 'Segoe UI', sans-serif";
  ctx.fillText("All 5 depths cleared — the lantern still burns.", W / 2, 258);
  const stats = [
    ["⏱ TIME", formatTime(game.timeMs)],
    ["👣 STEPS", String(game.steps)],
    ["💎 GEMS", game.gemsHeld + " / 40"],
    ["SCORE", String(game.score)],
  ];
  stats.forEach(([label, value], i) => {
    const x = 250 + i * 200;
    ctx.fillStyle = COLORS.panel;
    roundRect(x, 300, 176, 118, 14);
    ctx.fill();
    ctx.strokeStyle = COLORS.panelEdge;
    ctx.lineWidth = 2;
    roundRect(x, 300, 176, 118, 14);
    ctx.stroke();
    ctx.fillStyle = COLORS.muted;
    ctx.font = "800 16px 'Segoe UI', sans-serif";
    ctx.fillText(label, x + 88, 338);
    ctx.fillStyle = COLORS.ink;
    ctx.font = "900 42px 'Segoe UI', sans-serif";
    ctx.fillText(value, x + 88, 392);
  });
  ctx.fillStyle = COLORS.teal;
  ctx.font = "800 22px 'Segoe UI', sans-serif";
  ctx.fillText("Best escape: " + formatTime(game.bestMs || game.timeMs), W / 2, 474);
  ctx.fillStyle = COLORS.gold;
  roundRect(startButton.x, startButton.y, startButton.w, startButton.h, 16);
  ctx.fill();
  ctx.fillStyle = "#451a03";
  ctx.font = "900 32px 'Segoe UI', sans-serif";
  ctx.fillText("↻  PLAY AGAIN — NEW LABYRINTH", W / 2, startButton.y + 50);
}

function drawPause() {
  ctx.fillStyle = "rgba(4,9,20,0.7)";
  ctx.fillRect(0, 81, W, H - 81);
  ctx.textAlign = "center";
  ctx.fillStyle = COLORS.ink;
  ctx.font = "900 56px 'Segoe UI', sans-serif";
  ctx.fillText("⏸ PAUSED", W / 2, 350);
  ctx.font = "700 22px 'Segoe UI', sans-serif";
  ctx.fillStyle = COLORS.muted;
  ctx.fillText("Press P to keep exploring · R restarts the run", W / 2, 396);
}

function draw() {
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, W, H);
  drawMaze();
  drawPanel();
  drawHud();
  if (game.state === "play") drawBannerAndMessage();
  if (game.state === "title") drawTitle();
  if (game.state === "win") drawWin();
  if (game.state === "pause") drawPause();
}

// ---------- input ----------

const KEYMAP = {
  ArrowLeft: "left", KeyA: "left",
  ArrowRight: "right", KeyD: "right",
  ArrowUp: "up", KeyW: "up",
  ArrowDown: "down", KeyS: "down",
};

window.addEventListener("keydown", (event) => {
  LanternAudio.unlock();
  if (KEYMAP[event.code]) {
    keysDown.add(KEYMAP[event.code]);
    event.preventDefault();
  }
  if (event.code === "Enter" || event.code === "Space") {
    if (game.state === "title" || game.state === "win") {
      startRun((Math.random() * 0xffffffff) >>> 0);
    }
    event.preventDefault();
  }
  if (event.code === "KeyP" || event.code === "Escape") {
    if (game.state === "play") game.state = "pause";
    else if (game.state === "pause") game.state = "play";
  }
  if (event.code === "KeyR" && game.state !== "title") {
    startRun((Math.random() * 0xffffffff) >>> 0);
  }
  if (event.code === "KeyM") LanternAudio.toggleMute();
});

window.addEventListener("keyup", (event) => {
  if (KEYMAP[event.code]) keysDown.delete(KEYMAP[event.code]);
});

canvas.addEventListener("pointerdown", (event) => {
  LanternAudio.unlock();
  const rect = canvas.getBoundingClientRect();
  const x = ((event.clientX - rect.left) / rect.width) * W;
  const y = ((event.clientY - rect.top) / rect.height) * H;
  if (game.state === "title" || game.state === "win") {
    if (x >= startButton.x && x <= startButton.x + startButton.w &&
        y >= startButton.y && y <= startButton.y + startButton.h) {
      startRun((Math.random() * 0xffffffff) >>> 0);
    }
    return;
  }
  if (game.state !== "play") return;
  const cellX = Math.floor((x - game.originX) / game.cell);
  const cellY = Math.floor((y - game.originY) / game.cell);
  if (!isOpen(game.maze, cellX, cellY)) return;
  const path = findPath(
    game.maze,
    Math.floor(game.player.x), Math.floor(game.player.y),
    cellX, cellY
  );
  if (path && path.length > 1) {
    game.autoPath = path.slice(1);
    burst(cellX + 0.5, cellY + 0.5, COLORS.gold, 8);
  }
});

// ---------- showcase states for screenshots ----------
// Deterministic scenes reached with #shot=title|play|deep|win so the
// entry screenshots are real renders of real, reachable game states.
function walkShowcase(fraction) {
  const path = findPath(game.maze, 1, 1, game.gate.x, game.gate.y) || [];
  const upto = Math.max(2, Math.floor(path.length * fraction));
  for (let i = 0; i < upto; i++) {
    revealAround(path[i].x + 0.5, path[i].y + 0.5, 3.4);
  }
  // Detours: reveal around each key so the map shows real exploring.
  for (const key of game.keys) revealAround(key.x + 0.5, key.y + 0.5, 2.6);
  const here = path[Math.min(upto, path.length - 1)];
  game.player.x = here.x + 0.5;
  game.player.y = here.y + 0.5;
  game.player.cellX = here.x;
  game.player.cellY = here.y;
  revealAround(game.player.x, game.player.y, 3.4);
  return path;
}

function setupShowcase(name) {
  game.showcaseFreeze = true;
  if (name === "title") {
    startRun(20261212);
    game.state = "title";
    game.explored.fill(1);
    game.timeMs = 0;
    game.steps = 0;
    game.gemsHeld = 0;
    game.score = 0;
    return;
  }
  if (name === "play") {
    startRun(20261212);
    loadDepth(2);
    walkShowcase(0.52);
    game.keys[0].taken = true;
    game.keys[1].taken = true;
    game.keysHeld = 2;
    game.gems.slice(0, 3).forEach((g) => { g.taken = true; });
    game.gemsHeld = 11;
    game.timeMs = 107000;
    game.steps = 214;
    game.score = 1850;
    game.hearts = 3;
    game.state = "play";
    showMessage("Key 2 of 3 — the gate still holds");
    game.bannerUntil = 0;
    return;
  }
  if (name === "deep") {
    startRun(20261212);
    loadDepth(4);
    const path = walkShowcase(0.94);
    game.explored.fill(1);
    game.keys.forEach((k) => { k.taken = true; });
    game.keysHeld = 3;
    game.gate.open = true;
    game.gems.slice(0, 6).forEach((g) => { g.taken = true; });
    game.gemsHeld = 29;
    game.timeMs = 272000;
    game.steps = 612;
    game.score = 5400;
    game.hearts = 4;
    game.state = "play";
    game.autoPath = path.slice(-4);
    showBanner("GATE OPEN — REACH THE EXIT!");
    game.bannerUntil = animTime + 99;
    return;
  }
  if (name === "win") {
    startRun(20261212);
    loadDepth(5);
    walkShowcase(0.98);
    game.explored.fill(1);
    game.keys.forEach((k) => { k.taken = true; });
    game.keysHeld = 3;
    game.gate.open = true;
    game.gemsHeld = 34;
    game.timeMs = 386000;
    game.steps = 941;
    game.score = 9200;
    game.bestMs = 386000;
    game.state = "win";
  }
}

// ---------- boot ----------

startRun(20261212);
game.state = "title";
game.explored.fill(1);
game.timeMs = 0;
const shotMatch = /shot=(title|play|deep|win)/.exec(window.location.hash || "");
if (shotMatch) setupShowcase(shotMatch[1]);

function frame(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  update(dt);
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
