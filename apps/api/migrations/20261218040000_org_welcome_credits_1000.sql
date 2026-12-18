-- Default 1,000 welcome credits for every newly created organization (team wallet),
-- mirroring `billing_new_account_welcome()` for individual member wallets (UB-14).

CREATE OR REPLACE FUNCTION billing_new_organization_welcome() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $org_welcome$
DECLARE
  epoch billing_pricing_epoch%ROWTYPE;
  wallet credit_wallets%ROWTYPE;
  policy welcome_credit_market_settings%ROWTYPE;
  issued_at timestamptz;
  batch_id uuid;
  granted_balance credit_wallets.balance%TYPE;
  grant_credits integer := 1000;
  grant_days integer := 30;
BEGIN
  IF NEW.kind IS DISTINCT FROM 'organization' THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock_shared(hashtextextended('workspacex.billing.pricing-epoch',0));
  SELECT * INTO epoch FROM billing_pricing_epoch WHERE singleton=true;
  IF NOT FOUND OR epoch.generation IS NULL THEN
    RETURN NEW;
  END IF;
  IF epoch.generation<>'billing-credits-2026-11-v1' THEN
    RETURN NEW;
  END IF;

  SELECT * INTO policy FROM welcome_credit_market_settings
    WHERE market=COALESCE(NULLIF(current_setting('app.billing_market',true),''),'cn');
  IF FOUND THEN
    grant_credits := GREATEST(policy.credits, 1000);
    grant_days := GREATEST(policy.validity_days, 1);
  END IF;

  INSERT INTO credit_wallets(owner_type,owner_id) VALUES('team',NEW.id)
    ON CONFLICT(owner_type,owner_id) DO NOTHING;
  SELECT * INTO wallet FROM credit_wallets
    WHERE owner_type='team' AND owner_id=NEW.id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF EXISTS(SELECT 1 FROM credit_subscription_periods WHERE wallet_id=wallet.wallet_id AND source_kind='welcome') THEN
    RETURN NEW;
  END IF;

  issued_at := date_trunc('milliseconds', clock_timestamp());
  INSERT INTO credit_subscription_periods(
    wallet_id,subscription_ref,invoice_ref,plan_ref,period_start,period_end,
    granted_hundredths,remaining_hundredths,source_kind
  )
  VALUES(
    wallet.wallet_id,
    'welcome:org:'||NEW.id,
    'welcome:org:'||NEW.id,
    'welcome-credit-v1',
    issued_at,
    issued_at + grant_days::bigint * 86400000 * interval '1 millisecond',
    grant_credits::bigint * 100,
    grant_credits::bigint * 100,
    'welcome'
  )
  RETURNING period_id INTO batch_id;

  UPDATE credit_wallets
    SET balance = balance + grant_credits,
        total_granted = total_granted + grant_credits,
        updated_at = now()
    WHERE wallet_id = wallet.wallet_id
      AND balance + grant_credits <= 2147483647
      AND total_granted + grant_credits <= 2147483647
    RETURNING balance INTO granted_balance;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'credit_balance_unrepresentable';
  END IF;

  INSERT INTO credit_transactions(wallet_id,type,direction,credits,balance_after,source_type,source_id)
    VALUES(wallet.wallet_id,'welcome_grant',1,grant_credits,granted_balance,'welcome_period',batch_id::text);

  RETURN NEW;
END;
$org_welcome$;

DROP TRIGGER IF EXISTS organizations_welcome_credit_grant ON organizations;
CREATE TRIGGER organizations_welcome_credit_grant
  AFTER INSERT ON organizations
  FOR EACH ROW
  WHEN (NEW.kind = 'organization')
  EXECUTE FUNCTION billing_new_organization_welcome();
