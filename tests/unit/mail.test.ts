import { describe, expect, it } from "vitest";
import { fill, gmailCompose, mergeDraft, undeliverable } from "@/lib/engines/mail-text";

describe("mail helpers", () => {
  it("fills placeholders, HTML-escaped in bodies, raw in subjects; unknown → empty", () => {
    expect(fill("<p>Hi {{company}} {{nope}}</p>", { company: "A&B <x>" })).toBe("<p>Hi A&#38;B &#60;x&#62; </p>");
    expect(fill("{{company}} at {{college}}", { company: "A&B", college: "SIE" }, false)).toBe("A&B at SIE");
  });
  it("never delivers to reserved demo domains", () => {
    expect(["rahul@sie.demo", "x@y.invalid", "a@b.test", "c@example.com"].every(undeliverable)).toBe(true);
    expect(undeliverable("hr@acme.in")).toBe(false);
  });
  it("merges a company draft: tolerant of case and spaces, unescaped, reports blanks and typos", () => {
    const d = mergeDraft({ subject: "Hiring at {{ Company }}", body: "Dear {{contact_name}},\n{{sector}} {{compnay}}" }, { company: "A&B", contact_name: "Asha", sector: null });
    expect(d.subject).toBe("Hiring at A&B");
    expect(d.body).toBe("Dear Asha,\n ");
    expect(d.missing).toEqual(["sector", "compnay"]);
  });
  it("builds a Gmail compose link that survives &, + and new lines", () => {
    const u = new URL(gmailCompose("hr+campus@acme.in", "A&B", "Hi,\n100% + more"));
    expect([u.searchParams.get("to"), u.searchParams.get("su"), u.searchParams.get("body")]).toEqual(["hr+campus@acme.in", "A&B", "Hi,\n100% + more"]);
  });
});
