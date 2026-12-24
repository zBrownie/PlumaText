import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const rootDir = process.cwd();
const routesToSkipInExport = [
  path.join(rootDir, "src", "app", "api", "humanize", "route.ts"),
  path.join(rootDir, "src", "app", "api", "translate", "route.ts"),
  path.join(rootDir, "src", "app", "manifest.ts"),
];

const backedUp = [];

try {
  for (const routePath of routesToSkipInExport) {
    const bakPath = `${routePath}.tauri-bak`;
    if (!fs.existsSync(routePath) && fs.existsSync(bakPath)) {
      fs.renameSync(bakPath, routePath);
    }
    if (fs.existsSync(routePath)) {
      fs.renameSync(routePath, bakPath);
      backedUp.push({ routePath, bakPath });
    }
  }

  execSync("npx next build", {
    stdio: "inherit",
    env: {
      ...process.env,
      TAURI_BUILD: "true",
    },
  });
} finally {
  for (const { routePath, bakPath } of backedUp) {
    if (fs.existsSync(bakPath)) {
      fs.renameSync(bakPath, routePath);
    }
  }
}
