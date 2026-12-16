// Réglages des e-mails automatiques (table admin_mails_reglages, migration 0110), réglés dans
// Hub › Admin › E-mails automatiques. Sans réglage (ou table absente) : le comportement d'avant.

// Le client Supabase des fonctions, réduit à ce qu'on en lit.
type Lecteur = {
  from: (t: string) => {
    select: (c: string) => {
      eq: (k: string, v: string) => { maybeSingle: () => PromiseLike<{ data: { actif: boolean | null; destinataires: string[] | null } | null; error: unknown }> };
    };
  };
};

export interface ReglageMail {
  actif: boolean;
  destinataires: string[];
}

const adresse = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());

/** Le réglage d'un e-mail ; `defaut` : les destinataires écrits dans la fonction. */
export async function reglageMail(client: { from: unknown }, cle: string, defaut: string[] = []): Promise<ReglageMail> {
  try {
    const admin = client as unknown as Lecteur;
    const { data, error } = await admin.from("admin_mails_reglages").select("actif, destinataires").eq("cle", cle).maybeSingle();
    if (error || !data) return { actif: true, destinataires: defaut };
    const propres = ((data.destinataires ?? []) as string[]).map((s) => s.trim().toLowerCase()).filter(adresse);
    return { actif: data.actif !== false, destinataires: data.destinataires === null || !propres.length ? defaut : propres };
  } catch {
    return { actif: true, destinataires: defaut };
  }
}
