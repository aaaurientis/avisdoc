import { describe, expect, it } from "vitest";
import { ajouterNombrePhotos } from "../../../supabase/functions/_shared/extraction-expertises";

const texte = (m: Uint8Array[]) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(new Uint8Array(m.flatMap((x) => [...x])));

describe("CSV téléchargé : colonne « Nombre de photos »", () => {
  it("ajoute le nombre de files.N.URL non vides, sans rien changer d'autre", () => {
    const csv = '﻿"ID";"files.0.URL";"files.0.BodyPart";"files.1.URL";"Texte"\r\n"1";"https://a";"dos";"https://b";"ligne\r\nsur deux"\r\n"2";"";"";"";"x"\r\n\r\n"3";"https://c";"";"";""';
    const sortie = texte(ajouterNombrePhotos(new TextEncoder().encode(csv)));
    expect(sortie).toBe(
      '﻿"ID";"files.0.URL";"files.0.BodyPart";"files.1.URL";"Texte";"Nombre de photos"\r\n"1";"https://a";"dos";"https://b";"ligne\r\nsur deux";2\r\n"2";"";"";"";"x";0\r\n\r\n"3";"https://c";"";"";"";1',
    );
  });
  it("laisse tel quel un fichier sans photos", () => {
    const o = new TextEncoder().encode("a,b\n1,2\n");
    expect(ajouterNombrePhotos(o)).toEqual([o]);
  });
});
