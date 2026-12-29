-- The upload API needs a thread FK before the user sends a message. Existing
-- and explicitly created empty threads must retain their original visibility.
ALTER TABLE chat_threads
  ADD COLUMN IF NOT EXISTS attachment_draft boolean NOT NULL DEFAULT false;
