# BAÜN Game Jam — üretim imajı (tek aşama; migrasyon ve seed komutları da bu imajdan çalıştırılır)
FROM node:22-bookworm-slim

ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app

# Prisma için OpenSSL; sertifikalar dış bağlantılar (SMTP, GitHub API) için
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# Bağımlılıklar ayrı katmanda: kaynak değişince yeniden indirilmez
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci --no-audit --no-fund

COPY . .

# Derleme sırasında veritabanına bağlanılmaz (tüm sayfalar istek anında işlenir); ortam doğrulaması için
# yer tutucu adres verilir. Gerçek değerler çalışma anında ortam değişkenlerinden gelir, imaja girmez.
RUN npx prisma generate \
 && DATABASE_URL="postgresql://build:build@localhost:5432/build" npm run build

ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0

# Yüklenen dosyalar ve yedekler kalıcı birimlere yazılır; uygulama yetkisiz kullanıcıyla çalışır
RUN mkdir -p storage backups && chown -R node:node storage backups .next
USER node

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# Açılışta bekleyen migrasyonlar uygulanır, sonra sunucu başlar
CMD ["sh", "-c", "npx prisma migrate deploy && exec npx next start -p 3000"]
