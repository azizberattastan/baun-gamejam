import "server-only";
import { unstable_cache } from "next/cache";
import { pack, unpack } from "@/lib/cache-codec";
import { publicAnnouncements } from "./services/announcements";
import { getEventRecord, getFeaturedEvent, getHomeShowcase, getPlatformStats, getPublicEventBySlug, listPublicEvents, revealedJamTheme, searchArchive } from "./services/events";
import { getPublishedGame, listPublishedGames, searchPublishedGames } from "./services/jam";
import { getPublicResults, publicAwardsByGame } from "./services/jury";
import { galleryFacets, listGallery } from "./services/media";

/**
 * Herkese açık sayfaların veri önbelleği.
 *
 * Ana sayfa, etkinlik sayfası, oyun kitaplığı ve arşiv her ziyaretçiye AYNI veriyi gösterir; her istekte
 * 10–15 sorgu çalıştırmak yerine sonuç kısa süre (varsayılan 30 sn) önbellekte tutulur.
 *
 * Güvenlik ve doğruluk kuralları:
 *  - Yalnızca ziyaretçiye açık sorgular sarılır; oturuma, role ya da kişiye bağlı HİÇBİR veri burada önbelleklenmez.
 *  - Zamana bağlı görünürlük (yarışma teması, sonuçlar) için "açıklandı mı" bilgisi önbellek anahtarının parçasıdır:
 *    açıklanma anı geçtiği ilk istekte anahtar değişir ve veri veritabanından yeniden okunur — ne erken sızar ne gecikir.
 *  - Yönetim işlemleri `revalidatePath("/", "layout")` ya da `revalidateTag(PUBLIC_TAG)` ile önbelleği hemen düşürür;
 *    diğer değişiklikler en geç süre dolunca görünür.
 *  - Dosyaların (görsel, video, oyun) erişim denetimi önbellekten bağımsızdır; her istekte yeniden yapılır.
 */
export const PUBLIC_TAG = "public";
const TTL = 30;

function cachedPublic<A extends (string | number | boolean | null | undefined)[], R>(key: string, fn: (...args: A) => Promise<R>, seconds = TTL) {
  const inner = unstable_cache(async (...args: A) => pack(await fn(...args)), ["public-data", key], { revalidate: seconds, tags: [PUBLIC_TAG] });
  return async (...args: A): Promise<R> => unpack<R>(await inner(...args));
}

export const cachedFeaturedEvent = cachedPublic("featured", () => getFeaturedEvent());
export const cachedPublicEvents = cachedPublic("events", () => listPublicEvents());
export const cachedPlatformStats = cachedPublic("stats", () => getPlatformStats(), 60);
export const cachedHomeShowcase = cachedPublic("showcase", () => getHomeShowcase(), 60);
export const cachedPublicEvent = cachedPublic("event", (slug: string) => getPublicEventBySlug(slug));
export const cachedEventRecord = cachedPublic("record", (eventId: string) => getEventRecord(eventId));
export const cachedAnnouncements = cachedPublic("news", (eventId: string) => publicAnnouncements(eventId, new Date()));
export const cachedGames = cachedPublic("games", (eventId?: string) => listPublishedGames(eventId));
export const cachedGame = cachedPublic("game", (slug: string) => getPublishedGame(slug));
export const cachedGameSearch = cachedPublic("game-search", (q?: string, eventSlug?: string) => searchPublishedGames({ q, eventSlug }), 60);
export const cachedArchive = cachedPublic("archive", (q?: string, year?: number) => searchArchive({ q, year }), 60);
/** Galerinin ZİYARETÇİ görünümü (kullanıcı = null: yalnızca herkese açık, görünür paylaşımlar). Üye görünümü önbelleklenmez. */
export const cachedGalleryFacets = cachedPublic("gallery-facets", (eventId?: string) => galleryFacets(null, eventId));
export const cachedGalleryPage = cachedPublic("gallery-page", (eventId?: string, albumId?: string, year?: number, kind?: "PHOTO" | "VIDEO", page?: number) =>
  listGallery(null, { eventId, albumId, year, kind, page }));
export const cachedGalleryPreview = cachedPublic("gallery", (eventId?: string) => listGallery(null, { eventId }));

const awardsByIds = cachedPublic("awards", async (ids: string) => [...(await publicAwardsByGame(ids ? ids.split(",") : [])).entries()]);
/** Oyun kimliklerine göre açıklanmış ödüller (Map önbelleğe dizi olarak yazılır). */
export async function cachedAwards(gameIds: string[]) {
  return new Map(await awardsByIds([...gameIds].sort().join(",")));
}

const themeBy = cachedPublic("jam-theme", (eventId: string, _revealed: boolean) => revealedJamTheme(eventId));
/** Yarışma teması: açıklanma anı anahtarın parçasıdır; servis yine de zamanı kendisi denetler. */
export const cachedJamTheme = (eventId: string, themeRevealAt: Date | null, now = new Date()) =>
  themeRevealAt && themeRevealAt <= now ? themeBy(eventId, true) : Promise.resolve(null);

const resultsBy = cachedPublic("results", (eventId: string, _visible: boolean) => getPublicResults(eventId));
/** Sonuçlar: açıklanma zamanı gelmeden sorgu bile yapılmaz; geldikten sonra kısa süre önbelleklenir. */
export const cachedResults = (eventId: string, resultsAt: Date | null, now = new Date()) =>
  resultsAt && resultsAt > now ? Promise.resolve(null) : resultsBy(eventId, true);
