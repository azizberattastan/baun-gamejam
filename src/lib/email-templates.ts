/**
 * E-posta şablonlarının varsayılanları. Yönetim panelinden değiştirilen şablonlar veritabanında
 * tutulur; kayıt yoksa buradaki metin kullanılır. `scope`:
 *   system — hesap işlemleri (yalnızca sistem yöneticisi, tüm site için değiştirir)
 *   event  — etkinlikle ilgili e-postalar (organizatör kendi etkinliği için değiştirebilir)
 */
import type { TemplateShape } from "./notify-rules";

export type TemplateDef = TemplateShape & {
  key: string;
  label: string;
  description: string;
  scope: "system" | "event";
  subject: string;
  body: string;
  /** Ön izlemede kullanılan örnek değerler */
  sample: Record<string, string>;
};

const AD = "Alıcının adı";
const ETKINLIK = "Etkinliğin adı";
const LINK = "Bağlantı";
const S = { ad: "Deniz", etkinlik: "BAÜN Game Jam 2027", link: "https://ornek.edu.tr/panel" };

function def(d: Omit<TemplateDef, "sample"> & { sample?: Record<string, string> }): TemplateDef {
  return { ...d, sample: { ...S, ...d.sample } };
}

export const EMAIL_TEMPLATES = [
  def({
    key: "email_verify", scope: "system", label: "E-posta doğrulama", description: "Kayıt olan kullanıcıya gönderilen doğrulama bağlantısı.",
    variables: { ad: AD, link: "Doğrulama bağlantısı (24 saat geçerli)" }, required: ["link"],
    subject: "BAÜN Game Jam — e-posta doğrulama",
    body: "Merhaba {{ad}},\n\nHesabını etkinleştirmek için 24 saat içinde bu bağlantıya tıkla:\n{{link}}\n\nBu isteği sen yapmadıysan bu e-postayı yok sayabilirsin.",
  }),
  def({
    key: "password_reset", scope: "system", label: "Şifre sıfırlama", description: "Şifresini unutan kullanıcıya gönderilen tek kullanımlık bağlantı.",
    variables: { ad: AD, link: "Sıfırlama bağlantısı (30 dakika geçerli, tek kullanımlık)" }, required: ["link"],
    subject: "BAÜN Game Jam — şifre sıfırlama",
    body: "Merhaba {{ad}},\n\nŞifreni sıfırlamak için 30 dakika içinde bu bağlantıyı kullan (tek kullanımlıktır):\n{{link}}",
  }),
  def({
    key: "activation", scope: "event", label: "Ekip daveti (yeni hesap)", description: "Ekibe eklenen ve hesabı olmayan kişiye gönderilen etkinleştirme bağlantısı.",
    variables: { ad: AD, etkinlik: ETKINLIK, link: "Etkinleştirme bağlantısı (72 saat geçerli, tek kullanımlık)" }, required: ["link"],
    subject: "{{etkinlik}} ekibine eklendin — hesabını etkinleştir",
    body: "Merhaba {{ad}},\n\n{{etkinlik}} ekibine eklendin. Hesabını etkinleştirip şifreni belirlemek için 72 saat içinde bu tek kullanımlık bağlantıyı aç:\n{{link}}",
  }),
  def({
    key: "member_added", scope: "event", label: "Ekip daveti (mevcut hesap)", description: "Hesabı olan kişiye etkinlikte yeni rol verildiğinde.",
    variables: { ad: AD, etkinlik: ETKINLIK, link: LINK }, required: [],
    subject: "{{etkinlik}} ekibine eklendin",
    body: "Merhaba {{ad}},\n\n{{etkinlik}} etkinliğinde yeni bir rolün var. Panelinden görebilirsin:\n{{link}}",
  }),
  def({
    key: "application_received", scope: "event", label: "Başvuru alındı", description: "Başvurusunu ilk kez gönderen adaya.",
    variables: { ad: AD, etkinlik: ETKINLIK, link: LINK }, required: [],
    subject: "{{etkinlik}} başvurunuz alındı",
    body: "Merhaba {{ad}},\n\n{{etkinlik}} başvurunuz bize ulaştı. Başvuru süresi bitene kadar bilgilerini güncelleyebilir, sonucu buradan takip edebilirsin:\n{{link}}\n\nİyi oyunlar!",
  }),
  def({
    key: "application_accepted", scope: "event", label: "Başvuru sonucu: kabul", description: "Kabul edilen adaya; katılım onayı son tarihini içerir.",
    variables: { ad: AD, etkinlik: ETKINLIK, son_tarih: "Katılım onayı için son tarih", link: LINK }, required: ["son_tarih"],
    subject: "{{etkinlik}} başvuru sonucun",
    body: "Tebrikler {{ad}}! {{etkinlik}} için kabul edildin.\n\nYerini kesinleştirmek için {{son_tarih}} tarihine kadar katılımını onaylamalısın:\n{{link}}\n\nSüre içinde onaylamazsan yerin yedek listedeki adaya geçer.",
    sample: { son_tarih: "20 Ocak 2027 23:59" },
  }),
  def({
    key: "application_waitlisted", scope: "event", label: "Başvuru sonucu: yedek", description: "Yedek listeye alınan adaya.",
    variables: { ad: AD, etkinlik: ETKINLIK }, required: [],
    subject: "{{etkinlik}} başvuru sonucun",
    body: "Merhaba {{ad}},\n\n{{etkinlik}} başvurun yedek listeye alındı. Bir yer açılırsa sana e-postayla haber vereceğiz.",
  }),
  def({
    key: "application_rejected", scope: "event", label: "Başvuru sonucu: ret", description: "Başvurusu kabul edilemeyen adaya.",
    variables: { ad: AD, etkinlik: ETKINLIK }, required: [],
    subject: "{{etkinlik}} başvuru sonucun",
    body: "Merhaba {{ad}},\n\n{{etkinlik}} başvurun bu dönem kabul edilemedi. İlgin için teşekkür ederiz; sonraki etkinlikte başvurun öncelikli değerlendirilecek.",
  }),
  def({
    key: "team_assigned", scope: "event", label: "Takımlar açıklandı", description: "Takımlar oluşturulduğunda katılımcılara.",
    variables: { ad: AD, etkinlik: ETKINLIK, link: LINK }, required: [],
    subject: "{{etkinlik}}: takımın belli oldu",
    body: "Merhaba {{ad}},\n\n{{etkinlik}} için takımlar oluşturuldu. Takımını, takım arkadaşlarını ve yaratıcı girdilerini panelinden görebilirsin:\n{{link}}",
  }),
  def({
    key: "training_changed", scope: "event", label: "Program değişikliği", description: "Bir eğitimin zamanı ya da konumu değiştiğinde.",
    variables: { ad: AD, egitim: "Eğitimin adı", zaman: "Yeni zaman", konum: "Konum", link: LINK }, required: [],
    subject: "Program değişikliği: {{egitim}}",
    body: "Merhaba {{ad}},\n\n\"{{egitim}}\" eğitiminin programı güncellendi.\nYeni zaman: {{zaman}}\nKonum: {{konum}}\n\nAyrıntılar: {{link}}",
    sample: { egitim: "Unity'ye Giriş", zaman: "3 Şubat 2027 10:00", konum: "Lab 204" },
  }),
  def({
    key: "jam_extended", scope: "event", label: "Teslim süresi uzatıldı", description: "Organizatör teslim süresini uzattığında takım üyelerine.",
    variables: { ad: AD, etkinlik: ETKINLIK, yeni_bitis: "Yeni teslim bitişi", gerekce: "Uzatma gerekçesi" }, required: ["yeni_bitis"],
    subject: "{{etkinlik}}: teslim süresi uzatıldı",
    body: "Merhaba {{ad}},\n\nTeslim süresi {{yeni_bitis}} tarihine uzatıldı.\nGerekçe: {{gerekce}}",
    sample: { yeni_bitis: "17 Şubat 2027 20:00", gerekce: "Elektrik kesintisi" },
  }),
  def({
    key: "support_opened", scope: "event", label: "Yeni destek talebi", description: "Bir takım destek istediğinde eğitmenlere.",
    variables: { ad: AD, takim: "Takımın adı", konu: "Talebin konusu", link: LINK }, required: [],
    subject: "Destek talebi: {{konu}}",
    body: "Merhaba {{ad}},\n\n{{takim}} takımı destek istiyor: \"{{konu}}\".\n\nTalebi görüntüle: {{link}}",
    sample: { takim: "Piksel Korsanları", konu: "Çarpışma algılanmıyor" },
  }),
  def({
    key: "jury_reopen", scope: "event", label: "Değerlendirme yeniden açıldı", description: "Organizatör onaylı bir jüri değerlendirmesini yeniden açtığında.",
    variables: { ad: AD, oyun: "Oyunun adı", gerekce: "Yeniden açma gerekçesi", link: LINK }, required: [],
    subject: "Değerlendirmeniz yeniden açıldı: {{oyun}}",
    body: "Merhaba {{ad}},\n\n\"{{oyun}}\" için onayladığınız değerlendirme organizatör tarafından yeniden açıldı.\nGerekçe: {{gerekce}}\n\nDüzenleyip yeniden onaylamak için: {{link}}",
    sample: { oyun: "Tek Tuşla Uzay", gerekce: "Geri bildirim güncellenecek" },
  }),
  def({
    key: "announcement", scope: "event", label: "Duyuru", description: "E-postayla da gönderilen duyurular için çerçeve.",
    variables: { ad: AD, etkinlik: ETKINLIK, baslik: "Duyurunun başlığı", metin: "Duyurunun metni", link: LINK }, required: ["metin"],
    subject: "{{etkinlik}}: {{baslik}}",
    body: "Merhaba {{ad}},\n\n{{metin}}\n\nTüm duyurular: {{link}}",
    sample: { baslik: "Açılış töreni saati", metin: "Açılış töreni Cuma 18:00'de A Blok konferans salonunda." },
  }),
  def({
    key: "reminder_application", scope: "event", label: "Hatırlatma: başvuru son günü", description: "Başvurular kapanmadan önce, henüz başvurmamış hesaplara.",
    variables: { ad: AD, etkinlik: ETKINLIK, son_tarih: "Başvuru bitişi", link: LINK }, required: [],
    subject: "{{etkinlik}}: başvurular kapanıyor",
    body: "Merhaba {{ad}},\n\n{{etkinlik}} başvuruları {{son_tarih}} tarihinde kapanıyor. Henüz başvurmadıysan:\n{{link}}",
    sample: { son_tarih: "14 Ocak 2027 23:00" },
  }),
  def({
    key: "reminder_confirmation", scope: "event", label: "Hatırlatma: katılım onayı", description: "Onay süresi dolmadan önce, katılımını onaylamamış adaylara.",
    variables: { ad: AD, etkinlik: ETKINLIK, son_tarih: "Onay için son tarih", link: LINK }, required: [],
    subject: "{{etkinlik}}: katılımını onaylamayı unutma",
    body: "Merhaba {{ad}},\n\n{{etkinlik}} için kabul edildin ama katılımını henüz onaylamadın. Son tarih: {{son_tarih}}.\nOnaylamazsan yerin yedek adaya geçer:\n{{link}}",
    sample: { son_tarih: "20 Ocak 2027 23:59" },
  }),
  def({
    key: "reminder_training", scope: "event", label: "Hatırlatma: eğitim", description: "Eğitim başlamadan önce katılımcılara ve eğitmenlere.",
    variables: { ad: AD, egitim: "Eğitimin adı", zaman: "Başlangıç zamanı", konum: "Konum", link: LINK }, required: [],
    subject: "Yaklaşan eğitim: {{egitim}}",
    body: "Merhaba {{ad}},\n\n\"{{egitim}}\" eğitimi {{zaman}} tarihinde başlıyor.\nKonum: {{konum}}\n\nAyrıntılar ve materyaller: {{link}}",
    sample: { egitim: "Unity'ye Giriş", zaman: "3 Şubat 2027 10:00", konum: "Lab 204" },
  }),
  def({
    key: "reminder_submission", scope: "event", label: "Hatırlatma: oyun teslimi", description: "Teslim süresi dolmadan önce takım üyelerine.",
    variables: { ad: AD, etkinlik: ETKINLIK, takim: "Takımın adı", son_tarih: "Teslim bitişi", durum: "Takımın teslim durumu", link: LINK }, required: [],
    subject: "{{etkinlik}}: teslim süresi doluyor",
    body: "Merhaba {{ad}},\n\n{{etkinlik}} teslim süresi {{son_tarih}} tarihinde doluyor.\n{{takim}} takımının durumu: {{durum}}\n\nTeslim sayfası: {{link}}",
    sample: { takim: "Piksel Korsanları", son_tarih: "17 Şubat 2027 18:00", durum: "henüz teslim yok" },
  }),
  def({
    key: "reminder_jury", scope: "event", label: "Hatırlatma: jüri değerlendirmesi", description: "Onaylanmamış değerlendirmesi olan jüri üyelerine.",
    variables: { ad: AD, etkinlik: ETKINLIK, adet: "Bekleyen oyun sayısı", son_tarih: "Sonuç açıklama zamanı", link: LINK }, required: [],
    subject: "{{etkinlik}}: {{adet}} oyun değerlendirmenizi bekliyor",
    body: "Merhaba {{ad}},\n\n{{etkinlik}} için {{adet}} oyunun değerlendirmesi henüz onaylanmadı. Sonuçlar {{son_tarih}} tarihinde açıklanacak.\n\nDeğerlendirme paneli: {{link}}",
    sample: { adet: "3", son_tarih: "18 Şubat 2027 14:00" },
  }),
  def({
    key: "attendance_warning", scope: "event", label: "Devamsızlık uyarısı", description: "Devam oranı koşulun altına düşen ya da düşmek üzere olan katılımcıya.",
    variables: { ad: AD, etkinlik: ETKINLIK, oran: "Güncel devam oranı (%)", esik: "Gereken en düşük oran (%)", durum: "Uyarının özeti", link: LINK }, required: [],
    subject: "{{etkinlik}}: devam durumun hakkında",
    body: "Merhaba {{ad}},\n\n{{durum}}\n\nGüncel devam oranın: %{{oran}} · Gereken: %{{esik}}\n\nMazeretin varsa organizatöre bildir. Devam durumun: {{link}}",
    sample: { oran: "66.7", esik: "80", durum: "Devam oranın katılım belgesi için gereken oranın altına düştü." },
  }),
  def({
    key: "results_announced", scope: "event", label: "Sonuçlar açıklandı", description: "Sonuçlar açıklandığında katılımcılara, jüriye ve organizatörlere.",
    variables: { ad: AD, etkinlik: ETKINLIK, link: LINK }, required: [],
    subject: "{{etkinlik}}: sonuçlar açıklandı",
    body: "Merhaba {{ad}},\n\n{{etkinlik}} sonuçları açıklandı. Sıralama, ödüller ve jüri geri bildirimleri:\n{{link}}",
  }),
  def({
    key: "certificate_issued", scope: "event", label: "Belge hazır", description: "Kişiye bir katılım, teşekkür ya da ödül belgesi verildiğinde.",
    variables: { ad: AD, etkinlik: ETKINLIK, belge: "Belgenin başlığı", belge_no: "Belge numarası", link: LINK }, required: [],
    subject: "{{etkinlik}}: belgen hazır",
    body: "Merhaba {{ad}},\n\n{{etkinlik}} için \"{{belge}}\" belgen hazırlandı (belge no: {{belge_no}}).\n\nPDF olarak indirmek için: {{link}}",
    sample: { belge: "Katılım Belgesi", belge_no: "BGJ27-7K4M-9XQ2-ABCD" },
  }),
] as const satisfies readonly TemplateDef[];

export type TemplateKey = (typeof EMAIL_TEMPLATES)[number]["key"];

const BY_KEY = new Map<string, TemplateDef>(EMAIL_TEMPLATES.map((t) => [t.key, t]));
export const templateDef = (key: string): TemplateDef | undefined => BY_KEY.get(key);
