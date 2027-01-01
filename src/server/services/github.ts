import "server-only";

export type GithubSummary = {
  login: string; name: string | null; publicRepos: number; followers: number; createdAt: string;
  topLanguages: string[]; recentRepos: { name: string; stars: number; language: string | null }[];
};

const LOGIN = /^https:\/\/(?:www\.)?github\.com\/([A-Za-z0-9-]{1,39})\/?$/;

async function gh<T>(path: string): Promise<T | null> {
  const res = await fetch(`https://api.github.com${path}`, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "gamejam-platform" },
    signal: AbortSignal.timeout(4000), // yavaş cevap sayfayı bekletmesin
    next: { revalidate: 3600 }, // saatlik önbellek: hız sınırına takılmamak için
  });
  return res.ok ? ((await res.json()) as T) : null;
}

/**
 * GitHub profil özeti (değerlendirmeye yardımcı bilgi).
 * Harici servis kesintisi, zaman aşımı veya hız sınırı durumunda `null` döner;
 * sayfa GitHub olmadan da çalışmaya devam eder (kabul testi 21).
 * Yalnızca doğrulanmış github.com/<kullanıcı> adresinden kullanıcı adı alınır (SSRF engeli).
 */
export async function fetchGithubSummary(profileUrl: string | null): Promise<GithubSummary | null> {
  const login = profileUrl?.match(LOGIN)?.[1];
  if (!login) return null;
  try {
    const [user, repos] = await Promise.all([
      gh<{ login: string; name: string | null; public_repos: number; followers: number; created_at: string }>(`/users/${login}`),
      gh<{ name: string; stargazers_count: number; language: string | null; fork: boolean }[]>(`/users/${login}/repos?sort=pushed&per_page=30`),
    ]);
    if (!user) return null;
    const own = (repos ?? []).filter((r) => !r.fork);
    const langCount = new Map<string, number>();
    for (const r of own) if (r.language) langCount.set(r.language, (langCount.get(r.language) ?? 0) + 1);
    return {
      login: user.login, name: user.name, publicRepos: user.public_repos, followers: user.followers, createdAt: user.created_at,
      topLanguages: [...langCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([l]) => l),
      recentRepos: own.slice(0, 4).map((r) => ({ name: r.name, stars: r.stargazers_count, language: r.language })),
    };
  } catch {
    return null;
  }
}
