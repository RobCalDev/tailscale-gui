export type * from "./types";
export {
  status, prefs, setPref, up, down, login, logout, accounts, switchAccount, setExitNode, suggestExitNode,
  netcheck, derpMap, ping, whois, serveStatus, serveAdd, serveRemove, serveReset, funnelAdd, funnelRemove,
  fileTargets, sendFiles, receiveFiles, lockStatus, driveList, driveShare, driveUnshare, version, bugreport,
  dnsStatus, metrics,
} from "./client";
export { useTailscale } from "./store";
