import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { agentEnvironment, findLocalTool } from "./codex";

export interface AntigravityLaunch {
  command: string;
  args: string[];
  version?: string;
}

export async function findAntigravity(
  candidates?: string[],
): Promise<AntigravityLaunch | null> {
  const home = process.env.USERPROFILE || process.env.HOME || "";
  const executable = process.platform === "win32" ? "agy.exe" : "agy";
  const paths = candidates ?? [
    process.env.WWB_ANTIGRAVITY_PATH || "",
    ...(process.env.LOCALAPPDATA
      ? [path.join(process.env.LOCALAPPDATA, "agy", "bin", executable)]
      : []),
    path.join(home, ".local", "bin", executable),
    ...(process.env.PATH || "")
      .split(path.delimiter)
      .filter(Boolean)
      .map((root) => path.join(root, executable)),
  ];
  for (const command of [...new Set(paths.filter(Boolean))]) {
    try {
      if (!(await fs.stat(command)).isFile()) continue;
      const version = await new Promise<string>((resolve, reject) =>
        execFile(
          command,
          ["--version"],
          { windowsHide: true, timeout: 5000, env: agentEnvironment() },
          (error, stdout) => (error ? reject(error) : resolve(stdout.trim())),
        ),
      );
      return { command, args: ["acp", "--sandbox"], version };
    } catch {
      /* Try another installed location; never install or silently switch providers. */
    }
  }
  return null;
}

export async function findAntigravityTool(name: "antigravity" | "graft") {
  return name === "graft" ? findLocalTool("graft") : findAntigravity();
}
