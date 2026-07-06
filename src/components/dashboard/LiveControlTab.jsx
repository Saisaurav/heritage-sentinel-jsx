import { useCallback, useEffect, useRef, useState } from "react";
import {
  Play, Pause, Square, RotateCw, Wifi, WifiOff, BatteryMedium,
  Camera, CheckCircle2, Circle, AlertTriangle, Loader2, Upload, XCircle,
  Trash2,
} from "lucide-react";
import { useTourStore } from "@/lib/tour-store.jsx";
import { relayRobotCommand } from "@/lib/api.js";
/* ----------------------------- Configuration ----------------------------- */

const API_BASE =
  (typeof window !== "undefined" && (window ).__SENTINEL_API__) ||
  "http://localhost:5000";
const POLL_MS = 2000;
const SESSION_KEY = "sentinel.session_id";

/* ----------------------------- Types ----------------------------- */

/* ----------------------------- Mock fallback ----------------------------- */
/* If the Flask backend isn't reachable, drive a local simulation so the
   dashboard is fully usable on the touchscreen for dry runs. */

function makeMockSession(id) {
  const names = [
    "Entrance Hall", "Dinosaur Gallery A", "Dinosaur Gallery B",
    "Marine Life", "Mineralogy", "Ancient Egypt", "Roman Antiquities",
    "Medieval Arms", "Renaissance Art", "Modern Wing", "Observatory", "Exit Foyer",
  ];
  return {
    session_id: id,
    started_at: Date.now(),
    paused: false,
    current_index: 0,
    waypoints: names.map((n, i) => ({
      id: `wp_${String(i + 1).padStart(2, "0")}`,
      name: n,
      status: "pending",
      images_captured: 0,
      images_total: 30 + ((i * 7) % 20),
      images_uploaded: 0,
    })),
    connection: { online: true, rssi: -52 },
    battery: 92,
    camera: "ready",
    events: [{
      id: crypto.randomUUID(), ts: Date.now(), level: "info",
      msg: `Started session ${id}`,
    }],
  };
}

function tickMock(s) {
  if (s.paused) return s;
  const wps = s.waypoints.map((w) => ({ ...w }));
  const events = [...s.events];
  const push = (level, msg) =>
    events.push({ id: crypto.randomUUID(), ts: Date.now(), level, msg });

  let idx = s.current_index;
  if (idx >= wps.length) return s;
  const w = wps[idx];
  if (w.status === "pending") {
    w.status = "in_progress";
    push("info", `Arrived at ${w.id} (${w.name})`);
    w.status = "capturing";
  }
  if (w.status === "capturing" || w.status === "in_progress") {
    const step = Math.min(3, w.images_total - w.images_captured);
    w.images_captured += step;
    const seq = String(w.images_captured).padStart(4, "0");
    push("info", `Captured image ${seq}.jpg`);
    if (Math.random() < 0.15) {
      push("warning", `Upload slow for ${seq}.jpg, retrying...`);
    }
    w.images_uploaded = Math.max(0, w.images_captured - 2);
    if (w.images_captured >= w.images_total) {
      w.images_uploaded = w.images_total;
      w.status = "processing";
      push("info", `Completed uploads for ${w.id}. Sending to Hugin for stitching...`);
    }
  } else if (w.status === "processing") {
    w.status = "done";
    push("success", `Hugin stitching complete for ${w.id}`);
    idx += 1;
  }
  const battery = Math.max(5, (s.battery ?? 100) - 0.2);
  return {
    ...s,
    waypoints: wps,
    current_index: idx,
    events: events.slice(-200),
    battery,
    camera: w.status === "capturing" ? "capturing" : "ready",
  };
}

/* ----------------------------- API client ----------------------------- */

async function apiStart(waypoints = [], tourId = "tour_001") {
  const r = await fetch(`${API_BASE}/session/start`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ waypoints, tour_id: tourId }),
  });
  if (!r.ok) throw new Error(`start ${r.status}`);
  return r.json();
}
async function apiEnd(id) {
  const r = await fetch(`${API_BASE}/session/end`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ session_id: id }),
  });
  if (!r.ok) throw new Error(`end ${r.status}`);
}
async function apiStatus(id) {
  const r = await fetch(`${API_BASE}/session/status/${encodeURIComponent(id)}`);
  if (!r.ok) throw new Error(`status ${r.status}`);
  return r.json();
}
async function apiPause(id, paused) {
  await fetch(`${API_BASE}/session/${paused ? "pause" : "resume"}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ session_id: id }),
  }).catch(() => {});
}

/* ----------------------------- Helpers ----------------------------- */

function fmtElapsed(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(h)}:${pad(m)}:${pad(sec)}`;
}

function fmtTime(ts) {
  const d = new Date(ts);
  return d.toTimeString().slice(0, 8);
}

/* ----------------------------- Component ----------------------------- */

export function LiveControlTab({ tourId, onTourIdChange }) {
  const [sessionId, setSessionId] = useState(null);
  const [status, setStatus] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const [confirmStop, setConfirmStop] = useState(false);
  const [connError, setConnError] = useState(null);
  const [uploadAlert, setUploadAlert] = useState(null);
  const [usingMock, setUsingMock] = useState(false);
  const mockRef = useRef(null);
  const { tour } = useTourStore();

  const TOUR_KEY = "sentinel.tour_id";
  const [tourIdInput, setTourIdInput] = useState(() =>
    tourId || (typeof window !== "undefined" && localStorage.getItem(TOUR_KEY)) || "tour_001"
  );
  const activeTourId = status?.tour_id ?? tourIdInput;

  useEffect(() => {
    if (tourId && tourId !== tourIdInput) {
      setTourIdInput(tourId);
    }
  }, [tourId, tourIdInput]);

  const updateTourId = useCallback((nextTourId) => {
    setTourIdInput(nextTourId);
    if (typeof window !== "undefined") {
      localStorage.setItem(TOUR_KEY, nextTourId);
    }
    if (onTourIdChange) {
      onTourIdChange(nextTourId);
    }
  }, [onTourIdChange]);

  const logRef = useRef(null);
const seenWaypointStatusRef = useRef(new Map());

useEffect(() => {
  const el = logRef.current;
  if (!el) return;
  // Keep log scrolled to the bottom when new events arrive,
  // while letting the parent container handle overflow with a scrollbar.
  el.scrollTop = el.scrollHeight;
}, [status?.events?.length]);

useEffect(() => {
  if (!status?.waypoints) return;
  const nextStatuses = new Map();
  let events = status.events ? [...status.events] : [];
  let shouldUpdate = false;

  for (const wp of status.waypoints) {
    const prevStatus = seenWaypointStatusRef.current.get(wp.id);
    if (prevStatus !== wp.status) {
      if ((prevStatus === "capturing" || prevStatus === "in_progress") && wp.status === "processing") {
        events.push({
          id: crypto.randomUUID(),
          ts: Date.now(),
          level: "info",
          msg: `Waypoint ${wp.id} sent to Hugin for stitching`,
        });
        shouldUpdate = true;
      }
      if (prevStatus === "processing" && (wp.status === "done" || wp.status === "complete" || wp.status === "uploaded")) {
        events.push({
          id: crypto.randomUUID(),
          ts: Date.now(),
          level: "success",
          msg: `Hugin stitching complete for ${wp.id}`,
        });
        shouldUpdate = true;
      }
    }
    nextStatuses.set(wp.id, wp.status);
  }

  if (shouldUpdate) {
    setStatus((prev) => ({ ...prev, events: events.slice(-200) }));
  }
  seenWaypointStatusRef.current = nextStatuses;
}, [status?.waypoints]);
  /* Restore session id across reloads */
  useEffect(() => {
    const stored = typeof window !== "undefined" ? localStorage.getItem(SESSION_KEY) : null;
    if (stored) setSessionId(stored);
  }, []);

  /* Elapsed clock */
  useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(i);
  }, []);

  /* Polling loop */
  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    const poll = async () => {
      try {
        if (usingMock && mockRef.current) {
          mockRef.current = tickMock(mockRef.current);
          if (!cancelled) {
            setStatus({ ...mockRef.current });
            setConnError(null);
          }
          return;
        }
        const s = await apiStatus(sessionId);
        if (cancelled) return;
        setStatus(s);
        setConnError(null);
        if (s.last_error) setUploadAlert(s.last_error);
      } catch (e) {
        if (cancelled) return;
        // Fall back to mock if backend unreachable and we have no real status yet
        if (!status && !usingMock) {
          const m = makeMockSession(sessionId);
          mockRef.current = m;
          setStatus(m);
          setUsingMock(true);
          setConnError("Backend unreachable — running in offline demo mode.");
        } else {
          setConnError(`Connection lost: ${e?.message ?? "unknown"}`);
        }
      }
    };
    poll();
    const i = setInterval(poll, POLL_MS);
    return () => { cancelled = true; clearInterval(i); };
  }, [sessionId, usingMock]);

  const elapsedMs = status ? now - status.started_at : 0;

  const startScan = useCallback(async () => {
    try {
      localStorage.setItem(TOUR_KEY, tourIdInput);
      const { session_id } = await apiStart(tour.waypoints, tourIdInput);

      await relayRobotCommand({
        type: "START_PANORAMA_SCAN",
        session_id,
        tour_id: tourIdInput,
        waypoint_ids: (tour.waypoints ?? []).map((w) => w.id),
      });
      localStorage.setItem(SESSION_KEY, session_id);
      setUsingMock(false);
      mockRef.current = null;
      setStatus(null);
      setSessionId(session_id);
      setConnError(null);
    } catch (e) {
      const id = `run_${new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14)}`;
      const m = makeMockSession(id);
      mockRef.current = m;
      localStorage.setItem(SESSION_KEY, id);
      setUsingMock(true);
      setStatus(m);
      setSessionId(id);
      setConnError(`Backend unreachable — running in offline demo mode. ${e?.message ?? ""}`.trim());
    }
  }, [tour, tourIdInput]);

  const stopScan = useCallback(async () => {
    if (!sessionId) return;
    try {
      await relayRobotCommand({ type: "STOP" });
    } catch {
      // Best-effort relay; session cleanup should still proceed.
    }
    try { await apiEnd(sessionId); } catch { /* ignore */ }
    localStorage.removeItem(SESSION_KEY);
    setSessionId(null);
    setStatus(null);
    setConfirmStop(false);
    setUsingMock(false);
    mockRef.current = null;
  }, [sessionId]);

  const togglePause = useCallback(async () => {
    if (!sessionId || !status) return;
    const next = !status.paused;
    if (usingMock && mockRef.current) {
      mockRef.current = { ...mockRef.current, paused: next };
      setStatus({ ...mockRef.current });
    } else {
      await apiPause(sessionId, next);
    }
  }, [sessionId, status, usingMock]);

  const active = !!sessionId && !!status;
  const paused = !!status?.paused;
  const currentWp = status?.waypoints[status.current_index];
const completed = !!status?.waypoints?.length &&
  status.waypoints.every(w => w.status === "done" || w.status === "complete" || w.status === "uploaded");

  return (
 <div className="flex h-full min-h-0 flex-1 flex-col gap-3">
        {/* Telemetry pills */}
        <div className="flex items-center justify-end gap-2">
          <ConnectionPill online={status?.connection.online ?? false} />
          <BatteryPill level={status?.battery} />
          <CameraPill state={status?.camera ?? "ready"} />
        </div>
        {connError && (
          <Banner level="warning" message={connError} onDismiss={() => setConnError(null)} />
        )}
        {uploadAlert && (
          <Banner
            level="error"
            message={uploadAlert}
            actionLabel="Retry"
            onAction={() => setUploadAlert(null)}
            onDismiss={() => setUploadAlert(null)}
          />
        )}

        {/* Main grid */}
        <div className="grid h-full min-h-0 flex-1 grid-cols-12 gap-3 overflow-hidden">

          {/* Left: Controls + current waypoint */}
          <section className="col-span-12 flex min-h-0 flex-col gap-3 lg:col-span-4">
            <div className="rounded-lg border border-border bg-card p-4">
              <div className="mb-3 flex items-baseline justify-between">
                <span className="text-xs uppercase tracking-wider text-muted-foreground">Session</span>
                <span className="font-mono text-xs text-muted-foreground">
                  {sessionId ?? "—"}
                </span>
              </div>
              <div className="mb-3">
                <label className="mb-1 block text-[11px] uppercase tracking-wider text-muted-foreground">Tour ID</label>
                {active ? (
                  <span className="font-mono text-sm text-foreground">{activeTourId}</span>
                ) : (
                  <input
                    value={tourIdInput}
                    onChange={(e) => updateTourId(e.target.value.trim())}
                    onBlur={() => onTourIdChange?.(tourIdInput)}
                    placeholder="tour_001"
                    className="w-full rounded-md border border-input bg-background px-2 py-1.5 font-mono text-sm"
                  />
                )}
              </div>
              <div className="mb-4 flex items-end justify-between">
                <div>
                  <div className="text-xs uppercase tracking-wider text-muted-foreground">Elapsed</div>
                  <div className="font-mono text-4xl font-semibold tabular-nums">
                    {active ? fmtElapsed(elapsedMs) : "00:00:00"}
                  </div>
                </div>
                <StatusBadge
                  tone={completed ? "success" : active ? (paused ? "warning" : "success") : "pending"}
                  label={completed ? "Done" : active ? (paused ? "Paused" : "Running") : "Idle"}
                />
              </div>

              {completed ? (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-center gap-2 rounded-md border border-status-success/50 bg-status-success/15 px-4 py-3 text-sm font-semibold text-status-success">
                    <CheckCircle2 className="h-5 w-5" />
                    All panoramas captured — session complete
                  </div>
                  <button
                    onClick={stopScan}
                    className="flex h-12 w-full items-center justify-center gap-2 rounded-md border border-border bg-background text-sm font-semibold hover:bg-accent"
                  >
                    Clear &amp; Start New Scan
                  </button>
                </div>
              ) : !active ? (
                <button
                  onClick={startScan}
                  className="flex h-20 w-full items-center justify-center gap-3 rounded-md bg-status-success text-status-success-foreground text-xl font-semibold transition active:scale-[0.98]"
                >
                  <Play className="h-7 w-7" strokeWidth={2.5} />
                  Start Scan
                </button>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={togglePause}
                    className="flex h-16 items-center justify-center gap-2 rounded-md bg-status-warning text-status-warning-foreground text-base font-semibold transition active:scale-[0.98]"
                  >
                    {paused ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
                    {paused ? "Resume" : "Pause"}
                  </button>
                  <button
                    onClick={() => setConfirmStop(true)}
                    className="flex h-16 items-center justify-center gap-2 rounded-md bg-status-error text-status-error-foreground text-base font-semibold transition active:scale-[0.98]"
                  >
                    <Square className="h-5 w-5" />
                    Stop / Abort
                  </button>
                </div>
              )}
            </div>

            {/* Current waypoint */}
            <div className="min-h-0 flex-1 rounded-lg border border-border bg-card p-4">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs uppercase tracking-wider text-muted-foreground">Current Waypoint</span>
                {status && (
                  <span className="text-xs text-muted-foreground">
                    Waypoint {Math.min(status.current_index + 1, status.waypoints.length)} of {status.waypoints.length}
                  </span>
                )}
              </div>
              {currentWp ? (
                <>
                  <div className="font-display mb-1 text-3xl font-semibold tracking-tight">{currentWp.name}</div>
                  <div className="mb-4 font-mono text-xs text-muted-foreground">{currentWp.id}</div>

                  <div className="mb-2 flex items-end justify-between">
                    <span className="text-xs uppercase tracking-wider text-muted-foreground">Images sent</span>
                    <span className="font-mono text-lg tabular-nums">
                      {currentWp.images_uploaded} <span className="text-muted-foreground">/ {currentWp.images_total}</span>
                    </span>
                  </div>
                  <ProgressBar
                    value={currentWp.images_uploaded}
                    max={currentWp.images_total}
                    tone={currentWp.status === "failed" ? "error" : "success"}
                  />
                  <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
                    <span>Captured: <span className="font-mono text-foreground">{currentWp.images_captured}</span></span>
                    <StatusBadge tone={toneFor(currentWp.status)} label={prettyStatus(currentWp.status)} />
                  </div>

                  <div className="mt-4 border-t border-border pt-3">
                    <div className="mb-2 flex items-end justify-between">
                      <span className="text-xs uppercase tracking-wider text-muted-foreground">Run progress</span>
                      <span className="font-mono text-xs tabular-nums">
                        {status.waypoints.filter(w => w.status === "done").length} / {status.waypoints.length}
                      </span>
                    </div>
                    <ProgressBar
                      value={status.waypoints.filter(w => w.status === "done").length}
                      max={status.waypoints.length}
                      tone="info"
                    />
                  </div>
                </>
              ) : (
                <div className="flex h-40 items-center justify-center text-sm text-muted-foreground">
                  No active session. Press <span className="mx-1 font-semibold text-foreground">Start Scan</span> to begin.
                </div>
              )}
            </div>
          </section>

          {/* Middle: Waypoint list */}
          <section className="col-span-12 flex min-h-0 flex-col rounded-lg border border-border bg-card lg:col-span-4">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <span className="text-xs uppercase tracking-wider text-muted-foreground">Route</span>
              <span className="text-xs text-muted-foreground">
                {status?.waypoints.length ?? 0} waypoints
              </span>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {status?.waypoints.length ? (
                <ol className="divide-y divide-border">
                  {status.waypoints.map((w, i) => (
                    <WaypointRow
                      key={w.id}
                      index={i}
                      wp={w}
                      active={i === status.current_index}
                    />
                  ))}
                </ol>
              ) : (
                <div className="flex h-full items-center justify-center p-6 text-sm text-muted-foreground">
                  Route will populate when a session starts.
                </div>
              )}
            </div>
          </section>

          {/* Right: Live log */}


<section className="col-span-12 flex min-h-0 flex-col rounded-lg border border-border bg-card lg:col-span-4 overflow-hidden">
  <div className="flex items-center justify-between border-b border-border px-4 py-3">
      <span className="text-xs uppercase tracking-wider text-muted-foreground">
      Live Status Feed
    </span>
    <div className="flex items-center gap-2">
      <span className="text-xs text-muted-foreground">
        {status?.events.length ?? 0} events
      </span>
      <button
        onClick={() => setStatus((prev) => prev ? { ...prev, events: [] } : prev)}
        className="flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-semibold hover:bg-accent"
      >
        <Trash2 className="h-3.5 w-3.5" /> Clear
      </button>
    </div>
  </div>

  <div
    ref={logRef}
    className="min-h-0 flex-1 overflow-y-auto"
    style={{ maxHeight: "80vh" }}
  >
    <LogPanel events={status?.events ?? []} />
  </div>
</section>
        </div>

      {/* Stop confirmation */}
      {confirmStop && (
        <ConfirmDialog
          title="Abort current scan?"
          body="The robot will stop immediately. Captured images already uploaded are kept; in-progress uploads may be lost."
          confirmLabel="Yes, stop now"
          cancelLabel="Cancel"
          onCancel={() => setConfirmStop(false)}
          onConfirm={stopScan}
        />
      )}
    </div>
  );
}

/* ----------------------------- UI pieces ----------------------------- */

function ConnectionPill({ online }) {
  return (
    <div
      className={[
        "flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium",
        online
          ? "border-status-success/40 bg-status-success/10 text-status-success"
          : "border-status-error/40 bg-status-error/10 text-status-error",
      ].join(" ")}
    >
      {online ? <Wifi className="h-4 w-4" /> : <WifiOff className="h-4 w-4" />}
      {online ? "Linked" : "Offline"}
    </div>
  );
}

function BatteryPill({ level }) {
  const v = level ?? 0;
  const tone = v > 40 ? "success" : v > 15 ? "warning" : "error";
  const color =
    tone === "success" ? "border-status-success/40 bg-status-success/10 text-status-success"
      : tone === "warning" ? "border-status-warning/40 bg-status-warning/10 text-status-warning"
        : "border-status-error/40 bg-status-error/10 text-status-error";
  return (
    <div className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium ${color}`}>
      <BatteryMedium className="h-4 w-4" />
      {level == null ? "—" : `${Math.round(v)}%`}
    </div>
  );
}
function CameraPill({ state }) {
  const map = {
    ready: {
      c: "border-status-success/40 bg-status-success/10 text-status-success",
      label: "Camera Ready",
    },
    capturing: {
      c: "border-status-warning/40 bg-status-warning/10 text-status-warning",
      label: "Capturing",
    },
    processing: {
      c: "border-status-info/40 bg-status-info/10 text-status-info",
      label: "Processing",
    },
    error: {
      c: "border-status-error/40 bg-status-error/10 text-status-error",
      label: "Camera Error",
    },
  };

  const m = map[state] ?? map.ready;

  return (
    <span className={`rounded-full border px-2 py-1 text-xs ${m.c}`}>
      {m.label}
    </span>
  );
}

function ProgressBar({
  value, max, tone = "info",
}) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  const bg = {
    info: "bg-status-info",
    success: "bg-status-success",
    warning: "bg-status-warning",
    error: "bg-status-error",
  }[tone];
  return (
    <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
      <div className={`h-full ${bg} transition-all duration-300`} style={{ width: `${pct}%` }} />
    </div>
  );
}

function StatusBadge({ tone, label }


) {
  const c = {
    success: "border-status-success/40 bg-status-success/10 text-status-success",
    warning: "border-status-warning/40 bg-status-warning/10 text-status-warning",
    error: "border-status-error/40 bg-status-error/10 text-status-error",
    info: "border-status-info/40 bg-status-info/10 text-status-info",
    pending: "border-border bg-muted/40 text-muted-foreground",
  }[tone];
  return (
    <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium ${c}`}>
      {label}
    </span>
  );
}

function toneFor(s) {
  switch (s) {
    case "done":
    case "complete":
    case "uploaded":
      return "success";
    case "processing":
      return "info";
    case "in_progress":
    case "capturing":
      return "warning";
    case "failed":
      return "error";
    default:
      return "pending";
  }
}
function prettyStatus(s) {
  return ({
    pending: "Pending",
    in_progress: "In progress",
    capturing: "Uploading",
    processing: "Stitching",
    uploaded: "Uploaded",
    done: "Done",
    complete: "Done",
    failed: "Failed",
  } )[s];
}

function WaypointRow({ wp, index, active }) {
  const Icon = wp.status === "done" || wp.status === "complete" || wp.status === "uploaded" ? CheckCircle2
    : wp.status === "failed" ? XCircle
      : wp.status === "processing" ? Upload
        : wp.status === "capturing" || wp.status === "in_progress" ? Loader2
          : Circle;
  const iconColor = wp.status === "done" || wp.status === "complete" || wp.status === "uploaded" ? "text-status-success"
    : wp.status === "failed" ? "text-status-error"
      : wp.status === "processing" ? "text-status-info"
        : wp.status === "capturing" || wp.status === "in_progress" ? "text-status-warning"
          : "text-muted-foreground";
  const spin = wp.status === "capturing" || wp.status === "in_progress" ? "animate-spin" : "";
  return (
    <li
      className={[
        "flex items-center gap-3 px-4 py-3 transition",
        active ? "bg-primary/10" : "",
      ].join(" ")}
    >
      <div className="flex w-6 justify-center font-mono text-xs text-muted-foreground tabular-nums">
        {String(index + 1).padStart(2, "0")}
      </div>
      <Icon className={`h-5 w-5 shrink-0 ${iconColor} ${spin}`} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{wp.name}</div>
        <div className="font-mono text-[11px] text-muted-foreground">
          {wp.id} · {wp.images_uploaded}/{wp.images_total} sent
        </div>
      </div>
      <StatusBadge tone={toneFor(wp.status)} label={prettyStatus(wp.status)} />
    </li>
  );
}

function LogPanel({ events }) {
  return (
    <div className="px-3 py-2 font-mono text-[12px] leading-relaxed">
      {events.length === 0 ? (
        <div className="text-muted-foreground">No events yet.</div>
      ) : (
        events.map((event, idx) => {
          const isLast = idx === events.length - 1;
          return (
            <div
              key={event.id}
              className={[
                "grid grid-cols-[72px_56px_1fr] gap-3 border-b border-border/30 py-2 last:border-b-0",
                isLast ? "bg-primary/10" : "",
              ].join(" ")}
            >
              <span className="tabular-nums text-muted-foreground">{fmtTime(event.ts)}</span>

              <span
                className={
                  event.level === "error"
                    ? "text-status-error"
                    : event.level === "warning"
                      ? "text-status-warning"
                      : event.level === "success"
                        ? "text-status-success"
                        : "text-status-info"
                }
              >
                {event.level.toUpperCase()}
              </span>

              <span className="break-words">{event.msg}</span>
            </div>
          );
        })
      )}
    </div>
  );
}

function Banner({
  level, message, actionLabel, onAction, onDismiss,
}





) {
  const c = level === "error"
    ? "border-status-error/50 bg-status-error/15 text-status-error"
    : "border-status-warning/50 bg-status-warning/15 text-status-warning";
  return (
    <div className={`flex items-center gap-3 rounded-md border px-4 py-3 ${c}`}>
      <AlertTriangle className="h-5 w-5 shrink-0" />
      <div className="flex-1 text-sm font-medium">{message}</div>
      {actionLabel && onAction && (
        <button
          onClick={onAction}
          className="flex items-center gap-1.5 rounded-md border border-current bg-background/20 px-3 py-1.5 text-xs font-semibold"
        >
          <RotateCw className="h-3.5 w-3.5" />
          {actionLabel}
        </button>
      )}
      {onDismiss && (
        <button onClick={onDismiss} className="rounded-md px-2 py-1 text-xs opacity-80 hover:opacity-100">
          Dismiss
        </button>
      )}
    </div>
  );
}

function ConfirmDialog({
  title, body, confirmLabel, cancelLabel, onConfirm, onCancel,
}


) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-md rounded-lg border border-border bg-card p-5 shadow-2xl">
        <div className="mb-2 flex items-center gap-2">
          <AlertTriangle className="h-5 w-5 text-status-error" />
          <h2 className="text-lg font-semibold">{title}</h2>
        </div>
        <p className="mb-5 text-sm text-muted-foreground">{body}</p>
        <div className="flex justify-end gap-2">
          <button
            onClick={onCancel}
            className="h-12 rounded-md border border-border bg-background px-5 text-sm font-semibold"
          >
            {cancelLabel}
          </button>
          <button
            onClick={onConfirm}
            className="h-12 rounded-md bg-status-error px-5 text-sm font-semibold text-status-error-foreground"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

// Suppress unused warnings for icons reserved for future use
void Upload;