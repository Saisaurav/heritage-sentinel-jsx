import { useCallback, useState } from "react";
import {
  ArrowUp, ArrowDown, RotateCw, RotateCcw, Home, Square, Video, VideoOff,
  Wifi, WifiOff, Loader2, AlertTriangle, Compass, MoveVertical, Disc3,
  Bug, RefreshCw, Activity, Radio, Trash2,
} from "lucide-react";
import { API_BASE, relayRobotCommand } from "@/lib/api.js";

/* ----------------------------- Configuration ----------------------------- */

// Mechanical limits — keep in sync with camera_controller's robot_config.yaml
const YAW_MIN = 0,     YAW_MAX = 360;
const PITCH_MIN = 0,   PITCH_MAX = 180;
const HEIGHT_MIN = 0,  HEIGHT_MAX = 800; // mm

/* ----------------------------- Component ----------------------------- */

export function ManualControlTab() {
  // Optimistic local position — the mock backend has no live telemetry
  // endpoint yet, so this reflects "last commanded" rather than a
  // confirmed hardware readback. Swap for real /camera/status polling
  // once that's wired to /robot/state on the robot.
  const [yaw, setYaw]       = useState(0);
  const [pitch, setPitch]   = useState(0);
  const [height, setHeight] = useState(0);

  const [busy, setBusy]         = useState(null); // which control is in-flight, if any
  const [connError, setConnError] = useState(null);
  const [log, setLog]           = useState([]);

  const [previewOn, setPreviewOn]   = useState(false);
  const [previewOk, setPreviewOk]   = useState(true);
  const [previewTick, setPreviewTick] = useState(0);
  const [debugInfo, setDebugInfo] = useState(null);
  const [debugBusy, setDebugBusy] = useState(false);

  const addLog = useCallback((msg, level = "info") => {
    const t = new Date().toTimeString().slice(0, 8);
    setLog((l) => [...l.slice(-100), { id: crypto.randomUUID(), t, level, msg }]);
  }, []);

  const send = useCallback(async (label, payload) => {
    setBusy(label);
    try {
      await relayRobotCommand(payload);
      setConnError(null);
      addLog(`${label} → ${JSON.stringify(payload).slice(0, 120)}`);
    } catch (e) {
      setConnError(`Command failed: ${e?.message ?? "unknown error"}`);
      addLog(`${label} failed: ${e?.message ?? "unknown error"}`, "error");
    } finally {
      setBusy(null);
    }
  }, [addLog]);

  /* ── Camera head (yaw / pitch) ─────────────────────────────────────────── */

  const commitYaw = useCallback((v) => {
    const clamped = Math.max(YAW_MIN, Math.min(YAW_MAX, v));
    setYaw(clamped);
    send("Set yaw", { type: "MOVE_CAMERA", yaw_angle: clamped });
  }, [send]);

  const commitPitch = useCallback((v) => {
    const clamped = Math.max(PITCH_MIN, Math.min(PITCH_MAX, v));
    setPitch(clamped);
    send("Set pitch", { type: "MOVE_CAMERA", pitch_angle: clamped });
  }, [send]);

  const commitHeight = useCallback((v) => {
    const clamped = Math.max(HEIGHT_MIN, Math.min(HEIGHT_MAX, v));
    setHeight(clamped);
    send("Move height", { type: "MOVE_CAMERA", height_mm: clamped });
  }, [send]);

  const nudgeYaw    = (d) => commitYaw(yaw + d);
  const nudgePitch  = (d) => commitPitch(pitch + d);
  const nudgeHeight = (d) => commitHeight(height + d);

  /* ── Turntable ────────────────────────────────────────────────────────── */

  const rotateTurntable = (degrees) => {
    send(`Turntable +${degrees}°`, { type: "TURNTABLE_ROTATE", degrees });
  };
  const homeTurntable = () => send("Turntable home", { type: "TURNTABLE_HOME" });

  /* ── Global actions ───────────────────────────────────────────────────── */

  const homeCamera = () => {
    send("Home camera", { type: "HOME_CAMERA" });
    setYaw(0); setPitch(0); setHeight(0);
  };
  const stopCamera = () => send("Stop camera", { type: "STOP_CAMERA" });

  /* ── Live preview (real MJPEG stream, not polled snapshots) ───────────── */

  // previewTick is now just a "connection nonce" -- bumping it forces the
  // <img> to open a fresh connection to the stream (used when toggling
  // preview on, or hitting Refresh after a stall). No interval/polling
  // needed anymore: the stream pushes frames continuously on its own.
  const previewSrc = previewOn
    ? `${API_BASE}/camera/stream.mjpg?connection=${previewTick}`
    : null;

  const runDebugCheck = useCallback(async () => {
    setDebugBusy(true);
    try {
      const res = await fetch(`${API_BASE}/camera/status`, { cache: "no-store" });
      const text = await res.text();
      let payload = null;
      try {
        payload = JSON.parse(text);
      } catch {
        payload = { raw: text };
      }
      setDebugInfo({
        ok: res.ok,
        status: res.status,
        payload,
      });
      addLog(`Debug check → ${res.status}`);
    } catch (e) {
      setDebugInfo({ ok: false, status: 0, payload: { error: e?.message ?? "unknown error" } });
      addLog(`Debug check failed: ${e?.message ?? "unknown error"}`, "error");
    } finally {
      setDebugBusy(false);
    }
  }, [addLog]);

  const refreshPreview = useCallback(() => {
    setPreviewOk(true);
    setPreviewTick((t) => t + 1);
    addLog("Preview refreshed");
  }, [addLog]);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col gap-3">
      {/* Telemetry pills */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs uppercase tracking-wider text-muted-foreground">
          Manual Camera Control
        </span>
        <div className="flex items-center gap-2">
          {busy ? (
            <div className="flex items-center gap-1.5 rounded-md border border-status-info/40 bg-status-info/10 px-2.5 py-1.5 text-xs font-medium text-status-info">
              <Loader2 className="h-4 w-4 animate-spin" /> {busy}
            </div>
          ) : (
            <div className="flex items-center gap-1.5 rounded-md border border-status-success/40 bg-status-success/10 px-2.5 py-1.5 text-xs font-medium text-status-success">
              <Wifi className="h-4 w-4" /> Ready
            </div>
          )}
        </div>
      </div>

      {connError && (
        <div className="flex items-center gap-3 rounded-md border border-status-warning/50 bg-status-warning/15 px-4 py-3 text-status-warning">
          <AlertTriangle className="h-5 w-5 shrink-0" />
          <div className="flex-1 text-sm font-medium">{connError}</div>
          <button
            onClick={() => setConnError(null)}
            className="rounded-md px-2 py-1 text-xs opacity-80 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-12 gap-3 overflow-hidden">
        {/* Left: axis controls */}
        <section className="col-span-12 flex min-h-0 flex-col gap-3 overflow-y-auto lg:col-span-5">
          <AxisCard
            icon={<Compass className="h-4 w-4" />}
            title="Yaw"
            value={yaw}
            unit="°"
            min={YAW_MIN}
            max={YAW_MAX}
            onSlide={setYaw}
            onCommit={commitYaw}
            nudges={[-15, -5, 5, 15]}
            onNudge={nudgeYaw}
          />
          <AxisCard
            icon={<MoveVertical className="h-4 w-4 rotate-90" />}
            title="Pitch"
            value={pitch}
            unit="°"
            min={PITCH_MIN}
            max={PITCH_MAX}
            onSlide={setPitch}
            onCommit={commitPitch}
            nudges={[-10, -2, 2, 10]}
            onNudge={nudgePitch}
          />
          <AxisCard
            icon={<MoveVertical className="h-4 w-4" />}
            title="Mast Height"
            value={height}
            unit="mm"
            min={HEIGHT_MIN}
            max={HEIGHT_MAX}
            step={5}
            onSlide={setHeight}
            onCommit={commitHeight}
            nudges={[-50, -10, 10, 50]}
            onNudge={nudgeHeight}
          />

          {/* Turntable */}
          <div className="rounded-lg border border-border bg-card p-4">
            <div className="mb-3 flex items-center gap-2 text-xs uppercase tracking-wider text-muted-foreground">
              <Disc3 className="h-4 w-4" /> Turntable
            </div>
            <div className="grid grid-cols-4 gap-2">
              <button onClick={() => rotateTurntable(-90)} className={btnCls()}>
                <RotateCcw className="h-4 w-4" /> 90°
              </button>
              <button onClick={() => rotateTurntable(-15)} className={btnCls()}>
                <RotateCcw className="h-4 w-4" /> 15°
              </button>
              <button onClick={() => rotateTurntable(15)} className={btnCls()}>
                <RotateCw className="h-4 w-4" /> 15°
              </button>
              <button onClick={() => rotateTurntable(90)} className={btnCls()}>
                <RotateCw className="h-4 w-4" /> 90°
              </button>
            </div>
            <button
              onClick={homeTurntable}
              className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-semibold hover:bg-accent"
            >
              <Home className="h-3.5 w-3.5" /> Home Turntable
            </button>
          </div>

          {/* Global actions */}
          <div className="grid grid-cols-2 gap-2">
            <button
              onClick={homeCamera}
              className="flex h-14 items-center justify-center gap-2 rounded-md border border-border bg-background text-sm font-semibold hover:bg-accent active:scale-[0.98]"
            >
              <Home className="h-5 w-5" /> Home All
            </button>
            <button
              onClick={stopCamera}
              className="flex h-14 items-center justify-center gap-2 rounded-md bg-status-error text-status-error-foreground text-sm font-semibold transition active:scale-[0.98]"
            >
              <Square className="h-5 w-5" /> Stop
            </button>
          </div>
        </section>

        {/* Right: live preview + command log */}
        <section className="col-span-12 flex min-h-0 flex-col gap-3 lg:col-span-7">
          <div className="rounded-lg border border-border bg-card p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs uppercase tracking-wider text-muted-foreground">
                Live Webcam Preview
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={refreshPreview}
                  className="flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 text-[11px] font-semibold hover:bg-accent"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Refresh
                </button>
                <button
                  onClick={() => {
                    setPreviewOk(true);
                    setPreviewOn((v) => {
                      const turningOn = !v;
                      if (turningOn) setPreviewTick((t) => t + 1);
                      return !v;
                    });
                  }}
                  className={[
                    "flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold",
                    previewOn
                      ? "border-status-success/40 bg-status-success/10 text-status-success"
                      : "border-border bg-background hover:bg-accent",
                  ].join(" ")}
                >
                  {previewOn ? <Video className="h-3.5 w-3.5" /> : <VideoOff className="h-3.5 w-3.5" />}
                  {previewOn ? "Live" : "Preview off"}
                </button>
              </div>
            </div>
            <div className="grid aspect-video place-items-center overflow-hidden rounded-md border border-dashed border-border bg-muted/20">
              {!previewOn ? (
                <div className="text-sm text-muted-foreground">Preview paused</div>
              ) : previewOk ? (
                <img
                  key={previewTick}
                  src={previewSrc}
                  alt="Camera preview"
                  className="h-full w-full object-contain"
                  onError={() => setPreviewOk(false)}
                />
              ) : (
                <div className="flex flex-col items-center gap-1 px-4 text-center text-sm text-muted-foreground">
                  <WifiOff className="h-5 w-5" />
                  No preview feed available.
                  <span className="text-[11px]">
                    Requires a /camera/preview.jpg snapshot endpoint on the robot.
                  </span>
                </div>
              )}
            </div>
            <div className="mt-2 text-[11px] text-muted-foreground">
              Live MJPEG stream from the robot's webcam.
            </div>
          </div>

          <div className="rounded-lg border border-border bg-card p-3">
            <div className="mb-2 flex items-center gap-2 text-xs uppercase tracking-wider text-muted-foreground">
              <Bug className="h-3.5 w-3.5" /> Debug Tools
            </div>
            <div className="grid gap-2 md:grid-cols-2">
              <button
                onClick={runDebugCheck}
                disabled={debugBusy}
                className="flex items-center justify-center gap-2 rounded-md border border-border bg-background px-3 py-2 text-sm font-semibold hover:bg-accent disabled:opacity-60"
              >
                {debugBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Activity className="h-4 w-4" />}
                Check camera backend
              </button>
              <button
                onClick={() => {
                  setDebugInfo(null);
                  addLog("Debug panel cleared");
                }}
                className="flex items-center justify-center gap-2 rounded-md border border-border bg-background px-3 py-2 text-sm font-semibold hover:bg-accent"
              >
                <Radio className="h-4 w-4" /> Clear debug state
              </button>
            </div>
            {debugInfo && (
              <div className="mt-2 rounded-md border border-border/70 bg-background/70 p-2 text-[12px] font-mono">
                <div className="mb-1 flex items-center justify-between">
                  <span className="font-semibold">Backend status</span>
                  <span className={debugInfo.ok ? "text-status-success" : "text-status-error"}>
                    {debugInfo.ok ? "OK" : "ERR"} {debugInfo.status}
                  </span>
                </div>
                <pre className="whitespace-pre-wrap break-words text-[11px] text-muted-foreground">
                  {JSON.stringify(debugInfo.payload, null, 2)}
                </pre>
              </div>
            )}
          </div>

          <div className="flex min-h-0 flex-1 flex-col rounded-lg border border-border bg-card">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <span className="text-xs uppercase tracking-wider text-muted-foreground">Command Log</span>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">{log.length} events</span>
                <button
                  onClick={() => setLog([])}
                  className="flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-semibold hover:bg-accent"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Clear
                </button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2 font-mono text-[12px] leading-relaxed">
              {log.length === 0 ? (
                <div className="text-muted-foreground">No commands sent yet.</div>
              ) : (
                log.slice().reverse().map((e) => (
                  <div key={e.id} className="grid grid-cols-[72px_56px_1fr] gap-3 border-b border-border/30 py-2 last:border-b-0">
                    <span className="tabular-nums text-muted-foreground">{e.t}</span>
                    <span className={e.level === "error" ? "text-status-error" : "text-status-info"}>
                      {e.level.toUpperCase()}
                    </span>
                    <span className="break-words">{e.msg}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

/* ----------------------------- UI pieces ----------------------------- */

function btnCls() {
  return "flex items-center justify-center gap-1 rounded-md border border-border bg-background px-2 py-2 text-xs font-semibold hover:bg-accent active:scale-[0.98]";
}

function AxisCard({
  icon, title, value, unit, min, max, step = 1, onSlide, onCommit, nudges, onNudge,
}) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-muted-foreground">
          {icon} {title}
        </div>
        <span className="font-mono text-lg tabular-nums">
          {value.toFixed(step < 1 ? 1 : 0)}{unit}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onSlide(Number(e.target.value))}
        onMouseUp={(e) => onCommit(Number(e.target.value))}
        onTouchEnd={(e) => onCommit(Number(e.target.value))}
        className="w-full accent-primary"
      />
      <div className="mt-2 grid grid-cols-4 gap-2">
        {nudges.map((d) => (
          <button key={d} onClick={() => onNudge(d)} className={btnCls()}>
            {d > 0 ? <ArrowUp className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />}
            {d > 0 ? `+${d}` : d}{unit}
          </button>
        ))}
      </div>
    </div>
  );
}