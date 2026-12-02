// Dépôt d'un fichier depuis le portail : photo (appareil du téléphone) ou fichier (PDF, image).

import { useRef, type ChangeEvent } from "react";
import { Camera, Upload } from "lucide-react";
import { toast } from "sonner";

export default function Uploader({ label, busy, onFile }: { label: string; busy: boolean; onFile: (f: File) => void }) {
  const camRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (f.size > 10 * 1024 * 1024) {
      toast.error("Fichier trop volumineux (10 Mo max).");
      return;
    }
    onFile(f);
  };
  return (
    <>
      <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={pick} />
      <input ref={fileRef} type="file" accept="image/*,.pdf" hidden onChange={pick} />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => camRef.current?.click()}
          disabled={busy}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-avisdoc-teal px-4 py-2.5 text-[13.5px] font-bold text-white transition-colors disabled:opacity-60"
        >
          <Camera className="size-4" /> {busy ? "Envoi…" : "Prendre en photo"}
        </button>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          title={label}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full border-[1.5px] border-avisdoc-teal px-4 py-2.5 text-[13.5px] font-bold text-avisdoc-teal transition-colors disabled:opacity-60"
        >
          <Upload className="size-4" /> Choisir un fichier
        </button>
      </div>
    </>
  );
}
