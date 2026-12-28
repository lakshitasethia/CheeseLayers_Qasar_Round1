import { describe, expect, it } from "vitest";
import { buildReport, codingMarks, drawAptitude, gradeAptitude, interviewMarks, isLate, type BankQ } from "@/lib/engines/mock";
import { attemptEnds, blockedUntil, quizEnds } from "@/lib/engines/mock-rules";

describe("exam rules", () => {
  const at = "2026-12-27T10:00:00.000Z";
  it("a skill quiz lasts 10 minutes", () => {
    expect(new Date(quizEnds(at)).toISOString()).toBe("2026-12-27T10:10:00.000Z");
  });
  it("unfinished attempts last 24 hours; a lock blocks for 24 hours", () => {
    expect(new Date(attemptEnds(at)).toISOString()).toBe("2026-12-28T10:00:00.000Z");
    expect(blockedUntil(null)).toBeNull();
    expect(blockedUntil(at, Date.parse("2026-12-28T09:59:59Z"))).toBe(Date.parse("2026-12-28T10:00:00Z"));
    expect(blockedUntil(at, Date.parse("2026-12-28T10:00:00Z"))).toBeNull();
  });
});

describe("marks", () => {
  it("coding: 10 × passed/total rounded to 0.5", () => {
    expect(codingMarks(8, 8)).toBe(10);
    expect(codingMarks(5, 8)).toBe(6.5); // 6.25 → 6.5
    expect(codingMarks(3, 8)).toBe(4); // 3.75 → 4
    expect(codingMarks(1, 3)).toBe(3.5); // 3.33 → 3.5
    expect(codingMarks(0, 8)).toBe(0);
    expect(codingMarks(0, 0)).toBe(0);
  });
  it("interview: rubric 0–3 → 4 marks", () => {
    expect([0, 1, 2, 3, 5, -1].map(interviewMarks)).toEqual([0, 1.33, 2.67, 4, 4, 0]);
  });
  it("late after the round limit", () => {
    const start = "2026-12-04T10:00:00Z";
    expect(isLate(start, "aptitude", new Date("2026-12-04T10:29:59Z"))).toBe(false);
    expect(isLate(start, "aptitude", new Date("2026-12-04T10:30:01Z"))).toBe(true);
    expect(isLate(start, "coding", new Date("2026-12-04T10:59:00Z"))).toBe(false);
  });
});

describe("gradeAptitude", () => {
  const keys = [
    { id: "a", topic: "quant", subtopic: "percentages", answerIndex: 1 },
    { id: "b", topic: "quant", subtopic: "percentages", answerIndex: 2 },
    { id: "c", topic: "logical", subtopic: "series", answerIndex: 0 },
    { id: "d", topic: "verbal", subtopic: "synonyms", answerIndex: 3 },
  ];
  it("scores, per-topic %, per-subtopic counts; unanswered is wrong", () => {
    const r = gradeAptitude(keys, { a: 1, b: 0, c: 0 });
    expect(r.score).toBe(2);
    expect(r.max).toBe(4);
    expect(r.byTopic).toEqual({ quant: 50, logical: 100, verbal: 0 });
    expect(r.bySubtopic.percentages).toEqual({ correct: 1, total: 2 });
    expect(r.wrong.map((w) => w.id)).toEqual(["b", "d"]);
  });
});

describe("drawAptitude", () => {
  const bank: BankQ[] = ["quant", "logical", "verbal"].flatMap((topic) =>
    Array.from({ length: 20 }, (_, i) => ({ id: `${topic}-${i}`, topic, difficulty: (i % 3) + 1 })));
  it("10 per topic, mixed difficulty, avoids the previous draw when possible", () => {
    const first = drawAptitude(bank, new Set());
    expect(first).toHaveLength(30);
    expect(new Set(first).size).toBe(30);
    for (const t of ["quant", "logical", "verbal"]) {
      const mine = bank.filter((q) => q.topic === t && first.includes(q.id));
      expect(mine).toHaveLength(10);
      expect(mine.filter((q) => q.difficulty === 1)).toHaveLength(3);
      expect(mine.filter((q) => q.difficulty === 2)).toHaveLength(5);
      expect(mine.filter((q) => q.difficulty === 3)).toHaveLength(2);
    }
    const second = drawAptitude(bank, new Set(first));
    expect(second.filter((id) => first.includes(id))).toHaveLength(0); // 20 per topic leaves room for a fresh 10
  });
});

describe("buildReport", () => {
  it("weak topics (< 60%) as skill slugs, marks-lost lines, skill scores", () => {
    const aptitude = { ...gradeAptitude([
      { id: "a", topic: "quant", subtopic: "percentages", answerIndex: 1 },
      { id: "b", topic: "logical", subtopic: "series", answerIndex: 0 },
    ], { a: 1, b: 2 }), late: false };
    const r = buildReport({
      aptitude, aptitudeMax: 2,
      coding: [{ id: "p1", title: "Two Sum", tags: ["arrays", "hashing"], passed: 5, total: 8, marks: 6.5, late: false, tests: [] }], codingCount: 2,
      interview: [{ id: "i1", topic: "docker", question: "?", score: 1, marks: 1.33, covered: [], missed: ["Explains image vs container"], feedback: "" }], interviewCount: 1,
    });
    expect(r.skillScores).toEqual({ "aptitude-quant": 100, "aptitude-logical": 0, arrays: 65, hashing: 65, docker: 33 });
    expect(r.weakTopics).toEqual(["aptitude-logical", "docker"]);
    expect(r.marksLost).toContain("Lost 1 mark on Series questions");
    expect(r.marksLost).toContain("Failed 3 hidden tests on Problem 1 (Two Sum)");
    expect(r.marksLost).toContain("1 coding problem not submitted (10 marks)");
    expect(r.marksLost.some((m) => m.startsWith("Lost 2.7 marks on Docker interview question (missed: Explains image vs container)"))).toBe(true);
    expect(r.rounds.coding).toMatchObject({ score: 6.5, max: 20 });
    expect(r.rounds.interview).toMatchObject({ score: 1.3, max: 4 });
  });
});
