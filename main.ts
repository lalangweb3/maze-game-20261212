// Lantern Labyrinth hand-in program (Node 22, standard library only).
// Copies game/ and screenshots/ from this repository to the output
// directory and writes dossier.json with the kit's buildDossier.
// Outside the grader, MAKEFUN_OUTPUT_DIR stands in for /output.
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier } from "./vendor/makefun-game.ts";

const repoDir = dirname(fileURLToPath(import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";

// The gate's own caps: dossier text 160 KiB, at most 4 screenshots of
// at most 256 KiB, game/ at most 993 entries and 48 MiB.
const CAPS = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 48 * 1024 * 1024,
  game_path_max_bytes: 1000,
};

function copyTree(name: string): void {
  cpSync(join(repoDir, name), join(outputDir, name), {
    recursive: true,
    dereference: false,
    force: true,
  });
}

mkdirSync(outputDir, { recursive: true });
copyTree("game");
copyTree("screenshots");
const dossier = buildDossier(repoDir, CAPS);
writeFileSync(join(outputDir, "dossier.json"), dossier);
console.log(
  "Lantern Labyrinth: game/, screenshots/ and dossier.json (" +
    dossier.byteLength + " bytes) written to " + outputDir
);
