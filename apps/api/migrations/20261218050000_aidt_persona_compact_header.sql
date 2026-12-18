-- UB-39: Compact header row for platform-seeded AIDT 3-1 Persona template on the 8-row grid:
-- header height 2 -> 1 (12.5% instead of 25%), row-1 sticky notes move to row 2 (h=3),
-- row-2 sticky notes move to row 5 (h=4). Idempotent: only updates rows still having h=2 header.
UPDATE canvas_templates
SET
  sections = (
    SELECT jsonb_agg(
      CASE
        WHEN (elem->'layout'->>'row')::int = 1 AND (elem->'layout'->>'h')::int = 2 THEN
          jsonb_set(elem, '{layout,h}', '1'::jsonb)
        WHEN (elem->'layout'->>'row')::int = 3 AND (elem->'layout'->>'h')::int = 3 THEN
          jsonb_set(elem, '{layout,row}', '2'::jsonb)
        WHEN (elem->'layout'->>'row')::int = 6 AND (elem->'layout'->>'h')::int = 3 THEN
          jsonb_set(jsonb_set(elem, '{layout,row}', '5'::jsonb), '{layout,h}', '4'::jsonb)
        ELSE elem
      END
    )
    FROM jsonb_array_elements(canvas_templates.sections) AS elem
  ),
  updated_at = NOW()
WHERE key = 'aidt-sheet-3-1'
  AND grid_rows = 8
  AND EXISTS (
    SELECT 1
    FROM jsonb_array_elements(canvas_templates.sections) AS e
    WHERE (e->'layout'->>'row')::int = 1 AND (e->'layout'->>'h')::int = 2
  );
