import { describe, expect, it } from "vitest";
import { depuisIntervalles, enIntervalles, idYoutube } from "./lecteurVideo";

describe("lecteur vidéo", () => {
  it("reconnaît les liens YouTube", () => {
    expect(idYoutube("https://youtu.be/g0_GB5XjK0E")).toBe("g0_GB5XjK0E");
    expect(idYoutube("https://youtu.be/g0_GB5XjK0E?si=abc")).toBe("g0_GB5XjK0E");
    expect(idYoutube("https://www.youtube.com/watch?v=g0_GB5XjK0E&t=3")).toBe("g0_GB5XjK0E");
    expect(idYoutube("https://www.youtube.com/embed/g0_GB5XjK0E")).toBe("g0_GB5XjK0E");
    expect(idYoutube("https://x.supabase.co/storage/v1/object/public/req-formation/v.mp4")).toBeNull();
  });
  it("compresse les secondes vues en intervalles", () => {
    const s = new Set([0, 1, 2, 5, 6, 9]);
    expect(enIntervalles(s)).toEqual([[0, 2], [5, 6], [9, 9]]);
    expect([...depuisIntervalles(enIntervalles(s))].sort((a, b) => a - b)).toEqual([0, 1, 2, 5, 6, 9]);
    expect(depuisIntervalles("n'importe quoi").size).toBe(0);
  });
});
