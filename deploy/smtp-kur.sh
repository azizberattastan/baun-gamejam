#!/usr/bin/env bash
# Canlı ortamın e-posta (SMTP) ayarını kurar. Sunucuda, depo kökünden çalıştırılır:
#
#   bash deploy/smtp-kur.sh
#
# Şifre dışındaki yanıtlar seçenekle de verilebilir (şifre her zaman klavyeden sorulur):
#
#   bash deploy/smtp-kur.sh --gmail adres@gmail.com     # Gmail ayarları; deneme iletisi aynı adrese gider
#   bash deploy/smtp-kur.sh --sunucu smtp.ornek.com --port 465 --kullanici posta@ornek.com --deneme ben@ornek.com
#
# - Bilgiler klavyeden sorulur; şifre ekranda görünmez, kabuk geçmişine ve sohbet kayıtlarına düşmez.
# - Önce SMTP sunucusuna giriş denenir; giriş başarısızsa hiçbir şey değiştirilmez.
# - Başarılıysa deploy/.env güncellenir (izinler 600), uygulama yeni ayarla yeniden başlatılır
#   ve istenirse bir deneme iletisi gönderilir.
set -euo pipefail
cd "$(dirname "$0")/.."

ENV_FILE=deploy/.env
COMPOSE=(docker compose -f deploy/compose.yml --env-file "$ENV_FILE")
[ -f "$ENV_FILE" ] || { echo "Hata: $ENV_FILE bulunamadı (önce kurulum belgesindeki adımları uygulayın)."; exit 1; }
[ -t 0 ] || { echo "Hata: bu betik etkileşimli çalışır; bir terminalden başlatın."; exit 1; }

OPT_HOST=""; OPT_PORT=""; OPT_USER=""; OPT_NAME=""; OPT_FROM=""; OPT_TEST=""
need() { [ $# -ge 2 ] && [ -n "$2" ] || { echo "Hata: $1 seçeneği bir değer ister."; exit 1; }; }
while [ $# -gt 0 ]; do
  case "$1" in
    --gmail) need "$@"; OPT_HOST=smtp.gmail.com; OPT_PORT=587; OPT_USER=$2; OPT_FROM=$2; OPT_TEST=$2; OPT_NAME=${OPT_NAME:-BAÜN Game Jam}; shift 2 ;;
    --sunucu) need "$@"; OPT_HOST=$2; shift 2 ;;
    --port) need "$@"; OPT_PORT=$2; shift 2 ;;
    --kullanici) need "$@"; OPT_USER=$2; shift 2 ;;
    --gonderen-adi) need "$@"; OPT_NAME=$2; shift 2 ;;
    --deneme) need "$@"; OPT_TEST=$2; shift 2 ;;
    *) echo "Hata: bilinmeyen seçenek: $1"; exit 1 ;;
  esac
done

ask() { # ask "Soru" "varsayılan"
  local answer
  read -rp "$1${2:+ [$2]}: " answer
  printf '%s' "${answer:-${2:-}}"
}
pick() { # pick "Soru" "varsayılan" "seçenekle verilen değer": değer verildiyse sormaz
  if [ -n "${3:-}" ]; then echo "$1: $3" >&2; printf '%s' "$3"; else ask "$1" "${2:-}"; fi
}
deny_unsafe() { # .env dosyasında tek tırnak içinde yazılacak değerler
  case "$2" in *"'"*|*$'\n'*|*$'\r'*) echo "Hata: $1 tek tırnak ya da satır sonu içeremez."; exit 1 ;; esac
}

echo "== E-posta (SMTP) kurulumu =="
echo "Gmail için: hesapta 2 adımlı doğrulama açık olmalı; şifre olarak 16 harfli 'uygulama şifresi' girilir."
echo
HOST=$(pick "SMTP sunucusu" "smtp.gmail.com" "$OPT_HOST")
PORT=$(pick "Port (587: STARTTLS, 465: TLS)" "587" "$OPT_PORT")
USER_NAME=$(pick "Kullanıcı adı (e-posta adresi)" "" "$OPT_USER")
read -rsp "Şifre (yazarken görünmez): " PASS; echo
FROM_NAME=$(pick "Gönderen adı" "BAÜN Game Jam" "$OPT_NAME")
FROM_ADDR=$(pick "Gönderen adresi" "$USER_NAME" "$OPT_FROM")
TEST_TO=$(pick "Deneme iletisi gönderilecek adres (boş: gönderme)" "" "$OPT_TEST")

case "$PORT" in ''|*[!0-9]*) echo "Hata: port sayı olmalı."; exit 1 ;; esac
[ -n "$USER_NAME" ] && [ -n "$PASS" ] && [ -n "$FROM_ADDR" ] || { echo "Hata: kullanıcı adı, şifre ve gönderen adresi boş olamaz."; exit 1; }
# Gmail uygulama şifresi dört harfli gruplar halinde gösterilir; boşluklar şifrenin parçası değildir.
[ "$HOST" = "smtp.gmail.com" ] && PASS=${PASS// /}
FROM="$FROM_NAME <$FROM_ADDR>"
for pair in "sunucu:$HOST" "kullanıcı adı:$USER_NAME" "şifre:$PASS" "gönderen:$FROM"; do deny_unsafe "${pair%%:*}" "${pair#*:}"; done

APP=$("${COMPOSE[@]}" ps -q app)
[ -n "$APP" ] || { echo "Hata: uygulama kapsayıcısı çalışmıyor."; exit 1; }

# Değerler komut satırına yazılmaz: ortam değişkeni olarak aktarılır (süreç listesinde görünmez).
smtp_node() {
  K_HOST=$HOST K_PORT=$PORT K_USER=$USER_NAME K_PASS=$PASS K_FROM=$FROM K_TO=${1:-} K_URL=${2:-} \
    docker exec -e K_HOST -e K_PORT -e K_USER -e K_PASS -e K_FROM -e K_TO -e K_URL "$APP" node -e '
      const nodemailer = require("nodemailer");
      const e = process.env;
      const t = nodemailer.createTransport({ host: e.K_HOST, port: Number(e.K_PORT), secure: Number(e.K_PORT) === 465, auth: { user: e.K_USER, pass: e.K_PASS } });
      (async () => {
        await t.verify();
        if (!e.K_TO) return console.log("giris-tamam");
        const info = await t.sendMail({ from: e.K_FROM, to: e.K_TO, subject: "BAUN Game Jam - SMTP deneme iletisi", text: "Bu ileti, canli sitenin e-posta ayari kurulurken gonderilen deneme iletisidir.\n" + e.K_URL });
        console.log("gonderildi " + (info.response || ""));
      })().catch((err) => { console.error("SMTP hatasi: " + err.message); process.exit(1); });
    ' </dev/null
}

echo
echo "SMTP sunucusuna giriş deneniyor..."
if ! smtp_node; then
  echo
  echo "Giriş başarısız: hiçbir ayar değiştirilmedi."
  echo "Gmail'de en sık neden: normal hesap şifresi girilmesi. 'Uygulama şifresi' üretip onu girin."
  exit 1
fi

# deploy/.env: eski SMTP satırları atılır, yenileri eklenir; dosya baştan sona 600 izinle yazılır.
umask 077
TMP=$(mktemp "$ENV_FILE.XXXXXX")
trap 'rm -f "$TMP"' EXIT
grep -v '^SMTP_' "$ENV_FILE" > "$TMP" || true
{
  printf "SMTP_HOST='%s'\n" "$HOST"
  printf "SMTP_PORT=%s\n" "$PORT"
  printf "SMTP_USER='%s'\n" "$USER_NAME"
  printf "SMTP_PASS='%s'\n" "$PASS"
  printf "SMTP_FROM='%s'\n" "$FROM"
} >> "$TMP"
mv "$TMP" "$ENV_FILE"
trap - EXIT
echo "Ayar $ENV_FILE dosyasına yazıldı."

echo "Uygulama yeni ayarla yeniden başlatılıyor..."
"${COMPOSE[@]}" up -d app >/dev/null 2>&1
APP=$("${COMPOSE[@]}" ps -q app)
for _ in $(seq 1 60); do
  [ "$(docker inspect -f '{{.State.Health.Status}}' "$APP" 2>/dev/null)" = "healthy" ] && break
  sleep 2
done
[ "$(docker inspect -f '{{.State.Health.Status}}' "$APP")" = "healthy" ] || { echo "Uyarı: uygulama sağlık denetimini geçmedi; 'docker logs $APP' ile bakın."; exit 1; }
[ "$(docker exec "$APP" printenv SMTP_HOST </dev/null)" = "$HOST" ] || { echo "Uyarı: uygulama yeni SMTP ayarını görmüyor."; exit 1; }
echo "Uygulama çalışıyor ve SMTP ayarını görüyor."

if [ -n "$TEST_TO" ]; then
  echo "Deneme iletisi $TEST_TO adresine gönderiliyor..."
  smtp_node "$TEST_TO" "$(docker exec "$APP" printenv APP_URL </dev/null)" || { echo "Deneme iletisi gönderilemedi (ayar kayıtlı kaldı)."; exit 1; }
  echo "Gelen kutusunu (ve spam klasörünü) kontrol edin."
fi
echo "Bitti."
