import { useEffect, useRef, useState } from "react";








/**
 * Photo Sphere Viewer wrapper.
 * The library is loaded dynamically (client-only) to avoid SSR.
 */
export function PanoramaViewer({
  imageUrl,
  marker,
  artifactName,
  onClick,
}) {
  const containerRef = useRef(null);
  const viewerRef = useRef(null);
  const markersPluginRef = useRef(null);
  const [viewerReady, setViewerReady] = useState(false);

  const onClickRef = useRef(onClick);
  onClickRef.current = onClick;

  useEffect(() => {
    if (!imageUrl) return;

    let cancelled = false;

    (async () => {
      if (typeof window === "undefined" || !containerRef.current) return;

      const [{ Viewer }, { MarkersPlugin }] = await Promise.all([
        import("@photo-sphere-viewer/core"),
        import("@photo-sphere-viewer/markers-plugin"),
      ]);

      await import("@photo-sphere-viewer/core/index.css");
      await import("@photo-sphere-viewer/markers-plugin/index.css");

      if (cancelled || !containerRef.current) return;

      const viewer = new Viewer({
        container: containerRef.current,
        panorama: imageUrl,
        navbar: ["zoom", "fullscreen"],
        defaultZoomLvl: 30,
        plugins: [[MarkersPlugin, {}]],
      });

      viewerRef.current = viewer;
      markersPluginRef.current = viewer.getPlugin(MarkersPlugin);
      setViewerReady(true);

      viewer.addEventListener("click", (e) => {
        const { yaw, pitch } = e.data;

        onClickRef.current?.(
          yaw * 180 / Math.PI,
          pitch * 180 / Math.PI
        );
      });
    })();

    return () => {
      cancelled = true;

      try {
        viewerRef.current?.destroy?.();
      } catch {}

      viewerRef.current = null;
      markersPluginRef.current = null;
      setViewerReady(false);
    };
  }, [imageUrl]);

  useEffect(() => {
    if (!viewerReady || !markersPluginRef.current) return;
    const plugin = markersPluginRef.current;

    plugin.clearMarkers();
    if (!marker) return;

    const yawRad = marker.yaw * Math.PI / 180;
    const pitchRad = marker.pitch * Math.PI / 180;

    plugin.addMarker({
      id: "artifact-marker",
      position: {
        yaw: yawRad,
        pitch: pitchRad,
      },
      width: 36,
      height: 36,
      anchor: "center",
      tooltip: artifactName ? `${artifactName} marker` : "Artifact marker",
      html: `
        <div style="display:flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:50%;background:rgba(199,141,13,0.95);box-shadow:0 0 0 4px rgba(199,141,13,0.15);color:white;font-size:18px;">
          ★
        </div>
      `,
    });
  }, [marker, artifactName, viewerReady]);

  if (!imageUrl) {
    return (
      <div
        className="grid h-full w-full place-items-center rounded-md border border-border bg-muted/30"
        style={{ minHeight: 360 }}
      >
        <div className="text-center">
          <div className="text-sm font-medium">
            Panorama not available
          </div>

          <div className="mt-1 text-xs text-muted-foreground">
            Run the stitching pipeline to generate a panorama for this waypoint.
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="h-full w-full rounded-md border border-border bg-black"
      style={{ minHeight: 360 }}
    />
  );
}