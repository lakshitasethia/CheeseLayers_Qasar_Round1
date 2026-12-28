import { describe, expect, it } from "vitest";
import { checkDates, myWork } from "@/lib/engines/repo-checks";

const day = (d: number, h = 10) => new Date(Date.UTC(2026, 5, d, h)).toISOString();
const range = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i + 1));

describe("commit dates vs push times", () => {
  it("pushing as you go is ok", () => {
    expect(checkDates({ commits: range(5, (i) => day(i)), pushes: range(5, (i) => day(i, 11)), logStart: day(1, 9), createdAt: day(1, 9) })).toEqual({ status: "ok", pushDays: 5 });
  });
  it("ten 'days' of commits pushed in one evening is a mismatch", () => {
    expect(checkDates({ commits: range(10, (i) => day(i)), pushes: [day(20)], logStart: day(20), createdAt: day(20) }).status).toBe("mismatch");
  });
  it("backdated commits spread over several late pushes are still a mismatch", () => {
    expect(checkDates({ commits: range(8, (i) => day(i)), pushes: [day(20), day(21), day(22)], logStart: day(20), createdAt: day(20) }).status).toBe("mismatch");
  });
  it("a weekend offline is fine", () => {
    expect(checkDates({ commits: [day(1), day(2), day(3), day(6)], pushes: [day(3, 12), day(6, 12)], logStart: day(1), createdAt: day(1) }).status).toBe("ok");
  });
  it("no push record, or one that starts after most commits, is unconfirmed, never a mismatch", () => {
    expect(checkDates({ commits: range(5, (i) => day(i)), pushes: [], logStart: null, createdAt: day(1) }).status).toBe("unconfirmed");
    expect(checkDates({ commits: range(5, (i) => day(i)), pushes: [day(25)], logStart: day(25), createdAt: "2020-01-01T00:00:00Z" }).status).toBe("unconfirmed");
  });
});

describe("only the files you changed", () => {
  const repo = { languages: { Python: 90_000, JavaScript: 200_000, PLpgSQL: 5_000 }, files: ["package.json", "ml/train.ipynb", "Dockerfile", "db/a.sql"],
    manifests: [{ path: "package.json", deps: ["react"] }, { path: "ml/requirements.txt", deps: ["scikit-learn"] }] };
  it("the ML person gets Python and scikit-learn, not JavaScript or React", () => {
    const m = myWork([{ filename: "ml/model.py", additions: 300 }, { filename: "package.json", additions: 2 }], repo);
    expect(m.languages).toEqual({ Python: 12_000 });
    expect(m.deps).toEqual(["scikit-learn"]);
  });
  it("the frontend person gets React, not scikit-learn", () => {
    const m = myWork([{ filename: "src/App.jsx", additions: 500 }], repo);
    expect(Object.keys(m.languages)).toEqual(["JavaScript"]);
    expect(m.deps).toEqual(["react"]);
  });
  it("tiny edits, generated files and other people's files don't count", () => {
    const m = myWork([{ filename: "src/App.jsx", additions: 3 }, { filename: "node_modules/x/index.js", additions: 9000 }, { filename: "db/a.sql", additions: 40 }], repo);
    expect(Object.keys(m.languages)).toEqual(["PLpgSQL"]);
    expect(m.files).toEqual(["db/a.sql"]);
    expect(m.deps).toEqual([]);
  });
});
