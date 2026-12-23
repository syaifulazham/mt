"use client";

import { useEffect, useMemo, useRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import L from "leaflet";
import { MapContainer, Marker, Popup, TileLayer, Tooltip, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import { KIND_STYLE, itemKey, type OverviewItem, type OverviewKind, type Selection } from "./shared";

const MALAYSIA: L.LatLngBoundsExpression = [[0.85, 99.5], [7.4, 119.5]];

function pinIcon(kind: OverviewKind): L.DivIcon {
  const { Icon, color } = KIND_STYLE[kind];
  // Events are round pins, outreach square ones, so the two read apart without colour too.
  const radius = kind === "event" ? "50%" : "6px";
  const html = renderToStaticMarkup(
    <div style={{
      width: 26, height: 26, borderRadius: radius, background: color, color: "#fff", border: "2px solid #fff",
      boxShadow: "0 1px 4px rgba(0,0,0,.35)", display: "flex", alignItems: "center", justifyContent: "center",
    }}>
      <Icon size={14} strokeWidth={2.25} />
    </div>,
  );
  return L.divIcon({ html, className: "", iconSize: [26, 26], iconAnchor: [13, 13], popupAnchor: [0, -14], tooltipAnchor: [14, 0] });
}

function Details({ item, withLink }: { item: OverviewItem; withLink?: boolean }) {
  const { label, color } = KIND_STYLE[item.kind];
  return (
    <div style={{ width: 260, whiteSpace: "normal" }} className="space-y-1 text-xs text-zinc-700">
      <p className="text-[10px] font-semibold uppercase tracking-wide" style={{ color }}>{label}</p>
      <p className="text-sm font-semibold leading-snug text-zinc-900">{item.name}</p>
      {item.date && <p>{item.date}</p>}
      {item.place && <p className="text-zinc-500">{item.place}{item.state ? `, ${item.state}` : ""}</p>}
      {item.tags.length > 0 && <p className="text-zinc-500">{item.tags.join(" · ")}</p>}
      {item.details.map(([k, v]) => (
        <p key={k}><span className="text-zinc-400">{k}:</span> {v}</p>
      ))}
      {withLink && (
        <p className="pt-1"><a href={item.href} className="font-medium text-violet-700 hover:underline">Buka →</a></p>
      )}
    </div>
  );
}

function FlyTo({ selected, markers }: { selected: Selection; markers: React.RefObject<Map<string, L.Marker>> }) {
  const map = useMap();
  useEffect(() => {
    if (!selected) return;
    const m = markers.current.get(selected.key);
    if (!m) return;
    m.closeTooltip();
    map.flyTo(m.getLatLng(), Math.max(map.getZoom(), 14), { duration: 0.8 });
    map.once("moveend", () => m.openPopup());
  }, [map, selected, markers]);
  return null;
}

export default function OverviewMap({ items, selected }: { items: OverviewItem[]; selected: Selection }) {
  const icons = useMemo(() => ({ event: pinIcon("event"), outreach: pinIcon("outreach") }), []);
  const markers = useRef(new Map<string, L.Marker>());
  const placed = items.filter((i): i is OverviewItem & { lat: number; lng: number } => i.lat != null && i.lng != null);

  return (
    <MapContainer bounds={MALAYSIA} className="h-full w-full" scrollWheelZoom>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
      />
      {placed.map((i) => {
        const k = itemKey(i);
        return (
          <Marker
            key={k}
            position={[i.lat, i.lng]}
            icon={icons[i.kind]}
            zIndexOffset={i.kind === "event" ? 1000 : 0}
            ref={(m) => { if (m) markers.current.set(k, m); else markers.current.delete(k); }}
          >
            <Tooltip direction="right"><Details item={i} /></Tooltip>
            <Popup minWidth={240} maxWidth={300}><Details item={i} withLink /></Popup>
          </Marker>
        );
      })}
      <FlyTo selected={selected} markers={markers} />
      <div className="pointer-events-none absolute bottom-6 right-2 z-[1000] space-y-1 rounded-md bg-white/90 px-2.5 py-1.5 text-xs text-zinc-600 shadow">
        {(Object.keys(KIND_STYLE) as OverviewKind[]).map((k) => {
          const { label, Icon, color } = KIND_STYLE[k];
          return (
            <p key={k} className="flex items-center gap-1.5">
              <span style={{ background: color, borderRadius: k === "event" ? "50%" : 3 }} className="flex h-4 w-4 items-center justify-center text-white">
                <Icon size={10} />
              </span>{label}
            </p>
          );
        })}
      </div>
    </MapContainer>
  );
}
