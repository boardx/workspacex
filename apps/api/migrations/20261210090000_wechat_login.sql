ALTER TABLE credentials
  ADD COLUMN wechat_unionid text UNIQUE,
  ALTER COLUMN email DROP NOT NULL,
  ALTER COLUMN password_hash DROP NOT NULL,
  ADD CONSTRAINT credentials_login_method CHECK (
    (email IS NOT NULL AND password_hash IS NOT NULL)
    OR (wechat_unionid IS NOT NULL AND email IS NULL AND password_hash IS NULL)
  );
