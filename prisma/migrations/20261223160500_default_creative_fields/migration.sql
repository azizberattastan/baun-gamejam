-- Veri migrasyonu: yaratıcı girdi alanı tanımlanmamış mevcut etkinliklere varsayılan alanları ekler
-- (iki kavram, iki renk, bir cümle). Alanlar sonradan yönetim panelinden değiştirilebilir.
INSERT INTO "CreativeField" ("id", "eventId", "label", "type", "sortOrder")
SELECT 'cf' || md5(random()::text || e."id" || v.ord::text), e."id", v.label, v.type::"CreativeType", v.ord
FROM "Event" e
CROSS JOIN (VALUES
  ('1. kavram', 'CONCEPT', 0),
  ('2. kavram', 'CONCEPT', 1),
  ('1. renk', 'COLOR', 2),
  ('2. renk', 'COLOR', 3),
  ('Bir cümle', 'SENTENCE', 4)
) AS v(label, type, ord)
WHERE NOT EXISTS (SELECT 1 FROM "CreativeField" f WHERE f."eventId" = e."id");
