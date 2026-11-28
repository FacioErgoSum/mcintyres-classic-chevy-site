-- Run once in the Supabase SQL editor.
-- Hides what we pay for parts from the public.
--
-- The "public read published products" rule lets anyone with the site's publishable
-- key (it's in every visitor's browser) read every column of a published part,
-- including cost and wholesale_price. This keeps those two columns for the secret
-- key only (the scraper, checkout and the /admin/prices page), and leaves every
-- other column readable as before, so the storefront works the same.
--
-- If you add a new column to products later and the site needs to read it,
-- run this file again so the public can see the new column too.

revoke select on public.products from anon, authenticated;

do $$
declare cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
  from information_schema.columns
  where table_schema = 'public' and table_name = 'products'
    and column_name not in ('cost', 'wholesale_price');
  execute format('grant select (%s) on public.products to anon, authenticated', cols);
end $$;

-- Check: this should now fail with "permission denied" when run as the public role.
--   set role anon; select cost from products limit 1; reset role;
