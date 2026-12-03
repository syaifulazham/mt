"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import Link from "next/link";
import {
  ArrowLeft, ClipboardList, Users, BarChart3, Gavel, Trophy, UserPlus, ClipboardCheck,
  LayoutDashboard, Scale, Award, Globe, Globe2, Megaphone, Fingerprint, MonitorPlay, UserCheck, Sparkles, Medal, Joystick, Plane,
  Camera, Images, Swords, BookOpen, ListChecks,
} from "lucide-react";
import type { OrganizerRole } from "@/types";

// Events whose results roll up into a medal tally by state.
const MEDAL_TALLY_SCOPES = ["NATIONAL", "ONLINE_NATIONAL"];
const ONLINE_SCOPES = ["ONLINE_NATIONAL", "ONLINE_STATE", "ONLINE_ZONE", "ONLINE_OPEN"];

// Canvas geometry
const CARD_W   = 260;
const CARD_H   = 200; // generous estimate — only used for canvas height, not positioning
const COL      = [0, 320, 640] as const;
const ROW      = [0, 260, 520, 780] as const; // extra row gap so diagonal arcs clear card bottoms
const CANVAS_W = COL[2] + CARD_W; // 900

type EventSummary = {
  id: string; name: string; slug: string; scope: string; status: string;
  /** Penyertaan Antarabangsa switched on for this event (Acara → Penyertaan Antarabangsa). */
  allowInternational?: boolean;
  startDate: Date | null; endDate: Date | null;
};

type Module = {
  icon: React.ElementType;
  title: string;
  description: string;
  color: string;
  bg: string;
  border: string;
  href?: string;
  /** Extra buttons on the card, each to a page under the event's manage path. */
  actions?: { label: string; href: string; icon: React.ElementType }[];
  /** Replaces the "Buka" corner badge, e.g. an option not switched on for this event. */
  badge?: { label: string; cls: string };
  /** Shown dimmed: an option the event has not switched on. */
  muted?: boolean;
  pos: { x: number; y: number };
};

/** `gutter`: leave the card's right side, run up the gap to the next column and enter the target from below — for a target in the same column with another card in between. */
/** `lane`: leave the side facing `lane` (an x between columns), run along it and enter the target's side facing it; `fromDy`/`toDy` shift the ends from the cards' centres, so two edges can share a gap without crossing. */
type Lane       = { x: number; fromDy?: number; toDy?: number };
type EdgeDef    = { from: string; to: string; color: string; dashed?: boolean; arcDir?: 1 | -1; route?: "gutter"; lane?: Lane };
type ArrowEntry = { d: string; color: string; dashed?: boolean; id: string };

// ─── Main flow ───────────────────────────────────────────────────────────────
//  Row 0: Pra-Pendaftaran  | Pendaftaran Disahkan | Log Kehadiran
//  Row 1: Laporan          | Dashboard Kehadiran  | Penghakiman   ← col-2 vertical spine
//  Row 2:                  |                      | Keputusan
const MAIN_MODULES: Module[] = [
  {
    icon: ClipboardList,
    title: "Pra-Pendaftaran",
    description: "Urus penyertaan dan pengesahan peserta sebelum acara bermula.",
    color: "text-blue-600", bg: "bg-blue-50", border: "border-blue-100",
    href: "preregistration",
    pos: { x: COL[0], y: ROW[0] },
  },
  {
    icon: ClipboardCheck,
    title: "Pendaftaran Telah Disahkan",
    description: "Senarai pasukan status ACCEPT beserta status kehadiran mereka.",
    color: "text-cyan-600", bg: "bg-cyan-50", border: "border-cyan-100",
    href: "attendance/confirmed",
    pos: { x: COL[1], y: ROW[0] },
  },
  {
    icon: Users,
    title: "Log Kehadiran Peserta",
    description: "Rekod kehadiran peserta semasa hari acara berlangsung.",
    color: "text-emerald-600", bg: "bg-emerald-50", border: "border-emerald-100",
    href: "attendance",
    pos: { x: COL[2], y: ROW[0] },
  },
  {
    icon: BarChart3,
    title: "Laporan",
    description: "Jana laporan statistik penyertaan dan prestasi peserta.",
    color: "text-violet-600", bg: "bg-violet-50", border: "border-violet-100",
    href: "reports",
    pos: { x: COL[0], y: ROW[1] },
  },
  {
    icon: LayoutDashboard,
    title: "Dashboard Kehadiran",
    description: "Paparan statistik kehadiran peserta secara langsung.",
    color: "text-teal-600", bg: "bg-teal-50", border: "border-teal-100",
    href: "attendance/dashboard",
    pos: { x: COL[1], y: ROW[1] },
  },
  {
    icon: Gavel,
    title: "Penghakiman",
    description: "Uruskan panel hakim, kriteria penilaian, dan markah.",
    color: "text-amber-600", bg: "bg-amber-50", border: "border-amber-100",
    href: "judging",
    actions: [{ label: "Scoreboard", href: "scoreboard", icon: Swords }],
    pos: { x: COL[2], y: ROW[1] },
  },
  {
    icon: Trophy,
    title: "Keputusan",
    description: "Papar dan umumkan keputusan rasmi pertandingan.",
    color: "text-rose-600", bg: "bg-rose-50", border: "border-rose-100",
    href: "results",
    pos: { x: COL[2], y: ROW[2] },
  },
];

// Per-participant attendance from the competition counter, attached below the
// attendance dashboard (physical events only — hidden with the other attendance
// cards for online events, which is also when the Webcraft card can take this slot).
const INDIVIDUAL_ATTENDANCE_MODULE: Module = {
  icon: UserCheck,
  title: "Kehadiran Individu",
  description: "Kehadiran setiap peserta mengikut negeri, pasukan hadir penuh dan ahli yang tidak hadir.",
  color: "text-teal-600", bg: "bg-teal-50", border: "border-teal-100",
  href: "attendance/individual",
  pos: { x: COL[1], y: ROW[2] },
};

// Shown only when the event has a competition integrated with Eptim Webcraft.
// Sits in the free slot left-below Penghakiman, joined to it by a dashed
// (indirect) edge: it is a view onto judging, not a step in the flow.
const WEBCRAFT_JUDGING_MODULE: Module = {
  icon: Globe,
  title: "Penghakiman Webcraft",
  description: "Senarai peserta dan projek Webcraft yang diterbitkan, untuk dinilai.",
  color: "text-violet-600", bg: "bg-violet-50", border: "border-violet-100",
  href: "judging/webcraft",
  pos: { x: COL[1], y: ROW[2] },
};

const WEBCRAFT_COLOR = "#7c3aed";

// Organizer-driven registration of foreign schools (ADMIN / SUPER_ADMIN only).
// Its teams are entered into the event and land in Pra-Pendaftaran, hence the
// arrow into it. Sits in the free bottom-left slot, or a row lower when the
// Kehadiran Individu card has moved there (Webcraft events).
const INTERNATIONAL_MODULE: Module = {
  icon: Globe2,
  title: "International Participation",
  description: "Daftar peserta antarabangsa: negara, sekolah, peserta, jurulatih, pasukan dan penyertaan.",
  color: "text-sky-600", bg: "bg-sky-50", border: "border-sky-100",
  href: "international",
  pos: { x: COL[0], y: ROW[2] },
};
const INTERNATIONAL_COLOR = "#0284c7";

// Anugerah Tambahan: awards beside the ranked places, fed by judging and shown
// with the results — both indirect (dashed). Bottom of the middle column; its
// two edges share the gap left of Penghakiman / Keputusan on separate lanes.
const AWARDS_MODULE: Module = {
  icon: Award,
  title: "Anugerah Tambahan",
  description: "Anugerah selain tempat utama — daripada templat penghakiman atau pemenang dipilih manual.",
  color: "text-fuchsia-600", bg: "bg-fuchsia-50", border: "border-fuchsia-100",
  href: "awards",
  pos: { x: COL[1], y: ROW[3] },
};
const AWARDS_COLOR = "#c026d3";
const GAP_L = COL[1] + CARD_W; // left edge of the gap between the middle and right columns
const INTERNATIONAL_ROLES: OrganizerRole[] = ["SUPER_ADMIN", "ADMIN"];

const MAIN_CONNECTIONS: EdgeDef[] = [
  // Row-0 horizontal chain
  { from: "preregistration",      to: "attendance/confirmed", color: "#3b82f6" },
  { from: "attendance/confirmed", to: "attendance",           color: "#3b82f6" },
  // Col-2 vertical spine
  { from: "attendance",           to: "judging",              color: "#3b82f6" },
  { from: "judging",              to: "results",              color: "#3b82f6" },
  // Branch: Log → Dashboard (diagonal left-down) → Kehadiran Individu
  { from: "attendance",           to: "attendance/dashboard", color: "#0d9488" },
  { from: "attendance/dashboard", to: "attendance/individual", color: "#0d9488" },
  // Feedback: Laporan → Pre-reg (dashed, same col up)
  { from: "reports",              to: "preregistration",      color: "#8b5cf6", dashed: true },
  // Indirect: Penghakiman → Penghakiman Webcraft. Skipped by `useArrows` when
  // the card isn't rendered, so it is safe to list unconditionally.
  { from: "judging",              to: "judging/webcraft",     color: WEBCRAFT_COLOR, dashed: true },
  // International registration feeds Pra-Pendaftaran. Skipped when the card
  // isn't rendered (other roles).
  { from: "international",        to: "preregistration",      color: INTERNATIONAL_COLOR, route: "gutter" },
  // Indirect: Penghakiman → Anugerah Tambahan → Keputusan, on two lanes of one gap.
  { from: "judging",              to: "awards",               color: AWARDS_COLOR, dashed: true, lane: { x: GAP_L + 20, toDy: -30 } },
  { from: "awards",               to: "results",              color: AWARDS_COLOR, dashed: true, lane: { x: GAP_L + 40, fromDy: 30 } },
];

// ─── Walk-in section ─────────────────────────────────────────────────────────
//  Row 0: Walk-in → Penghakiman Walk-in → Keputusan Walk-in
const WALKIN_MODULES: Module[] = [
  {
    icon: UserPlus,
    title: "Walk-in Registration",
    description: "Daftar peserta walk-in di kaunter & sahkan kehadiran melalui QR kod.",
    color: "text-indigo-600", bg: "bg-indigo-50", border: "border-indigo-100",
    href: "walkin",
    pos: { x: COL[0], y: 0 },
  },
  {
    icon: Scale,
    title: "Penghakiman Walk-in",
    description: "Uruskan penilaian khusus untuk peserta walk-in.",
    color: "text-orange-600", bg: "bg-orange-50", border: "border-orange-100",
    href: "walkin/judging",
    pos: { x: COL[1], y: 0 },
  },
  {
    icon: Award,
    title: "Keputusan Walk-in",
    description: "Keputusan dan pemenang daripada penyertaan walk-in.",
    color: "text-pink-600", bg: "bg-pink-50", border: "border-pink-100",
    href: "walkin/results",
    pos: { x: COL[2], y: 0 },
  },
];

const WALKIN_CONNECTIONS: EdgeDef[] = [
  { from: "walkin",         to: "walkin/judging", color: "#f59e0b" },
  { from: "walkin/judging", to: "walkin/results", color: "#f59e0b" },
];

// ─── Pengumuman ──────────────────────────────────────────────────────────────
// Fed by both Keputusan (main flow) and Keputusan Walk-in, so it sits under the
// walk-in row, between the two, and its arrows are drawn by a third layer that
// spans both canvases (CROSS_CONNECTIONS).
const ANNOUNCE_MODULE: Module = {
  icon: Megaphone,
  title: "Pengumuman",
  description: "Papan MC / juruacara untuk mengumumkan keputusan yang telah disahkan.",
  color: "text-emerald-600", bg: "bg-emerald-50", border: "border-emerald-200",
  href: "announcements",
  pos: { x: COL[1], y: ROW[1] },
};

const ANNOUNCE_COLOR = "#10b981";

const CROSS_CONNECTIONS: EdgeDef[] = [
  { from: "results",        to: "announcements", color: ANNOUNCE_COLOR },
  { from: "walkin/results", to: "announcements", color: ANNOUNCE_COLOR },
];

// ─── Pantauan Pertandingan Dalam Talian ─────────────────────────────────────
// Monitoring cards for competitions integrated with online platforms; each
// card appears only when the event has such a competition.
const CSI_MODULE: Module = {
  icon: Fingerprint,
  title: "Eptim CSI",
  description: "Pasukan berdaftar mengikut kes Eptim CSI, berserta status dan markah.",
  color: "text-indigo-600", bg: "bg-indigo-50", border: "border-indigo-100",
  href: "eptim-csi",
  pos: { x: COL[0], y: 0 },
};

const FC1_MODULE: Module = {
  icon: Joystick,
  title: "Eptim FC-1",
  description: "Peserta berdaftar mengikut cabaran Eptim FC-1, berserta status dan markah — dan selaraskan ke penghakiman.",
  color: "text-emerald-600", bg: "bg-emerald-50", border: "border-emerald-100",
  href: "eptim-fc1",
  pos: { x: COL[0], y: 0 },
};

const DRONE_MODULE: Module = {
  icon: Plane,
  title: "Eptim Drone",
  description: "Pasukan / peserta berdaftar mengikut cabaran Eptim Drone, berserta status dan markah — dan selaraskan ke penghakiman.",
  color: "text-sky-600", bg: "bg-sky-50", border: "border-sky-100",
  href: "eptim-drone",
  pos: { x: COL[0], y: 0 },
};

const QUIZZLY_MODULE: Module = {
  icon: Sparkles,
  title: "Asia Spark Quizzes",
  description: "Peserta mengikut kuiz Asia Spark Quizzly, berserta kemajuan, markah dan kedudukan.",
  color: "text-orange-600", bg: "bg-orange-50", border: "border-orange-100",
  href: "asia-spark-quizzes",
  pos: { x: COL[0], y: 0 },
};

// ─── Media Hub ───────────────────────────────────────────────────────────────
// SUPER_ADMIN only: links for the media team to build photo galleries.
const MEDIA_ROLES = ["SUPER_ADMIN"];
const MEDIA_MODULE: Module = {
  icon: Camera,
  title: "Media",
  description: "Pautan berpasscode untuk pasukan media mencipta galeri dan memuat naik foto dari telefon.",
  color: "text-pink-600", bg: "bg-pink-50", border: "border-pink-100",
  href: "media",
  pos: { x: COL[0], y: 0 },
};

const LEGEND = [
  { color: "#3b82f6", label: "Aliran utama",        dashed: false },
  { color: "#0d9488", label: "Dashboard kehadiran", dashed: false },
  { color: "#8b5cf6", label: "Laporan",             dashed: true  },
  { color: "#f59e0b", label: "Aliran walk-in",      dashed: false },
  { color: ANNOUNCE_COLOR, label: "Pengumuman",      dashed: false },
];

const STATUS_STYLES: Record<string, string> = {
  DRAFT:     "bg-zinc-100 text-zinc-600",
  PUBLISHED: "bg-blue-50 text-blue-700",
  ACTIVE:    "bg-green-50 text-green-700",
  COMPLETED: "bg-purple-50 text-purple-700",
  CANCELLED: "bg-red-50 text-red-500",
  ARCHIVE:   "bg-zinc-100 text-zinc-400",
};

function fmtDate(d: Date | null) {
  if (!d) return null;
  return new Date(d).toLocaleDateString("ms-MY", { day: "numeric", month: "short", year: "numeric" });
}

function buildPath(
  fromEl: Element,
  toEl: Element,
  containerRect: DOMRect,
  arcDir?: 1 | -1,
  route?: "gutter",
  lane?: Lane,
): string {
  function rel(el: Element) {
    const r = el.getBoundingClientRect();
    return {
      l:  r.left   - containerRect.left,
      r:  r.right  - containerRect.left,
      t:  r.top    - containerRect.top,
      b:  r.bottom - containerRect.top,
      cx: r.left   - containerRect.left + r.width  / 2,
      cy: r.top    - containerRect.top  + r.height / 2,
    };
  }

  const f = rel(fromEl);
  const t = rel(toEl);

  if (lane) {
    const x1 = lane.x < f.l ? f.l : f.r, y1 = f.cy + (lane.fromDy ?? 0);
    const x2 = lane.x < t.l ? t.l : t.r, y2 = t.cy + (lane.toDy ?? 0);
    const r = 10, sx = Math.sign(lane.x - x1), ex = Math.sign(x2 - lane.x), sy = Math.sign(y2 - y1) || 1;
    return `M ${x1} ${y1} H ${lane.x - sx * r} Q ${lane.x} ${y1} ${lane.x} ${y1 + sy * r} V ${y2 - sy * r} `
      + `Q ${lane.x} ${y2} ${lane.x + ex * r} ${y2} H ${x2}`;
  }

  if (route === "gutter") {
    const gx = f.r + (COL[1] - CARD_W) / 2; // middle of the gap between columns
    const x1 = f.r, y1 = f.cy;
    const x2 = t.r - 50, y2 = t.b;
    const r = 12;
    return `M ${x1} ${y1} H ${gx - r} Q ${gx} ${y1} ${gx} ${y1 - r} V ${y2 + 24 + r} `
      + `Q ${gx} ${y2 + 24} ${gx - r} ${y2 + 24} H ${x2 + r} Q ${x2} ${y2 + 24} ${x2} ${y2 + 24 - r} V ${y2}`;
  }

  const THRESHOLD = 50;
  const goingLeft  = t.cx < f.cx - THRESHOLD;
  const goingRight = t.cx > f.cx + THRESHOLD;
  const goingDown  = t.cy > f.cy + THRESHOLD;
  const goingUp    = t.cy < f.cy - THRESHOLD;

  let x1: number, y1: number, x2: number, y2: number;

  if (goingLeft && goingDown) {
    x1 = f.cx; y1 = f.b; x2 = t.cx; y2 = t.t;
  } else if (goingRight && goingUp) {
    x1 = f.r; y1 = f.cy; x2 = t.l; y2 = t.cy;
  } else {
    const candidates = [
      { x1: f.r,  y1: f.cy, x2: t.l,  y2: t.cy, d: Math.hypot(f.r  - t.l,  f.cy - t.cy) },
      { x1: f.l,  y1: f.cy, x2: t.r,  y2: t.cy, d: Math.hypot(f.l  - t.r,  f.cy - t.cy) },
      { x1: f.cx, y1: f.b,  x2: t.cx, y2: t.t,  d: Math.hypot(f.cx - t.cx, f.b  - t.t ) },
      { x1: f.cx, y1: f.t,  x2: t.cx, y2: t.b,  d: Math.hypot(f.cx - t.cx, f.t  - t.b ) },
    ];
    ({ x1, y1, x2, y2 } = candidates.reduce((a, b) => (a.d < b.d ? a : b)));
  }

  if (arcDir !== undefined) {
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const px = (-dy / len) * 50 * arcDir;
    const py = (dx  / len) * 50 * arcDir;
    return `M ${x1} ${y1} Q ${mx + px} ${my + py}, ${x2} ${y2}`;
  }

  const EPS = 4;
  if (Math.abs(y2 - y1) < EPS) return `M ${x1} ${y1} L ${x2} ${y2}`;
  if (Math.abs(x2 - x1) < EPS) return `M ${x1} ${y1} L ${x2} ${y2}`;
  const mx = (x1 + x2) / 2;
  return `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
}

function ArrowSvg({ arrows, height, colors }: { arrows: ArrowEntry[]; height: number; colors: string[] }) {
  if (height === 0) return null;
  return (
    <svg
      aria-hidden
      width={CANVAS_W}
      height={height}
      className="absolute inset-0 pointer-events-none"
      style={{ overflow: "visible" }}
    >
      <defs>
        {colors.map(c => {
          const cid = c.replace("#", "");
          return (
            <g key={cid}>
              {/* arrowhead at end */}
              <marker id={`ah-${cid}`} markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">
                <path d="M0,0 L0,6 L8,3 z" fill={c} fillOpacity="0.9" />
              </marker>
              {/* filled circle at start */}
              <marker id={`dot-${cid}`} markerWidth="10" markerHeight="10" refX="5" refY="5" orient="auto">
                <circle cx="5" cy="5" r="4.5" fill={c} fillOpacity="0.9" />
              </marker>
            </g>
          );
        })}
      </defs>
      {arrows.map(a => {
        const cid = a.color.replace("#", "");
        return (
          <path
            key={a.id}
            d={a.d}
            stroke={a.color}
            strokeWidth="2"
            strokeOpacity="0.7"
            strokeDasharray={a.dashed ? "5 3" : undefined}
            fill="none"
            markerStart={`url(#dot-${cid})`}
            markerEnd={`url(#ah-${cid})`}
          />
        );
      })}
    </svg>
  );
}

function ModuleCard({ mod, eventSlug }: { mod: Module; eventSlug: string }) {
  const Icon = mod.icon;
  const posStyle = {
    position: "absolute" as const,
    left: mod.pos.x,
    top:  mod.pos.y,
    width: CARD_W,
  };
  const inner = (
    <>
      <div className={`w-10 h-10 rounded-lg ${mod.bg} flex items-center justify-center`}>
        <Icon className={`h-5 w-5 ${mod.color}`} />
      </div>
      <div className="flex-1">
        <h3 className="text-sm font-semibold text-zinc-800">{mod.title}</h3>
        <p className="text-xs text-zinc-400 mt-1 leading-relaxed">{mod.description}</p>
      </div>
      {mod.actions && (
        // Above the card's full-size link so the buttons get their own clicks.
        <div className="relative z-10 flex flex-wrap gap-1.5">
          {mod.actions.map(({ label, href, icon: ActionIcon }) => (
            <Link key={href} href={`/organizer/events/${eventSlug}/manage/${href}`}
              className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-700 hover:bg-amber-100">
              <ActionIcon className="h-3 w-3" /> {label}
            </Link>
          ))}
        </div>
      )}
      <div className="absolute top-3 right-3 pointer-events-none">
        <span className={`text-[9px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full ${
          mod.badge?.cls ?? (mod.href ? "bg-blue-100 text-blue-600" : "bg-zinc-100 text-zinc-400")
        }`}>
          {mod.badge?.label ?? (mod.href ? "Buka" : "Akan Datang")}
        </span>
      </div>
    </>
  );
  // A link can't contain other links, so a card with action buttons is a div
  // with its main link stretched underneath them.
  if (mod.href && mod.actions) {
    return (
      <div
        data-module={mod.href}
        style={posStyle}
        className={`relative rounded-xl border ${mod.muted ? "border-dashed border-zinc-200 bg-zinc-50/80 opacity-80" : `${mod.border} bg-white`} p-5 flex flex-col gap-3 hover:shadow-md transition-shadow`}
      >
        <Link href={`/organizer/events/${eventSlug}/manage/${mod.href}`} aria-label={mod.title} className="absolute inset-0 rounded-xl" />
        {inner}
      </div>
    );
  }
  return mod.href ? (
    <Link
      href={`/organizer/events/${eventSlug}/manage/${mod.href}`}
      data-module={mod.href}
      style={posStyle}
      className={`relative rounded-xl border ${mod.muted ? "border-dashed border-zinc-200 bg-zinc-50/80 opacity-80" : `${mod.border} bg-white`} p-5 flex flex-col gap-3 hover:shadow-md transition-shadow`}
    >
      {inner}
    </Link>
  ) : (
    <div
      data-module={mod.href}
      style={posStyle}
      className={`relative rounded-xl border ${mod.border} bg-white p-5 flex flex-col gap-3 opacity-75`}
    >
      {inner}
    </div>
  );
}

function useArrows(connections: EdgeDef[]) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [arrows, setArrows] = useState<ArrowEntry[]>([]);
  const [svgH, setSvgH] = useState(0);

  const draw = useCallback(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const cr = wrap.getBoundingClientRect();
    setSvgH(cr.height);
    const next: ArrowEntry[] = [];
    for (const conn of connections) {
      const fromEl = wrap.querySelector(`[data-module="${conn.from}"]`);
      const toEl   = wrap.querySelector(`[data-module="${conn.to}"]`);
      if (!fromEl || !toEl) continue;
      next.push({
        d: buildPath(fromEl, toEl, cr, conn.arcDir, conn.route, conn.lane),
        color: conn.color,
        dashed: conn.dashed,
        id: `${conn.from}--${conn.to}`,
      });
    }
    setArrows(next);
  }, [connections]);

  useEffect(() => {
    const t = setTimeout(draw, 50);
    const ro = new ResizeObserver(draw);
    if (wrapRef.current) ro.observe(wrapRef.current);
    return () => { clearTimeout(t); ro.disconnect(); };
  }, [draw]);

  return { wrapRef, arrows, svgH };
}

export function EventManageClient({
  event,
  role,
  hasWebcraft = false,
  hasCsi = false,
  hasQuizzly = false,
  hasFc1 = false,
  hasDrone = false,
}: {
  event: EventSummary;
  role: OrganizerRole;
  /** The event has a competition integrated with Eptim Webcraft. */
  hasWebcraft?: boolean;
  /** The event has a competition integrated with Eptim CSI. */
  hasCsi?: boolean;
  /** The event has a competition integrated with Asia Spark Quizzly. */
  hasQuizzly?: boolean;
  /** The event has a competition linked to Eptim FC-1 challenges. */
  hasFc1?: boolean;
  /** The event has a competition linked to Eptim Drone challenges. */
  hasDrone?: boolean;
}) {
  const monitorModules = [
    ...(hasCsi ? [CSI_MODULE] : []), ...(hasFc1 ? [FC1_MODULE] : []), ...(hasDrone ? [DRONE_MODULE] : []),
    ...(hasQuizzly ? [QUIZZLY_MODULE] : []),
  ];
  const monitorRows = Math.ceil(monitorModules.length / 3);
  const start = fmtDate(event.startDate);
  const end   = fmtDate(event.endDate);
  const isOnline = ONLINE_SCOPES.includes(event.scope);
  const hasMedalTally = MEDAL_TALLY_SCOPES.includes(event.scope);
  // An option on every event: shown dimmed and "Tidak dibuka" until the event switches it on.
  const showInternational = INTERNATIONAL_ROLES.includes(role);
  const internationalModule: Module = event.allowInternational
    ? INTERNATIONAL_MODULE
    : { ...INTERNATIONAL_MODULE, muted: true, badge: { label: "Tidak dibuka", cls: "bg-zinc-200 text-zinc-500" },
        description: "Tidak dibuka untuk acara ini — buka untuk mendaftar sekolah luar negara." };
  // The bottom-left slot is taken by Kehadiran Individu on physical Webcraft events.
  const internationalLow = showInternational && hasWebcraft && !isOnline;

  const mainModules = [
    ...MAIN_MODULES.filter(m =>
      !(isOnline && (
        m.href === "attendance" ||
        m.href === "attendance/confirmed" ||
        m.href === "attendance/dashboard"
      )),
    ).map(m => (m.href === "results" && hasMedalTally
      ? { ...m, actions: [{ label: "Medal Tally", href: "results/medals", icon: Medal }] }
      : m)),
    // Shares its slot with the Webcraft card; when both show, it moves one column left.
    ...(isOnline ? [] : [hasWebcraft
      ? { ...INDIVIDUAL_ATTENDANCE_MODULE, pos: { x: COL[0], y: ROW[2] } }
      : INDIVIDUAL_ATTENDANCE_MODULE]),
    ...(hasWebcraft ? [WEBCRAFT_JUDGING_MODULE] : []),
    ...(showInternational
      ? [internationalLow ? { ...internationalModule, pos: { x: COL[0], y: ROW[3] } } : internationalModule]
      : []),
    AWARDS_MODULE,
  ];
  const legend = [
    ...LEGEND,
    ...(hasWebcraft ? [{ color: WEBCRAFT_COLOR, label: "Penghakiman Webcraft", dashed: true }] : []),
    ...(showInternational ? [{ color: INTERNATIONAL_COLOR, label: "Penyertaan antarabangsa", dashed: false }] : []),
    { color: AWARDS_COLOR, label: "Anugerah tambahan", dashed: true },
  ];

  const mainColors   = [...new Set(MAIN_CONNECTIONS.map(c => c.color))];
  const walkinColors = [...new Set(WALKIN_CONNECTIONS.map(c => c.color))];

  const { wrapRef: mainWrapRef,   arrows: mainArrows,   svgH: mainSvgH   } = useArrows(MAIN_CONNECTIONS);
  const { wrapRef: walkinWrapRef, arrows: walkinArrows, svgH: walkinSvgH } = useArrows(WALKIN_CONNECTIONS);
  // Spans both canvases, for the arrows into Pengumuman.
  const { wrapRef: crossWrapRef,  arrows: crossArrows,  svgH: crossSvgH  } = useArrows(CROSS_CONNECTIONS);

  // Row 3 always holds Anugerah Tambahan.
  const mainH   = ROW[3] + CARD_H + 24;
  const walkinH = ROW[1] + CARD_H + 24;

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-8">
      {/* Header */}
      <div className="flex items-start gap-4">
        <Link
          href="/organizer/events"
          className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-700 transition-colors shrink-0"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Kembali
        </Link>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-xl font-bold text-zinc-900 truncate">{event.name}</h1>
            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${STATUS_STYLES[event.status] ?? "bg-zinc-100 text-zinc-500"}`}>
              {event.status}
            </span>
          </div>
          {(start || end) && (
            <p className="text-sm text-zinc-400 mt-0.5">
              {start && end ? `${start} – ${end}` : start ?? end}
            </p>
          )}
        </div>
      </div>

      {/* Manual Pengguna: judging through to the MC announcement */}
      <Link href={`/organizer/events/${event.slug}/manage/manual`}
        className="group flex items-center gap-4 rounded-xl border border-sky-100 bg-gradient-to-r from-sky-50 to-white px-4 py-3 shadow-sm transition-colors hover:border-sky-300">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-sky-100 text-sky-600"><BookOpen className="h-5 w-5" /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-zinc-900">Manual Pengguna: Penghakiman hingga Pengumuman</span>
          <span className="block text-xs text-zinc-500">Langkah demi langkah — sediakan pertandingan, penilaian Skor / Duel, sahkan keputusan, paparan awam dan pengumuman MC.</span>
        </span>
        <span className="shrink-0 text-xs font-semibold text-sky-700 group-hover:underline">Baca manual →</span>
      </Link>

      <ChecklistCard eventId={event.id} slug={event.slug} />

      {/* Main flow + walk-in, in one wrapper so the Pengumuman arrows can cross between them */}
      <div ref={crossWrapRef} className="relative space-y-8">
      <ArrowSvg arrows={crossArrows} height={crossSvgH} colors={[ANNOUNCE_COLOR]} />

      {/* ── Main flow ── */}
      <div className="overflow-x-auto">
        <div
          ref={mainWrapRef}
          style={{ position: "relative", width: CANVAS_W, height: mainH }}
        >
          <ArrowSvg arrows={mainArrows} height={mainSvgH} colors={mainColors} />
          {mainModules.map(mod => (
            <ModuleCard key={mod.title} mod={mod} eventSlug={event.slug} />
          ))}
        </div>
      </div>

      {/* ── Walk-in section ── */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <div className="h-px flex-1 bg-zinc-200" />
          <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400 uppercase tracking-wider">
            <UserPlus className="h-3.5 w-3.5" /> Walk-in
          </span>
          <div className="h-px flex-1 bg-zinc-200" />
        </div>
        <div className="overflow-x-auto">
          <div
            ref={walkinWrapRef}
            style={{ position: "relative", width: CANVAS_W, height: walkinH }}
          >
            <ArrowSvg arrows={walkinArrows} height={walkinSvgH} colors={walkinColors} />
            {WALKIN_MODULES.map(mod => (
              <ModuleCard key={mod.title} mod={mod} eventSlug={event.slug} />
            ))}
            <ModuleCard mod={ANNOUNCE_MODULE} eventSlug={event.slug} />
          </div>
        </div>
      </div>
      </div>

      {/* ── Pantauan Pertandingan Dalam Talian ── */}
      {monitorModules.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <div className="h-px flex-1 bg-zinc-200" />
            <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400 uppercase tracking-wider">
              <MonitorPlay className="h-3.5 w-3.5" /> Pantauan Pertandingan Dalam Talian
            </span>
            <div className="h-px flex-1 bg-zinc-200" />
          </div>
          <div className="overflow-x-auto">
            <div style={{ position: "relative", width: CANVAS_W, height: (monitorRows - 1) * ROW[1] + CARD_H + 24 }}>
              {monitorModules.map((mod, i) => (
                <ModuleCard key={mod.title} mod={{ ...mod, pos: { x: COL[i % 3], y: Math.floor(i / 3) * ROW[1] } }} eventSlug={event.slug} />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── Media Hub ── */}
      {MEDIA_ROLES.includes(role) && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <div className="h-px flex-1 bg-zinc-200" />
            <span className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400 uppercase tracking-wider">
              <Images className="h-3.5 w-3.5" /> Media Hub
            </span>
            <div className="h-px flex-1 bg-zinc-200" />
          </div>
          <div className="overflow-x-auto">
            <div style={{ position: "relative", width: CANVAS_W, height: CARD_H + 24 }}>
              <ModuleCard mod={MEDIA_MODULE} eventSlug={event.slug} />
            </div>
          </div>
        </div>
      )}

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1">
        {legend.map(l => (
          <div key={l.label} className="flex items-center gap-2 text-xs text-zinc-500">
            <svg width="28" height="10" aria-hidden>
              <line x1="0" y1="5" x2="21" y2="5"
                stroke={l.color} strokeWidth="2"
                strokeDasharray={l.dashed ? "4 2" : undefined} />
              <polygon points="18,2 18,8 28,5" fill={l.color} />
            </svg>
            {l.label}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Senarai Semak Pertandingan: overall completeness, loaded after the page. */
function ChecklistCard({ eventId, slug }: { eventId: string; slug: string }) {
  const [sum, setSum] = useState<{ totals: { competitions: number; walkin: number; complete: number; verified: number; announced: number; percent: number }; todo: number } | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(`/api/v2/organizer/events/${eventId}/checklist?summary=1`, { cache: "no-store" })
      .then(r => (r.ok ? r.json() : null)).then(j => { if (alive && j) setSum(j); }).catch(() => {});
    return () => { alive = false; };
  }, [eventId]);
  const t = sum?.totals;
  const all = t ? t.competitions + t.walkin : 0;
  return (
    <Link href={`/organizer/events/${slug}/manage/checklist`}
      className="group flex items-center gap-4 rounded-xl border border-indigo-100 bg-gradient-to-r from-indigo-50 to-white px-4 py-3 shadow-sm transition-colors hover:border-indigo-300">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-indigo-100 text-indigo-600"><ListChecks className="h-5 w-5" /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-zinc-900">Senarai Semak Pertandingan</span>
        <span className="block text-xs text-zinc-500">
          {t
            ? `${t.competitions} pertandingan${t.walkin ? ` + ${t.walkin} walk-in` : ""} · ${t.complete}/${all} selesai dinilai · ${t.verified}/${all} disahkan · ${t.announced}/${all} diumumkan${sum.todo ? ` · ${sum.todo} persediaan acara belum lengkap` : ""}`
            : "Kemajuan setiap pertandingan dari pendaftaran hingga sijil, persediaan acara dan halaman penting."}
        </span>
        {t && (
          <span className="mt-1.5 flex items-center gap-2">
            <span className="h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-indigo-100">
              <span className="block h-full rounded-full bg-indigo-500" style={{ width: `${t.percent}%` }} />
            </span>
            <span className="text-[11px] font-semibold tabular-nums text-indigo-700">{t.percent}%</span>
          </span>
        )}
      </span>
      <span className="shrink-0 text-xs font-semibold text-indigo-700 group-hover:underline">Buka senarai →</span>
    </Link>
  );
}
