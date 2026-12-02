import { describe, expect, it } from "vitest";
import type { ReqPiece } from "../../admin/req/types";
import { nbDocumentsAActualiser } from "./documents";

const p = (type: ReqPiece["type"], etat: ReqPiece["etat"], dateFin?: string) =>
  ({ id: type, type, version: 1, etat, dateFin: dateFin ?? null }) as unknown as ReqPiece;

describe("documents à actualiser", () => {
  const maintenant = new Date("2026-12-02T12:00:00").getTime();
  it("compte les documents expirés, bientôt expirés, refusés ou manquants", () => {
    expect(nbDocumentsAActualiser([
      p("rcp", "validee", "2027-12-17"),
      p("urssaf", "validee", "2027-06-01"),
      p("ordre", "validee", "2026-12-31"),
    ], maintenant)).toBe(1);
    expect(nbDocumentsAActualiser([p("rcp", "refusee"), p("urssaf", "expiree", "2026-11-01")], maintenant)).toBe(3);
    expect(nbDocumentsAActualiser([p("rcp", "deposee"), p("urssaf", "validee", "2027-06-01"), p("ordre", "validee", "2027-12-31")], maintenant)).toBe(0);
  });
});
