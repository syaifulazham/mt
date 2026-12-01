"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BarChart3, Copy, EyeOff, Loader2, Lock, Mail, Pencil, Plus, Send, Trash2, User, Users } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { SurveyStatus, SurveyType } from "@/lib/survey/shared";
import { api, btnPrimary, errText, fmt, StatusBadge } from "./ui";

type Row = {
  id: string; title: string; type: SurveyType; status: SurveyStatus; anonymous: boolean;
  channelEmail: boolean; channelManager: boolean; channelParticipant: boolean;
  closesAt: string | null; createdAt: string; createdByName: string; questions: number; responses: number;
};
type Action = { kind: "publish" | "close" | "delete"; row: Row };

/** Both sub-menus list every survey; Create manages them, Feedback opens their results. */
export function SurveyListClient({ mode }: { mode: "create" | "feedback" }) {
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [action, setAction] = useState<Action | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setRows((await api<{ surveys: Row[] }>("/api/v2/organizer/surveys")).surveys); }
    catch (e) { setError(errText(e)); setRows((r) => r ?? []); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  async function run({ kind, row }: Action) {
    setBusy(true); setError("");
    try {
      if (kind === "delete") await api(`/api/v2/organizer/surveys/${row.id}?responses=${row.responses}`, "DELETE");
      else await api(`/api/v2/organizer/surveys/${row.id}/status`, "POST", { action: kind });
    } catch (e) { setError(errText(e)); }
    setBusy(false); setAction(null);
    await load();
  }

  async function duplicate(row: Row) {
    setError("");
    try { router.push(`/organizer/survey/create/${(await api<{ id: string }>(`/api/v2/organizer/surveys/${row.id}/duplicate`, "POST")).id}`); }
    catch (e) { setError(errText(e)); }
  }

  const list = mode === "feedback" ? rows?.filter((r) => r.status !== "DRAFT" || r.responses > 0) : rows;

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-zinc-900">{mode === "create" ? "Surveys & Polls" : "Survey Feedback"}</h1>
          <p className="text-sm text-zinc-500">
            {mode === "create"
              ? "Compose surveys and polls, choose where they appear, and publish them."
              : "Open a survey to see its responses and results."}
          </p>
        </div>
        {mode === "create" && <Link href="/organizer/survey/create/new" className={btnPrimary}><Plus className="h-4 w-4" />New survey</Link>}
      </div>
      {error && <p role="alert" className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      {list === null || list === undefined ? (
        <p className="flex items-center gap-2 text-sm text-zinc-500"><Loader2 className="h-4 w-4 animate-spin" />Loading…</p>
      ) : list.length === 0 ? (
        <p className="rounded-lg border bg-white p-10 text-center text-sm text-zinc-500">
          {mode === "create" ? "No surveys yet. Create the first one." : "No published surveys yet."}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-white">
          <table className="w-full text-sm">
            <thead className="border-b bg-zinc-50 text-left text-xs text-zinc-500">
              <tr>
                <th className="px-4 py-2 font-medium">Title</th><th className="px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2 font-medium">Channels</th><th className="px-4 py-2 text-right font-medium">Questions</th>
                <th className="px-4 py-2 text-right font-medium">Responses</th><th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y">
              {list.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-3">
                    <Link href={mode === "create" ? `/organizer/survey/create/${r.id}` : `/organizer/survey/feedback/${r.id}`}
                      className="font-medium text-zinc-900 hover:text-violet-700">{r.title}</Link>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-zinc-500">
                      <span>{r.type === "POLL" ? "Poll" : "Survey"}</span>
                      {r.anonymous && <span className="inline-flex items-center gap-1"><EyeOff className="h-3 w-3" />Anonymous</span>}
                      <span>by {r.createdByName}, {fmt(r.createdAt)}</span>
                      {r.closesAt && <span>closes {fmt(r.closesAt)}</span>}
                    </p>
                  </td>
                  <td className="px-4 py-3"><StatusBadge status={r.status} /></td>
                  <td className="px-4 py-3">
                    <span className="flex gap-2 text-zinc-500">
                      {r.channelEmail && <Mail className="h-4 w-4" aria-label="Email"><title>Email</title></Mail>}
                      {r.channelManager && <Users className="h-4 w-4" aria-label="Manager portal"><title>Manager portal</title></Users>}
                      {r.channelParticipant && <User className="h-4 w-4" aria-label="Participant portal"><title>Participant portal</title></User>}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{r.questions}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{r.responses.toLocaleString()}</td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1">
                      {mode === "create" && <IconLink href={`/organizer/survey/create/${r.id}`} title="Edit" icon={Pencil} />}
                      <IconLink href={`/organizer/survey/feedback/${r.id}`} title="Feedback" icon={BarChart3} />
                      {mode === "create" && (
                        <>
                          {r.status === "PUBLISHED"
                            ? <IconButton title="Close" icon={Lock} onClick={() => setAction({ kind: "close", row: r })} />
                            : <IconButton title={r.status === "CLOSED" ? "Reopen" : "Publish"} icon={Send} onClick={() => setAction({ kind: "publish", row: r })} />}
                          <IconButton title="Duplicate" icon={Copy} onClick={() => void duplicate(r)} />
                          <IconButton title={r.status === "PUBLISHED" ? "Close it before deleting" : "Delete"} icon={Trash2}
                            disabled={r.status === "PUBLISHED"} onClick={() => setAction({ kind: "delete", row: r })} />
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {action && (
        <ConfirmDialog
          open onOpenChange={(o) => { if (!o) setAction(null); }} loading={busy} cancelLabel="Cancel"
          destructive={action.kind === "delete"}
          title={{ publish: "Publish", close: "Close", delete: "Delete" }[action.kind] + ` “${action.row.title}”?`}
          description={
            action.kind === "delete"
              ? action.row.responses
                ? `This permanently deletes its ${action.row.responses.toLocaleString()} response(s) and all invitations. It cannot be undone.`
                : "This permanently deletes the survey. It cannot be undone."
              : action.kind === "close" ? "Nobody can answer until you reopen it. Collected responses are kept."
              : "It becomes available in the chosen portals immediately. No email is sent by publishing."
          }
          confirmLabel={{ publish: "Publish", close: "Close", delete: "Delete" }[action.kind]}
          onConfirm={() => run(action)}
        />
      )}
    </div>
  );
}

const iconCls = "rounded-md p-2 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-30";
const IconLink = ({ href, title, icon: Icon }: { href: string; title: string; icon: React.ElementType }) => (
  <Link href={href} title={title} aria-label={title} className={iconCls}><Icon className="h-4 w-4" /></Link>
);
const IconButton = ({ title, icon: Icon, onClick, disabled }: { title: string; icon: React.ElementType; onClick: () => void; disabled?: boolean }) => (
  <button type="button" title={title} aria-label={title} onClick={onClick} disabled={disabled} className={iconCls}><Icon className="h-4 w-4" /></button>
);
