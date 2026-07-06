import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import {
  Info, Save, Play, RotateCcw, CheckCircle2, Loader2, Circle, Trash2,
} from "lucide-react";
import { useTourStore } from "@/lib/tour-store.jsx";

import { PanoramaViewer } from "./PanoramaViewer";
import { ModelViewer } from "./ModelViewer";

const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:5000";

const STEPS = [
  { key: "capturing",   label: "Capturing" },
  { key: "uploading",   label: "Uploading" },
  { key: "meshroom",    label: "Meshroom" },
  { key: "generating",  label: "Generating GLB" },
  { key: "complete",    label: "Published" },
];

const STEP_INDEX = Object.fromEntries(STEPS.map((s, i) => [s.key, i]));

function emptyArtifact(id) {
  return {
    id, name: "", description: "", origin: "", period: "",
    material: "", dimensions: "", acquisition: "", tags: [],
    status: "draft",
  };
}

// ─── helpers ─────────────────────────────────────────────────────────────────
async function apiPost(path, body) {
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path} → ${res.status}`);
  return res.json();
}

// ─── Component ────────────────────────────────────────────────────────────────
export function PhotogrammetryTab() {
  const s = useTourStore();
  const artifactWaypoints = s.tour.waypoints.filter((w) => w.isArtifact);
  const [waypointId, setWaypointId] = useState(null);

  useEffect(() => {
    if (artifactWaypoints.length === 0) { setWaypointId(null); return; }
    if (!waypointId || !artifactWaypoints.some((w) => w.id === waypointId)) {
      setWaypointId(artifactWaypoints[0].id);
    }
  }, [artifactWaypoints, waypointId]);

  const waypoint = useMemo(
    () => s.tour.waypoints.find((w) => w.id === waypointId) ?? null,
    [s.tour.waypoints, waypointId],
  );

  const panoramaUrl      = waypoint?.panoramaUrl ?? null;
  const linkedArtifactId = waypoint?.artifactIds?.[0] ?? null;
  const existing = useMemo(
    () => (linkedArtifactId ? s.artifacts[linkedArtifactId] ?? null : null),
    [linkedArtifactId, s.artifacts],
  );

  const [form, setForm] = useState(() => emptyArtifact("draft"));

  useEffect(() => {
    if (existing) setForm({ ...existing, tags: existing.tags ?? [] });
    else if (waypoint) {
      setForm({
        ...emptyArtifact(`artifact_${waypoint.id}`),
        name: waypoint.name ?? waypoint.id,
      });
    }
  }, [existing, waypoint?.id]);

  const currentArtifactId = existing?.id ?? form.id;

  const [marker, setMarker] = useState(null);
  useEffect(() => {
    setMarker(waypoint?.artifactMarkers?.[currentArtifactId] ?? null);
  }, [waypoint?.id, currentArtifactId, waypoint?.artifactMarkers]);

  // ── session state ─────────────────────────────────────────────────────────
  const [sessionId,   setSessionId]   = useState(null);
  const [sessionData, setSessionData] = useState(null);
  const [scanning,    setScanning]    = useState(false);
  const [logs,        setLogs]        = useState([]);
  const pollRef      = useRef(null);
  const seenEventIds = useRef(new Set()); // ← top-level, not inside any function

  const addLog = useCallback((msg) => {
    const t = new Date().toTimeString().slice(0, 8);
    setLogs((l) => [...l.slice(-200), `[${t}] ${msg}`]);
  }, []);

  // Poll artifact session while scan is running
  useEffect(() => {
    if (!sessionId || !scanning) return;

    const poll = async () => {
      try {
        const data = await fetch(`${API_BASE}/artifact-session/status/${sessionId}`)
          .then((r) => r.json());
        setSessionData(data);

        // Only log events we haven't seen before
        const newEvents = (data.events ?? []).filter((e) => !seenEventIds.current.has(e.id));
        newEvents.forEach((e) => {
          seenEventIds.current.add(e.id);
          addLog(`[${e.level.toUpperCase()}] ${e.msg}`);
        });

        if (data.step === "complete") {
          setScanning(false);
          clearInterval(pollRef.current);
          pollRef.current = null;
          addLog("Scan complete — model published.");
          if (data.glb_url) {
            s.upsertArtifact({ ...form, status: "published", glbUrl: `${API_BASE}${data.glb_url}` });
          }
        } else if (data.step === "error") {
          setScanning(false);
          clearInterval(pollRef.current);
          pollRef.current = null;
          addLog(`ERROR: ${data.last_error ?? "Unknown error"}`);
        }
      } catch (err) {
        // network hiccup — keep polling
      }
    };

    pollRef.current = setInterval(poll, 2000);
    poll();
    return () => { clearInterval(pollRef.current); pollRef.current = null; };
  }, [sessionId, scanning]);

  // ── derived display values from session ──────────────────────────────────
  const progress = sessionData
    ? Math.round((sessionData.images_uploaded / Math.max(1, sessionData.images_total)) * 100)
    : 0;
  const stepIdx  = sessionData ? (STEP_INDEX[sessionData.step] ?? -1) : -1;
  const ring     = sessionData?.ring ?? 1;
  const captured = sessionData?.images_captured ?? 0;
  const uploaded = sessionData?.images_uploaded ?? 0;
  const total    = sessionData?.images_total ?? 144;

  // ── save draft ────────────────────────────────────────────────────────────
  const saveDraft = async () => {
    if (!waypoint) return;
    const a = { ...form, status: "draft" };
    s.upsertArtifact(a);
    s.linkArtifact(waypoint.id, a.id);

    try {
      await apiPost(`/api/artifacts/${a.id}`, a);
      await apiPost(`/api/tours/${s.tour.id}/waypoints/${waypoint.id}/artifact`, {
        isArtifact: true,
        artifactIds: [a.id],
      });
      addLog(`Draft saved — waypoint manifest updated for ${a.name || a.id}`);
    } catch (err) {
      addLog(`Save draft error: ${err.message}`);
    }
  };

  // ── start scan ────────────────────────────────────────────────────────────
  const startScan = async () => {
    if (!waypoint || scanning) return;

    // Clear stale session data before saveDraft triggers re-renders
    setSessionData(null);
    setSessionId(null);
    setScanning(false);
    setLogs([]);
    seenEventIds.current = new Set(); // reset seen events for new session

    await saveDraft();

    try {
      const sess = await apiPost("/artifact-session/start", {
        tour_id:      s.tour.id,
        artifact_id:  currentArtifactId,
        waypoint_id:  waypoint.id,
        images_total: 144,
      });

      setSessionId(sess.session_id);
      setSessionData(sess);
      setScanning(true);
      addLog(`Session started: ${sess.session_id}`);

      // Hand the job to the robot: it will poll /api/robot/command and
      // start the turntable capture within ~1s. Falls back gracefully
      // (just logs) if the robot is offline — dashboard still works for
      // status display, and simulate_artifact_scan.ps1 remains a manual
      // fallback if no robot is connected.
      try {
        await apiPost("/api/robot/command", {
          type: "START_PHOTOGRAMMETRY_SCAN",
          session_id: sess.session_id,
          tour_id: s.tour.id,
          artifact_id: currentArtifactId,
          waypoint_id: waypoint.id,
          images_total: 144,
        });
        addLog("Robot notified — capture should begin shortly.");
      } catch {
        addLog("Robot unreachable — run simulate_artifact_scan.ps1 with this session ID instead.");
      }
    } catch (err) {
      addLog(`Failed to start session: ${err.message}`);
    }
  };

  // ── marker ────────────────────────────────────────────────────────────────
  const onPanoramaClick = (yaw, pitch) => setMarker({ yaw, pitch });

  const saveMarker = async () => {
    if (!waypoint || !marker) return;
    s.setMarker(waypoint.id, currentArtifactId, marker);
    try {
      await apiPost(`/api/tours/${s.tour.id}/waypoints/${waypoint.id}/marker`, {
        artifact_id: currentArtifactId,
        yaw:   marker.yaw,
        pitch: marker.pitch,
      });
      addLog(`Marker saved — yaw ${marker.yaw.toFixed(1)}, pitch ${marker.pitch.toFixed(1)}`);
    } catch (err) {
      addLog(`Marker save error: ${err.message}`);
    }
  };

  const resetMarker = () => { if (waypoint) setMarker(null); };

  const setField = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const currentArtifact = existing ?? form;

  // ── render ────────────────────────────────────────────────────────────────
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
      {/* Setup banner */}
      <div className="flex items-start gap-3 rounded-lg border-2 border-primary/50 bg-primary/10 p-4">
        <Info className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
        <div>
          <div className="font-display text-lg font-semibold text-primary">Setup</div>
          <div className="text-sm text-foreground/90">
            Place the robot <strong>30-50 cm in front of the artifact</strong>, facing the object directly.
            Save a draft first, then start the scan. Run <code className="font-mono text-xs bg-muted px-1 rounded">simulate_artifact_scan.ps1</code> with the session ID to simulate the robot uploading images.
          </div>
        </div>
      </div>

      <div className="grid grid-cols-12 gap-3">
        {/* Artifact setup */}
        <section className="col-span-12 rounded-lg border border-border bg-card p-4 lg:col-span-6">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-display text-xl font-semibold">Artifact Setup</h2>
          </div>

          <label className="mb-1 block text-[11px] uppercase tracking-wider text-muted-foreground">Artifact waypoint</label>
          <select
            value={waypointId ?? ""}
            onChange={(e) => setWaypointId(e.target.value || null)}
            className="mb-4 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
          >
            <option value="">— select —</option>
            {artifactWaypoints.map((w) => (
              <option key={w.id} value={w.id}>{w.name} ({w.id})</option>
            ))}
          </select>

          {artifactWaypoints.length === 0 && (
            <div className="mb-3 rounded-md border border-status-warning/40 bg-status-warning/10 p-2 text-xs text-status-warning">
              No artifact waypoints. Mark waypoints as artifacts in the Virtual Tour tab.
            </div>
          )}

          {waypoint && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Artifact name"      value={form.name}        onChange={(v) => setField("name", v)}        colSpan={2} />
              <Field label="Description"        value={form.description} onChange={(v) => setField("description", v)} colSpan={2} textarea />
              <Field label="Origin"             value={form.origin}      onChange={(v) => setField("origin", v)} />
              <Field label="Period / Date"      value={form.period}      onChange={(v) => setField("period", v)} />
              <Field label="Material"           value={form.material}    onChange={(v) => setField("material", v)} />
              <Field label="Dimensions"         value={form.dimensions}  onChange={(v) => setField("dimensions", v)} />
              <Field label="Acquisition"        value={form.acquisition} onChange={(v) => setField("acquisition", v)} colSpan={2} />
              <Field
                label="Tags (comma-separated)"
                value={(form.tags ?? []).join(", ")}
                onChange={(v) => setField("tags", v.split(",").map((x) => x.trim()).filter(Boolean))}
                colSpan={2}
              />
            </div>
          )}

          {waypoint && (
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                onClick={saveDraft}
                className="flex items-center gap-1.5 rounded-md border border-border bg-background px-4 py-2 text-sm font-semibold hover:bg-accent"
              >
                <Save className="h-4 w-4" /> Save Draft
              </button>
              <button
                onClick={startScan}
                disabled={scanning || !form.name}
                className="flex items-center gap-1.5 rounded-md bg-status-success px-4 py-2 text-sm font-semibold text-status-success-foreground disabled:opacity-50"
              >
                <Play className="h-4 w-4" /> {scanning ? "Scanning..." : "Start Scanning"}
              </button>
              {sessionId && (
                <div className="flex items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs font-mono">
                  Session: <span className="text-primary select-all">{sessionId}</span>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Marker placement */}
        <section className="col-span-12 rounded-lg border border-border bg-card p-4 lg:col-span-6">
          <h2 className="font-display mb-1 text-xl font-semibold">Marker Placement</h2>
          <p className="mb-3 text-xs text-muted-foreground">
            Click directly on the artifact inside the panorama to position the visitor marker.
          </p>
          {waypoint ? (
            <div className="grid grid-cols-5 gap-3">
              <div className="col-span-3" style={{ minHeight: 360 }}>
                {panoramaUrl ? (
                  <PanoramaViewer
                    imageUrl={panoramaUrl}
                    marker={marker ?? undefined}
                    artifactName={currentArtifact.name || waypoint.name}
                    onClick={onPanoramaClick}
                  />
                ) : (
                  <div className="grid h-full min-h-[360px] place-items-center rounded-md border border-dashed border-border bg-muted/20 text-sm text-muted-foreground text-center px-4">
                    Panorama not available yet.
                    <div className="mt-1 text-xs">Capture and process this waypoint first.</div>
                  </div>
                )}
              </div>
              <div className="col-span-2 flex flex-col gap-3">
                <div className="rounded-md border border-border bg-background/60 p-3">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Artifact</div>
                  <div className="font-display text-lg font-semibold">{currentArtifact.name || "—"}</div>
                  <div className="mt-1 line-clamp-3 text-xs text-muted-foreground">
                    {currentArtifact.description || "No description yet."}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono text-xs">
                  <div className="rounded-md border border-border bg-background/60 p-2">
                    <div className="text-[10px] uppercase text-muted-foreground">Yaw</div>
                    <div className="text-lg">{marker ? marker.yaw.toFixed(1) : "—"}°</div>
                  </div>
                  <div className="rounded-md border border-border bg-background/60 p-2">
                    <div className="text-[10px] uppercase text-muted-foreground">Pitch</div>
                    <div className="text-lg">{marker ? marker.pitch.toFixed(1) : "—"}°</div>
                  </div>
                </div>
                <button
                  onClick={saveMarker}
                  disabled={!marker}
                  className="rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
                >
                  Save Marker
                </button>
                <button
                  onClick={resetMarker}
                  className="flex items-center justify-center gap-1.5 rounded-md border border-border bg-background px-3 py-2 text-sm font-semibold hover:bg-accent"
                >
                  <RotateCcw className="h-4 w-4" /> Reset Marker
                </button>
              </div>
            </div>
          ) : (
            <div className="grid h-72 place-items-center text-sm text-muted-foreground">
              Select an artifact waypoint to load its panorama.
            </div>
          )}
        </section>

        {/* Scan Progress */}
        <section className="col-span-12 rounded-lg border border-border bg-card p-4">
          <h2 className="font-display mb-3 text-xl font-semibold">Scan Progress</h2>
          <div className="mb-4 flex items-center gap-2 overflow-x-auto">
            {STEPS.map((step, i) => {
              const done   = i < stepIdx || sessionData?.step === "complete";
              const active = i === stepIdx && sessionData?.step !== "complete";
              return (
                <div key={step.key} className="flex items-center gap-2">
                  <div
                    className={[
                      "flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold whitespace-nowrap",
                      done   ? "border-status-success/50 bg-status-success/15 text-status-success"
                      : active ? "border-status-warning/60 bg-status-warning/15 text-status-warning"
                               : "border-border bg-muted/40 text-muted-foreground",
                    ].join(" ")}
                  >
                    {done   ? <CheckCircle2 className="h-3.5 w-3.5" />
                    : active ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                             : <Circle className="h-3.5 w-3.5" />}
                    {step.label}
                  </div>
                  {i < STEPS.length - 1 && <div className="h-px w-4 bg-border" />}
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Metric label="Progress"  value={`${progress}%`} />
            <Metric label="Ring"      value={`${ring} / 4`} />
            <Metric label="Captured"  value={`${captured} / ${total}`} />
            <Metric label="Uploaded"  value={`${uploaded} / ${total}`} />
            <Metric label="Step"      value={sessionData?.step ?? "—"} />
          </div>

          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-status-info transition-all" style={{ width: `${progress}%` }} />
          </div>

          <div className="mt-4 rounded-md border border-border bg-background/60 p-2">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] uppercase tracking-wider text-muted-foreground">Scan log</span>
              <button
                onClick={() => setLogs([])}
                className="flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-semibold hover:bg-accent"
              >
                <Trash2 className="h-3.5 w-3.5" /> Clear
              </button>
            </div>
            <div className="max-h-48 overflow-y-auto font-mono text-[12px] leading-relaxed">
              {logs.length === 0 ? (
                <div className="text-muted-foreground">Logs will appear here when a scan is running...</div>
              ) : logs.map((l, i) => (
                <div key={i} className={
                  l.includes("[ERROR]")   ? "text-status-error" :
                  l.includes("[WARNING]") ? "text-status-warning" :
                  l.includes("[SUCCESS]") ? "text-status-success" : ""
                }>{l}</div>
              ))}
            </div>
          </div>
        </section>

        {/* 3D Model Preview */}
        <section className="col-span-12 rounded-lg border border-border bg-card p-4">
          <h2 className="font-display mb-3 text-xl font-semibold">3D Model Preview</h2>
          <div className="h-[480px]">
            <ModelViewer
              glbUrl={
                currentArtifact.glbUrl
                ?? (existing?.glb ? `${API_BASE}${existing.glb}` : undefined)
                ?? (sessionData?.glb_url ? `${API_BASE}${sessionData.glb_url}` : undefined)
              }
              artifactName={currentArtifact.name}
            />
          </div>
        </section>
      </div>
    </div>
  );
}

function Field({ label, value, onChange, colSpan, textarea }) {
  const cls = colSpan === 2 ? "col-span-2" : "col-span-1";
  return (
    <div className={cls}>
      <label className="mb-1 block text-[11px] uppercase tracking-wider text-muted-foreground">{label}</label>
      {textarea ? (
        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={3}
          className="w-full resize-none rounded-md border border-input bg-background px-2 py-1.5 text-sm"
        />
      ) : (
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm"
        />
      )}
    </div>
  );
}

function Metric({ label, value }) {
  return (
    <div className="rounded-md border border-border bg-background/60 p-2 text-center">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="font-mono text-base font-semibold tabular-nums">{value}</div>
    </div>
  );
}