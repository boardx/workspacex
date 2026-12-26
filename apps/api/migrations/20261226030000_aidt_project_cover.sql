-- Project creation stores only an optional, bounded AIDT thumbnail in the general subtype.
ALTER TABLE general_projects
  ADD COLUMN IF NOT EXISTS aidt_cover text
  CHECK (aidt_cover IS NULL OR (
    char_length(aidt_cover) <= 120000
    AND aidt_cover LIKE 'data:image/jpeg;base64,/9j/%'
  ));
