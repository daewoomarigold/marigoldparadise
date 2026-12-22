-- One-time data fix for the already-running project — run once in the SQL
-- Editor. No schema change (growth is jsonb), so schema.sql is untouched
-- and a brand-new project doesn't need this.
--
-- Secrets used to be dropped straight into tamadex the moment a biome
-- closed. Now closing a biome only earns the secret (growth.pendingSecrets)
-- and the student's next cycle grows into it — see growth.js's
-- advanceGrowth. This takes back every secret obtained the old way and
-- re-queues it as pending, so those students get to watch it grow:
--   - removes 65/66/67 from tamadex and unlockedSecrets
--   - sets pendingSecrets to the secret of each closed biome, in the order
--     the biomes closed (1 landkid -> 65 chodracotchi, 2 waterkid -> 66
--     mermarintchi, 3 skykid -> 67 yayacorntchi — growthChart.json)
--   - resets display_tama_id to 'current' if it was pinned to a secret
--
-- Run AFTER the new growth.js is deployed (the old code would hand the
-- secret straight back out on the next biome close), but before anyone has
-- raised a secret under the new code — this assumes every secret currently
-- in a tamadex came from the old instant award.
--
-- Step 1 (optional) — preview who's affected:
--
--   select s.name, s.display_tama_id, s.growth->'closedBiomes' as closed_biomes,
--          s.growth->'unlockedSecrets' as unlocked_secrets
--   from public.students s
--   where jsonb_array_length(coalesce(s.growth->'closedBiomes', '[]'::jsonb)) > 0;

begin;

update public.students s
set
  growth = s.growth || jsonb_build_object(
    'tamadex', (
      select coalesce(jsonb_agg(e order by o), '[]'::jsonb)
      from jsonb_array_elements(coalesce(s.growth->'tamadex', '[]'::jsonb)) with ordinality as t(e, o)
      where e not in ('65'::jsonb, '66'::jsonb, '67'::jsonb)
    ),
    'unlockedSecrets', '[]'::jsonb,
    'pendingSecrets', (
      select coalesce(jsonb_agg(case b when '1'::jsonb then 65 when '2'::jsonb then 66 when '3'::jsonb then 67 end order by o), '[]'::jsonb)
      from jsonb_array_elements(s.growth->'closedBiomes') with ordinality as t(b, o)
    )
  ),
  display_tama_id = case when s.display_tama_id in ('65', '66', '67') then 'current' else s.display_tama_id end
where jsonb_array_length(coalesce(s.growth->'closedBiomes', '[]'::jsonb)) > 0;

commit;
