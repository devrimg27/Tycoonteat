-- Part 15: district ids carry their province (kadikoy -> istanbul-kadikoy).
UPDATE "tenders" SET "district_id" = 'istanbul-' || "district_id" WHERE "district_id" IN ('kadikoy', 'uskudar', 'besiktas', 'atasehir', 'esenyurt');
