-- Append to the personal CN storefront without changing the default or replaying admin settings.
INSERT INTO credit_packages (
  package_id, region, currency, amount_fen, base_credits, bonus_credits,
  bonus_rate, total_credits, owner_type, enabled, sort_order, product_kind
)
VALUES ('credit-cn-1500-v1', 'cn', 'CNY', 2000, 1500, 0, 0, 1500, 'user', true, 4, 'credit_topup')
ON CONFLICT (package_id) DO NOTHING;
