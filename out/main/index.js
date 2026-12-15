"use strict";
const electron = require("electron");
const path = require("node:path");
const fs$1 = require("node:fs");
const fs = require("node:fs/promises");
const uuid = require("uuid");
const os = require("node:os");
const node_child_process = require("node:child_process");
const CONDUIT_DIR$1 = path.join(electron.app.getPath("home"), ".conduit");
const PLANS_DIR = path.join(CONDUIT_DIR$1, "plans");
const RUNS_DIR = path.join(CONDUIT_DIR$1, "runs");
const ID = /^[A-Za-z0-9-]+$/;
function planPath(planId) {
  if (!ID.test(planId)) throw new Error(`Invalid plan id: ${planId}`);
  return path.join(PLANS_DIR, `${planId}.json`);
}
async function writeAtomic(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, data, "utf-8");
  await fs.rename(tmp, file);
}
async function listPlans(accountId) {
  await fs.mkdir(PLANS_DIR, { recursive: true });
  const files = (await fs.readdir(PLANS_DIR)).filter((f) => f.endsWith(".json"));
  const plans = await Promise.all(files.map((f) => getPlan(f.slice(0, -5)).catch(() => null)));
  return plans.filter((p) => p !== null && (!accountId || p.accountId === accountId)).map(({ id, title, accountId: accountId2, workdir, updatedAt }) => ({ id, title, accountId: accountId2, workdir, updatedAt })).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
async function getPlan(planId) {
  try {
    return JSON.parse(await fs.readFile(planPath(planId), "utf-8"));
  } catch {
    return null;
  }
}
async function savePlan(plan) {
  const saved = { ...plan, updatedAt: (/* @__PURE__ */ new Date()).toISOString() };
  await writeAtomic(planPath(plan.id), JSON.stringify(saved, null, 2));
  return saved;
}
async function writePromptFile(name, text) {
  const file = path.join(CONDUIT_DIR$1, name);
  await fs.mkdir(CONDUIT_DIR$1, { recursive: true });
  await fs.writeFile(file, text, "utf-8");
  return file;
}
async function createPlan(data) {
  const now2 = (/* @__PURE__ */ new Date()).toISOString();
  return savePlan({
    id: uuid.v4(),
    title: data.title,
    accountId: data.accountId,
    workdir: data.workdir,
    messages: [],
    phases: [],
    run: { id: uuid.v4(), status: "idle", items: [] },
    createdAt: now2,
    updatedAt: now2
  });
}
async function deletePlan(planId) {
  const plan = await getPlan(planId);
  await fs.rm(planPath(planId), { force: true });
  if (plan) await fs.rm(path.join(RUNS_DIR, plan.run.id), { recursive: true, force: true });
}
function logPath(runId, itemId) {
  if (!ID.test(runId) || !ID.test(itemId)) throw new Error("Invalid log id");
  return path.join(RUNS_DIR, runId, `${itemId}.jsonl`);
}
async function appendLog(runId, itemId, event) {
  const file = logPath(runId, itemId);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.appendFile(file, `${JSON.stringify(event)}
`, "utf-8");
}
async function resetLog(runId, itemId) {
  await fs.rm(logPath(runId, itemId), { force: true });
}
async function readLog(runId, itemId) {
  try {
    const text = await fs.readFile(logPath(runId, itemId), "utf-8");
    return text.split("\n").filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
}
const queues = /* @__PURE__ */ new Map();
function updatePlan(planId, mutate) {
  const prev = queues.get(planId) ?? Promise.resolve();
  const next = prev.catch(() => void 0).then(async () => {
    const plan = await getPlanRaw(planId);
    if (!plan) throw new Error(`Plan not found: ${planId}`);
    return savePlan(mutate(plan) ?? plan);
  });
  queues.set(planId, next);
  return next;
}
async function getPlanRaw(planId) {
  try {
    return JSON.parse(await fs.readFile(planPath(planId), "utf-8"));
  } catch {
    return null;
  }
}
async function recoverInterruptedRuns() {
  for (const summary of await listPlans()) {
    const plan = await getPlan(summary.id);
    if (plan?.run.status !== "running") continue;
    await updatePlan(plan.id, (p) => {
      p.run.status = "cancelled";
      p.run.items = p.run.items.map((i) => i.status === "running" ? { ...i, status: "queued" } : i);
    });
  }
}
const CONDUIT_DIR = path.join(electron.app.getPath("home"), ".conduit");
const CONFIG_PATH = path.join(CONDUIT_DIR, "conduit.json");
const ACCOUNTS_DIR = path.join(CONDUIT_DIR, "accounts");
const WORKSPACES_DIR = path.join(CONDUIT_DIR, "workspaces");
function ensureDirs() {
  fs$1.mkdirSync(CONDUIT_DIR, { recursive: true });
  fs$1.mkdirSync(ACCOUNTS_DIR, { recursive: true });
  fs$1.mkdirSync(WORKSPACES_DIR, { recursive: true });
}
function defaultWorkspaceDir(accountId) {
  return path.join(WORKSPACES_DIR, accountId);
}
function loadConfig() {
  ensureDirs();
  if (fs$1.existsSync(CONFIG_PATH)) {
    return JSON.parse(fs$1.readFileSync(CONFIG_PATH, "utf-8"));
  }
  const config = {
    accounts: [],
    activeAccountId: null,
    ui: { sidebarWidth: 64, theme: "dark" }
  };
  saveConfig(config);
  return config;
}
function saveConfig(config) {
  ensureDirs();
  fs$1.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2), "utf-8");
}
function migrateAccounts(accounts) {
  let changed = false;
  const migrated = accounts.map((account) => {
    if (account.workspaceDir) return account;
    changed = true;
    const workspaceDir = defaultWorkspaceDir(account.id);
    fs$1.mkdirSync(workspaceDir, { recursive: true });
    return { ...account, workspaceDir };
  });
  if (changed) {
    const config = loadConfig();
    config.accounts = migrated;
    saveConfig(config);
  }
  return migrated;
}
function listAccounts() {
  const config = loadConfig();
  return migrateAccounts(config.accounts);
}
function createAccount(data) {
  const config = loadConfig();
  const id = uuid.v4();
  const workspaceDir = data.workspaceDir ?? defaultWorkspaceDir(id);
  fs$1.mkdirSync(workspaceDir, { recursive: true });
  const account = {
    alias: data.alias,
    color: data.color,
    authMethod: data.authMethod,
    authStatus: "pending",
    workspaceDir,
    id,
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  const accountDir = path.join(ACCOUNTS_DIR, account.id);
  fs$1.mkdirSync(accountDir, { recursive: true });
  config.accounts.push(account);
  if (!config.activeAccountId) {
    config.activeAccountId = account.id;
  }
  saveConfig(config);
  return account;
}
function markAccountAuthenticated(id) {
  const config = loadConfig();
  const idx = config.accounts.findIndex((a) => a.id === id);
  if (idx === -1) throw new Error(`Account not found: ${id}`);
  config.accounts[idx] = { ...config.accounts[idx], authStatus: "authenticated" };
  saveConfig(config);
  return config.accounts[idx];
}
function updateAccount(id, data) {
  const config = loadConfig();
  const idx = config.accounts.findIndex((a) => a.id === id);
  if (idx === -1) throw new Error(`Account not found: ${id}`);
  config.accounts[idx] = { ...config.accounts[idx], ...data };
  saveConfig(config);
  return config.accounts[idx];
}
function deleteAccount(id) {
  const config = loadConfig();
  const account = config.accounts.find((a) => a.id === id);
  config.accounts = config.accounts.filter((a) => a.id !== id);
  if (config.activeAccountId === id) {
    config.activeAccountId = config.accounts[0]?.id ?? null;
  }
  saveConfig(config);
  const accountDir = path.join(ACCOUNTS_DIR, id);
  if (fs$1.existsSync(accountDir)) {
    fs$1.rmSync(accountDir, { recursive: true, force: true });
  }
  const defaultWorkspace = defaultWorkspaceDir(id);
  if (account?.workspaceDir === defaultWorkspace && fs$1.existsSync(defaultWorkspace)) {
    fs$1.rmSync(defaultWorkspace, { recursive: true, force: true });
  }
}
function logoutAccount(id) {
  const config = loadConfig();
  const idx = config.accounts.findIndex((a) => a.id === id);
  if (idx === -1) throw new Error(`Account not found: ${id}`);
  const claudeJson = path.join(ACCOUNTS_DIR, id, ".claude.json");
  if (fs$1.existsSync(claudeJson)) fs$1.rmSync(claudeJson);
  config.accounts[idx] = { ...config.accounts[idx], authStatus: "pending" };
  saveConfig(config);
  return config.accounts[idx];
}
function getAccountConfigDir(id) {
  return path.join(ACCOUNTS_DIR, id);
}
function getAccountWorkspaceDir(id) {
  const config = loadConfig();
  const account = config.accounts.find((a) => a.id === id);
  const workspaceDir = account?.workspaceDir ?? defaultWorkspaceDir(id);
  fs$1.mkdirSync(workspaceDir, { recursive: true });
  return workspaceDir;
}
function getAccountEmail(id) {
  const claudeJson = path.join(ACCOUNTS_DIR, id, ".claude.json");
  if (!fs$1.existsSync(claudeJson)) return null;
  try {
    const data = JSON.parse(fs$1.readFileSync(claudeJson, "utf-8"));
    return data.oauthAccount?.emailAddress ?? data.oauthAccount?.email ?? null;
  } catch {
    return null;
  }
}
const _logFile = path.join(os.homedir(), ".conduit", "terminal-manager.log");
function debugLog(msg, ...args) {
  const line = `[${(/* @__PURE__ */ new Date()).toISOString()}] ${msg} ${args.map((a) => JSON.stringify(a)).join(" ")}
`;
  try {
    fs$1.mkdirSync(path.dirname(_logFile), { recursive: true });
    fs$1.appendFileSync(_logFile, line);
  } catch {
  }
}
debugLog("about to require node-pty");
let pty;
try {
  pty = require("node-pty");
  debugLog("node-pty loaded successfully");
} catch (err) {
  debugLog("FAILED to load node-pty:", err.message, err.stack);
  throw err;
}
let _claudePath = null;
function isExistingFile(filePath) {
  try {
    return fs$1.existsSync(filePath) && fs$1.statSync(filePath).isFile();
  } catch {
    return false;
  }
}
function isExistingDir(dirPath) {
  try {
    return fs$1.statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}
function firstExistingFile(candidates) {
  for (const candidate of candidates) {
    if (isExistingFile(candidate)) return candidate;
  }
  return null;
}
function resolveClaudePathWindows() {
  debugLog("resolveClaudePath: platform=win32, PATH=%s", process.env.PATH);
  try {
    const result = node_child_process.execSync("where claude", {
      encoding: "utf-8",
      timeout: 5e3,
      windowsHide: true
    }).trim().split(/\r?\n/)[0]?.trim();
    debugLog("where claude result:", result);
    if (result && isExistingFile(result)) {
      return result;
    }
  } catch (err) {
    debugLog("where claude failed:", err.message);
  }
  const home = os.homedir();
  const appData = process.env.APPDATA || path.join(home, "AppData", "Roaming");
  const localAppData = process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");
  const resolved = firstExistingFile([
    path.join(home, ".local", "bin", "claude.exe"),
    path.join(home, ".local", "bin", "claude.cmd"),
    path.join(appData, "npm", "claude.cmd"),
    path.join(localAppData, "npm", "claude.cmd"),
    path.join(home, "scoop", "shims", "claude.cmd")
  ]);
  if (resolved) {
    debugLog("resolved via well-known path:", resolved);
    return resolved;
  }
  debugLog('could not resolve absolute path, falling back to bare "claude"');
  return "claude";
}
function resolveClaudePathUnix() {
  const shell = process.env.SHELL || "/bin/zsh";
  debugLog("resolveClaudePath: SHELL=%s, PATH=%s", shell, process.env.PATH);
  try {
    const cmd = `${shell} -l -c 'which claude 2>/dev/null'`;
    debugLog("trying execSync:", cmd);
    const result = node_child_process.execSync(cmd, {
      encoding: "utf-8",
      timeout: 5e3
    }).trim();
    debugLog("which claude result:", result);
    if (result && result.startsWith("/")) {
      debugLog("resolved via login shell:", result);
      return result;
    }
  } catch (err) {
    debugLog("login-shell which failed:", err.message);
  }
  const home = os.homedir();
  const candidates = [
    path.join(home, ".npm-global", "bin", "claude"),
    "/usr/local/bin/claude",
    "/opt/homebrew/bin/claude",
    path.join(home, ".volta", "bin", "claude"),
    path.join(home, ".local", "bin", "claude")
  ];
  try {
    const nvmDir = path.join(home, ".nvm", "versions", "node");
    if (fs$1.existsSync(nvmDir)) {
      const versions = fs$1.readdirSync(nvmDir).sort().reverse();
      for (const v of versions) {
        candidates.push(path.join(nvmDir, v, "bin", "claude"));
      }
    }
  } catch {
  }
  debugLog("checking well-known candidates, count:", candidates.length);
  const resolved = firstExistingFile(candidates);
  if (resolved) {
    debugLog("resolved via well-known path:", resolved);
    return resolved;
  }
  debugLog('could not resolve absolute path, falling back to bare "claude"');
  return "claude";
}
function resolveClaudePath() {
  if (_claudePath) return _claudePath;
  _claudePath = os.platform() === "win32" ? resolveClaudePathWindows() : resolveClaudePathUnix();
  return _claudePath;
}
let _loginPath = null;
function getLoginPath() {
  if (os.platform() === "win32") return Promise.resolve(process.env.PATH);
  _loginPath ??= new Promise((resolve) => {
    const shell = process.env.SHELL || "/bin/zsh";
    const mark = "__CONDUIT_PATH__";
    const child = node_child_process.execFile(
      shell,
      ["-i", "-l", "-c", `echo ${mark}; printenv PATH; echo ${mark}`],
      { encoding: "utf-8", timeout: 5e3, killSignal: "SIGKILL" },
      (_err, stdout) => {
        const found = stdout.split(mark)[1]?.trim();
        if (!found) debugLog("could not read the login shell PATH");
        const entries = [...found?.split(":") ?? [], ...process.env.PATH?.split(":") ?? []];
        resolve([...new Set(entries.filter(Boolean))].join(":") || void 0);
      }
    );
    child.stdin?.end();
  });
  return _loginPath;
}
const terminals = /* @__PURE__ */ new Map();
const closing = /* @__PURE__ */ new Set();
let onDataCallback = null;
let onExitCallback = null;
function setOnData(cb) {
  onDataCallback = cb;
}
function setOnExit(cb) {
  onExitCallback = cb;
}
function resolveWorkdir(accountId, cwd) {
  return cwd && path.isAbsolute(cwd) && isExistingDir(cwd) ? cwd : getAccountWorkspaceDir(accountId);
}
function buildClaudeEnv(accountId) {
  return { ...process.env, CLAUDE_CONFIG_DIR: getAccountConfigDir(accountId) };
}
function spawnTerminal(accountId, command, args, cwd) {
  const id = uuid.v4();
  const configDir = getAccountConfigDir(accountId);
  const workspaceDir = resolveWorkdir(accountId, cwd);
  debugLog(
    "spawnTerminal id=%s cmd=%s args=%j configDir=%s workspaceDir=%s",
    id,
    command,
    args,
    configDir,
    workspaceDir
  );
  const term = pty.spawn(command, args, {
    name: "xterm-256color",
    cols: 80,
    rows: 24,
    cwd: workspaceDir,
    env: { ...buildClaudeEnv(accountId), TERM: "xterm-256color" }
  });
  const managed = { id, accountId, pty: term };
  terminals.set(id, managed);
  let buffer = "";
  let timer = null;
  const flush = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (buffer) {
      const data = buffer;
      buffer = "";
      onDataCallback?.(id, data);
    }
  };
  term.onData((data) => {
    buffer += data;
    if (buffer.length >= 65536) flush();
    else if (!timer) timer = setTimeout(flush, 16);
  });
  term.onExit(({ exitCode }) => {
    debugLog("PTY exited id=%s exitCode=%d", id, exitCode);
    flush();
    onExitCallback?.(id, exitCode);
    terminals.delete(id);
  });
  return id;
}
function spawnClaudeTerminal(accountId, claudePath, label) {
  debugLog("%s: claudePath=%s, platform=%s", label, claudePath, os.platform());
  if (path.isAbsolute(claudePath)) {
    if (os.platform() === "win32" && claudePath.toLowerCase().endsWith(".cmd")) {
      const cmd = process.env.ComSpec || "cmd.exe";
      debugLog("spawning via cmd wrapper:", cmd, claudePath);
      return spawnTerminal(accountId, cmd, ["/d", "/c", claudePath]);
    }
    debugLog("spawning directly (absolute path):", claudePath);
    return spawnTerminal(accountId, claudePath, []);
  }
  if (os.platform() === "win32") {
    const cmd = process.env.ComSpec || "cmd.exe";
    debugLog("spawning via cmd fallback:", cmd, claudePath);
    return spawnTerminal(accountId, cmd, ["/d", "/c", claudePath]);
  }
  const shell = process.env.SHELL || "/bin/zsh";
  const spawnCmd = `exec "${claudePath}"`;
  debugLog("spawning via login shell:", shell, "-l -c", spawnCmd);
  return spawnTerminal(accountId, shell, ["-l", "-c", spawnCmd]);
}
function createTerminal(accountId, cwd, resumeSessionId) {
  const claudePath = resolveClaudePath();
  const resume = resumeSessionId && /^[A-Za-z0-9-]+$/.test(resumeSessionId) ? ` --resume ${resumeSessionId}` : "";
  if (os.platform() === "win32") {
    const quoted = `'${claudePath.replace(/'/g, "''")}'`;
    return spawnTerminal(
      accountId,
      "powershell.exe",
      ["-NoLogo", "-NoExit", "-Command", `& ${quoted}${resume}`],
      cwd
    );
  }
  const shell = process.env.SHELL || "/bin/zsh";
  return spawnTerminal(
    accountId,
    shell,
    ["-l", "-c", `"${claudePath}"${resume}; exec "${shell}" -l`],
    cwd
  );
}
function createAuthTerminal(accountId) {
  return spawnClaudeTerminal(accountId, resolveClaudePath(), "createAuthTerminal");
}
function writeTerminal(terminalId, data) {
  terminals.get(terminalId)?.pty.write(data);
}
function resizeTerminal(terminalId, cols, rows) {
  terminals.get(terminalId)?.pty.resize(cols, rows);
}
const KILL_AFTER_MS$1 = 2e3;
function isGroupAlive(pid) {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM";
  }
}
async function closeTerminal(terminalId) {
  const managed = terminals.get(terminalId);
  if (!managed) return;
  closing.add(terminalId);
  terminals.delete(terminalId);
  try {
    const pid = managed.pty.pid;
    managed.pty.kill();
    if (os.platform() === "win32") return;
    const deadline = Date.now() + KILL_AFTER_MS$1;
    while (isGroupAlive(pid)) {
      if (Date.now() > deadline) {
        process.kill(-pid, "SIGKILL");
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  } catch {
  } finally {
    closing.delete(terminalId);
  }
}
function hasTerminals() {
  return terminals.size > 0 || closing.size > 0;
}
async function closeAllTerminals() {
  await Promise.all([...terminals.keys()].map(closeTerminal));
  while (closing.size > 0) await new Promise((resolve) => setTimeout(resolve, 50));
}
const KILL_AFTER_MS = 3e3;
const MODEL = /^[A-Za-z0-9._:/@[\]-]+$/;
const SESSION_ID = /^[A-Za-z0-9-]+$/;
function truncate(s, n = 160) {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > n ? `${one.slice(0, n)}…` : one;
}
function summarizeToolInput(input) {
  if (!input || typeof input !== "object") return "";
  const o = input;
  const key = ["command", "file_path", "path", "pattern", "url", "description", "prompt"].find(
    (k) => typeof o[k] === "string"
  );
  return key ? truncate(String(o[key])) : truncate(JSON.stringify(o));
}
function resultContentToText(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((c) => c && typeof c === "object" && "text" in c ? String(c.text) : "").join(" ");
  }
  return "";
}
function deniedCalls(line) {
  if (!Array.isArray(line.permission_denials)) return [];
  return line.permission_denials.map(
    (d) => summarizeToolInput(d?.tool_input) || String(d?.tool_name ?? "unknown tool")
  );
}
function toStreamEvents(line) {
  const type = line.type;
  const message2 = line.message;
  const content = Array.isArray(message2?.content) ? message2.content : [];
  if (type === "system" && line.subtype === "init") {
    return [{ type: "system", text: `Session started (${String(line.model ?? "default model")})` }];
  }
  if (type === "system" && line.subtype === "compact_boundary") {
    return [{ type: "system", text: "Context compacted" }];
  }
  if (type === "assistant") {
    const out = [];
    for (const block of content) {
      if (block.type === "text" && typeof block.text === "string" && block.text.trim()) {
        out.push({ type: "text", text: block.text });
      } else if (block.type === "tool_use") {
        out.push({ type: "tool", name: String(block.name), summary: summarizeToolInput(block.input) });
      }
    }
    return out;
  }
  if (type === "user") {
    return content.filter((b) => b.type === "tool_result").map((b) => ({
      type: "tool-result",
      summary: truncate(resultContentToText(b.content)),
      isError: b.is_error === true
    }));
  }
  if (type === "result") {
    return [
      {
        type: "result",
        isError: line.is_error === true || line.subtype !== "success",
        text: typeof line.result === "string" ? line.result : String(line.subtype ?? ""),
        costUsd: typeof line.total_cost_usd === "number" ? line.total_cost_usd : void 0,
        sessionId: typeof line.session_id === "string" ? line.session_id : void 0
      }
    ];
  }
  return [];
}
function buildArgs(opts) {
  const args = ["-p", "--output-format", "stream-json", "--verbose"];
  if (opts.resume && SESSION_ID.test(opts.resume)) args.push("--resume", opts.resume);
  if (opts.model && MODEL.test(opts.model)) args.push("--model", opts.model);
  if (opts.permissionMode) args.push("--permission-mode", opts.permissionMode);
  if (opts.appendSystemPromptFile) args.push("--append-system-prompt-file", opts.appendSystemPromptFile);
  return args;
}
function spawnClaude(args, cwd, env) {
  const claudePath = resolveClaudePath();
  if (os.platform() === "win32" && /\.(cmd|bat)$/i.test(claudePath)) {
    const command = [claudePath, ...args].map((a) => `"${a}"`).join(" ");
    return node_child_process.spawn(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", `"${command}"`], {
      windowsVerbatimArguments: true,
      cwd,
      env,
      windowsHide: true
    });
  }
  return node_child_process.spawn(claudePath, args, { cwd, env, windowsHide: true });
}
function terminate(child) {
  if (os.platform() === "win32" && child.pid) {
    node_child_process.execFile("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true }, () => void 0);
    return;
  }
  child.kill("SIGTERM");
  const timer = setTimeout(() => child.kill("SIGKILL"), KILL_AFTER_MS);
  child.once("exit", () => clearTimeout(timer));
}
function runHeadless(opts) {
  const cwd = resolveWorkdir(opts.accountId, opts.cwd);
  const env = buildClaudeEnv(opts.accountId);
  if (opts.path) env.PATH = opts.path;
  const child = spawnClaude(buildArgs(opts), cwd, env);
  let sessionId;
  let final;
  let cancelled = false;
  let stderr = "";
  let pending = "";
  const handleLine = (raw) => {
    if (!raw.trim()) return;
    let line;
    try {
      line = JSON.parse(raw);
    } catch {
      opts.onEvent({ type: "stderr", text: raw }, raw);
      return;
    }
    if (typeof line.session_id === "string") sessionId = line.session_id;
    for (const event of toStreamEvents(line)) {
      if (event.type === "result") {
        final = { sessionId: event.sessionId ?? sessionId, isError: event.isError, text: event.text, costUsd: event.costUsd, denied: deniedCalls(line) };
      }
      opts.onEvent(event, line);
    }
  };
  child.stdout?.setEncoding("utf-8");
  child.stdout?.on("data", (chunk) => {
    pending += chunk;
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    lines.forEach(handleLine);
  });
  child.stderr?.setEncoding("utf-8");
  child.stderr?.on("data", (chunk) => {
    stderr += chunk;
    opts.onEvent({ type: "stderr", text: chunk }, chunk);
  });
  child.stdin?.on("error", () => {
  });
  child.stdin?.end(opts.prompt);
  const done = new Promise((resolve) => {
    child.on("error", (err) => {
      resolve({ sessionId, isError: true, text: `Failed to start claude: ${err.message}` });
    });
    child.on("exit", () => {
      if (!cancelled) return;
      child.stdout?.destroy();
      child.stderr?.destroy();
    });
    child.on("close", (code) => {
      if (pending) handleLine(pending);
      if (cancelled) return resolve({ sessionId, isError: true, text: "Cancelled" });
      if (final) return resolve(final);
      resolve({
        sessionId,
        isError: true,
        text: truncate(stderr, 600) || `claude exited with code ${code}`
      });
    });
  });
  return {
    done,
    cancel: () => {
      if (cancelled) return;
      cancelled = true;
      terminate(child);
    }
  };
}
const TICKET_STATUS_LABELS = {
  todo: "To do",
  queued: "Queued",
  running: "Running",
  done: "Done",
  failed: "Failed"
};
function ticketStatuses(plan) {
  const seen = /* @__PURE__ */ new Map();
  for (const item of plan.run.items) {
    if (!item.ticketId) continue;
    let set = seen.get(item.ticketId);
    if (!set) seen.set(item.ticketId, set = /* @__PURE__ */ new Set());
    set.add(item.status);
  }
  const result = /* @__PURE__ */ new Map();
  for (const [id, set] of seen) {
    const status = set.has("running") ? "running" : set.has("queued") ? "queued" : set.has("done") ? "done" : set.has("failed") ? "failed" : "todo";
    result.set(id, status);
  }
  return result;
}
function startedTickets(plan) {
  const statuses = ticketStatuses(plan);
  const result = [];
  for (const phase of plan.phases) {
    for (const ticket of phase.tickets) {
      const status = statuses.get(ticket.id);
      if (status) result.push({ ticket, phase, status });
    }
  }
  return result;
}
function keepStartedTickets(before, phases) {
  const present = new Set(phases.flatMap((ph) => ph.tickets.map((t) => t.id)));
  const missing = startedTickets(before).filter(({ ticket }) => !present.has(ticket.id));
  if (missing.length === 0) return phases;
  const result = phases.map((ph) => ({ ...ph, tickets: [...ph.tickets] }));
  const restored = /* @__PURE__ */ new Map();
  for (const { ticket, phase } of missing) {
    const target = result.find((ph) => ph.id === phase.id) ?? result.find((ph) => ph.title.trim().toLowerCase() === phase.title.trim().toLowerCase()) ?? restored.get(phase.id);
    if (target) {
      const firstNew = target.tickets.findIndex((t) => !missing.some((m) => m.ticket.id === t.id));
      target.tickets.splice(firstNew === -1 ? target.tickets.length : firstNew, 0, ticket);
      continue;
    }
    const copy = { ...phase, tickets: [ticket] };
    restored.set(phase.id, copy);
    const oldIndex = before.phases.findIndex((ph) => ph.id === phase.id);
    result.splice(Math.min(oldIndex, result.length), 0, copy);
  }
  return result;
}
const PLAN_FENCE = "conduit-plan";
const SYSTEM_PROMPT = `You are the planning agent inside Conduit, a tool that turns plans into executable tickets for Claude Code.
Discuss the user's goal, read the repository as needed, and ask clarifying questions when something is ambiguous.
Do not modify files. When the user asks you to produce or update the plan, reply with a short summary followed by exactly one fenced code block tagged \`${PLAN_FENCE}\` containing JSON of this shape:
{"phases":[{"id":"p1","title":"...","summary":"...","tickets":[{"id":"t1","title":"...","description":"what to build and how, enough for an engineer agent to execute alone","acceptance":["..."],"files":["path/likely/touched"],"dependsOn":["t0"]}]}]}
Rules: phases are ordered; tickets are small enough for one focused agent session; ids are unique across the plan; when updating, keep the ids of tickets that did not change.
Never remove a ticket that has been started or finished, even when its work is already in the repository: keep it with the same id, title and phase. Conduit tracks its status separately.`;
const GENERATE_PROMPT = `Produce the full plan now as a \`${PLAN_FENCE}\` block, based on everything we discussed.`;
const NO_PLAN_ERROR = "The reply had no plan Conduit could read, so the canvas did not change. Press “Generate plan” to try again.";
const active$1 = /* @__PURE__ */ new Map();
function str(v) {
  return typeof v === "string" && v.trim() ? v.trim() : void 0;
}
function strList(v) {
  if (!Array.isArray(v)) return void 0;
  const list = v.map(str).filter((s) => !!s);
  return list.length ? list : void 0;
}
function extractPhases(text) {
  const re = new RegExp("```" + PLAN_FENCE + "\\s*\\n([\\s\\S]*?)\\n\\s*```", "g");
  let body;
  for (const m of text.matchAll(re)) body = m[1];
  if (!body) return null;
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    return null;
  }
  const rawPhases = data?.phases;
  if (!Array.isArray(rawPhases)) return null;
  const seen = /* @__PURE__ */ new Set();
  const uniqueId = (candidate) => {
    const id = candidate && !seen.has(candidate) ? candidate : uuid.v4();
    seen.add(id);
    return id;
  };
  const phases = [];
  for (const rp of rawPhases) {
    const title = str(rp?.title);
    if (!title) continue;
    const tickets = [];
    for (const rt of Array.isArray(rp.tickets) ? rp.tickets : []) {
      const tTitle = str(rt?.title);
      if (!tTitle) continue;
      tickets.push({
        id: uniqueId(str(rt.id)),
        title: tTitle,
        description: str(rt.description) ?? "",
        acceptance: strList(rt.acceptance),
        files: strList(rt.files),
        dependsOn: strList(rt.dependsOn)
      });
    }
    phases.push({ id: uniqueId(str(rp.id)), title, summary: str(rp.summary), tickets });
  }
  return phases.length ? phases : null;
}
function message(role, text) {
  return { id: uuid.v4(), role, text, createdAt: (/* @__PURE__ */ new Date()).toISOString() };
}
async function sendPlannerMessage(planId, userText, generate, emit) {
  if (active$1.has(planId)) throw new Error("Planner is already responding for this plan");
  const text = userText.trim() || (generate ? GENERATE_PROMPT : "");
  if (!text) return;
  const turn = { stopped: false, done: Promise.resolve() };
  active$1.set(planId, turn);
  turn.done = runTurn(planId, turn, userText, text, generate, emit).finally(() => active$1.delete(planId));
  return turn.done;
}
async function runTurn(planId, turn, userText, text, generate, emit) {
  let prompt = generate && userText.trim() ? `${userText.trim()}

${GENERATE_PROMPT}` : text;
  if (generate) {
    const current = await getPlan(planId);
    const started = current ? startedTickets(current) : [];
    if (started.length) {
      const list = started.map(({ ticket, phase, status }) => `- ${ticket.id} "${ticket.title}" (phase ${phase.id}): ${TICKET_STATUS_LABELS[status]}`).join("\n");
      prompt += `

These tickets are already started or finished. Keep each of them in the plan with the same id:
${list}`;
    }
  }
  let plan = await updatePlan(planId, (p) => {
    p.messages.push(message("user", text));
  });
  emit({ planId, kind: "plan", plan });
  const path2 = await getLoginPath();
  const systemPromptFile = await writePromptFile("planner-system-prompt.md", SYSTEM_PROMPT);
  if (turn.stopped) {
    emit({ planId, kind: "done", plan });
    return;
  }
  let assistantText = "";
  const handle = runHeadless({
    accountId: plan.accountId,
    cwd: plan.workdir,
    prompt,
    resume: plan.plannerSessionId,
    model: plan.model,
    permissionMode: "plan",
    path: path2,
    appendSystemPromptFile: systemPromptFile,
    onEvent: (event) => {
      if (event.type === "text") assistantText += (assistantText ? "\n\n" : "") + event.text;
      emit({ planId, kind: "stream", event });
    }
  });
  turn.handle = handle;
  const result = await handle.done;
  const reply = assistantText || result.text;
  const phases = generate && !result.isError ? extractPhases(reply) : null;
  plan = await updatePlan(planId, (p) => {
    if (result.sessionId) p.plannerSessionId = result.sessionId;
    if (result.isError) p.messages.push(message("error", result.text));
    else p.messages.push({ ...message("assistant", reply), planApplied: phases !== null });
    if (generate && !result.isError && !phases) p.messages.push(message("error", NO_PLAN_ERROR));
    if (phases) p.phases = keepStartedTickets(p, phases);
  });
  if (result.isError) emit({ planId, kind: "error", message: result.text, plan });
  else if (generate && !phases) {
    emit({ planId, kind: "error", message: NO_PLAN_ERROR, plan });
  } else emit({ planId, kind: "done", plan });
}
function cancelPlanner(planId) {
  const turn = active$1.get(planId);
  if (!turn) return;
  turn.stopped = true;
  turn.handle?.cancel();
}
function hasActivePlanners() {
  return active$1.size > 0;
}
async function stopAllPlanners() {
  const turns = [...active$1];
  for (const [planId] of turns) cancelPlanner(planId);
  await Promise.allSettled(turns.map(([, turn]) => turn.done));
}
const INSTRUCTION_PROMPTS = {
  review: "Review the changes made so far in this session (use git diff). Look for bugs, missed edge cases and anything that deviates from the ticket. Fix real problems you find, then summarise what you checked and changed.",
  security: "Do a security review of the uncommitted changes in this repository (git diff): injection, unsafe input handling, secrets, authz gaps, unsafe file or process access. Fix high-confidence issues and summarise findings.",
  test: "Run the project's relevant tests, type checks and linters for the changes made so far. Fix failures caused by these changes and summarise the results.",
  compact: "/compact"
};
function ticketPrompt(plan, phase, ticket, extra) {
  const lines = [
    `You are implementing one ticket from the plan "${plan.title}".`,
    phase ? `Phase: ${phase.title}${phase.summary ? ` — ${phase.summary}` : ""}` : "",
    "",
    `Ticket: ${ticket.title}`,
    ticket.description,
    ticket.acceptance?.length ? `
Acceptance criteria:
${ticket.acceptance.map((a) => `- ${a}`).join("\n")}` : "",
    ticket.files?.length ? `
Likely files: ${ticket.files.join(", ")}` : "",
    extra?.trim() ? `
Additional instructions:
${extra.trim()}` : "",
    "",
    "Implement the ticket completely, verify it, and finish with a short summary of what changed. Do not commit."
  ];
  return lines.filter((l, i) => l !== "" || i > 0).join("\n");
}
const active = /* @__PURE__ */ new Map();
function now() {
  return (/* @__PURE__ */ new Date()).toISOString();
}
function promptFor(plan, item) {
  if (item.kind === "ticket") {
    for (const phase of plan.phases) {
      const ticket = phase.tickets.find((t) => t.id === item.ticketId);
      if (ticket) return ticketPrompt(plan, phase, ticket, item.extraPrompt);
    }
    return { error: "Ticket no longer exists in the plan" };
  }
  if (item.instruction === "custom") {
    return item.extraPrompt?.trim() || { error: "Custom instruction is empty" };
  }
  if (!item.instruction || item.instruction === "clear") return { error: "Not a runnable instruction" };
  const base = INSTRUCTION_PROMPTS[item.instruction];
  return item.extraPrompt?.trim() && !base.startsWith("/") ? `${base}

${item.extraPrompt.trim()}` : base;
}
function failureOf(item, result, modeError) {
  if (modeError) return modeError;
  if (result.isError) return result.text || "Claude reported an error";
  if (item.instruction === "test" && result.denied?.length) {
    return `Not everything could run. Refused: ${result.denied.join("; ")}`;
  }
  return void 0;
}
function patchItem(plan, itemId, patch) {
  plan.run.items = plan.run.items.map((i) => i.id === itemId ? { ...i, ...patch } : i);
}
async function startRun(planId, emit) {
  if (active.has(planId)) throw new Error("Run already in progress");
  const state = { stopped: false, done: Promise.resolve() };
  active.set(planId, state);
  state.done = runStack(planId, state, emit);
  return state.done;
}
async function runStack(planId, state, emit) {
  const publish = async (mutate) => {
    const plan = await updatePlan(planId, mutate);
    emit({ planId, kind: "run", run: plan.run });
    return plan;
  };
  try {
    let plan = await publish((p) => {
      p.run.status = "running";
    });
    for (; ; ) {
      const item = plan.run.items.find((i) => i.status === "queued");
      if (!item || state.stopped) break;
      if (item.kind === "instruction" && item.instruction === "clear") {
        plan = await publish((p) => {
          p.run.currentSessionId = void 0;
          patchItem(p, item.id, { status: "done", startedAt: now(), endedAt: now() });
        });
        continue;
      }
      const prompt = promptFor(plan, item);
      if (typeof prompt !== "string") {
        plan = await publish((p) => {
          patchItem(p, item.id, { status: "failed", error: prompt.error, endedAt: now() });
          p.run.status = "failed";
        });
        return;
      }
      await resetLog(plan.run.id, item.id);
      plan = await publish((p) => patchItem(p, item.id, { status: "running", startedAt: now(), error: void 0 }));
      const path2 = await getLoginPath();
      if (state.stopped) {
        await publish((p) => {
          patchItem(p, item.id, { status: "cancelled", endedAt: now() });
          p.run.status = "cancelled";
        });
        return;
      }
      const runId = plan.run.id;
      let modeError;
      state.handle = runHeadless({
        accountId: plan.accountId,
        cwd: plan.workdir,
        path: path2,
        prompt,
        resume: plan.run.currentSessionId,
        model: plan.model,
        // Nobody can answer prompts here: auto approves safe commands such as tests and blocks risky ones.
        permissionMode: "auto",
        onEvent: (event, raw) => {
          const init = raw;
          if (init.type === "system" && init.subtype === "init" && init.permissionMode !== "auto") {
            modeError = "Auto mode is not available for this account or model, so the step was not run.";
            state.handle?.cancel();
          }
          void appendLog(runId, item.id, event);
          emit({ planId, kind: "item-event", itemId: item.id, event });
        }
      });
      const result = await state.handle.done;
      state.handle = void 0;
      const error = failureOf(item, result, modeError);
      const status = state.stopped ? "cancelled" : error ? "failed" : "done";
      plan = await publish((p) => {
        patchItem(p, item.id, {
          status,
          endedAt: now(),
          sessionId: result.sessionId,
          costUsd: result.costUsd,
          error
        });
        if (result.sessionId) p.run.currentSessionId = result.sessionId;
        if (status !== "done") p.run.status = status;
      });
      if (status !== "done") return;
    }
    await publish((p) => {
      p.run.status = state.stopped ? "cancelled" : "done";
    });
  } catch (err) {
    const plan = await getPlan(planId);
    if (plan) {
      await publish((p) => {
        p.run.status = "failed";
        p.run.items = p.run.items.map(
          (i) => i.status === "running" ? { ...i, status: "failed", error: err.message } : i
        );
      });
    }
  } finally {
    active.delete(planId);
  }
}
function stopRun(planId) {
  const state = active.get(planId);
  if (!state) return;
  state.stopped = true;
  state.handle?.cancel();
}
function hasActiveRuns() {
  return active.size > 0;
}
async function stopAllRuns() {
  const runs = [...active];
  for (const [planId] of runs) stopRun(planId);
  await Promise.allSettled(runs.map(([, state]) => state.done));
}
function isRunActive(planId) {
  return active.has(planId);
}
async function readItemLog(planId, itemId) {
  const plan = await getPlan(planId);
  return plan ? readLog(plan.run.id, itemId) : [];
}
function buildAppMenu(send, state) {
  const active2 = state.accounts.find((a) => a.id === state.activeAccountId);
  const accountsMenu = {
    label: "Accounts",
    submenu: [
      ...state.accounts.map(
        (a, i) => ({
          label: a.alias,
          type: "radio",
          checked: a.id === state.activeAccountId,
          accelerator: i < 9 ? `CmdOrCtrl+${i + 1}` : void 0,
          click: () => send({ type: "select-account", accountId: a.id })
        })
      ),
      { type: "separator" },
      { label: "Add Account…", click: () => send({ type: "add-account" }) },
      {
        label: active2 ? `Sign out of "${active2.alias}"` : "Sign out",
        enabled: !!active2,
        click: () => active2 && send({ type: "sign-out", accountId: active2.id })
      }
    ]
  };
  const template = [
    ...process.platform === "darwin" ? [{ role: "appMenu" }] : [],
    { role: "fileMenu" },
    { role: "editMenu" },
    { role: "viewMenu" },
    accountsMenu,
    { role: "windowMenu" }
  ];
  electron.Menu.setApplicationMenu(electron.Menu.buildFromTemplate(template));
}
const CLAUDE_JSON = ".claude.json";
function isAuthenticated(configDir) {
  const filePath = path.join(configDir, CLAUDE_JSON);
  if (!fs$1.existsSync(filePath)) return false;
  try {
    const data = JSON.parse(fs$1.readFileSync(filePath, "utf-8"));
    return !!data.oauthAccount;
  } catch {
    return false;
  }
}
function registerIPC(getWindow) {
  const send = (channel, ...args) => {
    const win = getWindow();
    if (win && !win.isDestroyed()) win.webContents.send(channel, ...args);
  };
  const sendMenuAction = (action) => send("menu:action", action);
  buildAppMenu(sendMenuAction, { accounts: [], activeAccountId: null });
  electron.ipcMain.on("menu:sync", (_e, state) => buildAppMenu(sendMenuAction, state));
  electron.ipcMain.handle("app:get-platform", () => {
    const platform = process.platform;
    if (platform === "darwin" || platform === "win32" || platform === "linux") {
      return platform;
    }
    return "linux";
  });
  electron.ipcMain.handle("account:list", () => listAccounts());
  electron.ipcMain.handle("account:create", (_e, data) => createAccount(data));
  electron.ipcMain.handle("account:update", (_e, id, data) => updateAccount(id, data));
  electron.ipcMain.handle("account:delete", async (_e, id) => {
    for (const plan of await listPlans(id)) {
      cancelPlanner(plan.id);
      stopRun(plan.id);
      await deletePlan(plan.id);
    }
    deleteAccount(id);
  });
  electron.ipcMain.handle("account:logout", (_e, id) => logoutAccount(id));
  electron.ipcMain.handle("account:email", (_e, id) => getAccountEmail(id));
  electron.ipcMain.handle("account:start-auth", (_e, accountId) => {
    const configDir = getAccountConfigDir(accountId);
    const terminalId = createAuthTerminal(accountId);
    let finished = false;
    function finish() {
      if (finished) return;
      finished = true;
      clearInterval(interval);
      try {
        watcher.close();
      } catch {
      }
      const account = markAccountAuthenticated(accountId);
      send("account:authenticated", account);
    }
    const interval = setInterval(() => {
      if (isAuthenticated(configDir)) finish();
    }, 1e3);
    const watcher = fs$1.watch(configDir, { recursive: true }, () => {
      if (isAuthenticated(configDir)) finish();
    });
    return terminalId;
  });
  electron.ipcMain.handle("dialog:pick-directory", async (_e, defaultPath) => {
    const win = getWindow();
    if (!win) return null;
    const result = await electron.dialog.showOpenDialog(win, {
      properties: ["openDirectory", "createDirectory"],
      ...typeof defaultPath === "string" ? { defaultPath } : {}
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });
  electron.ipcMain.handle("terminal:create", (_e, accountId, cwd, resume) => {
    return createTerminal(
      accountId,
      typeof cwd === "string" ? cwd : void 0,
      typeof resume === "string" ? resume : void 0
    );
  });
  electron.ipcMain.on("terminal:write", (_e, terminalId, data) => {
    writeTerminal(terminalId, data);
  });
  electron.ipcMain.on("terminal:resize", (_e, terminalId, cols, rows) => {
    resizeTerminal(terminalId, cols, rows);
  });
  electron.ipcMain.on("terminal:close", (_e, terminalId) => {
    void closeTerminal(terminalId);
  });
  registerPlannerIPC(send);
  setOnData((terminalId, data) => {
    send("terminal:data", terminalId, data);
  });
  setOnExit((terminalId, code) => {
    send("terminal:exit", terminalId, code);
  });
}
function registerPlannerIPC(send) {
  void recoverInterruptedRuns();
  const emitPlanner = (e) => send("planner:event", e);
  const emitRun = (e) => send("run:event", e);
  electron.ipcMain.handle("plan:list", (_e, accountId) => listPlans(String(accountId)));
  electron.ipcMain.handle("plan:get", (_e, planId) => getPlan(planId));
  electron.ipcMain.handle("plan:create", (_e, data) => {
    if (!listAccounts().some((a) => a.id === data.accountId)) throw new Error("Unknown account");
    return createPlan({ title: String(data.title), accountId: data.accountId, workdir: String(data.workdir) });
  });
  electron.ipcMain.handle("plan:save", async (_e, incoming) => {
    const saved = await updatePlan(incoming.id, (p) => {
      p.title = incoming.title;
      p.workdir = incoming.workdir;
      p.model = incoming.model || void 0;
      p.phases = incoming.phases;
      if (!isRunActive(p.id)) {
        p.run.items = incoming.run.items;
        return;
      }
      const known = new Set(p.run.items.map((i) => i.id));
      p.run.items.push(...incoming.run.items.filter((i) => i.status === "queued" && !known.has(i.id)));
    });
    if (isRunActive(saved.id)) emitRun({ planId: saved.id, kind: "run", run: saved.run });
    return saved;
  });
  electron.ipcMain.handle("plan:delete", (_e, planId) => {
    cancelPlanner(planId);
    stopRun(planId);
    return deletePlan(planId);
  });
  electron.ipcMain.handle("planner:send", async (_e, planId, text, generate) => {
    try {
      await sendPlannerMessage(planId, String(text ?? ""), generate === true, emitPlanner);
    } catch (err) {
      emitPlanner({ planId, kind: "error", message: err.message });
    }
  });
  electron.ipcMain.on("planner:cancel", (_e, planId) => cancelPlanner(planId));
  electron.ipcMain.handle("run:start", async (_e, planId) => {
    void startRun(planId, emitRun).catch(() => void 0);
  });
  electron.ipcMain.on("run:stop", (_e, planId) => stopRun(planId));
  electron.ipcMain.handle("run:log", (_e, planId, itemId) => readItemLog(planId, itemId));
}
let mainWindow = null;
let quitting = false;
let systemShutdown = false;
const STOP_TIMEOUT_MS = 6e3;
function hasActiveAgents() {
  return hasActiveRuns() || hasActivePlanners() || hasTerminals();
}
async function stopAllAgents() {
  await Promise.race([
    Promise.allSettled([stopAllRuns(), stopAllPlanners(), closeAllTerminals()]),
    new Promise((resolve) => setTimeout(resolve, STOP_TIMEOUT_MS))
  ]);
}
function stopAgentsBeforeClose(win) {
  let stopping = false;
  let stopped = false;
  win.on("close", (event) => {
    if (stopped || !hasActiveAgents()) return;
    if (systemShutdown) {
      void stopAllAgents();
      return;
    }
    event.preventDefault();
    if (stopping) return;
    stopping = true;
    void stopAllAgents().then(() => {
      stopped = true;
      if (quitting) electron.app.quit();
      else win.close();
    });
  });
}
function getIconPath(file) {
  return electron.app.isPackaged ? path.join(process.resourcesPath, file) : path.join(__dirname, "../../resources", file);
}
function createWindow() {
  const icon = electron.nativeImage.createFromPath(getIconPath("icon-foreground.png"));
  if (process.platform === "darwin" && !electron.app.isPackaged) {
    electron.app.dock?.setIcon(electron.nativeImage.createFromPath(getIconPath("icon-transparent.png")));
  }
  mainWindow = new electron.BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 500,
    titleBarStyle: "hiddenInset",
    backgroundColor: "#0f0f0f",
    icon,
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
      // required for node-pty IPC
    }
  });
  stopAgentsBeforeClose(mainWindow);
  if (process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, "../renderer/index.html"));
  }
  if (!electron.app.isPackaged) {
    mainWindow.webContents.openDevTools();
  }
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}
electron.app.whenReady().then(() => {
  registerIPC(() => mainWindow);
  electron.powerMonitor.on("shutdown", () => {
    systemShutdown = true;
  });
  createWindow();
  electron.app.on("activate", () => {
    if (electron.BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});
electron.app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    electron.app.quit();
  }
});
electron.app.on("before-quit", () => {
  quitting = true;
});
