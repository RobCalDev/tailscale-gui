import { useSyncExternalStore } from "react";
import { onTailscaleEvent, prefs, status } from "./client";
import type { BackendState, Notify, TailscaleSnapshot } from "./types";

const states: readonly BackendState[] = [
  "NoState", "InUseOtherUser", "NeedsLogin", "NeedsMachineAuth", "Stopped", "Starting", "Running",
];

const subscribers = new Set<() => void>();
let snapshot: TailscaleSnapshot = {
  daemon: "connecting",
  backendState: null,
  status: null,
  prefs: null,
  browseToURL: null,
  filesWaiting: false,
  health: [],
  error: null,
  refresh,
};

let listening = false;
let daemonReported = false;
let notifyState = false;
let notifyHealth = false;
let daemonError: string | null = null;
let notifyError: string | null = null;
let listenerError: string | null = null;
let readError: string | null = null;
let inFlight: Promise<void> | undefined;
let debounce: ReturnType<typeof setTimeout> | undefined;

let lastStatus = "";
let lastPrefs = "";

function update(patch: Partial<TailscaleSnapshot>) {
  // Polls mostly return what we already have: keep the old objects so nothing re-renders.
  if (patch.status) {
    const text = JSON.stringify(patch.status);
    if (text === lastStatus) delete patch.status;
    else lastStatus = text;
  }
  if (patch.prefs) {
    const text = JSON.stringify(patch.prefs);
    if (text === lastPrefs) delete patch.prefs;
    else lastPrefs = text;
  }
  if (patch.health && JSON.stringify(patch.health) === JSON.stringify(snapshot.health)) delete patch.health;
  const next = { ...snapshot, ...patch, error: daemonError ?? notifyError ?? listenerError ?? readError };
  if ((Object.keys(next) as (keyof TailscaleSnapshot)[]).every((k) => next[k] === snapshot[k])) return;
  snapshot = next;
  for (const subscriber of subscribers) subscriber();
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function readSnapshot() {
  const [nextStatus, nextPrefs] = await Promise.allSettled([status(), prefs()]);
  const patch: Partial<TailscaleSnapshot> = {};
  if (nextStatus.status === "fulfilled") {
    const current = nextStatus.value;
    patch.status = current;
    if (!notifyState) patch.backendState = current.BackendState;
    if (!notifyHealth) patch.health = current.Health ?? [];
    if (!daemonReported) patch.daemon = "up";
    if (patch.backendState === "Running") patch.browseToURL = null;
    else if (!snapshot.browseToURL && current.AuthURL && (!daemonReported || snapshot.daemon === "up")
      && current.BackendState === (patch.backendState ?? snapshot.backendState)) {
      patch.browseToURL = current.AuthURL;
    }
  } else if (!daemonReported) {
    patch.daemon = "down";
  }
  if (nextPrefs.status === "fulfilled") patch.prefs = nextPrefs.value;
  readError = nextStatus.status === "rejected" ? message(nextStatus.reason)
    : nextPrefs.status === "rejected" ? message(nextPrefs.reason) : null;
  update(patch);
}

function refresh(): Promise<void> {
  inFlight ??= readSnapshot().finally(() => { inFlight = undefined; });
  return inFlight;
}

function scheduleRefresh() {
  clearTimeout(debounce);
  debounce = setTimeout(async () => {
    await inFlight;
    await refresh();
  }, 250);
}

function onNotify(notify: Notify) {
  const patch: Partial<TailscaleSnapshot> = {};
  if (!daemonReported) patch.daemon = "up";
  const backend = notify.State == null ? undefined : states[notify.State];
  if (backend) {
    notifyState = true;
    patch.backendState = backend;
    if (backend !== snapshot.backendState) notifyError = null;
    if (backend === "Running" || backend === "Stopped") patch.browseToURL = null;
    if (backend === "NeedsLogin" || backend === "Stopped") patch.filesWaiting = false;
  }
  if (notify.LoginFinished != null) patch.browseToURL = null;
  if (notify.BrowseToURL != null) patch.browseToURL = notify.BrowseToURL || null;
  if (notify.FilesWaiting !== undefined) patch.filesWaiting = notify.FilesWaiting !== null;
  if (notify.Health != null) {
    notifyHealth = true;
    patch.health = Object.values(notify.Health.Warnings ?? {}).map(({ Text, Title }) => Text || Title);
  }
  if (notify.ErrMessage != null) notifyError = notify.ErrMessage || null;
  if (Object.keys(patch).length || notify.ErrMessage != null) update(patch);
  scheduleRefresh();
}

function start() {
  function onListenError(error: unknown) {
    listenerError = message(error);
    update({});
  }

  void onTailscaleEvent("ts://notify", onNotify).catch(onListenError);
  void onTailscaleEvent("ts://daemon", ({ connected, error }) => {
    daemonReported = true;
    daemonError = connected ? null : error ?? "Tailscale daemon is unavailable";
    if (connected) {
      update({ daemon: "up" });
      scheduleRefresh();
    } else {
      notifyState = false;
      notifyHealth = false;
      notifyError = null;
      update({ daemon: "down", browseToURL: null, filesWaiting: false });
    }
  }).catch(onListenError);
  void refresh();
  setInterval(() => { void refresh(); }, 4_000);
}

function subscribe(subscriber: () => void) {
  subscribers.add(subscriber);
  if (!listening) {
    listening = true;
    start();
  }
  return () => { subscribers.delete(subscriber); };
}

const getSnapshot = () => snapshot;

export function useTailscale(): TailscaleSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
