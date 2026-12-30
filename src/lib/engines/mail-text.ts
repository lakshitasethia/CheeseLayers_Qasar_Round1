// Pure mail text helpers (no env, no DB).
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Reserved/demo domains: recorded in the outbox as 'skipped', never delivered (seeded users and companies live here). */
export const undeliverable = (to: string) => /\.(demo|invalid|test|example|localhost)$|@example\.(com|org|net)$/i.test(to.trim());

/** Fill {{placeholders}} (HTML-escaped unless html=false, e.g. subjects); unknown ones become empty. */
export const fill = (tpl: string, vars: Record<string, string | number | null | undefined>, html = true) =>
  tpl.replace(/\{\{(\w+)\}\}/g, (_, k: string) => { const v = String(vars[k] ?? ""); return html ? esc(v) : v; });

/** Fill one plain-text template for one recipient. `missing` = placeholders used that have no value here (typos included). */
export function mergeDraft(tpl: { subject: string; body: string }, vars: Record<string, string | null | undefined>) {
  const norm = (s: string) => s.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => `{{${k.toLowerCase()}}}`);
  const subject = norm(tpl.subject), body = norm(tpl.body);
  const used = [...new Set([...`${subject}\n${body}`.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]))];
  return { subject: fill(subject, vars, false).trim(), body: fill(body, vars, false), used, missing: used.filter((k) => !vars[k]?.trim()) };
}

/** Gmail's compose window with everything filled in; the person reviews it and clicks Send. */
export const gmailCompose = (to: string, subject: string, body: string) =>
  `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(to)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
