// Comptes requerants.avisdoc.fr, par e-mail : relient l'e-mail d'un requérant (expertises du nouveau
// format) à son nom. Lus une fois ; liste vide si elle n'est pas lisible.
import { reqRepo } from "../req/reqRepo";
import type { CompteRequerant } from "../lib/patients";

let comptesEnCache: Promise<Map<string, CompteRequerant>> | null = null;

export function comptesRequerants(): Promise<Map<string, CompteRequerant>> {
  comptesEnCache ??= reqRepo
    .list()
    .then((l) => new Map(l.filter((r) => r.email).map((r) => [r.email.trim().toLowerCase(), { id: r.id, nom: `${r.prenom} ${r.nom}`.trim() }])))
    .catch(() => {
      comptesEnCache = null;
      return new Map();
    });
  return comptesEnCache;
}
