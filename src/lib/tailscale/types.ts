export type BackendState =
  | "NoState"
  | "InUseOtherUser"
  | "NeedsLogin"
  | "NeedsMachineAuth"
  | "Stopped"
  | "Starting"
  | "Running";

export interface UserProfile {
  ID: number;
  LoginName: string;
  DisplayName: string;
  ProfilePicURL: string;
}

export interface PeerStatus {
  ID: string;
  NodeID: number;
  PublicKey: string;
  HostName: string;
  DNSName: string;
  OS: string;
  UserID: number;
  TailscaleIPs: string[] | null;
  AllowedIPs?: string[];
  PrimaryRoutes?: string[];
  Tags?: string[];
  Addrs: string[] | null;
  CurAddr: string;
  Relay: string;
  PeerRelay: string;
  RxBytes: number;
  TxBytes: number;
  Created: string;
  LastWrite: string;
  LastSeen: string;
  LastHandshake: string;
  Online: boolean;
  ExitNode: boolean;
  ExitNodeOption: boolean;
  Active: boolean;
  PeerAPIURL: string[] | null;
  TaildropTarget: number;
  NoFileSharingReason: string;
  Capabilities?: string[];
  CapMap?: Record<string, unknown[] | null>;
  InNetworkMap: boolean;
  InMagicSock: boolean;
  InEngine: boolean;
  KeyExpiry?: string;
  Expired?: boolean;
}

export interface Status {
  Version: string;
  TUN: boolean;
  BackendState: BackendState;
  HaveNodeKey?: boolean;
  AuthURL: string;
  TailscaleIPs: string[] | null;
  Self: PeerStatus | null;
  ExitNodeStatus?: { ID: string; Online: boolean; TailscaleIPs: string[] };
  Health: string[] | null;
  MagicDNSSuffix: string;
  CurrentTailnet: { Name: string; MagicDNSSuffix: string; MagicDNSEnabled: boolean } | null;
  CertDomains: string[] | null;
  ExtraRecords: { Name: string; Type?: string; Value: string }[] | null;
  Peer: Record<string, PeerStatus> | null;
  User: Record<string, UserProfile> | null;
  ClientVersion: { RunningLatest: boolean; LatestVersion?: string; UrgentSecurityUpdate?: boolean } | null;
}

export interface Prefs {
  "accept-dns": boolean;
  "accept-routes": boolean;
  "advertise-connector": boolean;
  "advertise-exit-node": boolean;
  "advertise-routes": string;
  "auto-update": boolean;
  "exit-node": string;
  "exit-node-allow-lan-access": boolean;
  hostname: string;
  "netfilter-mode": string;
  nickname: string;
  operator: string;
  "relay-server-port": string;
  "relay-server-static-endpoints": string;
  "report-posture": boolean;
  "shields-up": boolean;
  "snat-subnet-routes": boolean;
  ssh: boolean;
  "stateful-filtering": boolean;
  "update-check": boolean;
  webclient: boolean;
}

export interface DerpNode {
  Name: string;
  RegionID: number;
  HostName: string;
  IPv4?: string;
  IPv6?: string;
  STUNOnly?: boolean;
  CanPort80?: boolean;
}

export interface DerpRegion {
  RegionID: number;
  RegionCode: string;
  RegionName: string;
  Latitude?: number;
  Longitude?: number;
  Nodes: DerpNode[];
}

export interface DerpMap {
  Regions: Record<string, DerpRegion>;
}

export interface Netcheck {
  Now: string;
  UDP: boolean;
  IPv6: boolean;
  IPv4: boolean;
  IPv6CanSend: boolean;
  IPv4CanSend: boolean;
  OSHasIPv6: boolean;
  ICMPv4: boolean;
  MappingVariesByDestIP: boolean | null;
  UPnP: boolean | null;
  PMP: boolean | null;
  PCP: boolean | null;
  PreferredDERP: number;
  RegionLatency: Record<string, number>;
  RegionV4Latency: Record<string, number>;
  RegionV6Latency: Record<string, number>;
  GlobalV4Counters: Record<string, number> | null;
  GlobalV6Counters: Record<string, number> | null;
  GlobalV4: string;
  GlobalV6: string;
  CaptivePortal: boolean | null;
}

export interface Whois {
  Node: {
    ID: number;
    StableID: string;
    Name: string;
    User: number;
    Key: string;
    KeyExpiry?: string;
    DiscoKey?: string;
    Addresses?: string[];
    AllowedIPs?: string[];
    Endpoints?: string[];
    HomeDERP?: number;
    Hostinfo?: {
      OS?: string;
      Hostname?: string;
      Services?: { Proto: string; Port: number; Description?: string }[];
    };
    Created?: string;
    Cap?: number;
    Tags?: string[];
    Online?: boolean;
    ComputedName?: string;
    ComputedNameWithHost?: string;
  };
  UserProfile: UserProfile;
  CapMap: Record<string, unknown[] | null> | null;
}

export interface ServeStatus {
  TCP?: Record<string, { HTTPS?: boolean; HTTP?: boolean; TCPForward?: string; TerminateTLS?: string; ProxyProtocol?: number }>;
  Web?: Record<string, { Handlers: Record<string, { Proxy?: string; Path?: string; Text?: string }> }>;
  AllowFunnel?: Record<string, boolean>;
  Foreground?: Record<string, ServeStatus>;
}

export interface LockStatus {
  SchemaVersion: string;
  Enabled: boolean;
  PublicKey: string;
  NodeKey?: string;
}

export interface DnsStatus {
  TailscaleDNS: boolean;
  CurrentTailnet?: { MagicDNSEnabled: boolean; MagicDNSSuffix: string; SelfDNSName: string };
  Resolvers?: DnsResolver[];
  SplitDNSRoutes?: Record<string, DnsResolver[] | null>;
  SearchDomains?: string[];
  CertDomains?: string[];
  ExitNodeFilteredSet?: string[];
  SystemDNSError?: string;
}

interface DnsResolver {
  Addr: string;
  BootstrapResolution?: string[];
}

export interface Version {
  majorMinorPatch: string;
  short: string;
  long: string;
  cap: number;
}

export interface Account {
  id: string;
  tailnet: string;
  account: string;
  active: boolean;
}

export interface FileTarget {
  ip: string;
  name: string;
  online: boolean | null;
  detail?: string;
}

export interface DriveShare {
  name: string;
  path: string;
  as?: string;
}

export interface PingReply {
  name: string;
  ip: string;
  latencyMs: number;
  via:
    | { type: "derp"; region: string }
    | { type: "direct" | "peer-relay"; endpoint: string }
    | { type: "unknown"; label: string };
}

export interface Notify {
  State?: number | null;
  BrowseToURL?: string | null;
  LoginFinished?: Record<string, never> | null;
  FilesWaiting?: Record<string, never> | null;
  Health?: { Warnings: Record<string, { Title: string; Text: string }> | null } | null;
  ErrMessage?: string | null;
}

export interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

export type ProcEvent =
  | { id: number; stream: "stdout" | "stderr"; line: string }
  | { id: number; exit: number };

export interface TailscaleEvents {
  "ts://notify": Notify;
  "ts://daemon": { connected: boolean; error?: string };
  "ts://proc": ProcEvent;
}

export interface TailscaleSnapshot {
  daemon: "connecting" | "up" | "down";
  backendState: BackendState | null;
  status: Status | null;
  prefs: Prefs | null;
  browseToURL: string | null;
  filesWaiting: boolean;
  health: string[];
  error: string | null;
  refresh(): Promise<void>;
}
