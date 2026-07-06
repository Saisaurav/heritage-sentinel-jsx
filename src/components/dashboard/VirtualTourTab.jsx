import { useEffect, useMemo, useRef, useState } from "react";
import {
  MousePointer2, Plus, Link2, Scissors, Upload, Trash2, Star, StarOff, AlertTriangle, CheckCircle2, Save, Radar,
} from "lucide-react";
import { TourMapCanvas } from "./TourMapCanvas";
import { useTourStore, edgeLength, disconnectedWaypoints } from "@/lib/tour-store.jsx";
import { relayRobotCommand } from "@/lib/api.js";



export function VirtualTourTab() {
  const s = useTourStore();
  const tourId = s.tourId;
  const [mode, setMode] = useState("select");
  const [saving, setSaving] = useState(false);
  const [savedOk, setSavedOk] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    setSavedOk(false);
    await s.saveTour();
    setSaving(false);
    setSavedOk(true);
    setTimeout(() => setSavedOk(false), 2500);
  };
  const [selectedId, setSelectedId] = useState(null);
  const [connectFromId, setConnectFromId] = useState(null);
  const [mapStatus, setMapStatus] = useState("idle");
  const [robotId, setRobotId] = useState("sentinel_01");
  const [saveMapStatus, setSaveMapStatus] = useState("idle"); // idle | sending | queued | error
  const fileRef = useRef(null);

  const selected = useMemo(
    () => s.tour.waypoints.find((w) => w.id === selectedId) ?? null,
    [s.tour.waypoints, selectedId],
  );

  const disconnected = useMemo(() => disconnectedWaypoints(s.tour), [s.tour]);
  const length = useMemo(() => edgeLength(s.tour), [s.tour]);
  const artifactCount = s.tour.waypoints.filter((w) => w.isArtifact).length;

  const loadStoredMap = async () => {
    setMapStatus("loading");
    const loaded = await s.loadNavigationMap(robotId);
    setMapStatus(loaded ? "ready" : "empty");
  };

  const handleSaveMap = async () => {
    setSaveMapStatus("sending");
    try {
      await relayRobotCommand({ type: "SAVE_AND_UPLOAD_MAP", robot_id: robotId });
      setSaveMapStatus("queued");
      setTimeout(() => setSaveMapStatus("idle"), 3000);
    } catch (e) {
      setSaveMapStatus("error");
      setTimeout(() => setSaveMapStatus("idle"), 4000);
    }
  };

  const onUpload = (file) => {
    const reader = new FileReader();
    reader.onload = () => {
      s.setMap(reader.result);
      setMapStatus("custom");
    };
    reader.readAsDataURL(file);
  };

  const usePlaceholder = () => {
    // Inline SVG placeholder map (occupancy-grid-ish)
    const svg = `
<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1200 800'>
  <rect width='1200' height='800' fill='%23eee3cb'/>
  <g stroke='%23a08758' stroke-width='3' fill='none'>
    <rect x='80' y='80' width='1040' height='640'/>
    <line x1='80' y1='320' x2='560' y2='320'/>
    <line x1='640' y1='320' x2='1120' y2='320'/>
    <line x1='560' y1='80' x2='560' y2='240'/>
    <line x1='640' y1='80' x2='640' y2='240'/>
    <line x1='400' y1='320' x2='400' y2='560'/>
    <line x1='800' y1='400' x2='800' y2='720'/>
    <rect x='180' y='160' width='160' height='100'/>
    <rect x='840' y='160' width='200' height='100'/>
    <rect x='180' y='420' width='180' height='220'/>
    <rect x='900' y='460' width='160' height='220'/>
  </g>
</svg>`;
    s.setMap(`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`);
    setMapStatus("placeholder");
  };

  return (
    <div className="grid min-h-0 flex-1 grid-cols-12 gap-3">
      {/* Toolbar + canvas */}
      <div className="col-span-12 flex min-h-0 flex-col gap-2 lg:col-span-8">
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card p-2">
          <ToolBtn active={mode === "select"} onClick={() => { setMode("select"); setConnectFromId(null); }} icon={<MousePointer2 className="h-4 w-4" />} label="Select / Move" />
          <ToolBtn active={mode === "add"} onClick={() => { setMode("add"); setConnectFromId(null); }} icon={<Plus className="h-4 w-4" />} label="Add waypoint" />
          <ToolBtn active={mode === "connect"} onClick={() => { setMode("connect"); setConnectFromId(null); }} icon={<Link2 className="h-4 w-4" />} label="Connect" />
          <ToolBtn active={mode === "delete-edge"} onClick={() => { setMode("delete-edge"); setConnectFromId(null); }} icon={<Scissors className="h-4 w-4" />} label="Delete edge" />
          <div className="mx-2 h-6 w-px bg-border" />
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) onUpload(f); }}
          />
          <button
            onClick={() => fileRef.current?.click()}
            className="flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-semibold hover:bg-accent"
          >
            <Upload className="h-3.5 w-3.5" /> Upload map
          </button>
          <button
            onClick={usePlaceholder}
            className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-semibold hover:bg-accent"
          >
            Use placeholder
          </button>
          <input
            value={robotId}
            onChange={(e) => setRobotId(e.target.value)}
            placeholder="robot id"
            className="w-28 rounded-md border border-input bg-background px-2 py-1 text-[11px]"
          />
          <button
            onClick={loadStoredMap}
            className="rounded-md border border-border bg-background px-3 py-1.5 text-[11px] font-semibold hover:bg-accent"
          >
            Load map
          </button>
          <button
            onClick={handleSaveMap}
            disabled={saveMapStatus === "saving"}
            className={[
              "flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-[11px] font-semibold disabled:opacity-50",
              saveMapStatus === "done"
                ? "border-status-success/40 bg-status-success/10 text-status-success"
                : saveMapStatus === "error"
                  ? "border-status-error/40 bg-status-error/10 text-status-error"
                  : "border-border bg-background hover:bg-accent",
            ].join(" ")}
            title="Save the robot's current SLAM map and upload it to Flask"
          >
            <Radar className={`h-3.5 w-3.5 ${saveMapStatus === "saving" ? "animate-pulse" : ""}`} />
            {saveMapStatus === "sending" ? "Sending command…"
              : saveMapStatus === "queued" ? "Upload queued" 
                : saveMapStatus === "error" ? "Save failed"
                  : "Save & Upload Map"}
          </button>
          <span className="text-[11px] text-muted-foreground">
            {mapStatus === "ready" ? "Stored map" : mapStatus === "loading" ? "Loading map…" : mapStatus === "empty" ? "No map yet" : "Waiting for robot map"}
          </span>
          <div className="mx-2 h-6 w-px bg-border" />
          <button
            onClick={handleSave}
            disabled={saving}
            className="flex items-center gap-1.5 rounded-md border border-primary/50 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/20 disabled:opacity-50"
          >
            {savedOk ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
            {saving ? "Saving…" : savedOk ? "Saved!" : "Save Tour"}
          </button>
          <span className="ml-auto font-mono text-[11px] text-muted-foreground">
            tour: <span className="text-foreground">{tourId}</span>
          </span>

          {mode === "connect" && (
            <span className="ml-auto text-xs text-status-info">
              {connectFromId ? `Connect from ${connectFromId} → click another waypoint` : "Click first waypoint"}
            </span>
          )}
          {mode === "delete-edge" && (
            <span className="ml-auto text-xs text-status-warning">Click an edge to remove it</span>
          )}
        </div>

        <div className="min-h-0 flex-1">
          <TourMapCanvas
            tour={s.tour}
            mode={mode}
            selectedId={selectedId}
            connectFromId={connectFromId}
            onAddWaypoint={(x, y) => s.addWaypoint(x, y)}
            onSelectWaypoint={setSelectedId}
            onMoveWaypoint={(id, x, y) => s.updateWaypoint(id, { x, y })}
            onConnectFrom={setConnectFromId}
            onAddEdge={s.addEdge}
            onDeleteEdge={s.deleteEdge}
          />
        </div>
      </div>

      {/* Right panel: stats + selected waypoint + capture */}
      <div className="col-span-12 flex min-h-0 flex-col gap-3 lg:col-span-4">
        <div className="rounded-lg border border-border bg-card p-4">
          <div className="mb-3 text-xs uppercase tracking-wider text-muted-foreground">Graph Summary</div>
          <div className="grid grid-cols-2 gap-3">
            <Stat label="Waypoints" value={s.tour.waypoints.length} />
            <Stat label="Artifacts" value={artifactCount} />
            <Stat label="Edges" value={s.tour.edges.length} />
            <Stat label="Length (px)" value={Math.round(length)} />
          </div>
          {disconnected.length > 0 ? (
            <div className="mt-3 flex items-start gap-2 rounded-md border border-status-warning/40 bg-status-warning/10 p-2 text-xs text-status-warning">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <div className="font-semibold">{disconnected.length} disconnected waypoint(s)</div>
                <div className="font-mono text-[11px] opacity-80">{disconnected.join(", ")}</div>
              </div>
            </div>
          ) : s.tour.waypoints.length > 1 ? (
            <div className="mt-3 flex items-center gap-2 rounded-md border border-status-success/40 bg-status-success/10 p-2 text-xs text-status-success">
              <CheckCircle2 className="h-4 w-4" /> Graph is fully connected
            </div>
          ) : null}
        </div>

        <div className="rounded-lg border border-border bg-card p-4">
          <div className="mb-3 text-xs uppercase tracking-wider text-muted-foreground">Selected Waypoint</div>
          {selected ? (
            <div className="space-y-3">
              <div>
                <label className="text-[11px] uppercase tracking-wider text-muted-foreground">Name</label>
                <input
                  value={selected.name}
                  onChange={(e) => s.updateWaypoint(selected.id, { name: e.target.value })}
                  className="mt-1 w-full rounded-md border border-input bg-background px-2 py-1.5 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2 font-mono text-xs text-muted-foreground">
                <div>id: <span className="text-foreground">{selected.id}</span></div>
                <div>x: <span className="text-foreground">{Math.round(selected.x)}</span></div>
                <div>y: <span className="text-foreground">{Math.round(selected.y)}</span></div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => s.toggleArtifact(selected.id)}
                  className="flex items-center gap-1.5 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-semibold hover:bg-accent"
                >
                  {selected.isArtifact ? <StarOff className="h-3.5 w-3.5" /> : <Star className="h-3.5 w-3.5" />}
                  {selected.isArtifact ? "Unmark artifact" : "Mark as artifact"}
                </button>
                <button
                  onClick={() => { s.deleteWaypoint(selected.id); setSelectedId(null); }}
                  className="flex items-center gap-1.5 rounded-md border border-status-error/40 bg-status-error/10 px-3 py-1.5 text-xs font-semibold text-status-error hover:bg-status-error/20"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </button>
              </div>
            </div>
          ) : (
            <div className="text-xs text-muted-foreground">
              Click a waypoint in Select mode to edit it.
            </div>
          )}
        </div>

        <PanoramaCaptureCard tour={s.tour} />
      </div>
    </div>
  );
}

function ToolBtn({ active, onClick, icon, label }) {
  return (
    <button
      onClick={onClick}
      className={[
        "flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition",
        active
          ? "border-primary bg-primary/15 text-primary"
          : "border-border bg-background hover:bg-accent",
      ].join(" ")}
    >
      {icon}
      {label}
    </button>
  );
}

function Stat({ label, value }) {
  return (
    <div className="rounded-md border border-border bg-background/60 p-2">
      <div className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="font-mono text-xl font-semibold tabular-nums">{value}</div>
    </div>
  );
}

/* Mock panorama capture progress reusing same visual language as Live tab */
function PanoramaCaptureCard({ tour }) {
  const total = tour.waypoints.length;
  const cur = Math.min(total, 1);
  const pct = total > 0 ? Math.round((cur / total) * 100) : 0;
  return (
    <div className="min-h-0 flex-1 rounded-lg border border-border bg-card p-4">
      <div className="mb-2 text-xs uppercase tracking-wider text-muted-foreground">Panorama Capture</div>
      {total === 0 ? (
        <div className="text-xs text-muted-foreground">Add waypoints to begin capture.</div>
      ) : (
        <>
          <div className="font-display text-2xl font-semibold">{tour.waypoints[0].name}</div>
          <div className="font-mono text-[11px] text-muted-foreground">{tour.waypoints[0].id}</div>
          <div className="mt-3 flex items-end justify-between">
            <span className="text-xs text-muted-foreground">Progress</span>
            <span className="font-mono text-sm tabular-nums">{pct}%</span>
          </div>
          <div className="mt-1 h-2.5 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-status-info transition-all" style={{ width: `${pct}%` }} />
          </div>
          <div className="mt-3 flex items-center justify-between text-xs">
            <span className="text-muted-foreground">Robot</span>
            <span className="rounded border border-status-success/40 bg-status-success/10 px-1.5 py-0.5 text-[11px] font-semibold text-status-success">
              Idle — ready
            </span>
          </div>
          <div className="mt-3 text-[11px] text-muted-foreground">
            Live capture telemetry runs in the Live Control tab.
          </div>
        </>
      )}
    </div>
  );
}