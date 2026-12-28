// Permanently delete ONE student account by email, so the address can sign up again (testing). Students only.
//   npm run delete:student -- someone@gmail.com            # refuses if the account has work on it
//   npm run delete:student -- someone@gmail.com --force    # deletes it with everything on it
// Uses the database in .env.local, which the live site shares.
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
const TABLES = ["sources", "evidence", "applications", "appeals", "mock_attempts", "quiz_attempts", "learning_paths"];

async function main() {
  const [arg, flag] = process.argv.slice(2);
  const email = arg?.trim().toLowerCase();
  if (!email?.includes("@")) throw new Error("Usage: npm run delete:student -- someone@gmail.com [--force]");
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const { audit } = await import("@/lib/audit");
  const db = createAdminClient();

  let id: string | undefined;
  for (let page = 1; !id; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(error.message);
    id = data.users.find((u) => u.email?.toLowerCase() === email)?.id;
    if (data.users.length < 1000) break;
  }
  if (id) {
    const { data: p, error } = await db.from("profiles").select("role, college_id").eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    if (p && p.role !== "student") throw new Error(`${email} is a ${p.role} account, not a student. Nothing deleted.`);
    const counts = await Promise.all(TABLES.map(async (t) => {
      const { count, error: cErr } = await db.from(t).select("*", { count: "exact", head: true }).eq("student_id", id);
      if (cErr) throw new Error(`${t}: ${cErr.message}`);
      return [t, count ?? 0] as const;
    }));
    const held = counts.filter(([, n]) => n).map(([t, n]) => `${n} ${t}`).join(", ");
    if (held && flag !== "--force") throw new Error(`${email} has ${held}. Nothing deleted. Add --force to delete it all.`);
    const { error: dErr } = await db.auth.admin.deleteUser(id); // cascades to profiles → students
    if (dErr) throw new Error(dErr.message);
    await audit({ collegeId: p?.college_id ?? null, actorId: null, actorType: "system", action: "student_deleted", entity: "students", entityId: id, payload: { via: "scripts/delete-student" } });
    console.log(`Deleted ${email}${held ? ` (with ${held})` : ""}.`);
  } else console.log(`No account for ${email}.`);
  // Forget its code requests too, or repeated tests hit the 5-codes-an-hour limit.
  const { error } = await db.from("rate_limits").delete().in("key", ["code", "codes", "tries"].map((k) => `signup:${k}:${email}`));
  if (error) throw new Error(error.message);
  console.log("It can sign up again now.");
}

main().then(() => process.exit(0), (e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
