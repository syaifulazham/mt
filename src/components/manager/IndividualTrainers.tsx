"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { AlertCircle, GraduationCap, Link2Off, Loader2, UserCheck, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";

/**
 * Trainers (jurulatih) on the manager Individuals page.
 *
 * An individual entry is a one-person team, so its trainers are ordinary
 * team_trainers rows: per entry through /api/v2/manager/teams/[id]/trainers
 * (the Teams page's routes), per competition through
 * /api/v2/manager/individuals/trainers. Pencapaian Jurulatih certificates read
 * those rows. After every change the server page is refreshed.
 */

export type TrainerOption = { id: string; name: string; phoneNumber: string | null; contingentId: string; contingentName: string };
export type EntryTrainerRef = { id: string; name: string };

async function call(url: string, init?: RequestInit) {
  const res = await fetch(url, init);
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    throw new Error(j.error ?? `HTTP ${res.status}`);
  }
  return res.json().catch(() => ({}));
}

function NoTrainers({ text, link }: { text: string; link: string }) {
  return (
    <p className="text-sm text-zinc-400 text-center py-6">
      {text}{" "}
      <Link href="/manager/trainers" className="text-[#085782] underline">{link}</Link>
    </p>
  );
}

function ErrorLine({ message }: { message: string }) {
  if (!message) return null;
  return (
    <div className="flex items-center gap-2 text-sm text-red-600 bg-red-50 dark:bg-red-950/30 rounded-md px-3 py-2 mt-2">
      <AlertCircle className="h-4 w-4 shrink-0" />{message}
    </div>
  );
}

// ── Per entry ─────────────────────────────────────────────────────────────────

export function IndividualTrainerCell({
  teamId, participantName, contingentId, assigned, trainers,
}: {
  teamId: string;
  participantName: string;
  contingentId: string;
  assigned: EntryTrainerRef[];
  /** Every trainer of the manager's contingents; the entry's own contingent's are offered. */
  trainers: TrainerOption[];
}) {
  const t = useTranslations("individuals.trainers");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [refreshing, startRefresh] = useTransition();

  const assignedIds = new Set(assigned.map((a) => a.id));
  // The entry's contingent's trainers, plus any already linked from elsewhere so they can be removed.
  const options = trainers.filter((tr) => tr.contingentId === contingentId || assignedIds.has(tr.id));

  async function toggle(trainerId: string) {
    setBusy(trainerId); setError("");
    try {
      if (assignedIds.has(trainerId)) {
        await call(`/api/v2/manager/teams/${teamId}/trainers/${trainerId}`, { method: "DELETE" });
      } else {
        await call(`/api/v2/manager/teams/${teamId}/trainers`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trainerId }),
        });
      }
      startRefresh(() => router.refresh());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group flex w-full min-w-0 items-center gap-1 text-left text-xs"
        title={assigned.map((a) => a.name).join(", ") || t("none")}
      >
        {assigned.length === 0 ? (
          <span className="text-[#085782] dark:text-blue-400 group-hover:underline">{t("assign")}</span>
        ) : (
          <span className="truncate text-zinc-700 dark:text-zinc-300 group-hover:underline">
            {assigned.map((a) => a.name).join(", ")}
          </span>
        )}
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm p-0 overflow-hidden">
          <DialogHeader className="px-6 pt-5 pb-2">
            <DialogTitle className="flex items-center gap-2">
              {t("dialogTitle")}
              {refreshing && <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-400" />}
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-400 mt-0.5">{participantName}</DialogDescription>
          </DialogHeader>
          <div className="px-6 py-2 max-h-[55vh] overflow-y-auto space-y-1">
            {options.length === 0 && <NoTrainers text={t("noTrainers")} link={t("addTrainers")} />}
            {options.map((tr) => {
              const on = assignedIds.has(tr.id);
              return (
                <div key={tr.id} className={`flex items-center justify-between gap-3 rounded-lg px-3 py-2.5 ${
                  on ? "bg-[#085782]/5 dark:bg-blue-950/30" : "hover:bg-zinc-50 dark:hover:bg-zinc-800/40"}`}>
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{tr.name}</p>
                    {tr.phoneNumber && <p className="text-xs text-zinc-400">{tr.phoneNumber}</p>}
                  </div>
                  <Button
                    size="sm" variant={on ? "outline" : "default"} className="h-7 px-2.5 shrink-0"
                    disabled={busy !== null || refreshing} onClick={() => toggle(tr.id)}
                  >
                    {busy === tr.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      : on ? <><Link2Off className="h-3.5 w-3.5 mr-1" />{t("remove")}</>
                      : <><UserCheck className="h-3.5 w-3.5 mr-1" />{t("assignOne")}</>}
                  </Button>
                </div>
              );
            })}
            <ErrorLine message={error} />
          </div>
          <div className="px-6 pb-5 pt-3">
            <Button variant="outline" className="w-full" onClick={() => setOpen(false)}>{t("done")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ── Per competition (bulk) ────────────────────────────────────────────────────

export function CompetitionTrainerBulk({
  eventId, competitionId, competitionLabel, entries, trainers, showContingent,
}: {
  eventId: string;
  competitionId: string;
  competitionLabel: string;
  /** This competition's entries: each one's contingent and linked trainer ids. */
  entries: { contingentId: string; trainerIds: string[] }[];
  trainers: TrainerOption[];
  showContingent: boolean;
}) {
  const t = useTranslations("individuals.trainers");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [refreshing, startRefresh] = useTransition();

  // Bulk applies to the trainer's own contingent's entries, so offer the
  // trainers of contingents that have entries here.
  const options = trainers
    .map((tr) => {
      const own = entries.filter((e) => e.contingentId === tr.contingentId);
      return { ...tr, total: own.length, linked: own.filter((e) => e.trainerIds.includes(tr.id)).length };
    })
    .filter((tr) => tr.total > 0);

  async function apply(trainerId: string, action: "assign" | "remove") {
    if (action === "remove" && !window.confirm(t("confirmRemoveAll"))) return;
    setBusy(`${trainerId}:${action}`); setError("");
    try {
      await call("/api/v2/manager/individuals/trainers", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventId, competitionId, trainerId, action }),
      });
      startRefresh(() => router.refresh());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1 rounded-md border border-zinc-200 dark:border-zinc-700 px-2 py-0.5 text-xs text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800"
      >
        <GraduationCap className="h-3.5 w-3.5" />{t("bulkButton")}
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md p-0 overflow-hidden">
          <DialogHeader className="px-6 pt-5 pb-2">
            <DialogTitle className="flex items-center gap-2">
              {t("bulkTitle")}
              {refreshing && <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-400" />}
            </DialogTitle>
            <DialogDescription className="text-xs text-zinc-400 mt-0.5">
              {competitionLabel} — {t("bulkHint")}
            </DialogDescription>
          </DialogHeader>
          <div className="px-6 py-2 max-h-[55vh] overflow-y-auto space-y-1">
            {options.length === 0 && <NoTrainers text={t("noTrainers")} link={t("addTrainers")} />}
            {options.map((tr) => (
              <div key={tr.id} className="flex items-center justify-between gap-3 rounded-lg px-3 py-2.5 hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{tr.name}</p>
                  <p className="text-xs text-zinc-400 flex items-center gap-1">
                    <Users className="h-3 w-3" />
                    {t("linkedCount", { linked: tr.linked, total: tr.total })}
                    {showContingent && <span className="truncate">· {tr.contingentName}</span>}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <Button
                    size="sm" className="h-7 px-2.5"
                    disabled={busy !== null || refreshing || tr.linked === tr.total}
                    onClick={() => apply(tr.id, "assign")}
                  >
                    {busy === `${tr.id}:assign` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t("assignAll")}
                  </Button>
                  <Button
                    size="sm" variant="outline" className="h-7 px-2.5"
                    disabled={busy !== null || refreshing || tr.linked === 0}
                    onClick={() => apply(tr.id, "remove")}
                  >
                    {busy === `${tr.id}:remove` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t("removeAll")}
                  </Button>
                </div>
              </div>
            ))}
            <ErrorLine message={error} />
          </div>
          <div className="px-6 pb-5 pt-3">
            <Button variant="outline" className="w-full" onClick={() => setOpen(false)}>{t("done")}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
