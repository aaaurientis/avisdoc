import { describe, expect, it } from "vitest";
import {
  codeCommuneMelodi,
  contourEncode,
  decoderAnneau,
  decoderContour,
  encoderAnneau,
  profilsRecensement,
  revenusMedians,
  simplifier,
  urlMelodi,
  type Point,
} from "../../../supabase/functions/_shared/communes";

describe("communes (partagé avec profil-communes)", () => {
  it("encode et décode un anneau à 1e-4 près", () => {
    const a: Point[] = [[6.3912, 45.6754], [6.4011, 45.6801], [6.3955, 45.6699], [-1.55, 47.21], [6.3912, 45.6754]];
    const d = decoderAnneau(encoderAnneau(a));
    expect(d).toHaveLength(a.length);
    d.forEach((p, i) => {
      expect(p[0]).toBeCloseTo(a[i][0], 4);
      expect(p[1]).toBeCloseTo(a[i][1], 4);
    });
  });

  it("simplifie un contour sans perdre sa forme, garde les anneaux des multipolygones", () => {
    const cercle: Point[] = Array.from({ length: 401 }, (_, i) => [Math.cos((i / 400) * 2 * Math.PI) * 0.05 + 6, Math.sin((i / 400) * 2 * Math.PI) * 0.05 + 45] as Point);
    const s = simplifier(cercle, 0.0008);
    expect(s.length).toBeLessThan(60);
    expect(s.length).toBeGreaterThan(8);
    const c = contourEncode({ type: "MultiPolygon", coordinates: [[cercle], [cercle.map(([x, y]) => [x + 1, y] as Point)]] });
    const anneaux = decoderContour(c);
    expect(anneaux).toHaveLength(2);
    expect(anneaux[1][0][0]).toBeCloseTo(7.05, 3);
    expect(contourEncode(null)).toBeNull();
  });

  it("lit les observations Melodi (recensement, Filosofi)", () => {
    expect(codeCommuneMelodi("2026-COM-73054")).toBe("73054");
    expect(codeCommuneMelodi("2026-COM-2A004")).toBe("2A004");
    expect(codeCommuneMelodi("2026-DEP-73")).toBeNull();
    const obs = (geo: string, pcs: string, v: number, annee = "2023", age = "Y_GE15") => ({
      dimensions: { GEO: geo, PCS: pcs, SEX: "_T", AGE: age, TIME_PERIOD: annee, RP_MEASURE: "POP" },
      measures: { OBS_VALUE_NIVEAU: { value: v } },
    });
    const p = profilsRecensement(
      [obs("2026-COM-73054", "6", 897.1), obs("2026-COM-73054", "_T", 6000), obs("2026-COM-73054", "6", 956, "2012"), obs("2026-COM-73054", "6", 50, "2023", "Y_GE55")],
      "2023",
    );
    expect(p.get("73054")).toEqual({ ouvriers: 897.1, pop15: 6000 });
    const r = revenusMedians(
      [
        { dimensions: { GEO: "2026-COM-73054", TIME_PERIOD: "2023", FILOSOFI_MEASURE: "MED_SL" }, measures: { OBS_VALUE_NIVEAU: { value: 27180 } } },
        { dimensions: { GEO: "2026-COM-73054", TIME_PERIOD: "2023", FILOSOFI_MEASURE: "D1_SL" }, measures: { OBS_VALUE_NIVEAU: {} } },
      ],
      "2023",
    );
    expect(r.get("73054")).toBe(27180);
    expect(urlMelodi("DS_FILOSOFI_CC", ["73054", "73011"], { FILOSOFI_MEASURE: "MED_SL" }, 60)).toBe(
      "https://api.insee.fr/melodi/data/DS_FILOSOFI_CC?GEO=COM-73054&GEO=COM-73011&FILOSOFI_MEASURE=MED_SL&maxResult=60",
    );
  });
});
