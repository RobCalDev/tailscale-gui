import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { mockExec, mockJson, mockListen, mockLogin } from "./mock";
import type {
  Account, CliResult, DerpMap, DnsStatus, DriveShare, FileTarget, LockStatus,
  Netcheck, PingReply, Prefs, ProcEvent, ServeStatus, Status, TailscaleEvents, Version, Whois,
} from "./types";

const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
type Unlisten = () => void | Promise<void>;

export async function onTailscaleEvent<K extends keyof TailscaleEvents>(
  event: K,
  handler: (payload: TailscaleEvents[K]) => void,
): Promise<Unlisten> {
  return isTauri
    ? listen<TailscaleEvents[K]>(event, ({ payload }) => handler(payload))
    : mockListen(event, handler);
}

function asError(error: unknown): Error {
  if (error instanceof Error) return error;
  if (typeof error === "string" && error.trim()) return new Error(error.trim());
  return new Error("Tailscale command failed");
}

async function call<T>(command: string, args: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    throw asError(error);
  }
}

async function exec(args: string[], timeoutMs?: number): Promise<string> {
  const { code, stdout, stderr } = isTauri
    ? await call<CliResult>("ts_exec", { args, timeoutMs })
    : mockExec(args);
  if (code !== 0) throw new Error(stderr.trim() || stdout.trim() || `Tailscale exited with code ${code}`);
  return stdout;
}

async function json<T>(...args: string[]): Promise<T> {
  return isTauri ? call<T>("ts_json", { args }) : mockJson(args) as T;
}

async function run(...args: string[]): Promise<void> {
  await exec(args);
}

export const status = (): Promise<Status> => json("status", "--json");
export const prefs = (): Promise<Prefs> => json("get", "--json");
export const setPref = <K extends keyof Prefs>(name: K, value: Prefs[K]): Promise<void> =>
  run("set", `--${name}=${value}`);
export const up = (): Promise<void> => run("up");
export const down = (): Promise<void> => run("down");
export const logout = (): Promise<void> => run("logout");

let pendingLogin: Promise<string | null> | undefined;

export function login(): Promise<string | null> {
  pendingLogin ??= waitForLogin().finally(() => { pendingLogin = undefined; });
  return pendingLogin;
}

async function waitForLogin(): Promise<string | null> {
  const unlisten: Unlisten[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let id: number | undefined;
  let timedOut = false;
  let started = false;
  const earlyEvents: ProcEvent[] = [];
  const stderr: string[] = [];
  const stdout: string[] = [];

  try {
    return await new Promise<string | null>((resolve, reject) => {
      function onProc(event: ProcEvent) {
        if (id === undefined) {
          if (started) earlyEvents.push(event);
        } else if (event.id === id) {
          if ("exit" in event) {
            if (event.exit === 0) resolve(null);
            else reject(new Error(stderr.join("\n").trim() || stdout.join("\n").trim() || `Login exited with code ${event.exit}`));
          } else {
            (event.stream === "stderr" ? stderr : stdout).push(event.line);
            const url = event.line.match(/^\s*(https?:\/\/[^\s<>"']+)\s*$/i)?.[1];
            if (url) resolve(url);
          }
        }
      }

      async function start() {
        unlisten.push(await onTailscaleEvent("ts://proc", onProc));
        unlisten.push(await onTailscaleEvent("ts://notify", ({ BrowseToURL }) => {
          if (started && BrowseToURL) resolve(BrowseToURL);
        }));
        started = true;
        timer = setTimeout(() => {
          timedOut = true;
          if (isTauri && id !== undefined) void call("ts_kill", { id }).catch(() => undefined);
          reject(new Error("Timed out waiting for a Tailscale login URL"));
        }, 30_000);
        const process = isTauri ? await call<{ id: number }>("ts_spawn", { args: ["login"] }) : mockLogin();
        id = process.id;
        if (isTauri && timedOut) void call("ts_kill", { id }).catch(() => undefined);
        for (const event of earlyEvents) onProc(event);
      }

      void start().catch(reject);
    });
  } catch (error) {
    throw asError(error);
  } finally {
    clearTimeout(timer);
    await Promise.allSettled(unlisten.map(async (stop) => stop()));
  }
}

export async function accounts(): Promise<Account[]> {
  const [header, ...rows] = (await exec(["switch", "--list"])).trimEnd().split(/\r?\n/);
  const tailnetStart = header.indexOf("Tailnet");
  const accountStart = header.indexOf("Account");
  if (tailnetStart < 0 || accountStart <= tailnetStart) return [];
  return rows.filter((row) => row.trim()).map((row) => {
    const characters = [...row];
    const account = characters.slice(accountStart).join("").trim();
    const active = account.endsWith("*");
    return {
      id: characters.slice(0, tailnetStart).join("").trim(),
      tailnet: characters.slice(tailnetStart, accountStart).join("").trim(),
      account: active ? account.slice(0, -1).trimEnd() : account,
      active,
    };
  });
}

export const switchAccount = (id: string): Promise<void> => run("switch", id);
export const setExitNode = (ipOrHostOrEmpty: string): Promise<void> => setPref("exit-node", ipOrHostOrEmpty);

export async function suggestExitNode(): Promise<string | null> {
  const output = await exec(["exit-node", "suggest"]);
  return output.match(/^Suggested exit node:\s*(.+)$/m)?.[1].trim() ?? null;
}

export const netcheck = (): Promise<Netcheck> => json("netcheck", "--format=json");
export const derpMap = (): Promise<DerpMap> => json("debug", "derp-map");

const durationUnits: Record<string, number> = { h: 3_600_000, m: 60_000, s: 1_000, ms: 1, "µs": 0.001, ns: 0.000001 };

export async function ping(target: string, count: number): Promise<PingReply[]> {
  if (!Number.isSafeInteger(count) || count < 1) throw new Error("Ping count must be a positive integer");
  const output = await exec(["ping", "-c", String(count), "--until-direct=false", target], 6_000 * count + 5_000);
  return output.split(/\r?\n/).flatMap((line): PingReply[] => {
    const fields = line.match(/^pong from (.+) \(([^,)]+)(?:, \d+)?\) via (.+) in (\S+)$/);
    if (!fields) return [];
    const [, name, ip, route, duration] = fields;
    let latencyMs = 0;
    for (const [, value, unit] of duration.matchAll(/([\d.]+)(ms|µs|ns|h|m|s)/g)) {
      latencyMs += Number(value) * durationUnits[unit];
    }
    const derp = /^DERP\(([^)]+)\)$/.exec(route);
    const relay = /^peer-relay\((.+)\)$/.exec(route);
    const via: PingReply["via"] = derp ? { type: "derp", region: derp[1] }
      : relay ? { type: "peer-relay", endpoint: relay[1] }
      : /:\d+$/.test(route) ? { type: "direct", endpoint: route }
      : { type: "unknown", label: route };
    return [{ name, ip, latencyMs, via }];
  });
}

export const whois = (ip: string): Promise<Whois> => json("whois", "--json", ip);
export const serveStatus = (): Promise<ServeStatus | null> => json("serve", "status", "--json");
export const serveAdd = (target: string | number): Promise<void> => run("serve", "--bg", "--https=443", String(target));
export const serveRemove = (port: number | string = 443): Promise<void> => run("serve", `--https=${port}`, "off");
export const serveReset = (): Promise<void> => run("serve", "reset");
export const funnelAdd = (port: number): Promise<void> => run("funnel", "--bg", String(port));
export const funnelRemove = (port: number | string = 443): Promise<void> => run("funnel", `--https=${port}`, "off");

export async function fileTargets(): Promise<FileTarget[]> {
  return (await exec(["file", "cp", "--targets"])).split(/\r?\n/).flatMap((line): FileTarget[] => {
    const [ip, name, detail] = line.split("\t");
    if (!ip || !name) return [];
    const online = detail?.startsWith("unknown-status") ? null : !detail;
    return [{ ip, name, online, ...(detail && { detail }) }];
  });
}

export async function sendFiles(target: string, paths: string[]): Promise<void> {
  if (!paths.length) throw new Error("Choose at least one file to send");
  const host = target.replace(/\]:$/, "]").replace(/^([^:]+):$/, "$1");
  const destination = host.includes(":") && !host.startsWith("[") ? `[${host}]:` : `${host}:`;
  const files = paths.map((path) => path.startsWith("-") ? `./${path}` : path);
  await exec(["file", "cp", ...files, destination], 600_000);
}

export async function receiveFiles(dir: string): Promise<void> {
  await exec(["file", "get", "--conflict=rename", dir], 600_000);
}

export const lockStatus = (): Promise<LockStatus> => json("lock", "status", "--json");

export async function driveList(): Promise<DriveShare[]> {
  const [, separator, ...rows] = (await exec(["drive", "list"])).trimEnd().split(/\r?\n/);
  const columns = separator?.match(/^(-+) (-+) -+$/);
  if (!columns) return [];
  const pathStart = columns[1].length + 1;
  const asStart = pathStart + columns[2].length + 1;
  return rows.map((row) => {
    const characters = [...row];
    const as = characters.slice(asStart).join("").trim();
    return {
      name: characters.slice(0, pathStart).join("").trim(),
      path: characters.slice(pathStart, asStart).join("").trim(),
      ...(as && { as }),
    };
  });
}

export const driveShare = (name: string, path: string): Promise<void> => run("drive", "share", name, path);
export const driveUnshare = (name: string): Promise<void> => run("drive", "unshare", name);
export const version = (): Promise<Version> => json("version", "--json");
export const bugreport = async (note?: string): Promise<string> =>
  (await exec(["bugreport", ...(note ? [note] : [])])).trim();
export const dnsStatus = (): Promise<DnsStatus> => json("dns", "status", "--json");
export const metrics = (): Promise<string> => exec(["metrics", "print"]);
