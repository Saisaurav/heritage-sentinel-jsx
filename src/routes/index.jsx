import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Camera, Activity, Map as MapIcon, Box } from "lucide-react";
import { LiveControlTab } from "@/components/dashboard/LiveControlTab";
import { VirtualTourTab } from "@/components/dashboard/VirtualTourTab";
import { PhotogrammetryTab } from "@/components/dashboard/PhotogrammetryTab";
import { ManualControlTab } from "@/components/dashboard/ManualControlTab";
import { TourProvider } from "@/lib/tour-store.jsx";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Heritage Sentinel — Control" },
      { name: "description", content: "Operator dashboard for the Heritage Sentinel museum scanning robot." },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
    ],
  }),
  component: Index,
});

const TABS = [
  { key: "live", label: "Live Control", icon: <Activity className="h-4 w-4" /> },
  { key: "tour", label: "Virtual Tour", icon: <MapIcon className="h-4 w-4" /> },
  { key: "photogrammetry", label: "Photogrammetry", icon: <Box className="h-4 w-4" /> },
  { key: "manual", label: "Manual Control", icon: <Camera className="h-4 w-4" /> },
];

function Index() {
  const [tab, setTab] = useState("live");
  const [tourId, setTourId] = useState(
    () => (typeof window !== "undefined" && localStorage.getItem("sentinel.tour_id")) || "tour_001"
  );

  const handleTourIdChange = (id) => {
    setTourId(id);
    if (typeof window !== "undefined") localStorage.setItem("sentinel.tour_id", id);
  };

  return (
    <div className="min-h-screen bg-background text-foreground antialiased">
      <div className="mx-auto flex min-h-screen w-full max-w-[1400px] flex-col gap-3 p-3 lg:p-4">
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-md bg-primary/15 text-primary">
              <Camera className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-2xl font-semibold leading-tight tracking-tight">
                Heritage Sentinel <span className="text-primary">— Control</span>
              </h1>
              <p className="text-xs text-muted-foreground">
                Museum scanning robot · operator console
              </p>
            </div>
          </div>
          <nav className="flex items-center gap-1 rounded-md border border-border bg-background p-1">
            {TABS.map((t) => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={[
                  "flex items-center gap-1.5 rounded px-3 py-2 text-sm font-semibold transition",
                  tab === t.key
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-foreground/70 hover:bg-accent",
                ].join(" ")}
              >
                {t.icon}
                {t.label}
              </button>
            ))}
          </nav>
        </header>

        <main className="flex min-h-0 flex-1 flex-col">
    <TourProvider tourId={tourId}>
      {tab === "live" && <LiveControlTab tourId={tourId} onTourIdChange={handleTourIdChange} />}
      {tab === "tour" && <VirtualTourTab />}
      {tab === "photogrammetry" && <PhotogrammetryTab />}
      {tab === "manual" && <ManualControlTab />}
    </TourProvider>
        </main>
      </div>
    </div>
  );
}