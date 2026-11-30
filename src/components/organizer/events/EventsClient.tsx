"use client";

import { useState, useEffect, useCallback, lazy, Suspense, useRef } from "react";
import { createPortal } from "react-dom";
import {
  Plus, Trash2, Loader2, Search, Save, Sparkles, Navigation,
  UploadCloud, CheckCircle2, XCircle, Trophy, User, Phone,
  ArrowLeft, Check, CalendarDays, BookOpen, Link2, Unlink, AlertCircle, X, GitMerge, Settings, Globe2,
  Gavel, Copy, Network, Fingerprint, AlertTriangle, ListChecks, Joystick, Plane, Pin, ChevronDown, MapPin, Wifi, Lock, Layers,
  type LucideIcon,
  GraduationCap,
} from "lucide-react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DeleteDialog } from "@/components/organizer/reference-data/DeleteDialog";
import { EventFlowGraph } from "@/components/organizer/events/EventFlowGraph";
import { cn } from "@/lib/utils";
import type { OrganizerRole } from "@/types";
import { PINNED_EVENTS_KEY } from "./pinnedEvents";

const MapPicker = lazy(() =>
  import("./MapPicker").then((m) => ({ default: m.MapPicker }))
);

// ── Types ──────────────────────────────────────────────────────────────────────

type EventListItem = {
  id: string; name: string; slug: string; scope: string; status: string;
  startDate: string | null;
  state: { id: string; name: string } | null;
  zone:  { id: string; name: string } | null;
};

type PrerequisiteEvent = { id: string; name: string; slug: string; status: string };

// Event list panel preferences (localStorage, per browser)
const LIST_WIDTH_KEY     = "mt.organizer.events.listWidth";
const PINNED_KEY         = PINNED_EVENTS_KEY;
const LIST_WIDTH_DEFAULT = 256;
const LIST_WIDTH_MIN     = 200;
const LIST_WIDTH_MAX     = 560;

type EventDetail = EventListItem & {
  description: string | null;
  stateId: string | null; zoneId: string | null;
  endDate: string | null;
  venue: string | null; address: string | null; city: string | null;
  latitude: number | null; longitude: number | null;
  registrationStart: string | null; registrationEnd: string | null;
  prerequisites: { prerequisite: PrerequisiteEvent }[];
  needManagerAcceptance: boolean;
  walkInUniqueParticipation: boolean;
  allowMultipleParticipation: boolean;
  /** Foreign schools can be registered into this event (Penyertaan Antarabangsa). */
  allowInternational: boolean;
  participationPolicy: "ALL" | "PREREQUISITE_SELECTED" | "ALL_EXCEPT_ZONE_WINNERS";
  winnerExclusionRank: number | null;
};

type StateOption = { id: string; name: string };
type ZoneOption  = { id: string; name: string };

type CsiCaseRef = { id: string; slug: string; title: string };

/**
 * A challenge picked from an arena-style partner event — Eptim FC-1 and Eptim
 * Drone expose the same `GET /challenges` shape.
 */
type ArenaChallengeRef = { id: string; name: string; challenge_mode: string; status: string };

type ArenaChallengeOption = ArenaChallengeRef & { description: string | null; order_index: number };

/** What differs between the arena integrations; the picker itself is shared. */
type ArenaProvider = {
  integration: "eptim-fc1" | "eptim-drone";
  label: string;            // "Eptim FC-1"
  short: string;            // "FC-1", used in sentences
  endpoint: string;         // organizer proxy for the partner's GET /challenges
  eventIdKey: "fc1EventId" | "droneEventId";
  challengesKey: "fc1Challenges" | "droneChallenges";
  Icon: LucideIcon;
};

const ARENA_PROVIDERS: ArenaProvider[] = [
  {
    integration: "eptim-fc1", label: "Eptim FC-1", short: "FC-1", endpoint: "/api/v2/organizer/fc1/challenges",
    eventIdKey: "fc1EventId", challengesKey: "fc1Challenges", Icon: Joystick,
  },
  {
    integration: "eptim-drone", label: "Eptim Drone", short: "Drone", endpoint: "/api/v2/organizer/drone/challenges",
    eventIdKey: "droneEventId", challengesKey: "droneChallenges", Icon: Plane,
  },
];

/** One quiz assignment. `grade` is null when assigning per target group. */
type QuizzlyQuizAssignment = {
  targetGroupId: string;
  targetGroupName: string;
  grade: string | null;
  quizId: string;
  quizTitle: string;
  /** This quiz in the chosen session — what tokens are issued against. */
  sessionQuizSetId?: string;
};

type EventCompLink = {
  id: string; competitionId: string;
  /** Played online in this (physical) event: its teams are left out of attendance. */
  isOnline: boolean;
  /** Participant portal: PUBLIC (open to all; self-registration) or RESTRICTED (registered only). */
  portalAccess: "PUBLIC" | "RESTRICTED";
  /** Exempt from the event's single-participation rule (both ways). */
  soloExempt: boolean;
  /** Results (Keputusan, Scoreboard, certificates "ikut konfigurasi") ranked within each class grade. */
  rankByGrade: boolean;
  picName: string | null; picContact: string | null; maxTeams: number;
  eptimEduCourseId:    string | null;
  eptimEduCourseTitle: string | null;
  eptimCsiCompetitionId:   string | null;
  eptimCsiCompetitionName: string | null;
  eptimCsiCases:           CsiCaseRef[] | null;
  quizzlySessionId:    string | null;
  quizzlySessionTitle: string | null;
  quizzlyAssignBy:     "target_group" | "grade" | null;
  quizzlyQuizMap:      QuizzlyQuizAssignment[] | null;
  fc1EventId:          string | null;
  fc1Challenges:       ArenaChallengeRef[] | null;
  droneEventId:        string | null;
  droneChallenges:     ArenaChallengeRef[] | null;
  competition: {
    id: string; code: string; name: string;
    participationType: string; minTeamSize: number; maxTeamSize: number;
    thirdPartyIntegration: string | null;
    targetGroups: { targetGroup: TargetGroupRef }[];
    _count: { teams: number };
  };
};

type TargetGroupRef = {
  id: string; name: string;
  code?: string; schoolLevel?: string;
  classGrades?: string[]; ageGroup?: string; minAge?: number; maxAge?: number;
};

type QuizzlySessionOption = {
  id: string; slug: string; title: string;
  session_type: string; is_active: boolean; quiz_count: number;
};

type QuizzlyQuizOption = {
  session_quiz_set_id: string;
  quiz: { id: string; slug: string; title: string };
  version: number; status: string; label: string | null;
  time_limit_seconds: number | null;
};

type CsiCompetitionOption = {
  id: string; name: string; description: string | null;
  time_limit_minutes: number | null; case_count: number;
};

type CsiCaseOption = CsiCaseRef & {
  status: string; difficulty: number | null; max_score: number | null;
};

// CSI treats both 'published' (public) and 'competition' (scoped to a
// competition inside the org) as playable — eptim-csi/lib/auth-helpers.ts.
const CSI_PLAYABLE_STATUSES = new Set(["published", "competition"]);

type EduCourse = {
  id: string; title: string; status: string; level: string | null;
  instructor: string | null; enrolmentCount: number; totalMinutes: number;
};

type CompSearch = {
  id: string; code: string; name: string; participationType: string;
  targetGroups: { targetGroup: { id: string; name: string } }[];
  theme?: { id: string; name: string; color: string } | null;
};

type JudgingTemplateSummary = {
  id: string; name: string; code: string; description: string | null;
  _count: { criterions: number };
};

// ── Constants ──────────────────────────────────────────────────────────────────

const SCOPE_OPTIONS = [
  { value: "NATIONAL",        label: "National",        needsState: false, needsZone: false },
  { value: "STATE",           label: "State",           needsState: true,  needsZone: false },
  { value: "ZONE",            label: "Zone",            needsState: false, needsZone: true  },
  { value: "OPEN",            label: "Open",            needsState: false, needsZone: false },
  { value: "ONLINE_NATIONAL", label: "Online National", needsState: false, needsZone: false },
  { value: "ONLINE_STATE",    label: "Online State",    needsState: true,  needsZone: false },
  { value: "ONLINE_ZONE",     label: "Online Zone",     needsState: false, needsZone: true  },
  { value: "ONLINE_OPEN",     label: "Online Open",     needsState: false, needsZone: false },
] as const;

const STATUSES = ["DRAFT", "PUBLISHED", "ACTIVE", "COMPLETED", "CANCELLED", "ARCHIVE"] as const;


function slugify(s: string) { return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, ""); }
function fmtDate(d: string | null) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-MY", { day: "2-digit", month: "short", year: "numeric" });
}

// ── Section card ───────────────────────────────────────────────────────────────

function SectionCard({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-xl border shadow-sm overflow-hidden">
      <div className="flex items-center justify-between px-5 py-3 border-b bg-zinc-50/80">
        <h3 className="text-sm font-semibold text-zinc-700">{title}</h3>
        {action}
      </div>
      <div className="p-5 space-y-4">{children}</div>
    </div>
  );
}

function SaveBtn({ dirty, saving, onSave }: { dirty: boolean; saving: boolean; onSave: () => void }) {
  if (!dirty) return null;
  return (
    <Button size="sm" onClick={onSave} disabled={saving} className="h-7 text-xs gap-1.5">
      {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
      Simpan
    </Button>
  );
}

// ── Info section ───────────────────────────────────────────────────────────────

function InfoSection({ event, canWrite, states, zones, onSaved }: {
  event: EventDetail; canWrite: boolean;
  states: StateOption[]; zones: ZoneOption[];
  onSaved: (u: Partial<EventDetail>) => void;
}) {
  const [name,        setName]        = useState(event.name);
  const [slug,        setSlug]        = useState(event.slug);
  const [scope,       setScope]       = useState(event.scope);
  const [stateId,     setStateId]     = useState(event.stateId ?? "");
  const [zoneId,      setZoneId]      = useState(event.zoneId ?? "");
  const [description, setDescription] = useState(event.description ?? "");
  const [status,      setStatus]      = useState(event.status);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const mark = () => setDirty(true);

  const cfg = SCOPE_OPTIONS.find(s => s.value === scope) ?? SCOPE_OPTIONS[0];

  async function save() {
    setSaving(true); setErr("");
    try {
      const res = await fetch(`/api/v2/organizer/events/${event.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, slug, scope, stateId: stateId || null, zoneId: zoneId || null, description, status }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error === "SLUG_TAKEN" ? "Slug sudah digunakan." : (j.error ?? "Gagal"));
      onSaved({ name, slug, scope, stateId: stateId || null, zoneId: zoneId || null, description, status });
      setDirty(false);
    } catch (e) { setErr(e instanceof Error ? e.message : "Gagal menyimpan."); }
    finally { setSaving(false); }
  }

  return (
    <SectionCard title="Maklumat Acara" action={canWrite && <SaveBtn dirty={dirty} saving={saving} onSave={save} />}>
      <div className="grid grid-cols-2 gap-4">
        <div>
          <Label className="text-xs">Nama Acara *</Label>
          <Input value={name} onChange={e => { setName(e.target.value); mark(); }} className="mt-1 h-8 text-sm" disabled={!canWrite} />
        </div>
        <div>
          <Label className="text-xs">Slug (Kod) *</Label>
          <Input value={slug} onChange={e => { setSlug(slugify(e.target.value)); mark(); }} className="mt-1 h-8 text-sm font-mono" disabled={!canWrite} />
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div>
          <Label className="text-xs">Skop</Label>
          <select value={scope} onChange={e => { setScope(e.target.value); setStateId(""); setZoneId(""); mark(); }}
            disabled={!canWrite} className="mt-1 w-full h-8 rounded-md border border-input bg-background px-2 text-sm">
            {SCOPE_OPTIONS.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </div>
        {cfg.needsState && (
          <div>
            <Label className="text-xs">Negeri</Label>
            <select value={stateId} onChange={e => { setStateId(e.target.value); mark(); }}
              disabled={!canWrite} className="mt-1 w-full h-8 rounded-md border border-input bg-background px-2 text-sm">
              <option value="">Pilih negeri</option>
              {states.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        )}
        {cfg.needsZone && (
          <div>
            <Label className="text-xs">Zon</Label>
            <select value={zoneId} onChange={e => { setZoneId(e.target.value); mark(); }}
              disabled={!canWrite} className="mt-1 w-full h-8 rounded-md border border-input bg-background px-2 text-sm">
              <option value="">Pilih zon</option>
              {zones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}
            </select>
          </div>
        )}
        <div>
          <Label className="text-xs">Status</Label>
          <select value={status} onChange={e => { setStatus(e.target.value); mark(); }}
            disabled={!canWrite} className="mt-1 w-full h-8 rounded-md border border-input bg-background px-2 text-sm">
            {STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      </div>
      <div>
        <Label className="text-xs">Penerangan</Label>
        <textarea value={description} onChange={e => { setDescription(e.target.value); mark(); }} rows={2} disabled={!canWrite}
          className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm resize-none" />
      </div>
      {err && <p className="text-xs text-red-500">{err}</p>}
    </SectionCard>
  );
}

// ── Dates section ──────────────────────────────────────────────────────────────

function DatesSection({ event, canWrite, onSaved }: {
  event: EventDetail; canWrite: boolean; onSaved: (u: Partial<EventDetail>) => void;
}) {
  const [startDate, setStartDate] = useState(event.startDate?.slice(0, 10) ?? "");
  const [endDate,   setEndDate]   = useState(event.endDate?.slice(0, 10) ?? "");
  const [regStart,  setRegStart]  = useState(event.registrationStart?.slice(0, 10) ?? "");
  const [regEnd,    setRegEnd]    = useState(event.registrationEnd?.slice(0, 10) ?? "");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const mark = () => setDirty(true);

  async function save() {
    setSaving(true); setErr("");
    try {
      const res = await fetch(`/api/v2/organizer/events/${event.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ startDate: startDate || null, endDate: endDate || null, registrationStart: regStart || null, registrationEnd: regEnd || null }),
      });
      if (!res.ok) throw new Error("Gagal menyimpan.");
      onSaved({ startDate: startDate || null, endDate: endDate || null, registrationStart: regStart || null, registrationEnd: regEnd || null });
      setDirty(false);
    } catch (e) { setErr(e instanceof Error ? e.message : "Gagal"); }
    finally { setSaving(false); }
  }

  return (
    <SectionCard title="Tarikh" action={canWrite && <SaveBtn dirty={dirty} saving={saving} onSave={save} />}>
      <div>
        <p className="text-xs font-medium text-zinc-500 mb-2">Tarikh Acara</p>
        <div className="grid grid-cols-2 gap-3">
          <div><Label className="text-xs">Mula</Label><Input type="date" value={startDate} onChange={e => { setStartDate(e.target.value); mark(); }} className="mt-1 h-8 text-sm" disabled={!canWrite} /></div>
          <div><Label className="text-xs">Tamat</Label><Input type="date" value={endDate} onChange={e => { setEndDate(e.target.value); mark(); }} className="mt-1 h-8 text-sm" disabled={!canWrite} /></div>
        </div>
      </div>
      <div>
        <p className="text-xs font-medium text-zinc-500 mb-2">Tempoh Pendaftaran</p>
        <div className="grid grid-cols-2 gap-3">
          <div><Label className="text-xs">Dibuka</Label><Input type="date" value={regStart} onChange={e => { setRegStart(e.target.value); mark(); }} className="mt-1 h-8 text-sm" disabled={!canWrite} /></div>
          <div><Label className="text-xs">Ditutup</Label><Input type="date" value={regEnd} onChange={e => { setRegEnd(e.target.value); mark(); }} className="mt-1 h-8 text-sm" disabled={!canWrite} /></div>
        </div>
      </div>
      {err && <p className="text-xs text-red-500">{err}</p>}
    </SectionCard>
  );
}

// ── Venue section ──────────────────────────────────────────────────────────────

function VenueSection({ event, canWrite, onSaved }: {
  event: EventDetail; canWrite: boolean; onSaved: (u: Partial<EventDetail>) => void;
}) {
  const [venue,     setVenue]     = useState(event.venue ?? "");
  const [address,   setAddress]   = useState(event.address ?? "");
  const [city,      setCity]      = useState(event.city ?? "");
  const [latitude,  setLatitude]  = useState<number | null>(event.latitude);
  const [longitude, setLongitude] = useState<number | null>(event.longitude);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiErr, setAiErr] = useState("");
  const [showMap, setShowMap] = useState(!!(event.latitude && event.longitude));
  const mark = () => setDirty(true);

  async function save() {
    setSaving(true); setErr("");
    try {
      const res = await fetch(`/api/v2/organizer/events/${event.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ venue: venue || null, address: address || null, city: city || null, latitude, longitude }),
      });
      if (!res.ok) throw new Error("Gagal menyimpan.");
      onSaved({ venue: venue || null, address: address || null, city: city || null, latitude, longitude });
      setDirty(false);
    } catch (e) { setErr(e instanceof Error ? e.message : "Gagal"); }
    finally { setSaving(false); }
  }

  async function aiFind() {
    if (!venue && !address) return;
    setAiLoading(true); setAiErr("");
    try {
      const res = await fetch("/api/v2/organizer/events/ai-location", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ venue, address }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.detail ?? j.error ?? "AI location failed");
      const loc = j.data;
      if (loc.latitude)         setLatitude(loc.latitude);
      if (loc.longitude)        setLongitude(loc.longitude);
      if (loc.city)             setCity(loc.city);
      if (loc.formattedAddress) setAddress(loc.formattedAddress);
      if (loc.latitude && loc.longitude) setShowMap(true);
      setDirty(true);
    } catch (e) { setAiErr(e instanceof Error ? e.message : "Gagal"); }
    finally { setAiLoading(false); }
  }

  return (
    <SectionCard title="Lokasi &amp; Tempat" action={canWrite && <SaveBtn dirty={dirty} saving={saving} onSave={save} />}>
      <div className="flex items-center justify-between">
        <p className="text-xs text-zinc-400">Masukkan tempat atau alamat, kemudian guna AI untuk cari koordinat.</p>
        <Button type="button" variant="outline" size="sm" onClick={aiFind}
          disabled={aiLoading || (!venue && !address)}
          className="gap-1.5 text-xs h-7 border-violet-200 text-violet-700 hover:bg-violet-50 shrink-0 ml-3">
          {aiLoading ? <><Loader2 className="h-3 w-3 animate-spin" /> Mencari…</> : <><Sparkles className="h-3 w-3" /> Find on Map with AI</>}
        </Button>
      </div>
      {aiErr && <p className="text-xs text-red-500">{aiErr}</p>}
      <div>
        <Label className="text-xs">Tempat</Label>
        <Input value={venue} onChange={e => { setVenue(e.target.value); mark(); }} placeholder="e.g. Management and Science University – MSU" className="mt-1 h-8 text-sm" disabled={!canWrite} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label className="text-xs">Alamat</Label>
          <Input value={address} onChange={e => { setAddress(e.target.value); mark(); }} placeholder="Alamat jalan" className="mt-1 h-8 text-sm" disabled={!canWrite} />
        </div>
        <div>
          <Label className="text-xs">Bandar</Label>
          <Input value={city} onChange={e => { setCity(e.target.value); mark(); }} placeholder="Bandar" className="mt-1 h-8 text-sm" disabled={!canWrite} />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label className="text-xs">Latitud</Label>
          <Input value={latitude ?? ""} onChange={e => { const v = e.target.value === "" ? null : parseFloat(e.target.value); setLatitude(isNaN(v as number) ? latitude : v); mark(); }}
            placeholder="3.1390" className="mt-1 h-8 text-sm font-mono" disabled={!canWrite} />
        </div>
        <div>
          <Label className="text-xs">Longitud</Label>
          <Input value={longitude ?? ""} onChange={e => { const v = e.target.value === "" ? null : parseFloat(e.target.value); setLongitude(isNaN(v as number) ? longitude : v); mark(); }}
            placeholder="101.6869" className="mt-1 h-8 text-sm font-mono" disabled={!canWrite} />
        </div>
      </div>
      <button type="button" onClick={() => setShowMap(v => !v)}
        className="flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-600">
        <Navigation className="h-3.5 w-3.5" />
        {showMap ? "Sembunyikan peta" : "Pilih lokasi pada peta"}
      </button>
      {showMap && (
        <Suspense fallback={<div className="h-48 rounded-md border bg-zinc-50 flex items-center justify-center text-xs text-zinc-400"><Loader2 className="h-4 w-4 animate-spin mr-2" />Memuatkan peta…</div>}>
          <MapPicker lat={latitude} lng={longitude} onChange={(lat, lng) => { setLatitude(lat); setLongitude(lng); mark(); }} />
        </Suspense>
      )}
      {err && <p className="text-xs text-red-500">{err}</p>}
    </SectionCard>
  );
}

// ── EptimEdu Course Link Modal ────────────────────────────────────────────────

function EptimEduLinkModal({
  open, ecId, eventId, competitionName, currentCourseId, onClose, onSaved,
}: {
  open: boolean;
  ecId: string | null;
  eventId: string;
  competitionName: string;
  currentCourseId: string | null;
  onClose: () => void;
  onSaved: (courseId: string | null, courseTitle: string | null) => void;
}) {
  const [courses,    setCourses]    = useState<EduCourse[]>([]);
  const [filtered,   setFiltered]   = useState<EduCourse[]>([]);
  const [q,          setQ]          = useState("");
  const [fetching,   setFetching]   = useState(false);
  const [saving,     setSaving]     = useState(false);
  const [error,      setError]      = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelectedId(currentCourseId);
    setQ(""); setError("");
    setFetching(true);
    fetch("/api/v2/organizer/eptimedu/courses")
      .then(r => r.json())
      .then(j => { if (j.error) { setError(j.error); return; } const inv = (j.data ?? []).filter((c: EduCourse) => c.status === "INVITE_ONLY"); setCourses(inv); setFiltered(inv); })
      .catch(() => setError("Gagal memuatkan kursus"))
      .finally(() => setFetching(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setFiltered(q.trim() ? courses.filter(c => c.title.toLowerCase().includes(q.toLowerCase())) : courses); }, [q, courses]);

  async function handleSave() {
    if (!ecId) return;
    setSaving(true); setError("");
    const chosen = selectedId ? courses.find(c => c.id === selectedId) ?? null : null;
    try {
      const res = await fetch(`/api/v2/organizer/events/${eventId}/competitions/${ecId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eptimEduCourseId: chosen?.id ?? null, eptimEduCourseTitle: chosen?.title ?? null }),
      });
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error ?? "Gagal menyimpan"); }
      onSaved(chosen?.id ?? null, chosen?.title ?? null);
      onClose();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Gagal menyimpan");
    } finally { setSaving(false); }
  }

  return (
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-lg p-0 overflow-hidden">
        <DialogHeader className="px-6 pt-5 pb-0">
          <DialogTitle className="flex items-center gap-2 text-base">
            <BookOpen className="h-4 w-4 text-blue-500" />Pautan Kursus EptimEdu
          </DialogTitle>
          <p className="text-xs text-zinc-400 mt-0.5 truncate">{competitionName}</p>
        </DialogHeader>

        <div className="px-6 pt-4 pb-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Cari kursus…"
              className="w-full pl-8 pr-3 h-9 rounded-md border border-input bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring" />
          </div>
        </div>

        <div className="px-6 pb-2 max-h-72 overflow-y-auto space-y-1.5">
          {fetching && <div className="flex items-center justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-zinc-400" /></div>}
          {!fetching && error && (
            <div className="flex items-center gap-2 text-sm text-red-600 bg-red-50 rounded-md px-3 py-2">
              <AlertCircle className="h-4 w-4 shrink-0" />{error}
            </div>
          )}
          {!fetching && !error && filtered.length === 0 && <p className="text-sm text-zinc-400 text-center py-6">Tiada kursus dijumpai.</p>}

          {!fetching && !error && courses.length > 0 && (
            <button type="button" onClick={() => setSelectedId(null)}
              className={`w-full text-left rounded-lg border px-3 py-2.5 transition-colors ${selectedId === null ? "border-blue-500 bg-blue-50" : "border-zinc-200 hover:bg-zinc-50 dark:border-zinc-700"}`}>
              <div className="flex items-center gap-2">
                <Unlink className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                <span className="text-sm text-zinc-500 italic">Tiada kursus (nyahpautan)</span>
              </div>
            </button>
          )}

          {!fetching && filtered.map(course => (
            <button key={course.id} type="button" onClick={() => setSelectedId(course.id)}
              className={`w-full text-left rounded-lg border px-3 py-2.5 transition-colors ${selectedId === course.id ? "border-blue-500 bg-blue-50 dark:bg-blue-950/20" : "border-zinc-200 hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800"}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{course.title}</p>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    {course.instructor && <span>{course.instructor} · </span>}
                    {course.totalMinutes > 0 && <span>{course.totalMinutes} min · </span>}
                    <span>{course.enrolmentCount} peserta</span>
                  </p>
                </div>
                {course.level && <span className="shrink-0 text-[10px] px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-500 font-medium mt-0.5">{course.level}</span>}
              </div>
            </button>
          ))}
        </div>

        <DialogFooter className="px-6 py-4 border-t gap-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>Batal</Button>
          <Button onClick={handleSave} disabled={saving || fetching}>
            {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {selectedId ? "Pautan Kursus" : "Simpan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Eptim CSI link modal ──────────────────────────────────────────────────────

/**
 * Picks one CSI competition and the subset of its cases this event–competition
 * plays. Only offered for competitions whose integration is `eptim-csi`.
 */
function EptimCsiLinkModal({
  open, ecId, eventId, competitionName, currentCsiId, currentCases, onClose, onSaved,
}: {
  open: boolean;
  ecId: string | null;
  eventId: string;
  competitionName: string;
  currentCsiId: string | null;
  currentCases: CsiCaseRef[];
  onClose: () => void;
  onSaved: (csiId: string | null, csiName: string | null, cases: CsiCaseRef[]) => void;
}) {
  const [comps,        setComps]        = useState<CsiCompetitionOption[]>([]);
  const [cases,        setCases]        = useState<CsiCaseOption[]>([]);
  const [csiId,        setCsiId]        = useState<string>("");
  const [picked,       setPicked]       = useState<CsiCaseRef[]>([]);
  const [fetching,     setFetching]     = useState(false);
  const [loadingCases, setLoadingCases] = useState(false);
  const [saving,       setSaving]       = useState(false);
  const [error,        setError]        = useState("");

  useEffect(() => {
    if (!open) return;
    /* eslint-disable react-hooks/set-state-in-effect */
    setCsiId(currentCsiId ?? "");
    setPicked(currentCases);
    setError("");
    setFetching(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    fetch("/api/v2/organizer/csi/competitions")
      .then(r => r.json())
      .then(j => { if (j.error) setError(j.error); else setComps(j.data ?? []); })
      .catch(() => setError("Gagal memuatkan pertandingan Eptim CSI."))
      .finally(() => setFetching(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    if (!open || !csiId) { setCases([]); return; }
    setLoadingCases(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    fetch(`/api/v2/organizer/csi/competitions/${csiId}/cases`)
      .then(r => r.json())
      .then(j => { if (j.error) setError(j.error); else setCases(j.data ?? []); })
      .catch(() => setError("Gagal memuatkan kes pertandingan."))
      .finally(() => setLoadingCases(false));
  }, [open, csiId]);

  const pickedIds = new Set(picked.map(c => c.id));
  const csiName   = comps.find(c => c.id === csiId)?.name ?? null;

  const unplayable = picked.filter(p => {
    const live = cases.find(c => c.id === p.id);
    return live && !CSI_PLAYABLE_STATUSES.has(live.status);
  });

  async function handleSave() {
    if (!ecId) return;
    setSaving(true); setError("");
    const cleared = !csiId;
    try {
      const res = await fetch(`/api/v2/organizer/events/${eventId}/competitions/${ecId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          eptimCsiCompetitionId:   cleared ? null : csiId,
          eptimCsiCompetitionName: cleared ? null : csiName,
          eptimCsiCases:           cleared ? null : picked,
        }),
      });
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error ?? "Gagal menyimpan"); }
      onSaved(cleared ? null : csiId, cleared ? null : csiName, cleared ? [] : picked);
      onClose();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Gagal menyimpan");
    } finally { setSaving(false); }
  }

  return (
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-lg p-0 overflow-hidden">
        <DialogHeader className="px-6 pt-5 pb-0">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Fingerprint className="h-4 w-4 text-blue-500" />Konfigurasi Eptim CSI
          </DialogTitle>
          <p className="text-xs text-zinc-400 mt-0.5 truncate">{competitionName}</p>
        </DialogHeader>

        <div className="px-6 pt-4 space-y-3">
          {fetching ? (
            <div className="flex items-center justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-zinc-400" /></div>
          ) : (
            <>
              <div>
                <Label className="text-xs">Pertandingan CSI</Label>
                <select
                  value={csiId}
                  onChange={e => { setCsiId(e.target.value); setPicked([]); }}
                  className="mt-1 w-full h-9 rounded-md border border-input bg-background px-2 text-sm"
                >
                  <option value="">— Tiada pertandingan CSI (nyahpautan) —</option>
                  {comps.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.case_count} kes{c.time_limit_minutes ? `, ${c.time_limit_minutes} min` : ""})
                    </option>
                  ))}
                </select>
              </div>

              {csiId && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <Label className="text-xs">
                      Kes {picked.length > 0 && <span className="text-blue-600 font-normal">({picked.length} dipilih)</span>}
                    </Label>
                    {cases.length > 0 && (
                      <button type="button"
                        onClick={() => setPicked(pickedIds.size === cases.length ? [] : cases.map(c => ({ id: c.id, slug: c.slug, title: c.title })))}
                        className="text-[11px] text-blue-600 hover:underline">
                        {pickedIds.size === cases.length ? "Kosongkan" : "Pilih semua"}
                      </button>
                    )}
                  </div>

                  {loadingCases ? (
                    <div className="flex items-center gap-2 py-2 text-xs text-zinc-400">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />Memuatkan kes…
                    </div>
                  ) : cases.length === 0 ? (
                    <p className="text-xs text-zinc-400 italic py-1">Pertandingan ini belum mempunyai kes.</p>
                  ) : (
                    <div className="space-y-1.5 max-h-60 overflow-y-auto">
                      {cases.map(c => (
                        <label key={c.id}
                          className={`flex items-start gap-2 rounded-lg border px-3 py-2 cursor-pointer transition-colors ${
                            pickedIds.has(c.id) ? "border-blue-500 bg-blue-50" : "border-zinc-200 hover:bg-zinc-50"
                          }`}>
                          <input
                            type="checkbox"
                            checked={pickedIds.has(c.id)}
                            onChange={() => setPicked(prev => pickedIds.has(c.id)
                              ? prev.filter(p => p.id !== c.id)
                              : [...prev, { id: c.id, slug: c.slug, title: c.title }])}
                            className="mt-0.5 accent-blue-600"
                          />
                          <span className="flex-1 min-w-0">
                            <span className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-sm font-medium">{c.title}</span>
                              <span className={`rounded-full px-1.5 text-[10px] border ${
                                CSI_PLAYABLE_STATUSES.has(c.status)
                                  ? "bg-green-50 border-green-200 text-green-700"
                                  : "bg-amber-50 border-amber-200 text-amber-700"
                              }`}>{c.status}</span>
                            </span>
                            <span className="block text-[11px] text-zinc-400 font-mono truncate">
                              {c.slug}{c.max_score ? ` · ${c.max_score} mata` : ""}
                            </span>
                          </span>
                        </label>
                      ))}
                    </div>
                  )}

                  {unplayable.length > 0 && (
                    <p className="mt-2 flex items-start gap-1 text-[11px] text-amber-600">
                      <AlertTriangle className="h-3 w-3 shrink-0 mt-0.5" />
                      {unplayable.length} kes dipilih belum boleh dimainkan — hanya status{" "}
                      <span className="font-mono">published</span> atau <span className="font-mono">competition</span> boleh dimulakan oleh pemain.
                    </p>
                  )}
                </div>
              )}
            </>
          )}

          {error && (
            <div className="flex items-center gap-2 text-sm text-red-600 bg-red-50 rounded-md px-3 py-2">
              <AlertCircle className="h-4 w-4 shrink-0" />{error}
            </div>
          )}
        </div>

        <DialogFooter className="px-6 py-4 border-t gap-2 mt-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>Batal</Button>
          <Button onClick={handleSave} disabled={saving || fetching}>
            {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}Simpan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Arena challenge modal (Eptim FC-1, Eptim Drone) ───────────────────────────

/**
 * Picks which challenges of the partner's event this event–competition plays.
 * The partner event itself is fixed by that integration's API key, so there is
 * nothing to choose there — only the subset of its challenges. Shared by every
 * arena-style integration; `provider` supplies the endpoint and field names.
 */
function ArenaChallengesModal({
  provider, open, ecId, eventId, competitionName, currentEventId, currentChallenges, onClose, onSaved,
}: {
  provider: ArenaProvider;
  open: boolean;
  ecId: string | null;
  eventId: string;
  competitionName: string;
  currentEventId: string | null;
  currentChallenges: ArenaChallengeRef[];
  onClose: () => void;
  onSaved: (partnerEventId: string | null, challenges: ArenaChallengeRef[]) => void;
}) {
  const { label, short, Icon } = provider;
  const [options,    setOptions]    = useState<ArenaChallengeOption[]>([]);
  const [partnerEventId, setPartnerEventId] = useState<string | null>(null); // the partner event id
  const [picked,     setPicked]     = useState<ArenaChallengeRef[]>([]);
  const [fetching,   setFetching]   = useState(false);
  const [saving,     setSaving]     = useState(false);
  const [error,      setError]      = useState("");

  useEffect(() => {
    if (!open) return;
    /* eslint-disable react-hooks/set-state-in-effect */
    setPicked(currentChallenges);
    setError("");
    setFetching(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    fetch(provider.endpoint)
      .then(r => r.json())
      .then(j => {
        if (j.error) { setError(j.error); return; }
        setOptions(j.data ?? []);
        setPartnerEventId(j.eventId ?? null);
      })
      .catch(() => setError(`Gagal memuatkan cabaran ${label}.`))
      .finally(() => setFetching(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const pickedIds = new Set(picked.map(c => c.id));

  // The key decides the partner event. If it now points somewhere else, the saved
  // picks belong to an event this app can no longer see.
  const eventChanged = !!currentEventId && !!partnerEventId && currentEventId !== partnerEventId;
  const missing      = picked.filter(p => !options.some(o => o.id === p.id));
  const unpublished  = picked.filter(p => options.find(o => o.id === p.id)?.status !== "published"
                                        && options.some(o => o.id === p.id));

  const toRef = (c: ArenaChallengeOption): ArenaChallengeRef =>
    ({ id: c.id, name: c.name, challenge_mode: c.challenge_mode, status: c.status });

  async function handleSave() {
    if (!ecId) return;
    setSaving(true); setError("");
    // Drop picks that no longer exist upstream; refresh status/name of the rest.
    const next = options.filter(o => pickedIds.has(o.id)).map(toRef);
    const cleared = next.length === 0;
    try {
      const res = await fetch(`/api/v2/organizer/events/${eventId}/competitions/${ecId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          [provider.eventIdKey]:    cleared ? null : partnerEventId,
          [provider.challengesKey]: cleared ? null : next,
        }),
      });
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error ?? "Gagal menyimpan"); }
      onSaved(cleared ? null : partnerEventId, next);
      onClose();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Gagal menyimpan");
    } finally { setSaving(false); }
  }

  return (
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-lg p-0 overflow-hidden">
        <DialogHeader className="px-6 pt-5 pb-0">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Icon className="h-4 w-4 text-emerald-600" />Konfigurasi {label}
          </DialogTitle>
          <p className="text-xs text-zinc-400 mt-0.5 truncate">{competitionName}</p>
        </DialogHeader>

        <div className="px-6 pt-4 space-y-3">
          {fetching ? (
            <div className="flex items-center justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-zinc-400" /></div>
          ) : (
            <>
              {partnerEventId && (
                <p className="text-[11px] text-zinc-500">
                  Acara {short}: <span className="font-mono text-zinc-600">{partnerEventId}</span>
                </p>
              )}

              {eventChanged && (
                <p className="flex items-start gap-1 text-[11px] text-amber-600">
                  <AlertTriangle className="h-3 w-3 shrink-0 mt-0.5" />
                  Kunci API kini menunjuk ke acara {short} lain. Cabaran yang disimpan sebelum ini tidak lagi wujud di sana — pilih semula.
                </p>
              )}

              <div>
                <div className="flex items-center justify-between mb-1">
                  <Label className="text-xs">
                    Cabaran {picked.length > 0 && <span className="text-emerald-700 font-normal">({picked.length} dipilih)</span>}
                  </Label>
                  {options.length > 0 && (
                    <button type="button"
                      onClick={() => setPicked(options.every(o => pickedIds.has(o.id)) ? [] : options.map(toRef))}
                      className="text-[11px] text-blue-600 hover:underline">
                      {options.every(o => pickedIds.has(o.id)) ? "Kosongkan" : "Pilih semua"}
                    </button>
                  )}
                </div>

                {options.length === 0 && !error ? (
                  <p className="text-xs text-zinc-400 italic py-1">Acara {short} ini belum mempunyai cabaran.</p>
                ) : (
                  <div className="space-y-1.5 max-h-72 overflow-y-auto">
                    {options.map(c => (
                      <label key={c.id}
                        className={`flex items-start gap-2 rounded-lg border px-3 py-2 cursor-pointer transition-colors ${
                          pickedIds.has(c.id) ? "border-emerald-500 bg-emerald-50" : "border-zinc-200 hover:bg-zinc-50"
                        }`}>
                        <input
                          type="checkbox"
                          checked={pickedIds.has(c.id)}
                          onChange={() => setPicked(prev => pickedIds.has(c.id)
                            ? prev.filter(p => p.id !== c.id)
                            : [...prev, toRef(c)])}
                          className="mt-0.5 accent-emerald-600"
                        />
                        <span className="flex-1 min-w-0">
                          <span className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-sm font-medium">{c.name}</span>
                            <span className={`rounded-full px-1.5 text-[10px] border ${
                              c.status === "published"
                                ? "bg-green-50 border-green-200 text-green-700"
                                : "bg-amber-50 border-amber-200 text-amber-700"
                            }`}>{c.status}</span>
                            <span className="rounded-full px-1.5 text-[10px] border bg-zinc-50 border-zinc-200 text-zinc-500">
                              {c.challenge_mode}
                            </span>
                          </span>
                          {c.description && (
                            <span className="block text-[11px] text-zinc-400 line-clamp-2">{c.description}</span>
                          )}
                        </span>
                      </label>
                    ))}
                  </div>
                )}

                {unpublished.length > 0 && (
                  <p className="mt-2 flex items-start gap-1 text-[11px] text-amber-600">
                    <AlertTriangle className="h-3 w-3 shrink-0 mt-0.5" />
                    {unpublished.length} cabaran dipilih masih belum <span className="font-mono">published</span> di {short} — peserta belum boleh memainkannya.
                  </p>
                )}
                {missing.length > 0 && !eventChanged && (
                  <p className="mt-2 flex items-start gap-1 text-[11px] text-amber-600">
                    <AlertTriangle className="h-3 w-3 shrink-0 mt-0.5" />
                    {missing.length} cabaran yang disimpan sudah tiada di {short} dan akan dibuang apabila disimpan.
                  </p>
                )}
              </div>
            </>
          )}

          {error && (
            <div className="flex items-center gap-2 text-sm text-red-600 bg-red-50 rounded-md px-3 py-2">
              <AlertCircle className="h-4 w-4 shrink-0" />{error}
            </div>
          )}
        </div>

        <DialogFooter className="px-6 py-4 border-t gap-2 mt-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>Batal</Button>
          <Button onClick={handleSave} disabled={saving || fetching || !!error && options.length === 0}>
            {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}Simpan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Asia Spark Quizzly link modal ─────────────────────────────────────────────

/**
 * The grade values a target group covers. Class-grade groups carry them in
 * `classGrades` (see Reference Data → Target Groups); age-range groups have
 * none, so the whole group is offered as a single row rather than being dropped.
 */
function gradesOf(tg: TargetGroupRef): { grade: string; synthetic: boolean }[] {
  if (tg.classGrades?.length) return tg.classGrades.map((g) => ({ grade: g, synthetic: false }));
  const label = tg.ageGroup || (tg.minAge || tg.maxAge ? `${tg.minAge}–${tg.maxAge}` : "Semua");
  return [{ grade: label, synthetic: true }];
}

/**
 * Picks one Quizzly competition session and maps its quizzes onto the
 * competition's target groups — either one quiz per target group, or one quiz per
 * grade within each target group. Only offered for competitions whose integration
 * is `asiaspark-quizzly`.
 */
function QuizzlyLinkModal({
  open, ecId, eventId, competitionName, targetGroups,
  currentSessionId, currentAssignBy, currentMap, onClose, onSaved,
}: {
  open: boolean;
  ecId: string | null;
  eventId: string;
  competitionName: string;
  targetGroups: TargetGroupRef[];
  currentSessionId: string | null;
  currentAssignBy: "target_group" | "grade" | null;
  currentMap: QuizzlyQuizAssignment[];
  onClose: () => void;
  onSaved: (
    sessionId: string | null, sessionTitle: string | null,
    assignBy: "target_group" | "grade" | null, map: QuizzlyQuizAssignment[],
  ) => void;
}) {
  const [sessions,  setSessions]  = useState<QuizzlySessionOption[]>([]);
  const [quizzes,   setQuizzes]   = useState<QuizzlyQuizOption[]>([]);
  const [sessionId, setSessionId] = useState("");
  const [assignBy,  setAssignBy]  = useState<"target_group" | "grade">("target_group");
  // keyed `${targetGroupId}` in target-group mode, `${targetGroupId}::${grade}` in grade mode
  const [picks,     setPicks]     = useState<Record<string, string>>({});
  const [fetching,  setFetching]  = useState(false);
  const [loadingQz, setLoadingQz] = useState(false);
  const [saving,    setSaving]    = useState(false);
  const [error,     setError]     = useState("");

  const keyFor = (tgId: string, grade: string | null) => (grade === null ? tgId : `${tgId}::${grade}`);

  useEffect(() => {
    if (!open) return;
    /* eslint-disable react-hooks/set-state-in-effect */
    setSessionId(currentSessionId ?? "");
    setAssignBy(currentAssignBy ?? "target_group");
    setPicks(Object.fromEntries(currentMap.map(m => [keyFor(m.targetGroupId, m.grade), m.quizId])));
    setError("");
    setFetching(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    fetch("/api/v2/organizer/quizzly/competition-sessions")
      .then(r => r.json())
      .then(j => { if (j.error) setError(j.error); else setSessions(j.data ?? []); })
      .catch(() => setError("Gagal memuatkan sesi Asia Spark Quizzly."))
      .finally(() => setFetching(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect */
    if (!open || !sessionId) { setQuizzes([]); return; }
    setLoadingQz(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    fetch(`/api/v2/organizer/quizzly/competition-sessions/${sessionId}/quizzes`)
      .then(r => r.json())
      .then(j => { if (j.error) setError(j.error); else setQuizzes(j.data ?? []); })
      .catch(() => setError("Gagal memuatkan kuiz sesi ini."))
      .finally(() => setLoadingQz(false));
  }, [open, sessionId]);

  const sessionTitle = sessions.find(s => s.id === sessionId)?.title ?? null;

  // Rows are derived, so switching mode never loses the other mode's picks.
  const rows: { tg: TargetGroupRef; grade: string | null; synthetic: boolean }[] =
    assignBy === "target_group"
      ? targetGroups.map(tg => ({ tg, grade: null, synthetic: false }))
      : targetGroups.flatMap(tg => gradesOf(tg).map(g => ({ tg, grade: g.grade, synthetic: g.synthetic })));

  const assigned = rows.filter(r => picks[keyFor(r.tg.id, r.grade)]).length;

  function buildMap(): QuizzlyQuizAssignment[] {
    return rows.flatMap(r => {
      const quizId = picks[keyFor(r.tg.id, r.grade)];
      if (!quizId) return [];
      const quiz = quizzes.find(q => q.quiz.id === quizId);
      return [{
        targetGroupId:   r.tg.id,
        targetGroupName: r.tg.name,
        grade:           r.grade,
        quizId,
        quizTitle:       quiz?.quiz.title ?? "",
        ...(quiz?.session_quiz_set_id ? { sessionQuizSetId: quiz.session_quiz_set_id } : {}),
      }];
    });
  }

  async function handleSave() {
    if (!ecId) return;
    setSaving(true); setError("");
    const cleared = !sessionId;
    const map = cleared ? [] : buildMap();
    try {
      const res = await fetch(`/api/v2/organizer/events/${eventId}/competitions/${ecId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          quizzlySessionId:    cleared ? null : sessionId,
          quizzlySessionTitle: cleared ? null : sessionTitle,
          quizzlyAssignBy:     cleared ? null : assignBy,
          quizzlyQuizMap:      cleared ? null : map,
        }),
      });
      if (!res.ok) { const j = await res.json().catch(() => ({})); throw new Error(j.error ?? "Gagal menyimpan"); }
      onSaved(cleared ? null : sessionId, cleared ? null : sessionTitle, cleared ? null : assignBy, map);
      onClose();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Gagal menyimpan");
    } finally { setSaving(false); }
  }

  return (
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden">
        <DialogHeader className="px-6 pt-5 pb-0">
          <DialogTitle className="flex items-center gap-2 text-base">
            <ListChecks className="h-4 w-4 text-indigo-500" />Konfigurasi Asia Spark Quizzly
          </DialogTitle>
          <p className="text-xs text-zinc-400 mt-0.5 truncate">{competitionName}</p>
        </DialogHeader>

        <div className="px-6 pt-4 space-y-3">
          {fetching ? (
            <div className="flex items-center justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-zinc-400" /></div>
          ) : (
            <>
              <div>
                <Label className="text-xs">Sesi pertandingan</Label>
                <select
                  value={sessionId}
                  onChange={e => setSessionId(e.target.value)}
                  className="mt-1 w-full h-9 rounded-md border border-input bg-background px-2 text-sm"
                >
                  <option value="">— Tiada sesi (nyahpautan) —</option>
                  {sessions.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.title} ({s.quiz_count} kuiz{s.is_active ? "" : ", tidak aktif"})
                    </option>
                  ))}
                </select>
              </div>

              {sessionId && (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <div className="inline-flex rounded-lg border border-zinc-200 p-0.5">
                      {([
                        ["target_group", "Ikut Kumpulan Sasaran"],
                        ["grade",        "Ikut Darjah/Tingkatan"],
                      ] as const).map(([mode, label]) => (
                        <button
                          key={mode} type="button" onClick={() => setAssignBy(mode)}
                          className={`rounded-md px-3 py-1 text-xs transition-colors ${
                            assignBy === mode ? "bg-indigo-600 text-white" : "text-zinc-500 hover:text-zinc-700"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <span className="text-[11px] text-zinc-400">
                      {assigned}/{rows.length} dipadankan
                    </span>
                  </div>

                  {loadingQz ? (
                    <div className="flex items-center gap-2 py-2 text-xs text-zinc-400">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />Memuatkan kuiz…
                    </div>
                  ) : quizzes.length === 0 ? (
                    <p className="text-xs text-zinc-400 italic py-1">Sesi ini belum mempunyai kuiz.</p>
                  ) : targetGroups.length === 0 ? (
                    <p className="text-xs text-amber-600 py-1">
                      Pertandingan ini belum mempunyai kumpulan sasaran. Tetapkannya dahulu di Pertandingan.
                    </p>
                  ) : (
                    <div className="rounded-lg border border-zinc-200 overflow-hidden">
                      <table className="w-full text-sm">
                        <thead className="bg-zinc-50 text-left text-[11px] uppercase tracking-wide text-zinc-500">
                          <tr>
                            <th className="px-3 py-1.5">Kumpulan sasaran</th>
                            {assignBy === "grade" && <th className="px-3 py-1.5">Darjah / Tingkatan</th>}
                            <th className="px-3 py-1.5">Kuiz</th>
                          </tr>
                        </thead>
                        <tbody className="max-h-72">
                          {rows.map((r, i) => {
                            const k = keyFor(r.tg.id, r.grade);
                            const firstOfGroup = i === 0 || rows[i - 1].tg.id !== r.tg.id;
                            return (
                              <tr key={k} className="border-t">
                                <td className="px-3 py-1.5 align-middle">
                                  {firstOfGroup ? (
                                    <span className="text-xs">
                                      {r.tg.name}
                                      {r.tg.code && <span className="text-zinc-400 font-mono"> · {r.tg.code}</span>}
                                    </span>
                                  ) : null}
                                </td>
                                {assignBy === "grade" && (
                                  <td className="px-3 py-1.5 text-xs text-zinc-600">
                                    {r.grade}
                                    {r.synthetic && <span className="text-zinc-400"> (julat umur)</span>}
                                  </td>
                                )}
                                <td className="px-3 py-1.5">
                                  <select
                                    value={picks[k] ?? ""}
                                    onChange={e => setPicks(prev => {
                                      const next = { ...prev };
                                      if (e.target.value) next[k] = e.target.value; else delete next[k];
                                      return next;
                                    })}
                                    className="w-full h-8 rounded-md border border-input bg-background px-2 text-xs"
                                  >
                                    <option value="">— Tiada kuiz —</option>
                                    {quizzes.map(q => (
                                      <option key={q.quiz.id} value={q.quiz.id}>
                                        {q.label || q.quiz.title} (v{q.version}
                                        {q.time_limit_seconds ? `, ${Math.round(q.time_limit_seconds / 60)} min` : ""})
                                      </option>
                                    ))}
                                  </select>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {assigned < rows.length && quizzes.length > 0 && targetGroups.length > 0 && (
                    <p className="flex items-start gap-1 text-[11px] text-amber-600">
                      <AlertTriangle className="h-3 w-3 shrink-0 mt-0.5" />
                      Baris tanpa kuiz tidak akan dimasukkan — peserta dalam kumpulan itu tiada kuiz untuk acara ini.
                    </p>
                  )}
                </>
              )}
            </>
          )}

          {error && (
            <div className="flex items-center gap-2 text-sm text-red-600 bg-red-50 rounded-md px-3 py-2">
              <AlertCircle className="h-4 w-4 shrink-0" />{error}
            </div>
          )}
        </div>

        <DialogFooter className="px-6 py-4 border-t gap-2 mt-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>Batal</Button>
          <Button onClick={handleSave} disabled={saving || fetching}>
            {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}Simpan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Competitions section ───────────────────────────────────────────────────────

// ── Prerequisite Event section ────────────────────────────────────────────────

const STATUS_CLS: Record<string, string> = {
  DRAFT:      "bg-zinc-100 text-zinc-500",
  PUBLISHED:  "bg-blue-50 text-blue-700",
  REG_OPEN:   "bg-green-50 text-green-700",
  REG_CLOSED: "bg-orange-50 text-orange-700",
  ONGOING:    "bg-purple-50 text-purple-700",
  COMPLETED:  "bg-zinc-100 text-zinc-400",
};

function PrerequisitePickerModal({
  open, excludeId, selected, onClose, onConfirm,
}: {
  open: boolean; excludeId: string;
  selected: PrerequisiteEvent[];
  onClose: () => void;
  onConfirm: (list: PrerequisiteEvent[]) => void;
}) {
  const [search,    setSearch]    = useState("");
  const [results,   setResults]   = useState<EventListItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [pending,   setPending]   = useState<PrerequisiteEvent[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!open) { setSearch(""); setResults([]); return; }
    setPending(selected);
    setTimeout(() => inputRef.current?.focus(), 80);
  }, [open, selected]);

  useEffect(() => {
    const q = search.trim();
    if (!q) { setResults([]); return; }
    const t = setTimeout(() => {
      setSearching(true);
      fetch(`/api/v2/organizer/events?q=${encodeURIComponent(q)}`)
        .then(r => r.json())
        .then(j => setResults((j.data ?? []).filter((e: EventListItem) => e.id !== excludeId)))
        .catch(() => {})
        .finally(() => setSearching(false));
    }, 300);
    return () => clearTimeout(t);
  }, [search, excludeId]);
  /* eslint-enable react-hooks/set-state-in-effect */

  function toggle(ev: EventListItem) {
    setPending(prev =>
      prev.some(p => p.id === ev.id)
        ? prev.filter(p => p.id !== ev.id)
        : [...prev, { id: ev.id, name: ev.name, slug: ev.slug, status: ev.status }]
    );
  }

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Pilih Acara Prasyarat</DialogTitle>
          <p className="text-xs text-zinc-500 mt-1">Boleh pilih lebih dari satu. Peserta layak jika menyertai mana-mana acara yang dipilih.</p>
        </DialogHeader>

        {/* Selected chips */}
        {pending.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {pending.map(p => (
              <span key={p.id} className="inline-flex items-center gap-1 text-[11px] bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full">
                {p.name}
                <button type="button" onClick={() => setPending(prev => prev.filter(x => x.id !== p.id))}>
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}

        {/* Search input */}
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400 pointer-events-none" />
          <input
            ref={inputRef}
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Cari nama acara…"
            className="w-full h-9 rounded-lg border border-input bg-background pl-9 pr-9 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
          />
          {searching && <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-zinc-400" />}
        </div>

        {/* Results */}
        <div className="min-h-[160px] max-h-72 overflow-y-auto rounded-lg border divide-y">
          {!search.trim() && (
            <div className="flex items-center justify-center h-32 text-sm text-zinc-400">
              Taip nama acara untuk mencari
            </div>
          )}
          {search.trim() && !searching && results.length === 0 && (
            <div className="flex items-center justify-center h-32 text-sm text-zinc-400">
              Tiada acara dijumpai
            </div>
          )}
          {results.map(ev => {
            const checked = pending.some(p => p.id === ev.id);
            return (
              <button key={ev.id} type="button"
                className={`w-full text-left px-4 py-3 flex items-center gap-3 transition-colors ${checked ? "bg-amber-50" : "hover:bg-zinc-50 dark:hover:bg-zinc-800"}`}
                onClick={() => toggle(ev)}
              >
                <div className={`h-4 w-4 rounded border-2 shrink-0 flex items-center justify-center ${checked ? "bg-amber-500 border-amber-500" : "border-zinc-300"}`}>
                  {checked && <svg className="h-2.5 w-2.5 text-white" fill="none" viewBox="0 0 12 12"><path d="M2 6l3 3 5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{ev.name}</p>
                  <p className="text-[11px] text-zinc-400 font-mono mt-0.5">{ev.slug}</p>
                </div>
                <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium shrink-0 ${STATUS_CLS[ev.status] ?? "bg-zinc-100 text-zinc-500"}`}>
                  {ev.status}
                </span>
              </button>
            );
          })}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Batal</Button>
          <Button onClick={() => { onConfirm(pending); onClose(); }}>
            Simpan ({pending.length} dipilih)
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ManagerAcceptanceSection({ event, canWrite, onSaved }: {
  event: EventDetail; canWrite: boolean;
  onSaved: (u: Partial<EventDetail>) => void;
}) {
  const [value,  setValue]  = useState(event.needManagerAcceptance);
  const [saving, setSaving] = useState(false);
  const [err,    setErr]    = useState("");

  async function toggle(next: boolean) {
    if (!canWrite) return;
    setValue(next);
    setSaving(true); setErr("");
    try {
      const res = await fetch(`/api/v2/organizer/events/${event.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ needManagerAcceptance: next }),
      });
      if (!res.ok) throw new Error("Gagal menyimpan");
      onSaved({ needManagerAcceptance: next });
    } catch (e) {
      setValue(!next); // revert
      setErr(e instanceof Error ? e.message : "Gagal");
    } finally { setSaving(false); }
  }

  return (
    <SectionCard title="Perlukan Pengesahan Pengurus Kontinjen">
      <p className="text-xs text-zinc-500">
        Apabila diaktifkan, pengurus kontinjen mesti mengesahkan penyertaan pasukan mereka sebelum dianggap sah. Status penerimaan (PENDING / HOLD / ACCEPT / REJECT) akan dipaparkan dalam halaman pra-pendaftaran.
      </p>
      <div className="flex items-center gap-3">
        <button
          type="button"
          role="switch"
          aria-checked={value}
          disabled={!canWrite || saving}
          onClick={() => toggle(!value)}
          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50 ${
            value ? "bg-blue-600" : "bg-zinc-200"
          }`}
        >
          <span
            className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
              value ? "translate-x-5" : "translate-x-0"
            }`}
          />
        </button>
        <span className={`text-sm font-medium ${value ? "text-blue-700" : "text-zinc-500"}`}>
          {saving ? "Menyimpan…" : value ? "Ya — Pengesahan diperlukan" : "Tidak — Tiada pengesahan diperlukan"}
        </span>
      </div>
      {err && <p className="text-xs text-red-500">{err}</p>}
    </SectionCard>
  );
}

/**
 * "Penyertaan" — whether one participant may enter several competitions of this
 * event. Applies to the pre-registered path (manager join-event / add-member and
 * individual entries created from Asia Spark tokens); walk-in has its own
 * "Penyertaan Unik" switch.
 */
function ParticipationModeSection({ event, canWrite, onSaved }: {
  event: EventDetail; canWrite: boolean;
  onSaved: (u: Partial<EventDetail>) => void;
}) {
  const [multiple, setMultiple] = useState(event.allowMultipleParticipation);
  const [saving,   setSaving]   = useState(false);
  const [err,      setErr]      = useState("");

  async function choose(next: boolean) {
    if (!canWrite || next === multiple) return;
    const prev = multiple;
    setMultiple(next);
    setSaving(true); setErr("");
    try {
      const res = await fetch(`/api/v2/organizer/events/${event.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ allowMultipleParticipation: next }),
      });
      if (!res.ok) throw new Error("Gagal menyimpan");
      onSaved({ allowMultipleParticipation: next });
    } catch (e) {
      setMultiple(prev); // revert
      setErr(e instanceof Error ? e.message : "Gagal");
    } finally { setSaving(false); }
  }

  const OPTIONS = [
    { value: false, label: "Penyertaan Tunggal Sahaja" },
    { value: true,  label: "Benarkan Penyertaan Berganda" },
  ] as const;

  return (
    <SectionCard title="Penyertaan">
      <div className="inline-flex rounded-lg border border-zinc-200 p-0.5">
        {OPTIONS.map((opt) => (
          <button
            key={String(opt.value)}
            type="button"
            disabled={!canWrite || saving}
            onClick={() => choose(opt.value)}
            aria-pressed={multiple === opt.value}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed ${
              multiple === opt.value ? "bg-blue-600 text-white" : "text-zinc-500 hover:text-zinc-700"
            } ${!canWrite ? "opacity-60" : ""}`}
          >
            {opt.label}
          </button>
        ))}
      </div>
      <p className="text-xs text-zinc-500">
        {multiple
          ? "Seorang peserta boleh didaftarkan dalam lebih daripada satu pertandingan dalam acara ini — contohnya Asia Spark, di mana murid yang sama menduduki kuiz Sains, Matematik dan Teknologi."
          : "Seorang peserta hanya boleh didaftarkan dalam satu pertandingan dalam acara ini. Pengurus kontinjen tidak boleh menambah peserta yang sudah berdaftar dalam pasukan lain bagi acara yang sama."}
      </p>
      {saving && <p className="text-xs text-zinc-400">Menyimpan…</p>}
      {err && <p className="text-xs text-red-500">{err}</p>}
    </SectionCard>
  );
}

/**
 * "Penyertaan Antarabangsa" — whether foreign schools can be registered into
 * this event: the event page then shows the International Participation card,
 * and third-party registration links work. Off by default.
 */
function InternationalModeSection({ event, canWrite, onSaved }: {
  event: EventDetail; canWrite: boolean;
  onSaved: (u: Partial<EventDetail>) => void;
}) {
  const [on, setOn]         = useState(event.allowInternational);
  const [saving, setSaving] = useState(false);
  const [err, setErr]       = useState("");

  async function choose(next: boolean) {
    if (!canWrite || next === on) return;
    const prev = on;
    setOn(next); setSaving(true); setErr("");
    try {
      const res = await fetch(`/api/v2/organizer/events/${event.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ allowInternational: next }),
      });
      if (!res.ok) throw new Error("Gagal menyimpan");
      onSaved({ allowInternational: next });
    } catch (e) {
      setOn(prev);
      setErr(e instanceof Error ? e.message : "Gagal");
    } finally { setSaving(false); }
  }

  return (
    <SectionCard title="Penyertaan Antarabangsa">
      <div className="inline-flex rounded-lg border border-zinc-200 p-0.5">
        {([[false, "Tidak dibuka"], [true, "Dibuka"]] as const).map(([value, label]) => (
          <button key={String(value)} type="button" disabled={!canWrite || saving} onClick={() => choose(value)} aria-pressed={on === value}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed ${
              on === value ? (value ? "bg-sky-600 text-white" : "bg-zinc-700 text-white") : "text-zinc-500 hover:text-zinc-700"
            } ${!canWrite ? "opacity-60" : ""}`}>
            {label}
          </button>
        ))}
      </div>
      <p className="text-xs text-zinc-500">
        {on
          ? "Sekolah luar negara boleh didaftarkan ke acara ini melalui kad International Participation di halaman acara, termasuk melalui pautan pihak ketiga."
          : "Acara ini tidak menerima pendaftaran sekolah luar negara — kad International Participation tidak dipaparkan dan pautan pihak ketiga tidak berfungsi."}
      </p>
      {saving && <p className="text-xs text-zinc-400">Menyimpan…</p>}
      {err && <p className="text-xs text-red-500">{err}</p>}
    </SectionCard>
  );
}

const POLICY_OPTIONS = [
  {
    value: "ALL",
    label: "Semua",
    desc: "Pengurus portal kontinjen boleh menambah pasukan ke acara ini secara langsung.",
  },
  {
    value: "PREREQUISITE_SELECTED",
    label: "Terpilih dari Acara Prasyarat",
    desc: "Hanya pasukan yang dipilih daripada acara prasyarat boleh menyertai acara ini.",
  },
  {
    value: "ALL_EXCEPT_ZONE_WINNERS",
    label: "Semua kecuali yang pernah diisytihar pemenang acara berskop Zon yang berstatus COMPLETED",
    desc: "Semua pasukan boleh menyertai kecuali mereka yang pernah menjadi pemenang dalam mana-mana acara berskop Zon yang telah selesai (COMPLETED).",
  },
] as const;

function ParticipationPolicySection({ event, canWrite, onSaved }: {
  event: EventDetail; canWrite: boolean;
  onSaved: (u: Partial<EventDetail>) => void;
}) {
  const [policy, setPolicy] = useState<EventDetail["participationPolicy"]>(event.participationPolicy ?? "ALL");
  const [rank,   setRank]   = useState<number>(event.winnerExclusionRank ?? 3);
  const [saving, setSaving] = useState(false);
  const [err,    setErr]    = useState("");

  async function save(nextPolicy: EventDetail["participationPolicy"], nextRank: number) {
    if (!canWrite) return;
    const prevPolicy = policy, prevRank = rank;
    setPolicy(nextPolicy); setRank(nextRank);
    setSaving(true); setErr("");
    try {
      const res = await fetch(`/api/v2/organizer/events/${event.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          participationPolicy: nextPolicy,
          winnerExclusionRank: nextPolicy === "ALL_EXCEPT_ZONE_WINNERS" ? nextRank : null,
        }),
      });
      if (!res.ok) throw new Error("Gagal menyimpan");
      onSaved({
        participationPolicy: nextPolicy,
        winnerExclusionRank: nextPolicy === "ALL_EXCEPT_ZONE_WINNERS" ? nextRank : null,
      });
    } catch (e) {
      setPolicy(prevPolicy); setRank(prevRank); // revert
      setErr(e instanceof Error ? e.message : "Gagal");
    } finally { setSaving(false); }
  }

  return (
    <SectionCard title="Pertandingan Dibuka kepada">
      <div className="space-y-2">
        {POLICY_OPTIONS.map(opt => {
          const active = policy === opt.value;
          return (
            <label key={opt.value}
              className={`flex items-start gap-3 rounded-lg border px-4 py-3 transition-colors ${
                active ? "border-blue-400 bg-blue-50/60" : "border-zinc-200 hover:border-zinc-300"
              } ${canWrite && !saving ? "cursor-pointer" : "opacity-70 cursor-not-allowed"}`}
            >
              <input
                type="radio"
                name="participationPolicy"
                className="mt-1 accent-blue-600"
                checked={active}
                disabled={!canWrite || saving}
                onChange={() => save(opt.value, rank)}
              />
              <div className="min-w-0">
                <p className={`text-sm font-medium ${active ? "text-blue-800" : "text-zinc-700"}`}>{opt.label}</p>
                <p className="text-xs text-zinc-500 mt-0.5">{opt.desc}</p>
                {opt.value === "ALL_EXCEPT_ZONE_WINNERS" && active && (
                  <div className="mt-2" onClick={e => e.preventDefault()}>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-zinc-500">Kedudukan minimum pemenang yang dikecualikan:</span>
                      <select
                        value={rank}
                        disabled={!canWrite || saving}
                        onChange={e => save(policy, Number(e.target.value))}
                        className="h-7 rounded-md border border-zinc-300 bg-white px-2 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
                      >
                        {[1, 2, 3, 4, 5].map(r => (
                          <option key={r} value={r}>{r === 1 ? "Tempat 1 sahaja" : `Tempat 1 hingga ${r}`}</option>
                        ))}
                      </select>
                    </div>
                    <p className="text-xs text-zinc-500 mt-1.5 leading-relaxed">
                      Peserta yang pernah memperoleh <span className="font-medium text-zinc-700">{rank === 1 ? "Tempat 1" : `Tempat 1 hingga ${rank}`}</span> dalam mana-mana acara berskop Zon yang berstatus COMPLETED <span className="font-medium text-red-600">tidak dibenarkan</span> menyertai acara ini. Peserta lain boleh menyertai seperti biasa.
                    </p>
                  </div>
                )}
              </div>
            </label>
          );
        })}
      </div>
      {saving && <p className="text-xs text-zinc-400 mt-2">Menyimpan…</p>}
      {err && <p className="text-xs text-red-500 mt-2">{err}</p>}
    </SectionCard>
  );
}

function PrerequisiteSection({ event, canWrite, onSaved, onCompetitionsCopied }: {
  event: EventDetail; canWrite: boolean;
  onSaved: (u: Partial<EventDetail>) => void;
  onCompetitionsCopied: () => void;
}) {
  const [selected, setSelected] = useState<PrerequisiteEvent[]>(
    event.prerequisites?.map(p => p.prerequisite) ?? []
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const [dirty,   setDirty]   = useState(false);
  const [saving,  setSaving]  = useState(false);
  const [copying, setCopying] = useState(false);
  const [copyMsg, setCopyMsg] = useState<string | null>(null);
  const [err,     setErr]     = useState("");

  async function save() {
    setSaving(true); setErr("");
    try {
      const res = await fetch(`/api/v2/organizer/events/${event.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prerequisiteEventIds: selected.map(e => e.id) }),
      });
      if (!res.ok) throw new Error("Gagal menyimpan");
      onSaved({ prerequisites: selected.map(p => ({ prerequisite: p })) });
      setDirty(false);
    } catch (e) { setErr(e instanceof Error ? e.message : "Gagal"); }
    finally { setSaving(false); }
  }

  function remove(id: string) {
    setSelected(prev => prev.filter(e => e.id !== id));
    setDirty(true);
  }

  async function copyCompetitions() {
    setCopying(true); setCopyMsg(null); setErr("");
    try {
      const res = await fetch(
        `/api/v2/organizer/events/${event.id}/competitions/copy-from-prerequisites`,
        { method: "POST" },
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Gagal");
      setCopyMsg(`${json.added} pertandingan disalin, ${json.skipped} sudah wujud`);
      if (json.added > 0) onCompetitionsCopied();
    } catch (e) { setErr(e instanceof Error ? e.message : "Gagal menyalin"); }
    finally { setCopying(false); }
  }

  return (
    <>
      <SectionCard
        title="Acara Prasyarat"
        action={canWrite && <SaveBtn dirty={dirty} saving={saving} onSave={save} />}
      >
        <p className="text-xs text-zinc-500">
          Tetapkan acara yang mesti disertai terlebih dahulu. Peserta layak mendaftar jika menyertai <em>mana-mana</em> acara yang dipilih.
        </p>

        {selected.length > 0 ? (
          <div className="flex flex-col gap-2">
            {selected.map(ev => (
              <div key={ev.id} className="flex items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5">
                <GitMerge className="h-4 w-4 text-amber-500 shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{ev.name}</p>
                  <p className="text-[11px] text-zinc-500 font-mono">{ev.slug}</p>
                </div>
                <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium shrink-0 ${STATUS_CLS[ev.status] ?? "bg-zinc-100 text-zinc-500"}`}>
                  {ev.status}
                </span>
                {canWrite && (
                  <button type="button"
                    onClick={() => remove(ev.id)}
                    className="shrink-0 text-zinc-400 hover:text-red-500 transition-colors"
                    title="Buang prasyarat"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-zinc-400 italic">Tiada prasyarat ditetapkan.</p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {canWrite && (
            <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5" onClick={() => setPickerOpen(true)}>
              <Search className="h-3.5 w-3.5" />
              Tambah acara prasyarat
            </Button>
          )}
          {canWrite && selected.length > 0 && (
            <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5 text-indigo-600 border-indigo-200 hover:bg-indigo-50" onClick={copyCompetitions} disabled={copying}>
              {copying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Copy className="h-3.5 w-3.5" />}
              Salin pertandingan dari prasyarat
            </Button>
          )}
        </div>

        {copyMsg && <p className="text-xs text-emerald-600">{copyMsg}</p>}
        {err && <p className="text-xs text-red-500">{err}</p>}
      </SectionCard>

      <PrerequisitePickerModal
        open={pickerOpen}
        excludeId={event.id}
        selected={selected}
        onClose={() => setPickerOpen(false)}
        onConfirm={list => { setSelected(list); setDirty(true); }}
      />
    </>
  );
}

function CompetitionsSection({ eventId, canWrite, refreshKey, singleEntry }: { eventId: string; canWrite: boolean; refreshKey?: number; singleEntry: boolean }) {
  const [links,   setLinks]   = useState<EventCompLink[]>([]);
  const [modeBusy, setModeBusy] = useState<string | null>(null);

  /** Bersemuka / Dalam talian for one competition of this event. */
  /** Public / Restricted on the participant portal. */
  async function setPortalAccess(link: EventCompLink, portalAccess: EventCompLink["portalAccess"]) {
    if (link.portalAccess === portalAccess) return;
    setPublishBusy(link.id);
    try {
      const res = await fetch(`/api/v2/organizer/events/${eventId}/competitions/${link.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ portalAccess }),
      });
      if (res.ok) setLinks(prev => prev.map(l => (l.id === link.id ? { ...l, portalAccess } : l)));
    } finally { setPublishBusy(null); }
  }
  const [publishBusy, setPublishBusy] = useState<string | null>(null);

  /** Exempt from "Penyertaan Tunggal Sahaja": entering it neither blocks nor is blocked by other entries. */
  async function setSoloExempt(link: EventCompLink, soloExempt: boolean) {
    setPublishBusy(link.id);
    try {
      const res = await fetch(`/api/v2/organizer/events/${eventId}/competitions/${link.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ soloExempt }),
      });
      if (res.ok) setLinks(prev => prev.map(l => (l.id === link.id ? { ...l, soloExempt } : l)));
    } finally { setPublishBusy(null); }
  }

  /** Rank within each class grade (Darjah / Tingkatan) — Keputusan, Scoreboard and certificates. */
  async function setRankByGrade(link: EventCompLink, rankByGrade: boolean) {
    setPublishBusy(link.id);
    try {
      const res = await fetch(`/api/v2/organizer/events/${eventId}/competitions/${link.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rankByGrade }),
      });
      if (res.ok) setLinks(prev => prev.map(l => (l.id === link.id ? { ...l, rankByGrade } : l)));
    } finally { setPublishBusy(null); }
  }

  async function setOnline(link: EventCompLink, isOnline: boolean) {
    if (link.isOnline === isOnline) return;
    setModeBusy(link.id);
    try {
      const res = await fetch(`/api/v2/organizer/events/${eventId}/competitions/${link.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isOnline }),
      });
      if (res.ok) setLinks(prev => prev.map(l => (l.id === link.id ? { ...l, isOnline } : l)));
    } finally { setModeBusy(null); }
  }
  const [loading, setLoading] = useState(true);
  const [view,    setView]    = useState<"list" | "form">("list");

  const [editing,    setEditing]    = useState<EventCompLink | null>(null);
  const [picName,    setPicName]    = useState("");
  const [picContact, setPicContact] = useState("");
  const [maxTeams,   setMaxTeams]   = useState(0);
  const [saving,     setSaving]     = useState(false);
  const [formErr,    setFormErr]    = useState("");

  // Copy-from-event dialog state
  const [copyOpen,      setCopyOpen]      = useState(false);
  const [copyQ,         setCopyQ]         = useState("");
  const [copyList,      setCopyList]      = useState<EventListItem[]>([]);
  const [copySearching, setCopySearching] = useState(false);
  const [copyPicked,    setCopyPicked]    = useState<EventListItem | null>(null);
  const [copying,       setCopying]       = useState(false);
  const [copyMsg,       setCopyMsg]       = useState("");

  const [compSearch,    setCompSearch]    = useState("");
  const [compResults,   setCompResults]   = useState<CompSearch[]>([]);
  const [compSearching, setCompSearching] = useState(false);
  const [picked,        setPicked]        = useState<CompSearch | null>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [deleteTarget,   setDeleteTarget]   = useState<EventCompLink | null>(null);
  const [linkCourseFor,  setLinkCourseFor]  = useState<EventCompLink | null>(null);
  const [linkCsiFor,     setLinkCsiFor]     = useState<EventCompLink | null>(null);
  const [linkQuizzlyFor, setLinkQuizzlyFor] = useState<EventCompLink | null>(null);
  const [arenaFor,       setArenaFor]       = useState<{ link: EventCompLink; provider: ArenaProvider } | null>(null);

  // Judging templates (edit form only)
  const [assignedTemplates,   setAssignedTemplates]   = useState<JudgingTemplateSummary[]>([]);
  const [allTemplates,        setAllTemplates]        = useState<JudgingTemplateSummary[]>([]);
  const [templatesLoading,    setTemplatesLoading]    = useState(false);
  const [templatePickerOpen,  setTemplatePickerOpen]  = useState(false);
  const [removingTemplateId,  setRemovingTemplateId]  = useState<string | null>(null);
  const [assigningTemplateId, setAssigningTemplateId] = useState<string | null>(null);

  const linksRef = useRef(links);
  useEffect(() => { linksRef.current = links; }, [links]);


  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch(`/api/v2/organizer/events/${eventId}/competitions`);
    const j   = await res.json();
    setLinks(j.data ?? []);
    setLoading(false);
  }, [eventId]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load, refreshKey]);

  const searchComps = useCallback(async (q: string) => {
    setCompSearching(true);
    const res  = await fetch(`/api/v2/organizer/competitions?q=${encodeURIComponent(q)}&pageSize=20`);
    const j    = await res.json();
    const linked = new Set(linksRef.current.map(l => l.competitionId));
    setCompResults((j.data ?? []).filter((c: CompSearch) => !linked.has(c.id)));
    setCompSearching(false);
  }, []);

  useEffect(() => {
    if (view !== "form" || editing) return;
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => searchComps(compSearch), 300);
    return () => { if (searchTimer.current) clearTimeout(searchTimer.current); };
  }, [compSearch, view, editing, searchComps]);

  function openAdd() {
    setEditing(null); setPicked(null); setCompSearch("");
    setPicName(""); setPicContact(""); setMaxTeams(0); setFormErr("");
    setView("form");
    searchComps("");
  }

  async function openEdit(link: EventCompLink) {
    setEditing(link); setPicked(link.competition);
    setPicName(link.picName ?? ""); setPicContact(link.picContact ?? "");
    setMaxTeams(link.maxTeams); setFormErr("");
    setAssignedTemplates([]); setAllTemplates([]);
    setTemplatePickerOpen(false);
    setView("form");
    setTemplatesLoading(true);
    try {
      const [aRes, allRes] = await Promise.all([
        fetch(`/api/v2/organizer/events/${eventId}/competitions/${link.id}/judging-templates`),
        fetch("/api/v2/organizer/judging/templates"),
      ]);
      const [aJson, allJson] = await Promise.all([aRes.json(), allRes.json()]);
      setAssignedTemplates(aJson.data ?? []);
      setAllTemplates(allJson.templates ?? []);
    } finally {
      setTemplatesLoading(false);
    }
  }

  async function assignTemplate(templateId: string, ecId: string) {
    setAssigningTemplateId(templateId);
    try {
      const res = await fetch(
        `/api/v2/organizer/events/${eventId}/competitions/${ecId}/judging-templates`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ judgingTemplateId: templateId }) }
      );
      if (res.ok) {
        const tpl = allTemplates.find(t => t.id === templateId);
        if (tpl) setAssignedTemplates(prev => [...prev, tpl]);
        setTemplatePickerOpen(false);
      }
    } finally { setAssigningTemplateId(null); }
  }

  async function removeTemplate(templateId: string, ecId: string) {
    setRemovingTemplateId(templateId);
    try {
      await fetch(
        `/api/v2/organizer/events/${eventId}/competitions/${ecId}/judging-templates/${templateId}`,
        { method: "DELETE" }
      );
      setAssignedTemplates(prev => prev.filter(t => t.id !== templateId));
    } finally { setRemovingTemplateId(null); }
  }

  async function handleSave() {
    if (!editing && !picked) { setFormErr("Pilih pertandingan terlebih dahulu."); return; }
    setSaving(true); setFormErr("");
    try {
      if (editing) {
        const res = await fetch(`/api/v2/organizer/events/${eventId}/competitions/${editing.id}`, {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ picName, picContact, maxTeams }),
        });
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Gagal");
      } else {
        const res = await fetch(`/api/v2/organizer/events/${eventId}/competitions`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ competitionId: picked!.id, picName, picContact, maxTeams }),
        });
        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          throw new Error(j.error === "ALREADY_LINKED" ? "Pertandingan ini sudah ditambah." : (j.error ?? "Gagal"));
        }
      }
      setView("list");
      load();
    } catch (e) { setFormErr(e instanceof Error ? e.message : "Gagal"); }
    finally { setSaving(false); }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    const res = await fetch(`/api/v2/organizer/events/${eventId}/competitions/${deleteTarget.id}`, { method: "DELETE" });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      throw new Error(j.error === "HAS_TEAMS" ? "Padam semua pasukan terlebih dahulu." : (j.error ?? "Gagal"));
    }
    load();
  }

  const copySearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!copyOpen) return;
    if (copySearchTimer.current) clearTimeout(copySearchTimer.current);
    copySearchTimer.current = setTimeout(async () => {
      setCopySearching(true);
      try {
        const res = await fetch(`/api/v2/organizer/events?q=${encodeURIComponent(copyQ)}&pageSize=20`);
        const j = await res.json();
        setCopyList((j.data ?? []).filter((e: EventListItem) => e.id !== eventId));
      } finally { setCopySearching(false); }
    }, 300);
    return () => { if (copySearchTimer.current) clearTimeout(copySearchTimer.current); };
  }, [copyQ, copyOpen, eventId]);

  async function doCopyFromEvent() {
    if (!copyPicked) return;
    setCopying(true); setCopyMsg("");
    try {
      const res = await fetch(`/api/v2/organizer/events/${eventId}/competitions/copy-from-event`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceEventId: copyPicked.id }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "Gagal");
      setCopyMsg(`${j.added} pertandingan ditambah, ${j.skipped} sudah wujud.`);
      load();
    } catch (e) {
      setCopyMsg(e instanceof Error ? e.message : "Gagal menyalin.");
    } finally { setCopying(false); }
  }

  return (
    <SectionCard
      title={`Pertandingan (${links.length})`}
      action={view === "list" && canWrite
        ? <div className="flex items-center gap-1.5">
            <Button size="sm" variant="outline" onClick={() => { setCopyOpen(true); setCopyQ(""); setCopyList([]); setCopyPicked(null); setCopyMsg(""); }} className="h-7 text-xs gap-1">
              <Copy className="h-3 w-3" />Salin dari acara
            </Button>
            <Button size="sm" onClick={openAdd} className="h-7 text-xs gap-1"><Plus className="h-3 w-3" />Tambah</Button>
          </div>
        : view === "form"
          ? <button onClick={() => setView("list")} className="flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-700"><ArrowLeft className="h-3.5 w-3.5" />Kembali</button>
          : undefined
      }
    >
      {/* LIST VIEW */}
      {view === "list" && (
        <>
          {loading && <div className="flex items-center justify-center py-6 text-zinc-400"><Loader2 className="h-4 w-4 animate-spin mr-2" />Memuatkan…</div>}
          {!loading && links.length === 0 && (
            <div className="flex flex-col items-center justify-center py-8 text-zinc-400 gap-2">
              <Trophy className="h-6 w-6 text-zinc-200" />
              <p className="text-xs">Belum ada pertandingan. Klik Tambah untuk menghubungkan.</p>
            </div>
          )}
          {!loading && links.length > 0 && (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b text-left text-zinc-400">
                  <th className="pb-2 font-medium">Pertandingan</th>
                  <th className="pb-2 font-medium text-right pr-1">Berdaftar</th>
                  {canWrite && <th className="pb-2 w-12" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {links.map(link => (
                  <tr key={link.id} className="group align-top">
                    <td className="py-2.5 pr-4">
                      <p className="text-sm font-medium text-zinc-900">
                        <span className="font-mono text-zinc-400 mr-1.5">{link.competition.code}</span>
                        {link.competition.name}
                      </p>
                      {/* Bersemuka / Dalam talian — online competitions are left out of Log Kehadiran */}
                      <div className="mt-1 flex items-center gap-2">
                        <div className="inline-flex overflow-hidden rounded-md border bg-white text-[11px] font-medium"
                          title="Dalam talian: pemain pertandingan ini tidak dimasukkan dalam Log Kehadiran, kaunter kehadiran dan dashboard kehadiran.">
                          {([[false, "Bersemuka", MapPin], [true, "Dalam talian", Wifi]] as const).map(([v, label, Icon], i) => (
                            <button key={label} type="button" disabled={!canWrite || modeBusy === link.id} onClick={() => setOnline(link, v)}
                              className={`flex items-center gap-1 px-2 py-0.5 transition-colors ${i > 0 ? "border-l" : ""} ${
                                link.isOnline === v
                                  ? (v ? "bg-sky-600 text-white" : "bg-zinc-800 text-white")
                                  : "text-zinc-500 hover:bg-zinc-50"} ${!canWrite ? "cursor-default" : ""}`}>
                              <Icon className="h-3 w-3" /> {label}
                            </button>
                          ))}
                        </div>
                        {modeBusy === link.id && <Loader2 className="h-3 w-3 animate-spin text-zinc-400" />}
                        {link.isOnline && <span className="text-[11px] text-sky-700">tiada dalam Log Kehadiran</span>}
                        {/* Participant portal access (individual competitions only): Public (open to all; self-registration) / Restricted (registered only) */}
                        {link.competition.participationType === "INDIVIDUAL" && (
                        <div className="ml-auto flex items-center gap-1.5">
                          {publishBusy === link.id && <Loader2 className="h-3 w-3 animate-spin text-zinc-400" />}
                          {(singleEntry || link.soloExempt) && (
                            <button type="button" disabled={!canWrite || publishBusy === link.id}
                              onClick={() => setSoloExempt(link, !link.soloExempt)}
                              title={link.soloExempt
                                ? "Penyertaan berganda: peserta boleh menyertai pertandingan ini walaupun sudah mendaftar pertandingan lain dalam acara ini (dan sebaliknya). Klik untuk ikut had satu penyertaan."
                                : "Ikut had satu penyertaan acara ini. Klik untuk benarkan penyertaan berganda bagi pertandingan ini sahaja."}
                              className={`flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                                link.soloExempt ? "border-violet-600 bg-violet-600 text-white" : "bg-white text-zinc-500 hover:bg-zinc-50"
                              } ${!canWrite ? "cursor-default" : ""}`}>
                              <Layers className="h-3 w-3" /> Berganda
                            </button>
                          )}
                          <div className="inline-flex overflow-hidden rounded-md border bg-white text-[11px] font-medium">
                            {([["PUBLIC", "Public", Globe2, "Public: dibuka kepada semua peserta yang layak di portal peserta — mereka boleh mendaftar sendiri."],
                               ["RESTRICTED", "Limited", Lock, "Limited: hanya peserta yang telah didaftarkan dalam acara ini melihatnya di portal peserta — tiada pendaftaran sendiri."]] as const)
                              .map(([v, label, Icon, tip], i) => (
                              <button key={v} type="button" title={tip} disabled={!canWrite || publishBusy === link.id} onClick={() => setPortalAccess(link, v)}
                                className={`flex items-center gap-1 px-2 py-0.5 transition-colors ${i > 0 ? "border-l" : ""} ${
                                  link.portalAccess === v
                                    ? (v === "PUBLIC" ? "bg-emerald-600 text-white" : "bg-amber-500 text-white")
                                    : "text-zinc-500 hover:bg-zinc-50"} ${!canWrite ? "cursor-default" : ""}`}>
                                <Icon className="h-3 w-3" /> {label}
                              </button>
                            ))}
                          </div>
                        </div>
                        )}
                      </div>
                      {/* EptimEdu course badge / link button · Kedudukan ikut darjah */}
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        {canWrite ? (
                          <button type="button" onClick={() => setLinkCourseFor(link)}
                            className={`flex items-center gap-1.5 rounded px-2 py-0.5 text-xs transition-colors w-fit ${
                              link.eptimEduCourseId
                                ? "bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100"
                                : "border border-dashed border-zinc-200 text-zinc-400 hover:border-zinc-300 hover:text-zinc-600"
                            }`}>
                            <BookOpen className="h-3 w-3 shrink-0" />
                            <span>{link.eptimEduCourseTitle ?? "Pautan kursus EptimEdu…"}</span>
                            {link.eptimEduCourseId && <Link2 className="h-3 w-3 shrink-0 opacity-60" />}
                          </button>
                        ) : link.eptimEduCourseId ? (
                          <div className="flex items-center gap-1.5 rounded px-2 py-0.5 text-xs bg-blue-50 text-blue-700 border border-blue-200 w-fit">
                            <BookOpen className="h-3 w-3 shrink-0" />
                            <span>{link.eptimEduCourseTitle}</span>
                          </div>
                        ) : null}
                        <button type="button" disabled={!canWrite || publishBusy === link.id}
                          onClick={() => setRankByGrade(link, !link.rankByGrade)}
                          title={link.rankByGrade
                            ? "Kedudukan ikut darjah / tingkatan: Keputusan, Scoreboard dan sijil (Results by: ikut konfigurasi) menyusun kedudukan dalam setiap darjah. Pasukan: darjah tertinggi ahlinya. Klik untuk matikan."
                            : "Kedudukan tidak diasingkan mengikut darjah. Klik untuk menyusun kedudukan dalam setiap darjah / tingkatan (cth. kuiz Asia Spark ikut darjah)."}
                          className={`flex items-center gap-1.5 rounded px-2 py-0.5 text-xs transition-colors w-fit ${
                            link.rankByGrade
                              ? "bg-indigo-600 text-white border border-indigo-600 hover:bg-indigo-700"
                              : "border border-dashed border-zinc-200 text-zinc-400 hover:border-zinc-300 hover:text-zinc-600"
                          } ${!canWrite ? "cursor-default" : ""}`}>
                          <GraduationCap className="h-3 w-3 shrink-0" />
                          <span>Kedudukan ikut darjah: {link.rankByGrade ? "Ya" : "Tidak"}</span>
                        </button>
                      </div>
                      {/* Eptim CSI competition + cases — only for CSI-integrated competitions */}
                      {link.competition.thirdPartyIntegration === "eptim-csi" && (
                        <div className="mt-1">
                          {canWrite ? (
                            <button type="button" onClick={() => setLinkCsiFor(link)}
                              className={`flex items-center gap-1.5 rounded px-2 py-0.5 text-xs transition-colors w-fit ${
                                link.eptimCsiCompetitionId
                                  ? "bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100"
                                  : "border border-dashed border-zinc-200 text-zinc-400 hover:border-zinc-300 hover:text-zinc-600"
                              }`}>
                              <Fingerprint className="h-3 w-3 shrink-0" />
                              <span>
                                {link.eptimCsiCompetitionId
                                  ? `${link.eptimCsiCompetitionName ?? "Pertandingan CSI"} · ${link.eptimCsiCases?.length ?? 0} kes`
                                  : "Konfigurasi Eptim CSI…"}
                              </span>
                              {link.eptimCsiCompetitionId && <Link2 className="h-3 w-3 shrink-0 opacity-60" />}
                            </button>
                          ) : link.eptimCsiCompetitionId ? (
                            <div className="flex items-center gap-1.5 rounded px-2 py-0.5 text-xs bg-blue-50 text-blue-700 border border-blue-200 w-fit">
                              <Fingerprint className="h-3 w-3 shrink-0" />
                              <span>{link.eptimCsiCompetitionName} · {link.eptimCsiCases?.length ?? 0} kes</span>
                            </div>
                          ) : null}
                        </div>
                      )}
                      {/* Arena challenges (Eptim FC-1, Eptim Drone) */}
                      {ARENA_PROVIDERS.filter(p => p.integration === link.competition.thirdPartyIntegration).map(p => {
                        const picked = link[p.challengesKey];
                        return (
                          <div key={p.integration} className="mt-1">
                            {canWrite ? (
                              <button type="button" onClick={() => setArenaFor({ link, provider: p })}
                                className={`flex items-center gap-1.5 rounded px-2 py-0.5 text-xs transition-colors w-fit ${
                                  picked?.length
                                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100"
                                    : "border border-dashed border-zinc-200 text-zinc-400 hover:border-zinc-300 hover:text-zinc-600"
                                }`}>
                                <p.Icon className="h-3 w-3 shrink-0" />
                                <span>{picked?.length ? `${p.label} · ${picked.length} cabaran` : `Konfigurasi ${p.label}…`}</span>
                                {!!picked?.length && <Link2 className="h-3 w-3 shrink-0 opacity-60" />}
                              </button>
                            ) : picked?.length ? (
                              <div className="flex items-center gap-1.5 rounded px-2 py-0.5 text-xs bg-emerald-50 text-emerald-700 border border-emerald-200 w-fit">
                                <p.Icon className="h-3 w-3 shrink-0" />
                                <span>{p.label} · {picked.length} cabaran</span>
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                      {/* Asia Spark Quizzly session + quiz mapping */}
                      {link.competition.thirdPartyIntegration === "asiaspark-quizzly" && (
                        <div className="mt-1">
                          {canWrite ? (
                            <button type="button" onClick={() => setLinkQuizzlyFor(link)}
                              className={`flex items-center gap-1.5 rounded px-2 py-0.5 text-xs transition-colors w-fit ${
                                link.quizzlySessionId
                                  ? "bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100"
                                  : "border border-dashed border-zinc-200 text-zinc-400 hover:border-zinc-300 hover:text-zinc-600"
                              }`}>
                              <ListChecks className="h-3 w-3 shrink-0" />
                              <span>
                                {link.quizzlySessionId
                                  ? `${link.quizzlySessionTitle ?? "Sesi Quizzly"} · ${link.quizzlyQuizMap?.length ?? 0} kuiz ${
                                      link.quizzlyAssignBy === "grade" ? "ikut darjah" : "ikut kumpulan"}`
                                  : "Konfigurasi Asia Spark Quizzly…"}
                              </span>
                              {link.quizzlySessionId && <Link2 className="h-3 w-3 shrink-0 opacity-60" />}
                            </button>
                          ) : link.quizzlySessionId ? (
                            <div className="flex items-center gap-1.5 rounded px-2 py-0.5 text-xs bg-indigo-50 text-indigo-700 border border-indigo-200 w-fit">
                              <ListChecks className="h-3 w-3 shrink-0" />
                              <span>{link.quizzlySessionTitle} · {link.quizzlyQuizMap?.length ?? 0} kuiz</span>
                            </div>
                          ) : null}
                        </div>
                      )}
                      {(link.picName || link.picContact || link.maxTeams > 0) && (
                        <div className="flex items-center gap-3 mt-1 text-zinc-400">
                          {link.picName && <span className="flex items-center gap-1"><User className="h-3 w-3" />{link.picName}</span>}
                          {link.picContact && <span className="flex items-center gap-1"><Phone className="h-3 w-3" />{link.picContact}</span>}
                          {link.maxTeams > 0 && <span>Maks {link.maxTeams} pasukan</span>}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-zinc-600 font-medium pr-1 whitespace-nowrap">
                      {link.competition._count.teams}
                    </td>
                    {canWrite && (
                      <td className="py-2.5">
                        <div className="flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                          <button onClick={() => openEdit(link)} className="p-1 rounded hover:bg-zinc-100 text-zinc-400 hover:text-zinc-600">
                            <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" /></svg>
                          </button>
                          <button onClick={() => setDeleteTarget(link)} className="p-1 rounded hover:bg-red-50 text-red-400">
                            <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}

      {/* FORM VIEW */}
      {view === "form" && (
        <div className="space-y-4">
          {!editing && (
            <div>
              <Label className="text-xs">Pilih Pertandingan *</Label>
              {picked ? (
                <div className="mt-1 flex items-center gap-3 p-2.5 rounded-md border border-green-200 bg-green-50">
                  <Check className="h-4 w-4 text-green-600 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium">{picked.name}</p>
                    <p className="text-xs text-zinc-400 font-mono">{picked.code}</p>
                  </div>
                  <button onClick={() => { setPicked(null); setCompSearch(""); searchComps(""); }} className="text-xs text-zinc-400 hover:text-zinc-600">Tukar</button>
                </div>
              ) : (
                <div className="mt-1 space-y-2">
                  <div className="relative">
                    <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
                    <Input value={compSearch} onChange={e => setCompSearch(e.target.value)} placeholder="Cari nama atau kod…" className="pl-8 h-8 text-sm" autoFocus />
                    {compSearching && <Loader2 className="absolute right-2.5 top-2 h-3.5 w-3.5 animate-spin text-zinc-400" />}
                  </div>
                  <div className="rounded-md border max-h-44 overflow-y-auto">
                    {!compSearching && compResults.length === 0 && <p className="px-4 py-5 text-center text-xs text-zinc-400">Tiada pertandingan.</p>}
                    {compResults.map(c => (
                      <button key={c.id} onClick={() => setPicked(c)}
                        className="w-full text-left px-4 py-2.5 hover:bg-zinc-50 border-b last:border-0 flex items-center gap-3">
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium">{c.name}</p>
                          <p className="text-xs text-zinc-400 font-mono">{c.code}</p>
                        </div>
                        <span className="text-[10px] bg-violet-50 text-violet-700 px-1.5 py-0.5 rounded-full shrink-0">{c.participationType}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
          {editing && (
            <div>
              <Label className="text-xs">Pertandingan</Label>
              <div className="mt-1 px-3 py-2 rounded-md border bg-zinc-50 text-sm">
                <span className="font-medium">{editing.competition.name}</span>
                <span className="ml-2 text-xs text-zinc-400 font-mono">{editing.competition.code}</span>
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-xs">Nama PIC</Label>
              <Input value={picName} onChange={e => setPicName(e.target.value)} placeholder="Nama penuh" className="mt-1 h-8 text-sm" />
            </div>
            <div>
              <Label className="text-xs">Hubungi PIC</Label>
              <Input value={picContact} onChange={e => setPicContact(e.target.value)} placeholder="No. telefon atau e-mel" className="mt-1 h-8 text-sm" />
            </div>
          </div>
          <div className="w-36">
            <Label className="text-xs">Maks Pasukan</Label>
            <Input type="number" min={0} value={maxTeams} onChange={e => setMaxTeams(parseInt(e.target.value) || 0)} className="mt-1 h-8 text-sm" />
            <p className="text-[10px] text-zinc-400 mt-1">0 = tanpa had</p>
          </div>

          {/* Judging Templates — only visible when editing an existing link */}
          {editing && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs flex items-center gap-1.5">
                  <Gavel className="h-3.5 w-3.5 text-zinc-400" />Template Penghakiman
                </Label>
                <button
                  type="button"
                  onClick={() => setTemplatePickerOpen(true)}
                  className="flex items-center gap-1 text-xs text-violet-600 hover:text-violet-800 font-medium"
                >
                  <Plus className="h-3.5 w-3.5" />Tambah
                </button>
              </div>

              {templatesLoading ? (
                <div className="flex items-center gap-2 py-2 text-xs text-zinc-400">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />Memuatkan template…
                </div>
              ) : assignedTemplates.length === 0 ? (
                <p className="text-xs text-zinc-400 italic py-1">Tiada template ditetapkan.</p>
              ) : (
                <div className="space-y-1.5">
                  {assignedTemplates.map(t => (
                    <div key={t.id} className="flex items-center gap-2 rounded-md border border-violet-100 bg-violet-50 px-3 py-2">
                      <Gavel className="h-3.5 w-3.5 text-violet-400 shrink-0" />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium text-violet-800 truncate">{t.name}</p>
                        <p className="text-[10px] text-zinc-400 font-mono">{t.code} · {t._count.criterions} kriteria</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeTemplate(t.id, editing.id)}
                        disabled={removingTemplateId === t.id}
                        className="p-0.5 rounded hover:bg-violet-100 shrink-0"
                      >
                        {removingTemplateId === t.id
                          ? <Loader2 className="h-3 w-3 animate-spin text-violet-400" />
                          : <X className="h-3 w-3 text-violet-400" />
                        }
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {formErr && <p className="text-xs text-red-500">{formErr}</p>}
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setView("list")} className="h-8 text-xs">Batal</Button>
            <Button size="sm" onClick={handleSave} disabled={saving || (!editing && !picked)} className="h-8 text-xs gap-1.5">
              {saving && <Loader2 className="h-3 w-3 animate-spin" />}
              {editing ? "Simpan" : "Tambah ke Acara"}
            </Button>
          </div>
        </div>
      )}

      {/* Template picker modal */}
      <Dialog open={templatePickerOpen} onOpenChange={open => { if (!open) setTemplatePickerOpen(false); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-violet-700">
              <Gavel className="h-4 w-4" />Pilih Template Penghakiman
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-2 max-h-[60vh] overflow-y-auto py-1 pr-1">
            {allTemplates.filter(t => !assignedTemplates.some(a => a.id === t.id)).length === 0 ? (
              <p className="text-sm text-zinc-400 text-center py-6">Semua template sudah ditetapkan.</p>
            ) : (
              allTemplates
                .filter(t => !assignedTemplates.some(a => a.id === t.id))
                .map(t => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => editing && assignTemplate(t.id, editing.id)}
                    disabled={assigningTemplateId === t.id}
                    className="w-full text-left rounded-lg border border-zinc-200 hover:border-violet-300 hover:bg-violet-50 px-4 py-3 flex items-center gap-3 transition-colors disabled:opacity-60"
                  >
                    {assigningTemplateId === t.id
                      ? <Loader2 className="h-4 w-4 animate-spin text-violet-400 shrink-0" />
                      : <Gavel className="h-4 w-4 text-zinc-300 shrink-0" />
                    }
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-zinc-800">{t.name}</p>
                      <p className="text-xs text-zinc-400 font-mono mt-0.5">{t.code} · {t._count.criterions} kriteria</p>
                      {t.description && <p className="text-xs text-zinc-400 mt-0.5 truncate">{t.description}</p>}
                    </div>
                    <Plus className="h-4 w-4 text-violet-400 shrink-0" />
                  </button>
                ))
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTemplatePickerOpen(false)}>Tutup</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <DeleteDialog
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title={`Tanggalkan "${deleteTarget?.competition.name}"?`}
        description="Pertandingan ini akan dibuang dari acara ini. Pasukan yang berdaftar mesti dibuang terlebih dahulu."
      />

      <EptimEduLinkModal
        open={!!linkCourseFor}
        ecId={linkCourseFor?.id ?? null}
        eventId={eventId}
        competitionName={linkCourseFor?.competition.name ?? ""}
        currentCourseId={linkCourseFor?.eptimEduCourseId ?? null}
        onClose={() => setLinkCourseFor(null)}
        onSaved={(courseId, courseTitle) => {
          setLinks(prev => prev.map(l =>
            l.id === linkCourseFor?.id
              ? { ...l, eptimEduCourseId: courseId, eptimEduCourseTitle: courseTitle }
              : l
          ));
          setLinkCourseFor(null);
        }}
      />

      <EptimCsiLinkModal
        open={!!linkCsiFor}
        ecId={linkCsiFor?.id ?? null}
        eventId={eventId}
        competitionName={linkCsiFor?.competition.name ?? ""}
        currentCsiId={linkCsiFor?.eptimCsiCompetitionId ?? null}
        currentCases={linkCsiFor?.eptimCsiCases ?? []}
        onClose={() => setLinkCsiFor(null)}
        onSaved={(csiId, csiName, cases) => {
          setLinks(prev => prev.map(l =>
            l.id === linkCsiFor?.id
              ? { ...l, eptimCsiCompetitionId: csiId, eptimCsiCompetitionName: csiName, eptimCsiCases: cases }
              : l
          ));
          setLinkCsiFor(null);
        }}
      />

      <ArenaChallengesModal
        provider={arenaFor?.provider ?? ARENA_PROVIDERS[0]}
        open={!!arenaFor}
        ecId={arenaFor?.link.id ?? null}
        eventId={eventId}
        competitionName={arenaFor?.link.competition.name ?? ""}
        currentEventId={arenaFor ? arenaFor.link[arenaFor.provider.eventIdKey] : null}
        currentChallenges={arenaFor ? arenaFor.link[arenaFor.provider.challengesKey] ?? [] : []}
        onClose={() => setArenaFor(null)}
        onSaved={(partnerEventId, challenges) => {
          if (!arenaFor) return;
          const { link, provider } = arenaFor;
          setLinks(prev => prev.map(l =>
            l.id === link.id
              ? { ...l, [provider.eventIdKey]: partnerEventId, [provider.challengesKey]: challenges }
              : l
          ));
          setArenaFor(null);
        }}
      />

      <QuizzlyLinkModal
        open={!!linkQuizzlyFor}
        ecId={linkQuizzlyFor?.id ?? null}
        eventId={eventId}
        competitionName={linkQuizzlyFor?.competition.name ?? ""}
        targetGroups={linkQuizzlyFor?.competition.targetGroups.map(tg => tg.targetGroup) ?? []}
        currentSessionId={linkQuizzlyFor?.quizzlySessionId ?? null}
        currentAssignBy={linkQuizzlyFor?.quizzlyAssignBy ?? null}
        currentMap={linkQuizzlyFor?.quizzlyQuizMap ?? []}
        onClose={() => setLinkQuizzlyFor(null)}
        onSaved={(sessionId, sessionTitle, assignBy, map) => {
          setLinks(prev => prev.map(l =>
            l.id === linkQuizzlyFor?.id
              ? { ...l, quizzlySessionId: sessionId, quizzlySessionTitle: sessionTitle, quizzlyAssignBy: assignBy, quizzlyQuizMap: map }
              : l
          ));
          setLinkQuizzlyFor(null);
        }}
      />

      {/* Copy-from-event dialog */}
      <Dialog open={copyOpen} onOpenChange={open => { if (!open) setCopyOpen(false); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Copy className="h-4 w-4 text-zinc-500" />Salin Pertandingan dari Acara Lain
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <div className="relative">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
              <Input
                value={copyQ}
                onChange={e => { setCopyQ(e.target.value); setCopyPicked(null); setCopyMsg(""); }}
                placeholder="Cari nama acara…"
                className="pl-8 h-8 text-sm"
                autoFocus
              />
              {copySearching && <Loader2 className="absolute right-2.5 top-2 h-3.5 w-3.5 animate-spin text-zinc-400" />}
            </div>
            <div className="rounded-md border max-h-52 overflow-y-auto">
              {!copySearching && copyList.length === 0 && (
                <p className="px-4 py-5 text-center text-xs text-zinc-400">Tiada acara ditemui.</p>
              )}
              {copyList.map(ev => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => { setCopyPicked(ev); setCopyMsg(""); }}
                  className={`w-full text-left px-4 py-2.5 border-b last:border-0 flex items-center gap-3 transition-colors ${
                    copyPicked?.id === ev.id ? "bg-blue-50 border-blue-200" : "hover:bg-zinc-50"
                  }`}
                >
                  {copyPicked?.id === ev.id
                    ? <Check className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                    : <div className="h-3.5 w-3.5 shrink-0" />
                  }
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-zinc-900 truncate">{ev.name}</p>
                    <p className="text-[10px] text-zinc-400">{ev.scope} · {ev.status}</p>
                  </div>
                </button>
              ))}
            </div>
            {copyMsg && (
              <p className={`text-xs ${copyMsg.includes("Gagal") ? "text-red-500" : "text-green-600"}`}>{copyMsg}</p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCopyOpen(false)} className="text-xs h-8">Tutup</Button>
            <Button
              onClick={doCopyFromEvent}
              disabled={!copyPicked || copying}
              className="text-xs h-8 gap-1.5"
            >
              {copying && <Loader2 className="h-3 w-3 animate-spin" />}
              Salin Pertandingan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SectionCard>
  );
}

// ── Walk-in Competitions Section ───────────────────────────────────────────────

type WalkInComp = {
  id: string; competitionId: string;
  useViblockarena: boolean;
  useDronearena: boolean;
  useVibeblocks: boolean;
  vibeBlocksProvider: string;
  viblockChallengeId: string | null;
  competition: { id: string; code: string; name: string; participationType: string };
  _count: { registrations: number };
};

/** The game platform behind a walk-in competition (one at most). */
type Arena = "none" | "viblock" | "drone" | "vibeblocks" | "techtriathlon";

const ARENAS: Record<Arena, { label: string; dot: string; hint: string }> = {
  none:          { label: "Tiada platform", dot: "bg-zinc-300",    hint: "Tiada token permainan" },
  viblock:       { label: "Viblock",        dot: "bg-violet-500",  hint: "Viblock Arena" },
  drone:         { label: "Drone",          dot: "bg-sky-500",     hint: "Eptim Drone Simulator" },
  vibeblocks:    { label: "VibeBlocks",     dot: "bg-emerald-500", hint: "Machine Driving" },
  techtriathlon: { label: "TechTriathlon",  dot: "bg-orange-500",  hint: "Fruit Catcher · Brick Bridge · Maze" },
};

function arenaOf(w: WalkInComp): Arena {
  if (w.useViblockarena) return "viblock";
  if (w.useDronearena) return "drone";
  if (w.useVibeblocks) return w.vibeBlocksProvider === "techtriathlon" ? "techtriathlon" : "vibeblocks";
  return "none";
}

/** Custom dropdown for a walk-in competition's game platform. */
function ArenaSelect({ value, options, disabled, lockedReason, onChange }: {
  value: Arena;
  options: Arena[];
  disabled?: boolean;
  /** VibeBlocks ↔ TechTriathlon cannot be switched once an event exists. */
  lockedReason?: (a: Arena) => string | null;
  onChange: (a: Arena) => void;
}) {
  // The list is portalled to <body> with fixed coordinates: the section cards
  // clip overflow, which would hide it.
  const [pos, setPos] = useState<{ top?: number; bottom?: number; right: number } | null>(null);
  const open = pos !== null;
  const btnRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  function toggle() {
    if (open) { setPos(null); return; }
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const right = window.innerWidth - r.right;
    const listH = options.length * 46 + 8;
    // Open upward when the space below is too small.
    setPos(window.innerHeight - r.bottom < listH + 8 && r.top > listH + 8
      ? { bottom: window.innerHeight - r.top + 4, right }
      : { top: r.bottom + 4, right });
  }

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!btnRef.current?.contains(t) && !listRef.current?.contains(t)) setPos(null);
    };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setPos(null); };
    const away = () => setPos(null); // fixed coordinates go stale on scroll/resize
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    window.addEventListener("scroll", away, true);
    window.addEventListener("resize", away);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
      window.removeEventListener("scroll", away, true);
      window.removeEventListener("resize", away);
    };
  }, [open]);
  const cur = ARENAS[value];
  return (
    <div className="shrink-0">
      <button ref={btnRef} type="button" disabled={disabled} onClick={toggle}
        aria-haspopup="listbox" aria-expanded={open}
        className="h-7 min-w-[9.5rem] inline-flex items-center gap-2 rounded-md border border-zinc-200 bg-white pl-2.5 pr-2 text-[11px] font-medium text-zinc-700 hover:border-zinc-300 disabled:cursor-not-allowed disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-emerald-300">
        <span className={`h-2 w-2 rounded-full shrink-0 ${cur.dot}`} />
        <span className={`flex-1 text-left ${value === "none" ? "text-zinc-400" : ""}`}>{cur.label}</span>
        <ChevronDown className={`h-3.5 w-3.5 text-zinc-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {pos && createPortal(
        <ul ref={listRef} role="listbox" style={{ position: "fixed", top: pos.top, bottom: pos.bottom, right: pos.right }}
          className="z-[9999] w-60 rounded-lg border border-zinc-200 bg-white p-1 shadow-lg">
          {options.map(a => {
            const locked = lockedReason?.(a) ?? null;
            const sel = a === value;
            return (
              <li key={a}>
                <button type="button" role="option" aria-selected={sel} disabled={!!locked}
                  title={locked ?? undefined}
                  onClick={() => { setPos(null); if (!sel) onChange(a); }}
                  className={`w-full flex items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${sel ? "bg-zinc-100" : "hover:bg-zinc-50"}`}>
                  <span className={`mt-1 h-2 w-2 rounded-full shrink-0 ${ARENAS[a].dot}`} />
                  <span className="flex-1 min-w-0">
                    <span className="block text-xs font-medium text-zinc-800">{ARENAS[a].label}</span>
                    <span className="block text-[10px] text-zinc-400">{locked ?? ARENAS[a].hint}</span>
                  </span>
                  {sel && <Check className="h-3.5 w-3.5 text-emerald-600 mt-0.5 shrink-0" />}
                </button>
              </li>
            );
          })}
        </ul>,
        document.body,
      )}
    </div>
  );
}

function WalkInPickerModal({ linkedIds, onAdd, onClose }: {
  linkedIds: Set<string>;
  onAdd: (competitionId: string) => Promise<void>;
  onClose: () => void;
}) {
  const [q,            setQ]            = useState("");
  const [allComps,     setAllComps]     = useState<CompSearch[]>([]);
  const [loadingComps, setLoadingComps] = useState(true);
  const [adding,       setAdding]       = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      const res = await fetch("/api/v2/organizer/competitions?pageSize=100");
      const j   = await res.json();
      setAllComps(j.data ?? []);
      setLoadingComps(false);
    }
    load();
  }, []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") onClose(); }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const filtered = allComps
    .filter(c =>
      c.name.toLowerCase().includes(q.toLowerCase()) ||
      c.code.toLowerCase().includes(q.toLowerCase())
    )
    .sort((a, b) => a.code.localeCompare(b.code));

  const groups: Record<string, CompSearch[]> = {};
  for (const c of filtered) {
    const key = c.theme?.name ?? "Lain-lain";
    if (!groups[key]) groups[key] = [];
    groups[key].push(c);
  }
  const sortedKeys = Object.keys(groups).sort((a, b) => {
    if (a === "Lain-lain") return 1;
    if (b === "Lain-lain") return -1;
    return a.localeCompare(b);
  });

  async function handlePick(c: CompSearch) {
    if (linkedIds.has(c.id) || adding) return;
    setAdding(c.id);
    await onAdd(c.id);
    setAdding(null);
    onClose();
  }

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 p-4"
      onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl border flex flex-col w-full max-w-2xl max-h-[80vh]"
        onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b shrink-0">
          <h2 className="text-sm font-semibold text-zinc-900">Tambah Pertandingan Walk-in</h2>
          <button onClick={onClose} className="text-zinc-400 hover:text-zinc-700"><X className="h-4 w-4" /></button>
        </div>
        <div className="px-5 py-3 border-b shrink-0">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400 pointer-events-none" />
            <input value={q} onChange={e => setQ(e.target.value)} autoFocus
              placeholder="Cari nama atau kod pertandingan…"
              className="w-full h-9 rounded-lg border border-input bg-background pl-9 text-sm focus:outline-none focus:ring-1 focus:ring-ring" />
          </div>
        </div>
        <div className="overflow-y-auto flex-1 px-5 py-4 space-y-5">
          {loadingComps ? (
            <div className="flex items-center justify-center py-10">
              <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
            </div>
          ) : sortedKeys.length === 0 ? (
            <p className="text-sm text-zinc-400 text-center py-8">Tiada pertandingan dijumpai.</p>
          ) : sortedKeys.map(groupName => (
            <div key={groupName}>
              <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wider mb-2">{groupName}</p>
              <div className="grid grid-cols-3 gap-2">
                {groups[groupName].map(c => {
                  const linked = linkedIds.has(c.id);
                  return (
                    <button key={c.id} type="button"
                      disabled={linked || !!adding}
                      onClick={() => handlePick(c)}
                      className={`relative text-left rounded-lg border p-3 transition-colors ${
                        linked
                          ? "bg-zinc-50 border-zinc-200 cursor-not-allowed opacity-60"
                          : adding === c.id
                          ? "bg-violet-50 border-violet-300"
                          : "bg-white border-zinc-200 hover:border-violet-300 hover:bg-violet-50"
                      }`}
                    >
                      <p className="text-xs font-medium text-zinc-900 leading-tight line-clamp-2">
                        <span className="font-mono font-normal text-zinc-400">{c.code}</span> {c.name}
                      </p>
                      {linked && (
                        <span className="absolute top-1.5 right-1.5 text-[9px] bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded-full">Ditambah</span>
                      )}
                      {adding === c.id && (
                        <Loader2 className="absolute top-1.5 right-1.5 h-3 w-3 animate-spin text-violet-500" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function WalkInCompetitionsSection({ event, canWrite, isSuperAdmin = false, hasViblockKey, hasDroneKey, hasVibeBlocksKey, hasTechTriathlonKey, onSaved }: { event: EventDetail; canWrite: boolean; isSuperAdmin?: boolean; hasViblockKey: boolean; hasDroneKey: boolean; hasVibeBlocksKey: boolean; hasTechTriathlonKey: boolean; onSaved: (u: Partial<EventDetail>) => void }) {
  const eventId = event.id;
  const [links,        setLinks]        = useState<WalkInComp[]>([]);
  const [loading,      setLoading]      = useState(true);
  const [showPicker,   setShowPicker]   = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<WalkInComp | null>(null);

  // Penyertaan Unik switch
  const [uniqueOn,   setUniqueOn]   = useState(event.walkInUniqueParticipation);
  const [savingUniq, setSavingUniq] = useState(false);
  const [uniqErr,    setUniqErr]    = useState("");

  async function toggleUnique(next: boolean) {
    if (!canWrite) return;
    setUniqueOn(next);
    setSavingUniq(true); setUniqErr("");
    try {
      const res = await fetch(`/api/v2/organizer/events/${eventId}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ walkInUniqueParticipation: next }),
      });
      if (!res.ok) throw new Error("Gagal menyimpan");
      onSaved({ walkInUniqueParticipation: next });
    } catch (e) {
      setUniqueOn(!next); // revert
      setUniqErr(e instanceof Error ? e.message : "Gagal");
    } finally { setSavingUniq(false); }
  }

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch(`/api/v2/organizer/events/${eventId}/walkin`);
    const j   = await res.json();
    setLinks(j.data ?? []);
    setLoading(false);
  }, [eventId]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);

  async function handleAdd(competitionId: string) {
    const res = await fetch(`/api/v2/organizer/events/${eventId}/walkin`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ competitionId }),
    });
    const j = await res.json();
    if (res.ok) setLinks(prev => [...prev, j.data]);
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    // Super Admin removing one that still has registrations: removes them too (?force=1)
    const force = isSuperAdmin && (deleteTarget._count?.registrations ?? 0) > 0;
    const res = await fetch(`/api/v2/organizer/events/${eventId}/walkin/${deleteTarget.id}${force ? "?force=1" : ""}`, { method: "DELETE" });
    if (!res.ok) {
      // Thrown so DeleteDialog stays open and shows why (it closes only on success)
      const j = await res.json().catch(() => ({}));
      const n = deleteTarget._count?.registrations;
      throw new Error(j.error === "HAS_REGISTRATIONS"
        ? `Masih ada ${n ? `${n} ` : ""}pendaftaran walk-in. Buang semua pendaftaran di halaman Walk-in terlebih dahulu.`
        : (j.message ?? j.error ?? "Gagal membuang."));
    }
    setLinks(prev => prev.filter(l => l.id !== deleteTarget.id));
    setDeleteTarget(null);
  }

  /** Sets the game platform; the server keeps at most one on. */
  async function setArena(wicId: string, arena: Arena) {
    const body = {
      useViblockarena: arena === "viblock",
      useDronearena:   arena === "drone",
      useVibeblocks:   arena === "vibeblocks" || arena === "techtriathlon",
      ...((arena === "vibeblocks" || arena === "techtriathlon") && { vibeBlocksProvider: arena }),
    };
    const before = links.find(l => l.id === wicId);
    setLinks(prev => prev.map(l => l.id !== wicId ? l : { ...l, ...body }));
    try {
      const res = await fetch(`/api/v2/organizer/events/${eventId}/walkin/${wicId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error();
    } catch {
      if (before) setLinks(prev => prev.map(l => l.id !== wicId ? l : before));
    }
  }

  const arenaOptions: Arena[] = [
    "none",
    ...(hasViblockKey ? ["viblock" as const] : []),
    ...(hasDroneKey ? ["drone" as const] : []),
    ...(hasVibeBlocksKey ? ["vibeblocks" as const] : []),
    ...(hasTechTriathlonKey ? ["techtriathlon" as const] : []),
  ];

  if (loading) return null;

  const linkedIds = new Set(links.map(l => l.competitionId));

  return (
    <>
      <SectionCard
        title="Pertandingan Walk-in"
        action={canWrite && (
          <Button size="sm" className="h-7 text-xs gap-1" onClick={() => setShowPicker(true)}>
            <Plus className="h-3.5 w-3.5" /> Tambah
          </Button>
        )}
      >
        <p className="text-xs text-zinc-500">
          Pertandingan walk-in boleh menggunakan pertandingan yang sama tetapi pendaftaran dan keputusan adalah berasingan.
        </p>

        {/* Penyertaan Unik — one walk-in registration per participant for this event */}
        <div className="flex items-center gap-3 rounded-lg border border-zinc-200 bg-white px-3 py-2.5">
          <button
            type="button"
            role="switch"
            aria-checked={uniqueOn}
            disabled={!canWrite || savingUniq}
            onClick={() => toggleUnique(!uniqueOn)}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50 ${
              uniqueOn ? "bg-blue-600" : "bg-zinc-200"
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                uniqueOn ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
          <div className="min-w-0">
            <p className="text-sm font-medium text-zinc-800">Penyertaan Unik</p>
            <p className="text-xs text-zinc-500">
              {savingUniq
                ? "Menyimpan…"
                : uniqueOn
                  ? "Aktif — peserta hanya boleh mendaftar untuk satu pertandingan walk-in dalam acara ini."
                  : "Peserta boleh mendaftar untuk lebih daripada satu pertandingan walk-in."}
            </p>
            {uniqErr && <p className="text-xs text-red-500 mt-0.5">{uniqErr}</p>}
          </div>
        </div>

        {links.length === 0 ? (
          <p className="text-sm text-zinc-400 italic">Tiada pertandingan walk-in ditambah.</p>
        ) : (
          <div className="space-y-2">
            {links.map(wic => (
              <div key={wic.id} className="rounded-lg border border-zinc-200 bg-zinc-50/60 px-3 py-2.5 flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-zinc-900 truncate">{wic.competition.name}</p>
                  <p className="text-[11px] text-zinc-400 font-mono">{wic.competition.code}</p>
                </div>
                {arenaOptions.length > 1 && (() => {
                  const cur = arenaOf(wic);
                  // Keep the current platform listed even if its key was removed.
                  const options = arenaOptions.includes(cur) ? arenaOptions : [...arenaOptions, cur];
                  const hasEvent = wic.useVibeblocks && !!wic.viblockChallengeId;
                  return (
                    <ArenaSelect
                      value={cur}
                      options={options}
                      disabled={!canWrite}
                      lockedReason={a =>
                        hasEvent && (a === "vibeblocks" || a === "techtriathlon") && a !== cur
                          ? `Acara ${ARENAS[cur].label} sudah dicipta`
                          : null}
                      onChange={a => void setArena(wic.id, a)}
                    />
                  );
                })()}
                <span className="text-[10px] text-zinc-500 bg-zinc-100 px-2 py-0.5 rounded-full whitespace-nowrap shrink-0">
                  {wic._count.registrations} daftar
                </span>
                {canWrite && (
                  <button type="button" onClick={() => setDeleteTarget(wic)}
                    className="text-zinc-300 hover:text-red-500 transition-colors shrink-0">
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      {showPicker && (
        <WalkInPickerModal
          linkedIds={linkedIds}
          onAdd={handleAdd}
          onClose={() => setShowPicker(false)}
        />
      )}

      <DeleteDialog
        key={deleteTarget?.id ?? "none"}
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        title={`Buang "${deleteTarget?.competition.name}" dari walk-in?`}
        description={isSuperAdmin && (deleteTarget?._count?.registrations ?? 0) > 0
          ? `Pertandingan walk-in ini akan dibuang BERSAMA ${deleteTarget?._count.registrations} pendaftaran, markah penghakiman dan borang yang berkaitan. Tindakan ini tidak boleh dibatalkan.`
          : "Pertandingan walk-in ini akan dibuang. Semua pendaftaran mesti dibuang terlebih dahulu."}
      />
    </>
  );
}

// ── Main component ─────────────────────────────────────────────────────────────

export function EventsClient({ role, hasViblockKey = false, hasDroneKey = false, hasVibeBlocksKey = false, hasTechTriathlonKey = false }: { role: OrganizerRole; hasViblockKey?: boolean; hasDroneKey?: boolean; hasVibeBlocksKey?: boolean; hasTechTriathlonKey?: boolean }) {
  const canWrite = ["SUPER_ADMIN", "ADMIN"].includes(role);

  const [events,  setEvents]  = useState<EventListItem[]>([]);
  const [total,   setTotal]   = useState(0);
  const [page,    setPage]    = useState(1);
  const [q,       setQ]       = useState("");
  const [statusFilter,  setStatusFilter]  = useState("");
  const [showArchive,   setShowArchive]   = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<EventListItem | null>(null);
  const [archiving,     setArchiving]     = useState(false);
  const [loading, setLoading] = useState(false);

  const [selected,      setSelected]      = useState<EventDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [compRefreshKey, setCompRefreshKey] = useState(0);

  const [states, setStates] = useState<StateOption[]>([]);
  const [zones,  setZones]  = useState<ZoneOption[]>([]);

  const [newOpen,   setNewOpen]   = useState(false);
  const [newName,   setNewName]   = useState("");
  const [newSlug,   setNewSlug]   = useState("");
  const [newScope,  setNewScope]  = useState("NATIONAL");
  const [creating,  setCreating]  = useState(false);
  const [createErr, setCreateErr] = useState("");

  const [pushing,      setPushing]      = useState(false);
  const [pushOk,       setPushOk]       = useState(false);
  const [pushFail,     setPushFail]     = useState(false);
  const [pushAllState, setPushAllState] = useState<"idle" | "running" | "done">("idle");
  const [pushProgress, setPushProgress] = useState<{ done: number; total: number } | null>(null);
  const [showFlowGraph, setShowFlowGraph] = useState(false);

  // ── Event list panel: resizable width + pinned events ──
  // Both are a per-browser preference, kept in localStorage. Pinned events are
  // stored as list-item snapshots so they stay on top whatever page, search or
  // status filter the list below is showing; snapshots refresh whenever the
  // event appears in a loaded page or is edited.
  const [listWidth, setListWidth] = useState(LIST_WIDTH_DEFAULT);
  const [pinned,    setPinned]    = useState<EventListItem[]>([]);
  useEffect(() => {
    try {
      const w = Number(localStorage.getItem(LIST_WIDTH_KEY));
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (w >= LIST_WIDTH_MIN && w <= LIST_WIDTH_MAX) setListWidth(w);
      const p = JSON.parse(localStorage.getItem(PINNED_KEY) ?? "[]");
      if (Array.isArray(p)) setPinned(p);
    } catch { /* corrupt or unavailable storage — keep defaults */ }
  }, []);
  const savePinned = (next: EventListItem[]) => {
    setPinned(next);
    try { localStorage.setItem(PINNED_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  };
  const isPinned = (id: string) => pinned.some(p => p.id === id);
  const togglePin = (ev: EventListItem) =>
    savePinned(isPinned(ev.id) ? pinned.filter(p => p.id !== ev.id) : [...pinned, ev]);

  function startResize(e: React.PointerEvent) {
    e.preventDefault();
    const startX = e.clientX, startW = listWidth;
    let latest = startW;
    const move = (ev: PointerEvent) => {
      latest = Math.min(LIST_WIDTH_MAX, Math.max(LIST_WIDTH_MIN, startW + ev.clientX - startX));
      setListWidth(latest);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      try { localStorage.setItem(LIST_WIDTH_KEY, String(latest)); } catch { /* ignore */ }
    };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }
  function resetWidth() {
    setListWidth(LIST_WIDTH_DEFAULT);
    try { localStorage.removeItem(LIST_WIDTH_KEY); } catch { /* ignore */ }
  }

  const PAGE_SIZE = 20;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE), q });
      if (statusFilter) p.set("status", statusFilter);
      else if (!showArchive) p.set("notStatus", "ARCHIVE");
      const res = await fetch(`/api/v2/organizer/events?${p}`);
      const j   = await res.json();
      const data: EventListItem[] = j.data ?? [];
      setEvents(data);
      setTotal(j.total ?? 0);
      // Keep pinned snapshots in step with what the server just returned.
      setPinned(prev => {
        if (!prev.some(pp => data.some(e => e.id === pp.id))) return prev;
        const fresh = prev.map(pp => data.find(e => e.id === pp.id) ?? pp);
        try { localStorage.setItem(PINNED_KEY, JSON.stringify(fresh)); } catch { /* ignore */ }
        return fresh;
      });
    } finally { setLoading(false); }
  }, [page, q, statusFilter, showArchive]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    fetch("/api/v2/organizer/reference-data/states?pageSize=100").then(r => r.json()).then(j => setStates(j.data ?? []));
    fetch("/api/v2/organizer/reference-data/zones?pageSize=200").then(r => r.json()).then(j => setZones(j.data ?? []));
  }, []);

  async function selectEvent(item: EventListItem) {
    setLoadingDetail(true);
    setPushOk(false); setPushFail(false);
    try {
      const res = await fetch(`/api/v2/organizer/events/${item.id}`);
      const j   = await res.json();
      setSelected(j.data);
    } finally { setLoadingDetail(false); }
  }

  async function createEvent() {
    if (!newName.trim() || !newSlug.trim()) return;
    setCreating(true); setCreateErr("");
    try {
      const res = await fetch("/api/v2/organizer/events", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newName, slug: newSlug, scope: newScope }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error === "SLUG_TAKEN" ? "Slug sudah digunakan." : (j.error ?? "Gagal"));
      setNewOpen(false); setNewName(""); setNewSlug(""); setNewScope("NATIONAL");
      await load();
      selectEvent(j.data);
    } catch (e) { setCreateErr(e instanceof Error ? e.message : "Gagal mencipta."); }
    finally { setCreating(false); }
  }

  async function handleArchive() {
    if (!archiveTarget) return;
    setArchiving(true);
    try {
      const res = await fetch(`/api/v2/organizer/events/${archiveTarget.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "ARCHIVE" }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        alert(j.error ?? "Gagal mengarkib.");
        return;
      }
      if (selected?.id === archiveTarget.id) setSelected(null);
      // Archived events drop out of the list, so refresh a pinned copy here.
      if (isPinned(archiveTarget.id))
        savePinned(pinned.map(p => p.id === archiveTarget.id ? { ...p, status: "ARCHIVE" } : p));
      setArchiveTarget(null);
      load();
    } finally {
      setArchiving(false);
    }
  }

  function handleSectionSaved(updated: Partial<EventDetail>) {
    setSelected(s => s ? { ...s, ...updated } : s);
    setEvents(prev => prev.map(e => e.id === selected?.id ? { ...e, ...updated } as EventListItem : e));
    if (selected && isPinned(selected.id))
      savePinned(pinned.map(p => p.id === selected.id
        ? { ...p, ...(Object.fromEntries(Object.entries(updated).filter(([k]) => k in p))) } as EventListItem
        : p));
  }

  async function pushToKb() {
    if (!selected) return;
    setPushing(true); setPushOk(false); setPushFail(false);
    try {
      const res = await fetch("/api/v2/organizer/knowledge-base/push", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entityType: "event", entityId: selected.id }),
      });
      if (res.ok) setPushOk(true); else setPushFail(true);
    } catch { setPushFail(true); }
    finally { setPushing(false); }
  }

  async function pushAll() {
    setPushAllState("running"); setPushProgress({ done: 0, total: 0 });
    try {
      const res  = await fetch("/api/v2/organizer/events?page=1&pageSize=1000");
      const json = await res.json();
      const ids: string[] = (json.data ?? []).map((e: EventListItem) => e.id);
      setPushProgress({ done: 0, total: ids.length });
      let done = 0;
      for (const id of ids) {
        await fetch("/api/v2/organizer/knowledge-base/push", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ entityType: "event", entityId: id }),
        });
        setPushProgress({ done: ++done, total: ids.length });
      }
      setPushAllState("done");
    } catch { setPushAllState("idle"); }
  }

  const pages = Math.ceil(total / PAGE_SIZE);

  return (
    <div className="flex h-full overflow-hidden">

      {/* ── Left panel (drag the right edge to resize; double-click resets) ── */}
      <aside className="relative shrink-0 flex flex-col border-r bg-white" style={{ width: listWidth }}>
        <div
          role="separator"
          aria-orientation="vertical"
          title="Seret untuk ubah saiz · klik dua kali untuk set semula"
          onPointerDown={startResize}
          onDoubleClick={resetWidth}
          className="absolute top-0 right-0 z-10 h-full w-1.5 translate-x-1/2 cursor-col-resize hover:bg-blue-300/60 active:bg-blue-400/60 transition-colors"
        />
        <div className="px-4 py-3 border-b flex items-center gap-2">
          <span className="text-sm font-semibold flex-1">Events</span>
          <button
            onClick={() => setShowFlowGraph(true)}
            className="h-6 w-6 flex items-center justify-center rounded hover:bg-zinc-100 text-zinc-500"
            title="Graf Aliran Acara"
          >
            <Network className="h-3.5 w-3.5" />
          </button>
          <Button variant="outline" size="sm" onClick={pushAll} disabled={pushAllState === "running"}
            className="h-6 text-[10px] gap-1 border-emerald-200 text-emerald-700 hover:bg-emerald-50 px-2">
            {pushAllState === "running"
              ? <><Loader2 className="h-3 w-3 animate-spin" />{pushProgress ? `${pushProgress.done}/${pushProgress.total}` : "…"}</>
              : pushAllState === "done" ? <><CheckCircle2 className="h-3 w-3" />Pushed</>
              : <><UploadCloud className="h-3 w-3" />Push All</>}
          </Button>
          {canWrite && (
            <button onClick={() => setNewOpen(v => !v)}
              className="h-6 w-6 flex items-center justify-center rounded hover:bg-zinc-100 text-zinc-500">
              <Plus className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {newOpen && (
          <div className="px-4 py-3 border-b space-y-2 bg-zinc-50">
            <div>
              <Label className="text-[10px]">Nama</Label>
              <Input value={newName} onChange={e => { setNewName(e.target.value); setNewSlug(slugify(e.target.value)); }}
                placeholder="Nama acara" className="mt-1 h-7 text-xs" />
            </div>
            <div>
              <Label className="text-[10px]">Slug</Label>
              <Input value={newSlug} onChange={e => setNewSlug(slugify(e.target.value))}
                placeholder="slug-acara" className="mt-1 h-7 text-xs font-mono" />
            </div>
            <div>
              <Label className="text-[10px]">Skop</Label>
              <select value={newScope} onChange={e => setNewScope(e.target.value)}
                className="mt-1 w-full h-7 rounded-md border border-input bg-background px-2 text-xs">
                {SCOPE_OPTIONS.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </div>
            {createErr && <p className="text-[10px] text-red-500">{createErr}</p>}
            <div className="flex gap-1.5">
              <Button size="sm" onClick={createEvent} disabled={creating || !newName.trim() || !newSlug.trim()} className="h-7 text-xs px-3">
                {creating ? <Loader2 className="h-3 w-3 animate-spin" /> : "Cipta"}
              </Button>
              <Button size="sm" variant="outline" onClick={() => { setNewOpen(false); setCreateErr(""); }} className="h-7 text-xs px-3">Batal</Button>
            </div>
          </div>
        )}

        <div className="px-3 py-2 border-b space-y-1.5">
          <div className="relative">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-400" />
            <Input value={q} onChange={e => { setQ(e.target.value); setPage(1); }} placeholder="Cari…" className="pl-8 h-7 text-xs" />
          </div>
          <select value={statusFilter} onChange={e => { setStatusFilter(e.target.value); setPage(1); }}
            className="w-full h-7 rounded-md border border-input bg-background px-2 text-xs">
            <option value="">Semua status</option>
            {STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          <label className="flex items-center gap-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showArchive}
              onChange={e => { setShowArchive(e.target.checked); setPage(1); }}
              className="h-3 w-3 accent-zinc-500"
            />
            <span className="text-[10px] text-zinc-500">Tunjuk arkib</span>
          </label>
        </div>

        <div className="flex-1 overflow-y-auto py-1">
          {loading ? (
            <p className="text-xs text-zinc-400 px-4 py-3">Memuatkan…</p>
          ) : events.length === 0 && pinned.length === 0 ? (
            <p className="text-xs text-zinc-400 px-4 py-3">Tiada acara ditemui.</p>
          ) : (() => {
            // Pinned events sit in their own section and aren't repeated below.
            const unpinned = events.filter(ev => !isPinned(ev.id));
            const active   = unpinned.filter(ev => ev.status !== "ARCHIVE");
            const archived = unpinned.filter(ev => ev.status === "ARCHIVE");

            function renderRow(ev: EventListItem) {
              const isOnline    = ev.scope.startsWith("ONLINE");
              const isArchived  = ev.status === "ARCHIVE";
              const isPublished = ev.status === "PUBLISHED";
              const isCompleted = ev.status === "COMPLETED";
              return (
                <div key={ev.id}
                  className={cn(
                    "group flex cursor-pointer border-b last:border-0 transition-colors",
                    isArchived
                      ? selected?.id === ev.id ? "bg-zinc-200" : "hover:bg-zinc-100 opacity-60"
                      : isCompleted
                        ? selected?.id === ev.id ? "bg-purple-100" : "bg-purple-50/70 hover:bg-purple-100"
                        : isPublished
                          ? selected?.id === ev.id ? "bg-emerald-100" : "bg-emerald-50/70 hover:bg-emerald-100"
                          : selected?.id === ev.id ? "bg-blue-50" : "hover:bg-zinc-50"
                  )}
                  onClick={() => selectEvent(ev)}
                >
                  <div className="w-2.5 shrink-0 self-stretch"
                    style={{ background: isArchived ? "#a1a1aa" : isCompleted ? "#7c3aed" : isPublished ? "#10b981" : isOnline ? "#7c3aed" : "#0ea5e9" }} />
                  <div className="flex-1 min-w-0 px-3 py-2.5">
                    <div className="flex items-center gap-1.5">
                      {isPublished && (
                        <Globe2 className="h-3 w-3 text-emerald-600 shrink-0" />
                      )}
                      <p className={cn("text-xs font-medium truncate",
                        isArchived  ? "text-zinc-400 line-through" :
                        isCompleted ? "text-purple-800" :
                        isPublished ? "text-emerald-800" :
                        selected?.id === ev.id ? "text-blue-700" : "text-zinc-800"
                      )}>{ev.name}</p>
                    </div>
                    {ev.startDate && (
                      <p className="text-[10px] text-zinc-400 mt-0.5">{fmtDate(ev.startDate)}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-0.5 mr-1.5 self-center">
                    {/* Pin: always visible when pinned or selected, otherwise on hover */}
                    <button
                      onClick={e => { e.stopPropagation(); togglePin(ev); }}
                      className={cn(
                        "p-1 rounded hover:bg-amber-50 transition-opacity",
                        isPinned(ev.id) || selected?.id === ev.id ? "opacity-100" : "opacity-0 group-hover:opacity-100",
                      )}
                      title={isPinned(ev.id) ? "Nyahsemat" : "Semat di atas"}
                    >
                      {isPinned(ev.id)
                        ? <Pin className="h-3 w-3 text-amber-500 fill-amber-400" />
                        : <Pin className="h-3 w-3 text-zinc-400" />}
                    </button>
                  </div>
                  <div className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5 mr-1.5 self-center transition-opacity">
                    <a
                      href={`/organizer/events/${ev.slug}/manage`}
                      onClick={e => e.stopPropagation()}
                      className="p-1 rounded hover:bg-blue-50"
                      title="Uruskan acara"
                    >
                      <Settings className="h-3 w-3 text-blue-400" />
                    </a>
                    {canWrite && !isArchived && (
                      <button onClick={e => { e.stopPropagation(); setArchiveTarget(ev); }}
                        className="p-1 rounded hover:bg-amber-50"
                        title="Arkib acara ini">
                        <Trash2 className="h-3 w-3 text-amber-500" />
                      </button>
                    )}
                  </div>
                </div>
              );
            }

            return (
              <>
                {pinned.length > 0 && (
                  <>
                    <div className="px-3 py-1.5 border-b bg-amber-50 flex items-center gap-1.5">
                      <Pin className="h-3 w-3 text-amber-500 fill-amber-400" />
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-amber-700">Disemat ({pinned.length})</span>
                    </div>
                    {pinned.map(renderRow)}
                    {(active.length > 0 || archived.length > 0) && (
                      <div className="px-3 py-1.5 border-t border-b bg-zinc-50">
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">Semua acara</span>
                      </div>
                    )}
                  </>
                )}
                {active.map(renderRow)}
                {archived.length > 0 && (
                  <>
                    <div className="px-3 py-1.5 border-t border-b bg-zinc-100 flex items-center gap-1.5">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">Arkib ({archived.length})</span>
                    </div>
                    {archived.map(renderRow)}
                  </>
                )}
              </>
            );
          })()}
        </div>

        {pages > 1 && (
          <div className="border-t px-3 py-2 flex items-center justify-between text-[10px] text-zinc-400">
            <span>{total} acara</span>
            <div className="flex gap-1">
              <button disabled={page <= 1} onClick={() => setPage(p => p - 1)} className="h-5 w-5 flex items-center justify-center rounded border hover:bg-zinc-50 disabled:opacity-30 text-xs">‹</button>
              <span className="px-1">{page}/{pages}</span>
              <button disabled={page >= pages} onClick={() => setPage(p => p + 1)} className="h-5 w-5 flex items-center justify-center rounded border hover:bg-zinc-50 disabled:opacity-30 text-xs">›</button>
            </div>
          </div>
        )}
      </aside>

      {/* ── Right panel ────────────────────────────────────── */}
      <main className="flex-1 flex flex-col overflow-hidden bg-zinc-50">
        {!selected && !loadingDetail && (
          <div className="flex flex-col items-center justify-center h-full gap-3 text-zinc-400">
            <div className="rounded-full bg-zinc-100 p-4"><CalendarDays className="h-8 w-8 text-zinc-300" /></div>
            <p className="text-sm">Pilih acara untuk melihat dan mengedit maklumat.</p>
          </div>
        )}
        {loadingDetail && (
          <div className="flex items-center justify-center h-full"><Loader2 className="h-8 w-8 animate-spin text-zinc-300" /></div>
        )}
        {selected && !loadingDetail && (
          <div key={selected.id} className="flex-1 overflow-y-auto p-6 space-y-5 max-w-3xl mx-auto w-full">
            <div className="flex items-center justify-end">
              <button onClick={pushToKb} disabled={pushing}
                className="flex items-center gap-1.5 text-xs text-emerald-600 hover:text-emerald-800 px-2 py-1 rounded hover:bg-emerald-50 transition-colors">
                {pushing   ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                : pushOk   ? <CheckCircle2 className="h-3.5 w-3.5" />
                : pushFail ? <XCircle className="h-3.5 w-3.5 text-red-400" />
                :             <UploadCloud className="h-3.5 w-3.5" />}
                Push to Knowledge Base
              </button>
            </div>
            <InfoSection       event={selected} canWrite={canWrite} states={states} zones={zones} onSaved={handleSectionSaved} />
            <DatesSection      event={selected} canWrite={canWrite} onSaved={handleSectionSaved} />
            <VenueSection        event={selected} canWrite={canWrite} onSaved={handleSectionSaved} />
            <ManagerAcceptanceSection event={selected} canWrite={canWrite} onSaved={handleSectionSaved} />
            <ParticipationPolicySection event={selected} canWrite={canWrite} onSaved={handleSectionSaved} />
            <ParticipationModeSection   event={selected} canWrite={canWrite} onSaved={handleSectionSaved} />
            <InternationalModeSection   event={selected} canWrite={canWrite} onSaved={handleSectionSaved} />
            <PrerequisiteSection event={selected} canWrite={canWrite} onSaved={handleSectionSaved} onCompetitionsCopied={() => setCompRefreshKey(k => k + 1)} />
            <CompetitionsSection eventId={selected.id} canWrite={canWrite} refreshKey={compRefreshKey} singleEntry={!selected.allowMultipleParticipation} />
            <WalkInCompetitionsSection event={selected} canWrite={canWrite} isSuperAdmin={role === "SUPER_ADMIN"} hasViblockKey={hasViblockKey} hasDroneKey={hasDroneKey} hasVibeBlocksKey={hasVibeBlocksKey} hasTechTriathlonKey={hasTechTriathlonKey} onSaved={handleSectionSaved} />
          </div>
        )}
      </main>

      <Dialog open={!!archiveTarget} onOpenChange={v => { if (!v) setArchiveTarget(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Arkib acara ini?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-zinc-600 px-1">
            <span className="font-medium">{archiveTarget?.name}</span> akan ditetapkan sebagai <span className="font-mono text-xs bg-zinc-100 px-1 rounded">ARCHIVE</span> dan disembunyikan daripada senarai. Ia boleh dipulihkan dengan menukar status semula.
          </p>
          <DialogFooter className="gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setArchiveTarget(null)} disabled={archiving}>Batal</Button>
            <Button size="sm" onClick={handleArchive} disabled={archiving} className="bg-amber-600 hover:bg-amber-500 text-white gap-1.5">
              {archiving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Ya, Arkib
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {showFlowGraph && <EventFlowGraph onClose={() => setShowFlowGraph(false)} />}
    </div>
  );
}
