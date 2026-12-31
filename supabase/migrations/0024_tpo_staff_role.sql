-- T&P staff: works under the T&P officer. Alone in its own migration because Postgres won't let a new enum value be
-- used in the transaction that adds it (0025 uses it).
alter type public.user_role add value if not exists 'tpo_staff' after 'officer';
