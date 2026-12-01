"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Mail, Pause, Send } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { api, btnGhost, btnPrimary, errText, inputCls, PickList } from "./ui";

type Named = { id: string; name: string };
type Progress = { queued: number; pending: number; sending: number; sent: number; failed: number; responded: number };
type Preview = { people: number; managers: number; participants: number; noEmail: number; toAdd: number; addManagers: number; addParticipants: number };
type Info = { subject: string; message: string; html: string; live: boolean; progress: Progress };
type SendReply = { sent: number; failed: number; stopped: "CLOSED" | "RATE_LIMITED" | null; progress: Progress };

const n = (v: number) => v.toLocaleString();
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Email sending: choose recipients (nothing preset) → check the count → confirm → send in batches. */
export function SurveyEmailPanel({ id, published, dirty, states, events }: {
  id: string; published: boolean; dirty: boolean; states: Named[]; events: Named[];
}) {
  const url = `/api/v2/organizer/surveys/${id}/email`;
  const [info, setInfo] = useState<Info | null>(null);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [sel, setSel] = useState({ managers: false, participants: false, stateIds: [] as string[], eventIds: [] as string[] });
  const [preview, setPreview] = useState<Preview | null>(null);
  const [confirm, setConfirm] = useState<"new" | "resume" | "retry" | "cancel" | null>(null);
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState("");
  const stop = useRef(false);

  const load = useCallback(async () => {
    try {
      const i = await api<Info>(url);
      setInfo(i); setSubject(i.subject); setMessage(i.message);
    } catch (e) { setNote(errText(e)); }
  }, [url]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    return () => { stop.current = true; };
  }, [load]);

  const progress = (p: Progress) => setInfo((i) => (i ? { ...i, progress: p } : i));
  const choose = (p: Partial<typeof sel>) => { setPreview(null); setSel((s) => ({ ...s, ...p })); };
  const contentDirty = !!info && (subject !== info.subject || message !== info.message);

  async function act(fn: () => Promise<void>) {
    setBusy(true); setNote("");
    try { await fn(); } catch (e) { setNote(errText(e)); }
    setBusy(false);
  }
  const saveContent = () => act(async () => {
    const { html } = await api<{ html: string }>(url, "POST", { action: "content", subject, message });
    setInfo((i) => (i ? { ...i, subject: subject.trim().replace(/\s+/g, " "), message: message.trim(), html } : i));
    setSubject((s) => s.trim().replace(/\s+/g, " ")); setMessage((m) => m.trim());
  });
  const count = () => act(async () => setPreview((await api<{ preview: Preview }>(url, "POST", { action: "preview", ...sel })).preview));

  async function sendLoop() {
    stop.current = false;
    setSending(true);
    try {
      for (;;) {
        const r = await api<SendReply>(url, "POST", { action: "send" });
        progress(r.progress);
        if (r.stopped === "CLOSED") { setNote("Sending stopped: the survey is no longer open for email."); break; }
        if (r.stopped === "RATE_LIMITED") await pause(5000);
        else if (r.sent + r.failed === 0) break;
        if (stop.current) { setNote("Paused. The remaining invitations are still queued."); break; }
      }
    } catch (e) { setNote(`${errText(e)} The remaining invitations are still queued.`); }
    setSending(false);
  }

  async function confirmed() {
    const what = confirm;
    setBusy(true); setNote("");
    try {
      if (what === "cancel") {
        const r = await api<{ removed: number; progress: Progress }>(url, "POST", { action: "cancel" });
        progress(r.progress); setNote(`${n(r.removed)} queued invitation(s) removed.`);
      } else {
        if (what === "new") {
          progress((await api<{ progress: Progress }>(url, "POST", { action: "queue", ...sel, expected: preview?.toAdd })).progress);
          setPreview(null);
        }
        if (what === "retry") progress((await api<{ progress: Progress }>(url, "POST", { action: "retry" })).progress);
        void sendLoop();
      }
    } catch (e) { setNote(errText(e)); setPreview(null); }
    setBusy(false); setConfirm(null);
  }

  if (!info) return <section className="rounded-lg border bg-white p-5 text-sm text-zinc-500">{note || "Loading email…"}</section>;
  const p = info.progress;
  const total = (preview?.toAdd ?? 0) + p.pending;
  const ready = published && !dirty && !contentDirty && !sending && !busy;

  return (
    <section className="space-y-4 rounded-lg border bg-white p-5">
      <h2 className="flex items-center gap-2 text-base font-semibold text-zinc-900"><Mail className="h-4 w-4" />Email invitations</h2>
      {!info.live && <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">Test environment: sending is simulated and no email leaves this machine.</p>}

      <label className="block"><span className="mb-1 block text-xs font-medium text-zinc-500">Subject</span>
        <input className={inputCls} value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} /></label>
      <label className="block"><span className="mb-1 block text-xs font-medium text-zinc-500">Message (a personal link button is added below it)</span>
        <textarea className={inputCls} rows={5} value={message} maxLength={5000} onChange={(e) => setMessage(e.target.value)} /></label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnGhost} disabled={busy || !contentDirty || !subject.trim() || !message.trim()} onClick={() => void saveContent()}>Save message</button>
      </div>
      <details>
        <summary className="cursor-pointer text-sm text-violet-600">Preview email</summary>
        <iframe title="Email preview" sandbox="" srcDoc={info.html} className="mt-2 h-96 w-full rounded-md border" />
      </details>

      <div className="space-y-3 border-t pt-4">
        <p className="text-sm font-medium text-zinc-900">Recipients</p>
        <div className="flex flex-wrap gap-6 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" className="accent-violet-600" checked={sel.managers} onChange={(e) => choose({ managers: e.target.checked })} />Managers</label>
          <label className="flex items-center gap-2"><input type="checkbox" className="accent-violet-600" checked={sel.participants} onChange={(e) => choose({ participants: e.target.checked })} />Participants</label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <PickList label="States" allLabel="Survey audience" items={states} value={sel.stateIds} onChange={(v) => choose({ stateIds: v })} />
          <PickList label="Events" allLabel="Survey audience" items={events} value={sel.eventIds} onChange={(v) => choose({ eventIds: v })} />
        </div>
        <p className="text-xs text-zinc-500">
          Always within the survey’s own audience. People already invited or who already answered are left out, and a shared address gets one email
          (linked to one person, a manager first).
        </p>
        <button type="button" className={btnGhost} disabled={busy || sending || dirty || (!sel.managers && !sel.participants)} onClick={() => void count()}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}Check recipient count
        </button>
        {dirty && <p className="text-xs text-amber-700">Save the survey first; the audience above may have changed.</p>}
        {preview && (
          <div className="rounded-md bg-zinc-50 p-3 text-sm text-zinc-700">
            <p><b className="text-lg tabular-nums text-zinc-900">{n(preview.toAdd)}</b> new email(s): {n(preview.addManagers)} manager(s), {n(preview.addParticipants)} participant(s).</p>
            <p className="text-xs text-zinc-500">{n(preview.people)} people match; {n(preview.noEmail)} have no usable email address.</p>
          </div>
        )}
        {preview && preview.toAdd > 0 && (
          <button type="button" className={btnPrimary} disabled={!ready} onClick={() => setConfirm("new")}>
            <Send className="h-4 w-4" />Send to {n(total)} recipient(s)…
          </button>
        )}
        {!published && <p className="text-xs text-amber-700">Publish the survey before sending email.</p>}
        {contentDirty && <p className="text-xs text-amber-700">Save the message before sending.</p>}
      </div>

      {p.queued > 0 && (
        <div className="space-y-2 border-t pt-4 text-sm">
          <p className="text-zinc-700">
            Sent <b>{n(p.sent)}</b> · queued <b>{n(p.pending)}</b>{p.sending > 0 && <> · sending <b>{n(p.sending)}</b></>} · failed <b>{n(p.failed)}</b> · answered <b>{n(p.responded)}</b>
          </p>
          <div className="h-2 rounded-full bg-zinc-100"><div className="h-2 rounded-full bg-violet-500" style={{ width: `${(p.sent / p.queued) * 100}%` }} /></div>
          <div className="flex flex-wrap gap-2">
            {sending
              ? <button type="button" className={btnGhost} onClick={() => { stop.current = true; }}><Pause className="h-4 w-4" />Pause</button>
              : <>
                  {p.pending > 0 && <button type="button" className={btnPrimary} disabled={!ready} onClick={() => setConfirm("resume")}>Resume ({n(p.pending)})</button>}
                  {p.pending > 0 && <button type="button" className={btnGhost} disabled={busy} onClick={() => setConfirm("cancel")}>Remove queued</button>}
                  {p.failed + p.sending > 0 && <button type="button" className={btnGhost} disabled={!ready} onClick={() => setConfirm("retry")}>Retry failed</button>}
                </>}
          </div>
          {sending && <p className="flex items-center gap-2 text-xs text-zinc-500"><Loader2 className="h-3 w-3 animate-spin" />Sending in batches of 100. Keep this page open; leaving pauses it.</p>}
        </div>
      )}
      {note && <p role="status" className="text-sm text-zinc-700">{note}</p>}

      <ConfirmDialog
        open={confirm !== null} onOpenChange={(o) => { if (!o) setConfirm(null); }} loading={busy} destructive={confirm === "cancel"} cancelLabel="Cancel"
        title={confirm === "cancel" ? `Remove ${n(p.pending)} queued invitation(s)?`
          : `Send email to ${n(confirm === "new" ? total : confirm === "retry" ? p.failed + p.pending : p.pending)} recipient(s)?`}
        description={confirm === "cancel" ? "They have not been emailed and can be added again later."
          : `${confirm === "new" && p.pending ? `Includes ${n(p.pending)} already queued. ` : ""}${confirm === "retry" ? "Also retries batches interrupted more than 10 minutes ago, which may reach some people twice. " : ""}Emails cannot be recalled once sent.`}
        confirmLabel={confirm === "cancel" ? "Remove" : "Send email"}
        onConfirm={confirmed}
      />
    </section>
  );
}
