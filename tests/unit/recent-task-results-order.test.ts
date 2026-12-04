import { describe, expect, it } from "vitest";
import { newestCompleted } from "@/components/task-knowledge/recent-task-results";

describe("newestCompleted", () => {
  it("orders by completion time, not by the order the results arrived, and keeps the first n", () => {
    const item = (id: string, completedAt: string) => ({ taskResultId: id, completedAt });
    const arrived = [item("a", "2026-12-03T09:00:00Z"), item("b", "2026-12-04T06:20:00Z"), item("c", "2026-12-04T05:10:00Z"), item("d", "2026-12-04T08:00:00+03:00")];
    // d is 05:00Z: an explicit offset is compared as an instant, not as text.
    expect(newestCompleted(arrived, 3).map((i) => i.taskResultId)).toEqual(["b", "c", "d"]);
  });
});
