import type {
  Account, BackendState, CliResult, DerpMap, DnsStatus, DriveShare, LockStatus, Netcheck,
  Notify, PeerStatus, Prefs, ServeStatus, Status, TailscaleEvents, UserProfile, Version, Whois,
} from "./types";

const tailnet = "example-tailnet.ts.net";
const users: Record<number, UserProfile> = {
  1: { ID: 1, LoginName: "mira@example.test", DisplayName: "Mira Chen", ProfilePicURL: "" },
  2: { ID: 2, LoginName: "eli@example.test", DisplayName: "Eli Park", ProfilePicURL: "" },
};
const profiles: Account[] = [
  { id: "demo01", tailnet, account: users[1].LoginName, active: true },
  { id: "demo02", tailnet, account: users[2].LoginName, active: false },
];

const preferences: Prefs = {
  "accept-dns": true,
  "accept-routes": false,
  "advertise-connector": false,
  "advertise-exit-node": false,
  "advertise-routes": "",
  "auto-update": true,
  "exit-node": "",
  "exit-node-allow-lan-access": false,
  hostname: "",
  "netfilter-mode": "on",
  nickname: "",
  operator: "",
  "relay-server-port": "",
  "relay-server-static-endpoints": "",
  "report-posture": false,
  "shields-up": false,
  "snat-subnet-routes": true,
  ssh: false,
  "stateful-filtering": false,
  "update-check": true,
  webclient: false,
};

const locations = [
  [1, "nyc", "New York City", 40.7128, -74.006],
  [2, "sfo", "San Francisco", 37.7775, -122.416389],
  [3, "sin", "Singapore", 1.3521, 103.8198],
  [4, "fra", "Frankfurt", 50.1109, 8.6821],
  [8, "lhr", "London", 51.5072, 0.1276],
  [14, "ams", "Amsterdam", 52.372778, 4.893611],
] as const;
const derpMap: DerpMap = {
  Regions: Object.fromEntries(locations.map(([id, code, name, lat, lon]) => [id, {
    RegionID: id, RegionCode: code, RegionName: name, Latitude: lat, Longitude: lon,
    Nodes: [{ Name: `${id}a`, RegionID: id, HostName: `derp-${code}.example.test` }],
  }])),
};
const netcheck: Netcheck = {
  Now: "",
  UDP: true, IPv6: false, IPv4: true, IPv6CanSend: false, IPv4CanSend: true,
  OSHasIPv6: true, ICMPv4: true, MappingVariesByDestIP: false,
  UPnP: false, PMP: false, PCP: false, PreferredDERP: 4,
  RegionLatency: { 1: 92_000_000, 2: 151_000_000, 3: 173_000_000, 4: 14_000_000, 8: 29_000_000, 14: 20_000_000 },
  RegionV4Latency: {},
  RegionV6Latency: {},
  GlobalV4Counters: { "198.51.100.40:41641": 6 }, GlobalV6Counters: null,
  GlobalV4: "198.51.100.40:41641", GlobalV6: "", CaptivePortal: false,
};
netcheck.RegionV4Latency = netcheck.RegionLatency;

const devices = [
  { name: "atlas-workstation", os: "linux", region: "fra", direct: true },
  { name: "cedar-macbook", os: "macOS", region: "ams", direct: true },
  { name: "mira-iphone", os: "iOS", region: "fra" },
  { name: "eli-pixel", os: "android", region: "lhr", user: 2 },
  { name: "juniper-thinkpad", os: "windows", region: "lhr", direct: true, user: 2 },
  { name: "harbor-nas", os: "linux", region: "ams", direct: true, tag: "storage" },
  { name: "lantern-pi", os: "linux", region: "fra", direct: true, subnet: "192.168.1.0/24", tag: "router" },
  { name: "gateway-london", os: "linux", region: "lhr", exit: true, tag: "gateway" },
  { name: "gateway-california", os: "linux", region: "sfo", exit: true, tag: "gateway" },
  { name: "orchid-build", os: "linux", region: "nyc", direct: true, tag: "ci" },
  { name: "marina-api", os: "linux", region: "sin", tag: "production" },
  { name: "linen-ipad", os: "iOS", region: "nyc", offlineDays: 2 },
  { name: "spruce-surface", os: "windows", region: "sfo", offlineDays: 7, user: 2 },
  { name: "pocket-pi", os: "linux", region: "sin", offlineDays: 12 },
];
const now = Date.now();
const daysAgo = (days: number) => new Date(now - days * 86_400_000).toISOString();
const nodes: PeerStatus[] = devices.map((device, index) => {
  const ip = `100.117.42.${index + 10}`;
  const online = !device.offlineDays;
  const endpoint = device.direct ? `192.0.2.${index + 20}:41641` : "";
  return {
    ID: `demo-node-${index + 10}`, NodeID: index + 10, PublicKey: `nodekey:${(index + 10).toString(16).padStart(64, "0")}`,
    HostName: device.name, DNSName: `${device.name}.${tailnet}.`, OS: device.os,
    UserID: device.user ?? 1, TailscaleIPs: [ip], AllowedIPs: [`${ip}/32`, ...(device.subnet ? [device.subnet] : [])],
    ...(device.subnet && { PrimaryRoutes: [device.subnet] }),
    ...(device.tag && { Tags: [`tag:${device.tag}`] }),
    Addrs: index === 0 ? [endpoint] : null, CurAddr: endpoint, Relay: device.region, PeerRelay: "",
    RxBytes: (index + 3) ** 3 * 233_159, TxBytes: (index + 2) ** 3 * 171_521,
    Created: daysAgo(60 + index * 4), LastWrite: daysAgo(device.offlineDays ?? 0),
    LastSeen: daysAgo(device.offlineDays ?? 0), LastHandshake: daysAgo(device.offlineDays ?? 0),
    Online: online, ExitNode: false, ExitNodeOption: !!device.exit, Active: online,
    PeerAPIURL: [`http://${ip}:41485`], TaildropTarget: device.tag ? 6 : 1,
    NoFileSharingReason: device.tag ? "Tagged nodes cannot receive files" : "",
    InNetworkMap: true, InMagicSock: true, InEngine: online, KeyExpiry: daysAgo(-60),
  };
});
const version: Version = { majorMinorPatch: "1.102.5", short: "1.102.5", long: "1.102.5-demo", cap: 0 };
const lock: LockStatus = { SchemaVersion: "1", Enabled: false, PublicKey: "nlpub:" + "0".repeat(64), NodeKey: nodes[0].PublicKey };

let backendState: BackendState = "Running";
let authURL = "";
let filesWaiting = true;
let serveConfig: ServeStatus | null = null;
const shares = new Map<string, DriveShare>([["workbench", { name: "workbench", path: "/home/demo/Shared Workbench" }]]);

const listeners: { [K in keyof TailscaleEvents]: Set<(payload: TailscaleEvents[K]) => void> } = {
  "ts://notify": new Set(),
  "ts://daemon": new Set(),
  "ts://proc": new Set(),
};

function emit<K extends keyof TailscaleEvents>(event: K, payload: TailscaleEvents[K]) {
  for (const listener of listeners[event]) listener(payload);
}

function notify(payload: Notify = {}) {
  emit("ts://notify", payload);
}

export function mockListen<K extends keyof TailscaleEvents>(event: K, listener: (payload: TailscaleEvents[K]) => void) {
  listeners[event].add(listener);
  if (event === "ts://daemon") {
    queueMicrotask(() => {
      emit("ts://daemon", { connected: true });
      notify({ FilesWaiting: filesWaiting ? {} : null, Health: { Warnings: null } });
    });
  }
  return () => { listeners[event].delete(listener); };
}

function findNode(target: string): PeerStatus | undefined {
  const name = target.toLowerCase().replace(/\.$/, "");
  return nodes.find((node) =>
    node.HostName === name || node.DNSName.slice(0, -1) === name || node.TailscaleIPs?.includes(name));
}

function selectedExitNode() {
  const selection = preferences["exit-node"];
  const node = selection === "auto:any" ? nodes.find((peer) => peer.ExitNodeOption && peer.Online) : findNode(selection);
  return node?.ExitNodeOption ? node : undefined;
}

function readStatus(): Status {
  const running = backendState === "Running";
  const signedIn = backendState !== "NeedsLogin";
  const exitNode = running ? selectedExitNode() : undefined;
  const [self, ...peers] = nodes;
  if (running) {
    for (const peer of peers.filter((peer) => peer.Online)) {
      peer.RxBytes += 28_000 + peer.NodeID * 441;
      peer.TxBytes += 13_400 + peer.NodeID * 179;
    }
  }
  const hostName = preferences.hostname || self.HostName;
  const userID = profiles[1].active ? 2 : 1;
  return {
    Version: version.long, TUN: true, BackendState: backendState, HaveNodeKey: signedIn, AuthURL: authURL,
    TailscaleIPs: signedIn ? self.TailscaleIPs ?? null : null,
    Self: signedIn ? { ...self, HostName: hostName, DNSName: `${hostName}.${tailnet}.`, UserID: userID, Online: running } : null,
    ...(exitNode && { ExitNodeStatus: { ID: exitNode.ID, Online: exitNode.Online, TailscaleIPs: exitNode.AllowedIPs ?? [] } }),
    Health: [], MagicDNSSuffix: signedIn ? tailnet : "",
    CurrentTailnet: signedIn ? { Name: tailnet, MagicDNSSuffix: tailnet, MagicDNSEnabled: true } : null,
    CertDomains: signedIn ? [`${hostName}.${tailnet}`] : null, ExtraRecords: null, ClientVersion: null,
    Peer: running ? Object.fromEntries(peers.map((peer) => [peer.PublicKey, { ...peer, ExitNode: peer === exitNode }])) : {},
    User: signedIn ? users : {},
  };
}

function whois(target: string): Whois {
  const node = findNode(target);
  if (!node) throw new Error("No matching Tailscale node");
  return {
    Node: {
      ID: node.NodeID, StableID: node.ID, Name: node.DNSName, User: node.UserID, Key: node.PublicKey,
      KeyExpiry: node.KeyExpiry, Addresses: node.AllowedIPs?.slice(0, 1), AllowedIPs: node.AllowedIPs,
      Endpoints: node.CurAddr ? [node.CurAddr] : [], HomeDERP: locations.find(([, code]) => code === node.Relay)?.[0],
      Hostinfo: { OS: node.OS, Hostname: node.HostName }, Created: node.Created,
      Online: node.Online, ComputedName: node.HostName, ComputedNameWithHost: node.HostName, Tags: node.Tags,
    },
    UserProfile: users[node.UserID], CapMap: null,
  };
}

function dnsStatus(): DnsStatus {
  const hostName = preferences.hostname || nodes[0].HostName;
  return {
    TailscaleDNS: preferences["accept-dns"],
    CurrentTailnet: { MagicDNSEnabled: true, MagicDNSSuffix: tailnet, SelfDNSName: `${hostName}.${tailnet}` },
    SearchDomains: [tailnet], CertDomains: [`${hostName}.${tailnet}`],
    SplitDNSRoutes: { "lab.example.test.": [{ Addr: "192.0.2.53" }] },
  };
}

function table(rows: string[][], gap: number): string {
  const widths = rows[0].map((_, column) => Math.max(...rows.map((row) => [...row[column]].length)));
  return rows.map((row) => row.map((field, column) =>
    column === row.length - 1 ? field : field + " ".repeat(widths[column] + gap - [...field].length),
  ).join("")).join("\n");
}

function updateServe(command: string, args: string[]): string {
  const host = `${preferences.hostname || nodes[0].HostName}.${tailnet}:443`;
  const target = args.at(-1);
  if (target === "off" || target === "reset") {
    serveConfig = null;
  } else if (target) {
    const Proxy = /^\d+$/.test(target) ? `http://127.0.0.1:${target}` : target;
    serveConfig = {
      TCP: { 443: { HTTPS: true } }, Web: { [host]: { Handlers: { "/": { Proxy } } } },
      ...(command === "funnel" && { AllowFunnel: { [host]: true } }),
    };
  }
  notify();
  return "";
}

let nextProcessId = 0;
export function mockLogin() {
  const id = ++nextProcessId;
  authURL = "https://login.example.test/a/demo";
  backendState = "NeedsLogin";
  queueMicrotask(() => {
    emit("ts://proc", { id, stream: "stdout", line: `  ${authURL}` });
    notify({ State: 2, BrowseToURL: authURL });
    emit("ts://proc", { id, exit: 0 });
  });
  return { id };
}

function command(args: string[]): unknown {
  const [name, sub, value, ...rest] = args;
  switch (name) {
    case "status":
      return readStatus();
    case "get":
      return preferences;
    case "set": {
      const match = sub?.match(/^--([^=]+)=(.*)$/s);
      if (!match || !Object.hasOwn(preferences, match[1])) throw new Error(`Unknown preference: ${sub}`);
      const key = match[1] as keyof Prefs;
      if (key === "exit-node" && match[2] && match[2] !== "auto:any" && !findNode(match[2])?.ExitNodeOption) {
        throw new Error("No matching exit node");
      }
      Object.assign(preferences, { [key]: typeof preferences[key] === "boolean" ? match[2] === "true" : match[2] });
      notify();
      return "";
    }
    case "up":
      backendState = "Running";
      authURL = "";
      notify({ State: 6, LoginFinished: {} });
      return "";
    case "down":
      backendState = "Stopped";
      authURL = "";
      notify({ State: 4 });
      return "";
    case "logout":
      backendState = "NeedsLogin";
      authURL = "";
      notify({ State: 2 });
      return "";
    case "switch": {
      if (sub === "--list") {
        return table([["ID", "Tailnet", "Account"], ...profiles.map(({ id, tailnet, account, active }) =>
          [id, tailnet, active ? `${account}*` : account])], 2);
      }
      const selected = profiles.find((profile) => profile.id === sub || profile.account === sub);
      if (!selected) throw new Error(`No profile named ${sub}`);
      for (const profile of profiles) profile.active = profile === selected;
      notify();
      return "";
    }
    case "exit-node":
      return `Suggested exit node: ${nodes.find((peer) => peer.ExitNodeOption)?.HostName ?? ""}`;
    case "netcheck":
      return { ...netcheck, Now: new Date().toISOString() };
    case "debug":
      return derpMap;
    case "ping": {
      const node = findNode(rest.at(-1) ?? "");
      if (backendState !== "Running" || !node?.Online) throw new Error("No reply from this Tailscale node");
      return Array.from({ length: Number(value) }, (_, index) =>
        `pong from ${node.HostName} (${node.TailscaleIPs?.[0]}) via ${index > 0 && node.CurAddr ? node.CurAddr : `DERP(${node.Relay})`} in ${index > 0 && node.CurAddr ? 9 + index : 28 + index}ms`,
      ).join("\n");
    }
    case "whois":
      return whois(value);
    case "serve":
    case "funnel":
      return sub === "status" ? serveConfig : updateServe(name, args);
    case "file":
      if (sub === "get") {
        filesWaiting = false;
        notify({ FilesWaiting: null });
      }
      if (value !== "--targets") return "";
      return nodes.slice(1).filter((peer) => !peer.Tags).map((peer) =>
        `${peer.TailscaleIPs?.[0]}\t${peer.HostName}${peer.Online ? "" : "\toffline; last seen days ago"}`,
      ).join("\n");
    case "lock":
      return lock;
    case "drive":
      if (sub === "list") {
        const rows = [...shares.values()];
        const nameWidth = Math.max(4, ...rows.map((row) => row.name.length));
        const pathWidth = Math.max(4, ...rows.map((row) => row.path.length));
        return table([["name", "path", "as"], ["-".repeat(nameWidth), "-".repeat(pathWidth), "--"],
          ...rows.map(({ name, path, as }) => [name, path, as ?? ""])], 1);
      }
      if (sub === "share") shares.set(value, { name: value, path: rest[0] });
      if (sub === "unshare") shares.delete(value);
      notify();
      return "";
    case "version":
      return version;
    case "bugreport":
      return "BUG-DEMO-00000000";
    case "dns":
      return dnsStatus();
    case "metrics":
      return `# TYPE tailscaled_inbound_bytes_total counter\ntailscaled_inbound_bytes_total ${nodes.reduce((total, node) => total + node.RxBytes, 0)}\n`;
    default:
      throw new Error(`Unsupported mock command: ${args.join(" ")}`);
  }
}

export function mockExec(args: string[]): CliResult {
  try {
    const output = command(args);
    return { code: 0, stdout: typeof output === "string" ? output : "", stderr: "" };
  } catch (error) {
    return { code: 1, stdout: "", stderr: error instanceof Error ? error.message : String(error) };
  }
}

export function mockJson(args: string[]): unknown {
  return structuredClone(command(args));
}
