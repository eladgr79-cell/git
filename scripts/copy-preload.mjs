import fs from "node:fs";

fs.mkdirSync("dist", { recursive: true });
fs.copyFileSync("build/preload.cjs", "dist/preload.cjs");
