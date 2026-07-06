import {
  createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef,
} from "react";
import * as api from "./api.js";

const DEFAULT_TOUR_ID = "tour_001";
const LOCAL_TOUR_CACHE_PREFIX = "sentinel.tour.cache.";

function loadTourCache(tourId) {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${LOCAL_TOUR_CACHE_PREFIX}${tourId}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveTourCache(tourId, tour) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      `${LOCAL_TOUR_CACHE_PREFIX}${tourId}`,
      JSON.stringify({
        waypoints: tour.waypoints.map((w) => ({
          ...w,
          mapPos: [w.x, w.y],
        })),
        name: tour.name,
      }),
    );
  } catch {
    // ignore localStorage failures
  }
}

function mergeWaypointsWithCache(waypoints, cache) {
  if (!cache?.waypoints || !Array.isArray(cache.waypoints)) return waypoints;
  const cacheById = new Map(cache.waypoints.map((w) => [w.id, w]));
  return Object.fromEntries(
    Object.entries(waypoints).map(([id, w]) => [
      id,
      { ...w, ...cacheById.get(id) },
    ]),
  );
}

const initialState = {
  tourId: DEFAULT_TOUR_ID,
  loading: true,
  error: null,
  tour: { id: DEFAULT_TOUR_ID, name: "", waypoints: [], mapImage: null, mapMeta: null },
  artifacts: {},
};

function reducer(state, action) {
  switch (action.type) {
    case "LOAD_START":
      return { ...state, loading: true, error: null };

    case "LOAD_SUCCESS": {
      const { tour, waypoints, artifacts } = action.payload;
      const cache = loadTourCache(tour.tour_id ?? tour.id ?? DEFAULT_TOUR_ID);
      const mergedWaypoints = cache ? mergeWaypointsWithCache(waypoints, cache) : waypoints;
      const wpList = (tour.waypoints ?? []).map((id) => {
        const w = mergedWaypoints[id] ?? { id };
        return {
          id: w.id,
          name: w.name ?? w.id,
          x: w.mapPos?.[0] ?? w.x ?? 0,
          y: w.mapPos?.[1] ?? w.y ?? 0,
          links: w.links ?? [],
          panoramaUrl: w.image ? `${api.API_BASE}${w.image}` : null,
          isArtifact: w.isArtifact ?? false,
          artifactIds: w.artifactIds ?? [],
          artifactMarkers: w.artifactMarkers ?? {},
        };
      });
return {
  ...state,
  loading: false,
  error: null,
  tour: {
    ...tour,
    id: tour.tour_id ?? tour.id ?? DEFAULT_TOUR_ID,
    waypoints: wpList,
    mapImage: tour.map_image ?? null,
    mapMeta: tour.mapMeta ?? null,
  },
  artifacts,
};
    }

    case "LOAD_ERROR":
      return { ...state, loading: false, error: action.payload };

    case "SET_MAP": {
      const payload = action.payload;
      if (typeof payload === "string") {
        return { ...state, tour: { ...state.tour, mapImage: payload, mapMeta: null } };
      }
      return {
        ...state,
        tour: {
          ...state.tour,
          mapImage: payload?.imageDataUrl ?? payload?.mapImage ?? payload?.map_url ?? null,
          mapMeta: payload?.mapMeta ?? payload?.meta ?? null,
        },
      };
    }

    case "ADD_WAYPOINT": {
      const { x, y } = action.payload;
      const n = state.tour.waypoints.length + 1;
      const id = `waypoint_${String(n).padStart(3, "0")}`;
      const wp = {
        id, name: `Waypoint ${n}`, x, y,
        links: [], panoramaUrl: null, isArtifact: false,
        artifactIds: [], artifactMarkers: {},
      };
      return { ...state, tour: { ...state.tour, waypoints: [...state.tour.waypoints, wp] } };
    }

    case "UPSERT_WAYPOINT": {
      const wp = action.payload;
      const list = state.tour.waypoints.map((w) => (w.id === wp.id ? { ...w, ...wp } : w));
      const exists = list.some((w) => w.id === wp.id);
      return { ...state, tour: { ...state.tour, waypoints: exists ? list : [...list, wp] } };
    }

    case "DELETE_WAYPOINT": {
      const id = action.payload;
      const list = state.tour.waypoints
        .filter((w) => w.id !== id)
        .map((w) => ({ ...w, links: (w.links ?? []).filter((l) => l !== id) }));
      return { ...state, tour: { ...state.tour, waypoints: list } };
    }

    case "TOGGLE_ARTIFACT": {
      const id = action.payload;
      const list = state.tour.waypoints.map((w) =>
        w.id === id ? { ...w, isArtifact: !w.isArtifact } : w);
      return { ...state, tour: { ...state.tour, waypoints: list } };
    }

    case "ADD_EDGE": {
      const { source, target } = action.payload;
      if (source === target) return state;
      const list = state.tour.waypoints.map((w) => {
        if (w.id === source && !(w.links ?? []).includes(target)) {
          return { ...w, links: [...(w.links ?? []), target] };
        }
        if (w.id === target && !(w.links ?? []).includes(source)) {
          return { ...w, links: [...(w.links ?? []), source] };
        }
        return w;
      });
      return { ...state, tour: { ...state.tour, waypoints: list } };
    }

    case "DELETE_EDGE": {
      const { source, target } = action.payload;
      const list = state.tour.waypoints.map((w) => {
        if (w.id === source) return { ...w, links: (w.links ?? []).filter((l) => l !== target) };
        if (w.id === target) return { ...w, links: (w.links ?? []).filter((l) => l !== source) };
        return w;
      });
      return { ...state, tour: { ...state.tour, waypoints: list } };
    }

    case "UPSERT_ARTIFACT": {
      const a = action.payload;
      return { ...state, artifacts: { ...state.artifacts, [a.id]: a } };
    }

    case "SET_MARKER": {
      const { waypointId, artifactId, pos } = action.payload;
      const list = state.tour.waypoints.map((w) => {
        if (w.id !== waypointId) return w;
        return { ...w, artifactMarkers: { ...w.artifactMarkers, [artifactId]: pos } };
      });
      return { ...state, tour: { ...state.tour, waypoints: list } };
    }

    default:
      return state;
  }
}

const TourContext = createContext(null);

export function TourProvider({ tourId = DEFAULT_TOUR_ID, children }) {
  const [state, dispatch] = useReducer(reducer, { ...initialState, tourId });
  const tourIdRef = useRef(tourId);
  tourIdRef.current = tourId;

  const reload = useCallback(async () => {
    dispatch({ type: "LOAD_START" });
    try {
      const data = await api.getTour(tourIdRef.current);
      dispatch({ type: "LOAD_SUCCESS", payload: data });
    } catch (e) {
      dispatch({ type: "LOAD_ERROR", payload: e.message });
    }
  }, []);

  const hasLoadedRef = useRef(false);
  const saveTimeoutRef = useRef(null);

  const saveTour = useCallback(async () => {
    try {
      const { waypoints, mapMeta } = state.tour;
      const payload = waypoints.map((w) => {
        const world = pixelToMapFrame(w.x, w.y, mapMeta);
        return {
          id: w.id,
          name: w.name,
          x: w.x,
          y: w.y,
          mapX: world?.x ?? null,
          mapY: world?.y ?? null,
          links: w.links ?? [],
          isArtifact: w.isArtifact,
          artifactIds: w.artifactIds ?? [],
        };
      });
      await fetch(`${api.API_BASE}/api/tours/${tourIdRef.current}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ waypoints: payload }),
      });
    } catch (e) {
      console.error("saveTour failed:", e);
    }
  }, [state.tour]);

  const flushSave = useCallback(() => {
    if (saveTimeoutRef.current) {
      window.clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
      saveTour().catch(() => {});
    }
  }, [saveTour]);

  useEffect(() => {
    tourIdRef.current = tourId;
    reload();
  }, [tourId]);

  useEffect(() => {
    if (state.loading) return;
    if (!hasLoadedRef.current) {
      hasLoadedRef.current = true;
      return;
    }

    saveTourCache(tourIdRef.current, state.tour);

    if (saveTimeoutRef.current) {
      window.clearTimeout(saveTimeoutRef.current);
    }

    saveTimeoutRef.current = window.setTimeout(() => {
      saveTour().catch(() => {});
      saveTimeoutRef.current = null;
    }, 250);

    return () => {
      if (saveTimeoutRef.current) {
        window.clearTimeout(saveTimeoutRef.current);
      }
    };
  }, [saveTour, state.loading, state.tour.waypoints, state.tour.name]);

  useEffect(() => {
    const handleUnload = () => {
      flushSave();
    };

    window.addEventListener("beforeunload", handleUnload);
    window.addEventListener("pagehide", handleUnload);

    return () => {
      window.removeEventListener("beforeunload", handleUnload);
      window.removeEventListener("pagehide", handleUnload);
    };
  }, [flushSave]);

  // --- Map ---
  const setMap = useCallback((dataUrl) => {
    dispatch({ type: "SET_MAP", payload: dataUrl });
    // Not persisted to Flask yet — no endpoint for map image upload
  }, []);

  const loadNavigationMap = useCallback(async (robotId = "default") => {
    try {
      const res = await fetch(`${api.API_BASE}/api/navigation/map/${encodeURIComponent(robotId)}`, { cache: "no-store" });
      if (!res.ok) return false;
      const payload = await res.json();
      dispatch({ type: "SET_MAP", payload });
      return Boolean(payload?.imageDataUrl || payload?.mapImage || payload?.map_url);
    } catch (e) {
      console.warn("loadNavigationMap failed:", e);
      return false;
    }
  }, []);

  // --- Waypoints / graph (canvas edits — local only, no backend endpoint yet) ---
  const addWaypoint = useCallback((x, y) => {
    dispatch({ type: "ADD_WAYPOINT", payload: { x, y } });
  }, []);

  const updateWaypoint = useCallback((id, patch) => {
    dispatch({ type: "UPSERT_WAYPOINT", payload: { id, ...patch } });
  }, []);

  const deleteWaypoint = useCallback((id) => {
    dispatch({ type: "DELETE_WAYPOINT", payload: id });
  }, []);

  const toggleArtifact = useCallback((id) => {
    dispatch({ type: "TOGGLE_ARTIFACT", payload: id });
  }, []);

  const addEdge = useCallback((source, target) => {
    dispatch({ type: "ADD_EDGE", payload: { source, target } });
  }, []);

  const deleteEdge = useCallback((source, target) => {
    dispatch({ type: "DELETE_EDGE", payload: { source, target } });
  }, []);

  // --- Artifacts (persisted) ---
  const upsertArtifact = useCallback(async (artifact) => {
    dispatch({ type: "UPSERT_ARTIFACT", payload: artifact });
    try {
      await api.upsertArtifact(artifact.id, artifact);
    } catch (e) {
      console.error("upsertArtifact failed:", e);
    }
  }, []);

  const setMarker = useCallback(async (waypointId, artifactId, pos) => {
    if (!pos) return; // clearing not yet supported server-side
    dispatch({ type: "SET_MARKER", payload: { waypointId, artifactId, pos } });
    try {
      await api.saveMarker(tourIdRef.current, waypointId, artifactId, pos);
    } catch (e) {
      console.error("saveMarker failed:", e);
    }
  }, []);

  const linkArtifact = useCallback(async (waypointId, artifactIds) => {
    const ids = Array.isArray(artifactIds) ? artifactIds : [artifactIds];
    const isArtifact = ids.length > 0;
    try {
      const updated = await api.setWaypointArtifact(tourIdRef.current, waypointId, isArtifact, ids);
      dispatch({
        type: "UPSERT_WAYPOINT",
        payload: {
          id: waypointId,
          isArtifact: updated.isArtifact,
          artifactIds: updated.artifactIds ?? [],
          artifactMarkers: updated.artifactMarkers ?? {},
        },
      });
    } catch (e) {
      console.error("linkArtifact failed:", e);
    }
  }, []);

  // Derive flat edges list from per-waypoint links, for canvas/stats code
  const edges = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const w of state.tour.waypoints) {
      for (const targetId of w.links ?? []) {
        const key = [w.id, targetId].sort().join(":");
        if (seen.has(key)) continue;
        seen.add(key);
        list.push({ source: w.id, target: targetId });
      }
    }
    return list;
  }, [state.tour.waypoints]);

  const value = {
    ...state,
    tour: { ...state.tour, edges },
    reload,
    saveTour,
    setMap,
    loadNavigationMap,
    addWaypoint,
    updateWaypoint,
    deleteWaypoint,
    toggleArtifact,
    addEdge,
    deleteEdge,
    upsertArtifact,
    setMarker,
    linkArtifact,
    artifactList: Object.values(state.artifacts),
  };

  return <TourContext.Provider value={value}>{children}</TourContext.Provider>;
}

export function useTourStore() {
  const ctx = useContext(TourContext);
  if (!ctx) throw new Error("useTourStore must be used inside <TourProvider>");
  return ctx;
}

// --- Pure utils (x/y + edges based — used by VirtualTourTab) ---

// Coordinate conversion: canvas pixel space -> Nav2 `map` frame (meters).
// mapMeta.origin = [origin_x, origin_y, yaw] is the world-frame pose of the
// image's LOWER-LEFT pixel (ROS map_server convention, see app.py
// _read_map_yaml_metadata). Canvas pixel (0,0) is top-left, y-down, so the
// vertical axis flips against mapMeta.height. Yaw assumed 0 (slam_toolbox
// map_saver default) — add rotation here if that's ever non-zero.
export function pixelToMapFrame(px, py, mapMeta) {
  if (!mapMeta || mapMeta.resolution == null || !mapMeta.origin || !mapMeta.height) return null;
  const [originX, originY] = mapMeta.origin;
  const res = mapMeta.resolution;
  return { x: originX + px * res, y: originY + (mapMeta.height - py) * res };
}

export function mapFrameToPixel(x, y, mapMeta) {
  if (!mapMeta || mapMeta.resolution == null || !mapMeta.origin || !mapMeta.height) return null;
  const [originX, originY] = mapMeta.origin;
  const res = mapMeta.resolution;
  return { x: (x - originX) / res, y: mapMeta.height - (y - originY) / res };
}

export function edgeLength(tour) {
  const byId = new Map(tour.waypoints.map((w) => [w.id, w]));
  let total = 0;
  for (const e of tour.edges ?? []) {
    const a = byId.get(e.source);
    const b = byId.get(e.target);
    if (!a || !b) continue;
    total += Math.hypot(a.x - b.x, a.y - b.y);
  }
  return Math.round(total);
}

export function disconnectedWaypoints(tour) {
  if (tour.waypoints.length === 0) return [];
  const adj = new Map();
  for (const w of tour.waypoints) adj.set(w.id, []);
  for (const e of tour.edges ?? []) {
    adj.get(e.source)?.push(e.target);
    adj.get(e.target)?.push(e.source);
  }
  const start = tour.waypoints[0].id;
  const seen = new Set([start]);
  const q = [start];
  while (q.length) {
    const cur = q.shift();
    for (const n of adj.get(cur) ?? []) {
      if (!seen.has(n)) { seen.add(n); q.push(n); }
    }
  }
  return tour.waypoints.filter((w) => !seen.has(w.id)).map((w) => w.id);
}