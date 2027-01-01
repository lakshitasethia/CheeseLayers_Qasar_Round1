"use client";
// Achievements and club roles, with up to 3 photos each. They go on the resume straight away; the department HOD's check adds a Verified mark.
import { useState } from "react";
import { api, errorText, useApi } from "@/components/api-client";
import { fmtDate, Loader, Notice, StatePill, ui } from "@/components/student/ui";
import s from "./profile.module.css";

type Achievement = { id: string; title: string; status: "pending_attestation" | "accepted" | "rejected"; date: string | null; ongoing: boolean; partners: string[]; images: string[] };
const MAX_IMAGES = 3;
const MAX_SIDE = 1600;

/** Phone photos are too big to send as they are (the host's limit is 4.5 MB for all three). Redrawing also drops the location saved in them. */
async function shrink(file: File): Promise<File> {
  const img = await createImageBitmap(file).catch(() => {
    throw new Error(`${file.name} isn't an image this browser can open. Use a JPG or PNG.`);
  });
  const k = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * k);
  c.height = Math.round(img.height * k);
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff"; // a see-through PNG would turn black as a JPG
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  img.close();
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.85));
  if (!blob) throw new Error(`Couldn't prepare ${file.name}. Try another image.`);
  return new File([blob], "image.jpg", { type: "image/jpeg" });
}

export default function Achievements() {
  const q = useApi<Achievement[]>("/api/students/me/achievements");
  const [msg, setMsg] = useState<{ kind: "alert" | "success"; text: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [sure, setSure] = useState<string | null>(null);

  async function remove(a: Achievement) {
    setSure(null);
    try {
      await api(`/api/students/me/achievements/${a.id}`, { method: "DELETE" });
      setMsg({ kind: "success", text: `"${a.title}" deleted.` });
      q.reload();
    } catch (e) {
      setMsg({ kind: "alert", text: errorText(e) });
    }
  }

  return (
    <section className={`${ui.panel} ${s.achievements}`} aria-labelledby="ach-title">
      <h2 id="ach-title" className={ui.panelTitle}>
        Achievements and extra-curricular
      </h2>
      <p className={s.note}>
        Awards, competitions, sports and club positions. The latest ones go on your resume straight away, along with any on the resume you uploaded. Your department&apos;s HOD
        checks each one and marks it Verified; one they decline is left off.
      </p>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <Loader q={q} label="Loading your achievements…">
        {(rows) => (
          <ul className={s.list}>
            {rows.map((a) => (
              <li key={a.id}>
                <div className={s.itemHead}>
                  <strong>{a.title}</strong>
                  <StatePill
                    state={a.status === "accepted" ? "verified" : a.status === "rejected" ? "expired" : "claimed"}
                    label={a.status === "accepted" ? "Verified" : a.status === "rejected" ? "Declined" : "Waiting for check"}
                  />
                </div>
                <p className={ui.hint}>
                  {a.ongoing ? `Since ${fmtDate(a.date)}, ongoing` : fmtDate(a.date)}
                  {a.partners.length > 0 && ` · With ${a.partners.join(", ")}`}
                </p>
                {a.images.length > 0 && (
                  <div className={s.thumbs}>
                    {a.images.map((src, i) => (
                      <a key={src} href={src} target="_blank" rel="noreferrer">
                        {/* eslint-disable-next-line @next/next/no-img-element -- private, short-lived signed URL */}
                        <img src={src} alt={`${a.title}, image ${i + 1}`} />
                      </a>
                    ))}
                  </div>
                )}
                <div className={ui.row}>
                  {sure === a.id ? (
                    <>
                      <button type="button" className={`${ui.btn} ${ui.primary} ${ui.small}`} onClick={() => remove(a)}>
                        Delete it for good
                      </button>
                      <button type="button" className={`${ui.btn} ${ui.ghost} ${ui.small}`} onClick={() => setSure(null)}>
                        Keep it
                      </button>
                    </>
                  ) : (
                    <button type="button" className={`${ui.btn} ${ui.ghost} ${ui.small}`} onClick={() => setSure(a.id)} aria-label={`Delete ${a.title}`}>
                      Delete
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Loader>
      {adding ? (
        <AddForm
          onCancel={() => setAdding(false)}
          onAdded={(title) => {
            setAdding(false);
            setMsg({ kind: "success", text: `"${title}" added. It is waiting for your department's HOD to check it.` });
            q.reload();
          }}
        />
      ) : (
        <div>
          <button
            type="button"
            className={`${ui.btn} ${ui.primary}`}
            onClick={() => {
              setMsg(null);
              setAdding(true);
            }}
          >
            Add an achievement
          </button>
        </div>
      )}
    </section>
  );
}

function AddForm({ onCancel, onAdded }: { onCancel: () => void; onAdded: (title: string) => void }) {
  const [title, setTitle] = useState("");
  const [group, setGroup] = useState(false);
  const [partners, setPartners] = useState("");
  const [date, setDate] = useState("");
  const [ongoing, setOngoing] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("title", title.trim());
      fd.append("date", date);
      fd.append("ongoing", String(ongoing));
      if (group) partners.split(/[,\n]/).map((p) => p.trim()).filter(Boolean).forEach((p) => fd.append("partners", p));
      for (const f of files) fd.append("images", await shrink(f));
      await api("/api/students/me/achievements", { method: "POST", body: fd });
      onAdded(title.trim());
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <form className={s.request} onSubmit={submit}>
      <div className={ui.field}>
        <label className={ui.label} htmlFor="ach-name">
          Achievement title
        </label>
        <input id="ach-name" className={ui.input} value={title} onChange={(e) => setTitle(e.target.value)} minLength={3} maxLength={120} placeholder="e.g. Winner, Smart India Hackathon" required />
      </div>
      <div>
        <label className={s.check}>
          <input type="checkbox" checked={group} onChange={(e) => setGroup(e.target.checked)} />
          This was a group achievement
        </label>
        {group && (
          <div className={ui.field}>
            <label className={ui.label} htmlFor="ach-partners">
              Your partners&apos; names
            </label>
            <input id="ach-partners" className={ui.input} value={partners} onChange={(e) => setPartners(e.target.value)} placeholder="Separate names with commas" required />
          </div>
        )}
      </div>
      <div className={ui.field}>
        <label className={ui.label} htmlFor="ach-date">
          {ongoing ? "Started on" : "Date of achievement"}
        </label>
        <input id="ach-date" type="date" className={ui.input} value={date} onChange={(e) => setDate(e.target.value)} max={new Date().toLocaleDateString("en-CA")} required />
      </div>
      <label className={s.check}>
        <input type="checkbox" checked={ongoing} onChange={(e) => setOngoing(e.target.checked)} />
        This is still live (like a position in a club)
      </label>
      <div className={ui.field}>
        <label className={ui.label} htmlFor="ach-images">
          Images (up to {MAX_IMAGES})
        </label>
        <input
          id="ach-images"
          type="file"
          accept="image/*"
          multiple
          onChange={(e) => {
            const picked = [...(e.target.files ?? [])];
            setError(picked.length > MAX_IMAGES ? `You picked ${picked.length} images. Only the first ${MAX_IMAGES} will be added.` : null);
            setFiles(picked.slice(0, MAX_IMAGES));
          }}
        />
        <p className={ui.hint}>{files.length ? files.map((f) => f.name).join(", ") : "A certificate or photo helps your HOD check it. Pick them all together."}</p>
      </div>
      {error && <Notice kind="alert">{error}</Notice>}
      <div className={ui.row}>
        <button type="submit" className={`${ui.btn} ${ui.primary}`} disabled={busy}>
          {busy ? "Saving…" : "Save achievement"}
        </button>
        <button type="button" className={`${ui.btn} ${ui.ghost}`} onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  );
}
