"use client";

import { lazy, Suspense, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Loader2, Save, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  MODE_LABEL, MY_STATES, ONLINE_STATE, OUTREACH_MODES, OUTREACH_STATUSES, OUTREACH_TYPES, STATUS_LABEL, TARGET_GROUPS,
  type OutreachModeKey, type OutreachRow, type OutreachStatusKey,
} from "@/lib/outreach/shared";
import type { OutreachGeocode } from "@/lib/outreach/geocode";
import { api, btnGhost, btnPrimary, errText, inputCls } from "./ui";

const MapPicker = lazy(() => import("@/components/organizer/events/MapPicker").then((m) => ({ default: m.MapPicker })));

/** ISO instant → YYYY-MM-DD in Malaysia time (what <input type="date"> shows). */
const toDateInput = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Kuala_Lumpur" }) : "";
/** Keep the stored instant (it may carry a time) unless the day was changed. */
const fromDateInput = (v: string, original: string | null) =>
  !v ? null : toDateInput(original) === v ? original : `${v}T00:00:00+08:00`;

type Form = {
  programName: string; dateText: string; start: string; end: string; location: string; outreachType: string;
  mode: "" | OutreachModeKey; targetGroups: string[]; vip: string; organizedBy: string; status: "" | OutreachStatusKey;
  activities: string; participantCount: string; teacherCount: string; address: string; city: string; state: string;
  postcode: string; latitude: string; longitude: string; notes: string;
};

function initForm(r: OutreachRow | null): Form {
  const s = (v: string | null | undefined) => v ?? "";
  const n = (v: number | null | undefined) => (v == null ? "" : String(v));
  return {
    programName: s(r?.programName), dateText: s(r?.dateText), start: toDateInput(r?.startDate ?? null), end: toDateInput(r?.endDate ?? null),
    location: s(r?.location), outreachType: s(r?.outreachType), mode: r?.mode ?? "", targetGroups: r?.targetGroups ?? [],
    vip: s(r?.vip), organizedBy: s(r?.organizedBy), status: r?.status ?? "", activities: s(r?.activities),
    participantCount: n(r?.participantCount), teacherCount: n(r?.teacherCount), address: s(r?.address), city: s(r?.city),
    state: s(r?.state), postcode: s(r?.postcode), latitude: n(r?.latitude), longitude: n(r?.longitude), notes: s(r?.notes),
  };
}

const Field = ({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) => (
  <label className={cn("block space-y-1", className)}>
    <span className="text-xs font-medium text-zinc-600">{label}</span>
    {children}
  </label>
);

export function OutreachForm({ initial }: { initial: OutreachRow | null }) {
  const router = useRouter();
  const [f, setF] = useState<Form>(() => initForm(initial));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [ai, setAi] = useState<{ busy: boolean; note: string; tone: "ok" | "warn" | "err" }>({ busy: false, note: "", tone: "ok" });
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((p) => ({ ...p, [k]: v }));

  const lat = f.latitude.trim() === "" ? null : Number(f.latitude);
  const lng = f.longitude.trim() === "" ? null : Number(f.longitude);
  const coordsOk = lat != null && lng != null && Number.isFinite(lat) && Number.isFinite(lng);

  async function aiLookup() {
    setAi({ busy: true, note: "", tone: "ok" });
    try {
      const { data } = await api<{ data: OutreachGeocode }>("/api/v2/organizer/outreach/ai-location", "POST", {
        name: f.programName, location: f.location, address: f.address, city: f.city,
        state: f.state === ONLINE_STATE ? "" : f.state,
      });
      setF((p) => ({
        ...p,
        address: p.address || data.address || "",
        city: p.city || data.city || "",
        state: p.state && p.state !== ONLINE_STATE ? p.state : data.state || p.state,
        postcode: p.postcode || data.postcode || "",
        ...(data.latitude != null && data.longitude != null
          ? { latitude: data.latitude.toFixed(6), longitude: data.longitude.toFixed(6) } : {}),
      }));
      if (data.latitude == null) setAi({ busy: false, note: "AI could not place this location. Add more of the address, or click the map.", tone: "err" });
      else setAi({
        busy: false, tone: data.confidence === "high" ? "ok" : "warn",
        note: data.confidence === "high"
          ? "Location filled by AI. Check the pin on the map."
          : `AI is only ${data.confidence === "medium" ? "sure of the town" : "guessing"}. Check the pin and drag it if needed.`,
      });
    } catch (e) { setAi({ busy: false, note: errText(e), tone: "err" }); }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if ((lat == null) !== (lng == null) || (lat != null && !coordsOk)) { setError("Enter both latitude and longitude as numbers."); return; }
    const int = (v: string) => (v.trim() === "" ? null : Math.round(Number(v)));
    const body = {
      programName: f.programName, dateText: f.dateText, location: f.location, outreachType: f.outreachType,
      startDate: fromDateInput(f.start, initial?.startDate ?? null), endDate: fromDateInput(f.end, initial?.endDate ?? null),
      mode: f.mode || null, targetGroups: f.targetGroups, vip: f.vip, organizedBy: f.organizedBy, status: f.status || null,
      activities: f.activities, participantCount: int(f.participantCount), teacherCount: int(f.teacherCount),
      address: f.address, city: f.city, state: f.state, postcode: f.postcode, latitude: lat, longitude: lng, notes: f.notes,
    };
    setSaving(true); setError("");
    try {
      if (initial) await api(`/api/v2/organizer/outreach/${initial.id}`, "PATCH", body);
      else await api("/api/v2/organizer/outreach", "POST", body);
      router.push("/organizer/events/outreach");
      router.refresh();
    } catch (err) { setError(errText(err)); setSaving(false); }
  }

  return (
    <form onSubmit={save} className="mx-auto max-w-4xl space-y-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link href="/organizer/events/outreach" className="rounded p-1.5 text-zinc-500 hover:bg-zinc-100" aria-label="Back to outreach">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <h1 className="text-xl font-bold text-zinc-900">{initial ? "Edit outreach" : "New outreach"}</h1>
        </div>
        <button type="submit" disabled={saving} className={btnPrimary}>
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}Simpan
        </button>
      </div>
      {error && <p role="alert" className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      <section className="space-y-4 rounded-lg border bg-white p-5">
        <h2 className="text-sm font-semibold text-zinc-800">Program</h2>
        <Field label="Nama program *">
          <input required value={f.programName} onChange={(e) => set("programName", e.target.value)} className={inputCls} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Jenis outreach">
            <input list="outreach-types" value={f.outreachType} onChange={(e) => set("outreachType", e.target.value)} className={inputCls} />
            <datalist id="outreach-types">{OUTREACH_TYPES.map((t) => <option key={t} value={t} />)}</datalist>
          </Field>
          <Field label="Mode">
            <select value={f.mode} onChange={(e) => set("mode", e.target.value as Form["mode"])} className={inputCls}>
              <option value="">—</option>
              {OUTREACH_MODES.map((m) => <option key={m} value={m}>{MODE_LABEL[m]}</option>)}
            </select>
          </Field>
          <Field label="Status">
            <select value={f.status} onChange={(e) => set("status", e.target.value as Form["status"])} className={inputCls}>
              <option value="">—</option>
              {OUTREACH_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </select>
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Tarikh mula"><input type="date" value={f.start} onChange={(e) => set("start", e.target.value)} className={inputCls} /></Field>
          <Field label="Tarikh tamat"><input type="date" value={f.end} min={f.start || undefined} onChange={(e) => set("end", e.target.value)} className={inputCls} /></Field>
          <Field label="Tarikh (teks asal)">
            <input value={f.dateText} onChange={(e) => set("dateText", e.target.value)} placeholder="e.g. 24-27/6/2026, TBC" className={inputCls} />
          </Field>
        </div>
        <div>
          <span className="text-xs font-medium text-zinc-600">Kumpulan sasar</span>
          <div className="mt-1 flex flex-wrap gap-2">
            {TARGET_GROUPS.map((g) => {
              const on = f.targetGroups.includes(g);
              return (
                <button
                  key={g} type="button" aria-pressed={on}
                  onClick={() => set("targetGroups", on ? f.targetGroups.filter((x) => x !== g) : [...f.targetGroups, g])}
                  className={cn("rounded-full border px-3 py-1 text-xs", on ? "border-violet-500 bg-violet-50 text-violet-700" : "border-zinc-200 text-zinc-600 hover:bg-zinc-50")}
                >{g}</button>
              );
            })}
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Anjuran"><input value={f.organizedBy} onChange={(e) => set("organizedBy", e.target.value)} placeholder="MT, JPN, PPD…" className={inputCls} /></Field>
          <Field label="VIP terlibat"><input value={f.vip} onChange={(e) => set("vip", e.target.value)} className={inputCls} /></Field>
        </div>
        <Field label="Aktiviti">
          <textarea rows={2} value={f.activities} onChange={(e) => set("activities", e.target.value)} className={inputCls} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Bil. peserta"><input type="number" min={0} value={f.participantCount} onChange={(e) => set("participantCount", e.target.value)} className={inputCls} /></Field>
          <Field label="Bil. guru"><input type="number" min={0} value={f.teacherCount} onChange={(e) => set("teacherCount", e.target.value)} className={inputCls} /></Field>
        </div>
      </section>

      <section className="space-y-4 rounded-lg border bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-zinc-800">Lokasi</h2>
          <button type="button" onClick={aiLookup} disabled={ai.busy || !(f.location || f.address)} className={btnGhost}
            title="Look up the address and coordinates from the location name">
            {ai.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4 text-violet-600" />}
            Cari lokasi dengan AI
          </button>
        </div>
        {ai.note && (
          <p className={cn("rounded-md px-3 py-2 text-xs",
            ai.tone === "ok" ? "bg-emerald-50 text-emerald-700" : ai.tone === "warn" ? "bg-amber-50 text-amber-700" : "bg-rose-50 text-rose-700")}>
            {ai.note}
          </p>
        )}
        <Field label="Lokasi (nama tempat)">
          <input value={f.location} onChange={(e) => set("location", e.target.value)} placeholder="e.g. SMK Sulaiman, Bentong" className={inputCls} />
        </Field>
        <Field label="Alamat"><input value={f.address} onChange={(e) => set("address", e.target.value)} className={inputCls} /></Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Bandar / daerah"><input value={f.city} onChange={(e) => set("city", e.target.value)} className={inputCls} /></Field>
          <Field label="Negeri">
            <input list="outreach-states" value={f.state} onChange={(e) => set("state", e.target.value)} className={inputCls} />
            <datalist id="outreach-states">{[...MY_STATES, ONLINE_STATE].map((s) => <option key={s} value={s} />)}</datalist>
          </Field>
          <Field label="Poskod"><input inputMode="numeric" maxLength={10} value={f.postcode} onChange={(e) => set("postcode", e.target.value)} className={inputCls} /></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Latitude"><input inputMode="decimal" value={f.latitude} onChange={(e) => set("latitude", e.target.value)} placeholder="3.139" className={inputCls} /></Field>
          <Field label="Longitude"><input inputMode="decimal" value={f.longitude} onChange={(e) => set("longitude", e.target.value)} placeholder="101.6869" className={inputCls} /></Field>
        </div>
        <Suspense fallback={<div className="flex h-64 items-center justify-center rounded-md border text-sm text-zinc-400"><Loader2 className="mr-2 h-5 w-5 animate-spin" />Loading map…</div>}>
          <MapPicker
            lat={coordsOk ? lat : null} lng={coordsOk ? lng : null}
            onChange={(a, b) => setF((p) => ({ ...p, latitude: a.toFixed(6), longitude: b.toFixed(6) }))}
          />
        </Suspense>
      </section>

      <section className="space-y-2 rounded-lg border bg-white p-5">
        <Field label="Catatan"><textarea rows={3} value={f.notes} onChange={(e) => set("notes", e.target.value)} className={inputCls} /></Field>
      </section>
    </form>
  );
}
