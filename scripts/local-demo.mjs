import { spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { constants, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const workspace = mkdtempSync(join(tmpdir(), "freshguard-"));
const command = process.argv.includes("--test")
  ? "npm test"
  : "node --env-file=.env.local scripts/race-test.mjs --summary";

// Convex selects its deployment from the environment before starting.
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !/^(CONVEX_|VITE_CONVEX_|ANTHROPIC_|FRESHGUARD)|^LIVE$/i.test(key),
));
env.CONVEX_AGENT_MODE = "anonymous";

try {
  for (const path of ["package.json", "convex", "mcp", "scripts", "agent"]) {
    cpSync(join(root, path), join(workspace, path), { recursive: true });
  }
  symlinkSync(join(root, "node_modules"), join(workspace, "node_modules"), "junction");
  writeFileSync(join(workspace, "convex.json"), JSON.stringify({ aiFiles: { enabled: false } }));

  const convexCli = join(workspace, "node_modules", "convex", "bin", "main.js");
  const child = spawn(process.execPath, [
    convexCli, "dev", "--once", "--start", command, "--tail-logs", "disable",
  ], { cwd: workspace, env, stdio: ["ignore", "inherit", "inherit"] });

  const stop = () => child.kill("SIGINT");
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    const [code, signal] = await once(child, "exit");
    process.exitCode = code ?? (signal ? 128 + constants.signals[signal] : 1);
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
} finally {
  rmSync(workspace, { recursive: true, force: true });
}
