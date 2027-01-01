import Link from "next/link";
import { RETENTION_KEYS, RETENTION_META } from "@/lib/account-rules";
import { getRetention } from "@/server/services/system";

export const metadata = { title: "Kişisel verilerin korunması" };
export const dynamic = "force-dynamic";

/** Aydınlatma metni. Saklama süreleri sabit yazılmaz; yönetim panelindeki güncel ayardan okunur. */
export default async function KvkkPage() {
  const policy = await getRetention();
  return (
    <article className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
      <p className="pixel-label text-accent">KVKK</p>
      <h1 className="mt-3 font-display text-4xl font-bold">Aydınlatma metni</h1>
      <div className="mt-8 space-y-8 leading-relaxed text-muted">
        <section>
          <h2 className="font-display text-xl text-fg">Hangi verileri, neden işliyoruz?</h2>
          <p className="mt-2">
            Bu platform, Balıkesir Üniversitesi oyun geliştirme kampı ve Game Jam etkinliklerinin yürütülmesi amacıyla ad-soyad, öğrenci
            numarası, iletişim bilgileri, akademik bilgiler (fakülte, bölüm, sınıf, not ortalaması) ve transkript gibi kişisel verileri işler.
            Eğitmenler için ek olarak eğitim süreleri ve hakediş tutarları tutulur.
          </p>
        </section>
        <section>
          <h2 className="font-display text-xl text-fg">Kimler görebilir?</h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5">
            <li>Transkript, iletişim bilgileri ve başvuru metinleri yalnızca ilgili etkinliğin organizatörlerince görüntülenebilir; her görüntüleme kayda geçer.</li>
            <li>Ücret ve hakediş bilgilerini yalnızca ilgili kişi ve etkinliğin organizatörleri görür.</li>
            <li>Herkese açık sayfalarda ve arşivde öğrenci numarası, iletişim, not ve devam bilgisi yayımlanmaz; takım listelerinde ad ve soyadın baş harfi görünür.</li>
            <li>Paylaştığın fotoğraf ve videonun herkese açık mı yoksa yalnızca etkinlik katılımcılarına mı görüneceğini sen seçersin. Fotoğraflardaki konum bilgisi yüklenirken silinir.</li>
          </ul>
        </section>
        <section>
          <h2 className="font-display text-xl text-fg">Ne kadar süre saklanır?</h2>
          <p className="mt-2">Süresi dolan veri her gün çalışan bir temizlik işiyle otomatik silinir:</p>
          <dl className="mt-3 divide-y divide-line rounded-xl border border-line bg-surface">
            {RETENTION_KEYS.map((k) => (
              <div key={k} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3">
                <dt className="text-fg">{RETENTION_META[k].label}</dt>
                <dd className="text-sm">{k === "transcriptDays" ? `etkinlik arşivlendikten ${policy[k]} gün sonra` : `${policy[k]} gün`}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-sm">Başvuru kaydının kendisi (kategori, puan, karar) ve verilmiş belgeler, etkinlik arşivinin ve belge doğrulamanın bütünlüğü için saklanır.</p>
        </section>
        <section>
          <h2 className="font-display text-xl text-fg">Verilerimi nasıl silerim?</h2>
          <p className="mt-2">
            Giriş yaptıktan sonra <Link href="/panel/hesap" className="font-medium text-primary underline-offset-4 hover:underline">Hesap &amp; güvenlik</Link> sayfasındaki
            &quot;Verilerim&quot; bölümünden hesabını ve kişisel verilerini kalıcı olarak silebilirsin. Silme işlemi adını, e-postanı, telefonunu, öğrenci
            numaranı, transkriptlerini, başvuru metinlerini, paylaşımlarını ve yorumlarını kaldırır. Süren bir etkinlikte görevin ya da ödenmemiş
            hakedişin varsa önce bunların tamamlanması gerekir. Hesabına erişemiyorsan etkinlik iletişim adresine yazarak silme talebinde bulunabilirsin.
          </p>
        </section>
        <p className="text-sm">Not: Bu metin ders projesi kapsamında hazırlanmış örnek bir metindir; platformdaki tüm kişi verileri sentetiktir.</p>
      </div>
    </article>
  );
}
