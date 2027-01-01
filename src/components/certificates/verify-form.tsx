import { Search } from "lucide-react";
import { inputClass } from "@/components/ui/styles";
import { buttonClass } from "@/components/ui/primitives";

/** JavaScript gerektirmeyen GET formu: /belge?no=… → /belge/<numara> */
export function VerifyForm({ defaultValue }: { defaultValue?: string }) {
  return (
    <form action="/belge" method="get" className="flex flex-wrap items-end gap-3">
      <label className="block min-w-60 flex-1 text-sm font-medium">Belge numarası
        <input name="no" defaultValue={defaultValue} required maxLength={60} autoComplete="off" spellCheck={false} placeholder="BGJ27-XXXX-XXXX-XXXX" className={`${inputClass} mt-1.5 font-mono uppercase`} />
      </label>
      <button className={buttonClass("primary", "md")}><Search className="size-4" aria-hidden /> Doğrula</button>
    </form>
  );
}
