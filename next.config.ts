import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

// Güvenlik başlıkları (OWASP Secure Headers). Next.js satır içi betikleri için
// script-src 'unsafe-inline' gerekiyor; ileride nonce tabanlı CSP'ye geçilebilir.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // PDF kitaplığı kendi veri dosyalarını diskten okur; paketlenmeden Node modülü olarak kullanılır.
  serverExternalPackages: ["pdfkit"],
  outputFileTracingIncludes: { "/api/certificates/**": ["./assets/fonts/*.ttf"], "/api/export/report": ["./assets/fonts/*.ttf"] },
  experimental: {
    // Transkript (10 MB) + form alanları
    serverActions: { bodySizeLimit: "11mb" },
  },
  async headers() {
    return [
      {
        // /play altındaki oyun dosyaları hariç: onların başlıklarını (sandbox CSP, iframe izni) kendi rotası belirler.
        source: "/((?!play/).*)",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
          ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]),
        ],
      },
    ];
  },
};

export default nextConfig;
