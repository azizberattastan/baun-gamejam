import { describe, expect, it } from "vitest";
import { currentPhase, nextMilestone } from "@/lib/event-phase";

const at = (day: number, hour = 12) => new Date(Date.UTC(2027, 0, day, hour));
const event = {
  applicationStart: at(1), applicationEnd: at(10), trainingStart: at(15), trainingEnd: at(20),
  jamStart: at(22), jamEnd: at(24), resultsAt: at(27),
};

describe("currentPhase", () => {
  it.each([
    [at(0), "upcoming"], [at(5), "applications"], [at(12), "review"], [at(17), "training"],
    [at(21), "training"], [at(23), "jam"], [at(25), "judging"], [at(28), "completed"],
  ] as const)("%s → %s", (now, phase) => {
    expect(currentPhase(event, now)).toBe(phase);
  });
  it("yalnızca başvuru tarihleri olan etkinlik başvuru bitince tamamlanmış sayılır", () => {
    const bare = { ...event, trainingStart: null, trainingEnd: null, jamStart: null, jamEnd: null, resultsAt: null };
    expect(currentPhase(bare, at(12))).toBe("completed");
  });
});

describe("nextMilestone", () => {
  it("sıradaki önemli anı döner", () => {
    expect(nextMilestone(event, at(5))?.at).toEqual(at(10));
    expect(nextMilestone(event, at(21))?.label).toMatch(/Game Jam/);
  });
  it("etkinlik bittiyse null döner", () => {
    expect(nextMilestone(event, at(30))).toBeNull();
  });
});
