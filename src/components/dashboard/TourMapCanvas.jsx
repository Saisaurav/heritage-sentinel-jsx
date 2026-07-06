import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Star } from "lucide-react";













// Fallback grid spacing (px) when no map.yaml resolution is available yet.
const DEFAULT_GRID_PX = 40;
// Desired grid spacing in real-world meters once we know the map's resolution.
const GRID_METERS = 1.0;

export function TourMapCanvas(props) {
  const {
    tour, mode, selectedId, connectFromId,
    onAddWaypoint, onSelectWaypoint, onMoveWaypoint,
    onConnectFrom, onAddEdge, onDeleteEdge,
  } = props;
const connectableIds = useMemo(() => {
  if (!connectFromId) return null;
  const from = tour.waypoints.find((w) => w.id === connectFromId);
  if (!from) return null;
  return new Set(
    tour.waypoints
      .filter((w) => w.id !== connectFromId && (w.x === from.x || w.y === from.y))
      .map((w) => w.id)
  );
}, [connectFromId, tour.waypoints]);
  const containerRef = useRef(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panning, setPanning] = useState(null);
  const [dragging, setDragging] = useState(null);
  const dragMoved = useRef(false);
  // Natural pixel size of the currently loaded map image (set via <img onLoad>).
  // Used both to fit the map to the viewport and to clamp clicks/drags to it.
  const [mapDims, setMapDims] = useState(null);

  // Grid spacing in canvas pixels, aligned to real-world meters once we know
  // the map's resolution (meters/px, from map.yaml). Falls back to a fixed
  // pixel grid for maps with no resolution metadata (custom uploads/placeholder).
  const gridPx = tour.mapMeta?.resolution
    ? GRID_METERS / tour.mapMeta.resolution
    : DEFAULT_GRID_PX;
  const snap = useCallback((v) => Math.round(v / gridPx) * gridPx, [gridPx]);

  const wpById = new Map(tour.waypoints.map((w) => [w.id, w]));

  const toLocal = (clientX, clientY) => {
    const rect = containerRef.current.getBoundingClientRect();
    const x = (clientX - rect.left - pan.x) / zoom;
    const y = (clientY - rect.top - pan.y) / zoom;
    return { x, y };
  };

  const onWheel = useCallback((e) => {
    e.preventDefault();
    const rect = containerRef.current.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
    const newZoom = Math.min(5, Math.max(0.2, zoom * factor));
    // keep cursor anchored
    const nx = mx - ((mx - pan.x) * newZoom) / zoom;
    const ny = my - ((my - pan.y) * newZoom) / zoom;
    setZoom(newZoom);
    setPan({ x: nx, y: ny });
  }, [zoom, pan]);

  const onMouseDown = (e) => {
    if (e.button === 1 || e.button === 2 || e.shiftKey) {
      e.preventDefault();
      setPanning({ sx: e.clientX, sy: e.clientY, ox: pan.x, oy: pan.y });
    }
  };

  const onMouseMove = (e) => {
    if (panning) {
      setPan({ x: panning.ox + (e.clientX - panning.sx), y: panning.oy + (e.clientY - panning.sy) });
    }
    if (dragging) {
      const { x, y } = toLocal(e.clientX, e.clientY);
      dragMoved.current = true;
      const cx = mapDims ? Math.min(Math.max(x, 0), mapDims.width) : x;
      const cy = mapDims ? Math.min(Math.max(y, 0), mapDims.height) : y;
      onMoveWaypoint(dragging, snap(cx), snap(cy));
    }
  };

  const onMouseUp = () => {
    setPanning(null);
    setDragging(null);
    setTimeout(() => { dragMoved.current = false; }, 50);
  };

  const onCanvasClick = (e) => {
    if (panning || dragging) return;
    if (mode === "add") {
      const { x, y } = toLocal(e.clientX, e.clientY);
      if (mapDims && (x < 0 || y < 0 || x > mapDims.width || y > mapDims.height)) return;
      onAddWaypoint(snap(x), snap(y));
    } else if (mode === "select") {
      onSelectWaypoint(null);
    } else if (mode === "connect") {
      onConnectFrom(null);
    }
  };

  const handleWaypointPointerDown = (e, w) => {
    e.stopPropagation();
    if (mode === "select") {
      setDragging(w.id);
      onSelectWaypoint(w.id);
    }
  };

  const handleWaypointClick = (e, w) => {
    e.stopPropagation();
    if (dragMoved.current) return;
    if (mode === "connect") {
      if (!connectFromId) {
        onConnectFrom(w.id);
      } else if (connectFromId !== w.id) {
        onAddEdge(connectFromId, w.id);
        onConnectFrom(null);
      } else {
        onConnectFrom(null);
      }
    } else if (mode === "select") {
      onSelectWaypoint(w.id);
} else if (connectFromId !== w.id) {
  // Get the waypoints to check alignment
  const fromWp = tour.waypoints.find((wp) => wp.id === connectFromId);
  const toWp = w;
  const aligned = fromWp && (fromWp.x === toWp.x || fromWp.y === toWp.y);
  if (!aligned) {
    // optionally flash a warning — for now just silently block
    onConnectFrom(null);
    return;
  }
  onAddEdge(connectFromId, w.id);
  onConnectFrom(null);
}
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const preventContext = (e) => e.preventDefault();
    el.addEventListener("contextmenu", preventContext);
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("contextmenu", preventContext);
      el.removeEventListener("wheel", onWheel);
    };
  }, [onWheel]);

  useEffect(() => {
    if (!tour.mapImage) setMapDims(null);
  }, [tour.mapImage]);

  // Fit the current map image to the viewport (95% fill, centered).
  const fitToView = useCallback(() => {
    if (!mapDims || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const scale = Math.min(rect.width / mapDims.width, rect.height / mapDims.height) * 0.95;
    setZoom(scale);
    setPan({
      x: (rect.width - mapDims.width * scale) / 2,
      y: (rect.height - mapDims.height * scale) / 2,
    });
  }, [mapDims]);

  // Auto-fit whenever a different map image finishes loading (SLAM map,
  // custom upload, or placeholder).
  useEffect(() => {
    fitToView();
  }, [fitToView]);

  const cursor = mode === "add" ? "crosshair" : panning ? "grabbing" : "default";

  return (
    <div
      ref={containerRef}
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseUp={onMouseUp}
      onMouseLeave={onMouseUp}
      onClick={onCanvasClick}
      style={{ cursor, touchAction: "none" }}
      className="relative h-full w-full overflow-hidden rounded-md border border-border bg-[oklch(0.91_0.03_85)] select-none"
    >
      <div
        style={{
          position: "absolute",
          left: 0, top: 0,
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          transformOrigin: "0 0",
        }}
      >
        {tour.mapImage ? (
          <img
            src={tour.mapImage}
            alt="Map"
            draggable={false}
            onLoad={(e) => setMapDims({ width: e.target.naturalWidth, height: e.target.naturalHeight })}
            style={{ display: "block", maxWidth: "none", pointerEvents: "none" }}
          />
        ) : (
          <div
            className="grid place-items-center text-muted-foreground text-sm"
            style={{ width: 1200, height: 800, background: `repeating-linear-gradient(0deg, oklch(0.88 0.03 85) 0 1px, transparent 1px ${gridPx}px), repeating-linear-gradient(90deg, oklch(0.88 0.03 85) 0 1px, transparent 1px ${gridPx}px)`}}
          >
            Upload a map image to begin
          </div>
        )}

        <svg
          width="100%" height="100%"
          style={{ position: "absolute", left: 0, top: 0, overflow: "visible", pointerEvents: "none" }}
        >
          {mapDims && (
            <g>
              {Array.from({ length: Math.floor(mapDims.width / gridPx) + 1 }, (_, i) => i * gridPx).map((gx) => (
                <line
                  key={`gx-${gx}`}
                  x1={gx} y1={0} x2={gx} y2={mapDims.height}
                  stroke="oklch(0.55 0.05 60 / 0.25)"
                  strokeWidth={1 / zoom}
                />
              ))}
              {Array.from({ length: Math.floor(mapDims.height / gridPx) + 1 }, (_, i) => i * gridPx).map((gy) => (
                <line
                  key={`gy-${gy}`}
                  x1={0} y1={gy} x2={mapDims.width} y2={gy}
                  stroke="oklch(0.55 0.05 60 / 0.25)"
                  strokeWidth={1 / zoom}
                />
              ))}
            </g>
          )}
          {tour.edges.map((e) => {
            const a = wpById.get(e.source);
            const b = wpById.get(e.target);
            if (!a || !b) return null;
            const key = `${e.source}-${e.target}`;
            return (
<polyline
  key={key}
  points={`${a.x},${a.y} ${b.x},${a.y} ${b.x},${b.y}`}
  fill="none"
  stroke="oklch(0.68 0.12 75)"
  strokeWidth={2 / zoom}
  strokeLinecap="round"
  strokeLinejoin="round"
  style={{ pointerEvents: mode === "delete-edge" ? "stroke" : "none", cursor: mode === "delete-edge" ? "pointer" : "default" }}
  onClick={(ev) => { if (mode === "delete-edge") { ev.stopPropagation(); onDeleteEdge(e.source, e.target); } }}
/>
            );
          })}
          {mode === "delete-edge" && tour.edges.map((e) => {
            const a = wpById.get(e.source);
            const b = wpById.get(e.target);
            if (!a || !b) return null;
            return (
              <line
                key={`hit-${e.source}-${e.target}`}
                x1={a.x} y1={a.y} x2={b.x} y2={b.y}
                stroke="transparent"
                strokeWidth={14 / zoom}
                style={{ pointerEvents: "stroke", cursor: "pointer" }}
                onClick={(ev) => { ev.stopPropagation(); onDeleteEdge(e.source, e.target); }}
              />
            );
          })}
        </svg>

        {tour.waypoints.map((w) => {
          const isSelected = selectedId === w.id;
          const isConnectFrom = connectFromId === w.id;
          const size = 18 / zoom;
          return (
            <div
              key={w.id}
              onPointerDown={(e) => handleWaypointPointerDown(e, w)}
              onClick={(e) => handleWaypointClick(e, w)}
              style={{
                position: "absolute",
                left: w.x - size / 2,
                top: w.y - size / 2,
                width: size, height: size,
                cursor: mode === "select" ? "grab" : "pointer",
              }}
              className="group"
            >
              <div
                className={[
                  "flex h-full w-full items-center justify-center rounded-full border-2 shadow-md transition",
                  w.isArtifact
                    ? "bg-[oklch(0.78_0.13_80)] border-[oklch(0.45_0.08_60)]"
                    : "bg-white border-[oklch(0.4_0.04_60)]",
                  isSelected ? "ring-2 ring-primary ring-offset-1" : "",
                  isConnectFrom ? "ring-2 ring-status-info ring-offset-1" : "",
                ].join(" ")}
              >
                {w.isArtifact && (
                  <Star
                    size={size * 0.55}
                    strokeWidth={2.5}
                    fill="oklch(0.35 0.08 60)"
                    color="oklch(0.35 0.08 60)"
                  />
                )}
              </div>
              <div
                style={{
                  position: "absolute",
                  left: size + 4 / zoom,
                  top: 0,
                  fontSize: 11 / zoom,
                  whiteSpace: "nowrap",
                  pointerEvents: "none",
                }}
                className="font-medium text-foreground/80 bg-background/70 px-1 rounded"
              >
                {w.name}
              </div>
            </div>
          );
        })}
      </div>

      {/* Zoom controls */}
      <div className="absolute bottom-3 right-3 flex flex-col gap-1 rounded-md border border-border bg-card/95 p-1 shadow-md">
        <button
          className="h-8 w-8 rounded text-sm font-bold hover:bg-accent"
          onClick={(e) => { e.stopPropagation(); setZoom((z) => Math.min(5, z * 1.2)); }}
        >+</button>
        <button
          className="h-8 w-8 rounded text-sm font-bold hover:bg-accent"
          onClick={(e) => { e.stopPropagation(); setZoom((z) => Math.max(0.2, z / 1.2)); }}
        >−</button>
        <button
          className="h-8 w-8 rounded text-[10px] font-semibold hover:bg-accent"
          onClick={(e) => { e.stopPropagation(); fitToView(); }}
        >RST</button>
      </div>
      <div className="absolute bottom-3 left-3 rounded-md border border-border bg-card/95 px-2 py-1 text-[11px] text-muted-foreground shadow-md">
        Shift-drag to pan · Scroll to zoom · Zoom {Math.round(zoom * 100)}%
      </div>
    </div>
  );
}