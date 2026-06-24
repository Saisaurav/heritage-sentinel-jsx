import { useEffect, useRef, useState, createElement } from "react";
import { Maximize2, RotateCw, Box } from "lucide-react";















export function ModelViewer({ glbUrl, artifactName }) {
  const [autoRotate, setAutoRotate] = useState(true);
  const [wireframe, setWireframe] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (customElements.get("model-viewer")) { setLoaded(true); return; }
    const s = document.createElement("script");
    s.type = "module";
    s.src = "https://unpkg.com/@google/model-viewer@4.0.0/dist/model-viewer.min.js";
    s.onload = () => setLoaded(true);
    document.head.appendChild(s);
  }, []);

  const enterFullscreen = () => {
    wrapRef.current?.requestFullscreen?.();
  };

  if (!glbUrl) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 rounded-md border border-dashed border-border bg-muted/30 p-8 text-center">
        <Box className="h-10 w-10 text-muted-foreground" />
        <p className="text-sm font-medium text-muted-foreground">3D model not yet generated.</p>
        <p className="text-xs text-muted-foreground/80">A GLB will appear here once Meshroom finishes processing.</p>
      </div>
    );
  }

  return (
    <div ref={wrapRef} className="relative h-full min-h-[360px] w-full overflow-hidden rounded-md border border-border bg-black">
      {loaded ? (
        createElement("model-viewer", {
          src: glbUrl,
          alt: artifactName ?? "Artifact 3D model",
          "camera-controls": true,
          "auto-rotate": autoRotate ? true : undefined,
          exposure: "1.0",
          "shadow-intensity": "1",
          style: {
            width: "100%", height: "100%", background: "#1a1814",
            filter: wireframe ? "invert(1) hue-rotate(180deg) contrast(1.4)" : "none",
          },
        })
      ) : (
        <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
          Loading viewer…
        </div>
      )}
      <div className="absolute right-3 top-3 flex flex-col gap-2">
        <button
          onClick={() => setAutoRotate((v) => !v)}
          className="flex items-center gap-1.5 rounded-md border border-border bg-card/90 px-3 py-1.5 text-xs font-semibold backdrop-blur"
          title="Toggle auto-rotate"
        >
          <RotateCw className="h-3.5 w-3.5" />
          {autoRotate ? "Auto-rotate: on" : "Auto-rotate: off"}
        </button>
        <button
          onClick={() => setWireframe((v) => !v)}
          className="flex items-center gap-1.5 rounded-md border border-border bg-card/90 px-3 py-1.5 text-xs font-semibold backdrop-blur"
        >
          <Box className="h-3.5 w-3.5" />
          {wireframe ? "Wireframe: on" : "Wireframe: off"}
        </button>
        <button
          onClick={enterFullscreen}
          className="flex items-center gap-1.5 rounded-md border border-border bg-card/90 px-3 py-1.5 text-xs font-semibold backdrop-blur"
        >
          <Maximize2 className="h-3.5 w-3.5" />
          Fullscreen
        </button>
      </div>
    </div>
  );
}