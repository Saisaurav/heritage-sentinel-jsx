/**
 * api.js — all communication with the Heritage Sentinel Flask server.
 *
 * The base URL is resolved at runtime so the same build works whether you're
 * hitting the Pi over LAN (http://192.168.1.42:5000) or localhost in dev.
 *
 * Override by setting window.__SENTINEL_API__ before the app loads, e.g.:
 *   <script>window.__SENTINEL_API__ = "http://192.168.1.42:5000"</script>
 * or via Vite's define/env injection at build time.
 */

export const API_BASE =
  (typeof window !== "undefined" && window.__SENTINEL_API__) ||
  import.meta.env.VITE_API_BASE ||
  "http://localhost:5000";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...options.headers },
    ...options,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`${options.method ?? "GET"} ${path} → ${res.status}: ${text}`);
  }
  return res.json();
}

// ---------------------------------------------------------------------------
// Session endpoints (LiveControlTab — robot scan control)
// ---------------------------------------------------------------------------

/** Tell Flask to start a new scan session. Returns { session_id }. */
export async function sessionStart() {
  return request("/session/start", { method: "POST" });
}

/** Tell Flask to end a session. */
export async function sessionEnd(sessionId) {
  return request("/session/end", {
    method: "POST",
    body: JSON.stringify({ session_id: sessionId }),
  });
}

/** Relay a robot command to the Flask command endpoint so the robot can pick it up. */
export async function relayRobotCommand(command) {
  return request("/api/robot/command", {
    method: "POST",
    body: JSON.stringify(command),
  });
}

/** Poll for live session status. Returns the full session object. */
export async function sessionStatus(sessionId) {
  return request(`/session/status/${encodeURIComponent(sessionId)}`);
}

/** Pause a running session. */
export async function sessionPause(sessionId) {
  return request("/session/pause", {
    method: "POST",
    body: JSON.stringify({ session_id: sessionId }),
  });
}

/** Resume a paused session. */
export async function sessionResume(sessionId) {
  return request("/session/resume", {
    method: "POST",
    body: JSON.stringify({ session_id: sessionId }),
  });
}

// ---------------------------------------------------------------------------
// Tour / waypoint endpoints (VirtualTourTab + PhotogrammetryTab)
// ---------------------------------------------------------------------------

/** Fetch the full merged tour payload: { tour, waypoints, artifacts }. */
export async function getTour(tourId) {
  return request(`/api/tours/${encodeURIComponent(tourId)}`);
}

/**
 * Save the in-panorama marker position for one artifact on a waypoint.
 * @param {string} tourId
 * @param {string} waypointId
 * @param {string} artifactId
 * @param {{ yaw: number, pitch: number }} pos
 */
export async function saveMarker(tourId, waypointId, artifactId, pos) {
  return request(`/api/tours/${tourId}/waypoints/${waypointId}/marker`, {
    method: "POST",
    body: JSON.stringify({ artifact_id: artifactId, ...pos }),
  });
}

/**
 * Link or unlink artifact(s) to a waypoint.
 * @param {string} tourId
 * @param {string} waypointId
 * @param {boolean} isArtifact
 * @param {string[]} artifactIds   — pass [] when unsetting
 */
export async function setWaypointArtifact(tourId, waypointId, isArtifact, artifactIds = []) {
  return request(`/api/tours/${tourId}/waypoints/${waypointId}/artifact`, {
    method: "POST",
    body: JSON.stringify({ isArtifact, artifactIds }),
  });
}

// ---------------------------------------------------------------------------
// Artifact database endpoints
// ---------------------------------------------------------------------------

/** Fetch a single artifact's metadata. */
export async function getArtifact(artifactId) {
  return request(`/api/artifacts/${encodeURIComponent(artifactId)}`);
}

/**
 * Create or update artifact metadata (upsert).
 * @param {string} artifactId
 * @param {object} fields  — name, description, origin, period, material, etc.
 */
export async function upsertArtifact(artifactId, fields) {
  return request(`/api/artifacts/${encodeURIComponent(artifactId)}`, {
    method: "POST",
    body: JSON.stringify(fields),
  });
}

// ---------------------------------------------------------------------------
// Processing / status endpoints
// ---------------------------------------------------------------------------

/** Trigger panorama stitching for a waypoint. Returns { status: "queued" }. */
export async function processWaypoint(tourId, waypointId) {
  return request(`/api/process/${tourId}/${waypointId}`, { method: "POST" });
}

/** Trigger photogrammetry for an artifact. Returns { status: "queued" }. */
export async function processArtifact(tourId, artifactId) {
  return request(`/api/process-artifact/${tourId}/${artifactId}`, { method: "POST" });
}

/** Poll processing status for a waypoint or artifact. */
export async function getProcessingStatus(tourId, kind, itemId) {
  // kind = "waypoint" | "artifact"
  return request(`/api/status/${tourId}/${kind}/${encodeURIComponent(itemId)}`);
}