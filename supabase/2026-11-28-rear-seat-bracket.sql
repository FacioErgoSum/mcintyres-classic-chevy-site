-- Convertible rear seat bracket is McIntyre Made: hide Golden Star's copy (FP13-551BK)
-- and put its main photo first on our part, keeping our two photos after it.
-- Same idea as the lower inner quarter patches. Run once in Supabase -> SQL Editor.

-- 1. Hide Golden Star's listing (ours stays live).
update products
set is_published = false, updated_at = now()
where handle = '1955-1957-chevy-convertible-rear-seat-floor-bracket' and supplier_id = 'golden_star';

-- 2. Copy Golden Star's first photo onto our part as photo 1.
--    (Looks up how product_images links to products, so it works whatever that column is called.)
do $$
declare
  fk text; pk text; gs_key text; our_key text; n int;
begin
  select kcu.column_name, ccu.column_name into fk, pk
  from information_schema.table_constraints tc
  join information_schema.key_column_usage kcu on kcu.constraint_name = tc.constraint_name and kcu.table_schema = tc.table_schema
  join information_schema.constraint_column_usage ccu on ccu.constraint_name = tc.constraint_name and ccu.table_schema = tc.table_schema
  where tc.constraint_type = 'FOREIGN KEY' and tc.table_schema = 'public' and tc.table_name = 'product_images' and ccu.table_name = 'products'
  limit 1;
  if fk is null then raise exception 'product_images has no link to products'; end if;

  execute format('select %I::text from products where handle = $1', pk) into gs_key using '1955-1957-chevy-convertible-rear-seat-floor-bracket';
  execute format('select %I::text from products where handle = $1', pk) into our_key using 'mcintyre-convertible-rear-seat-back-bracket';
  if gs_key is null or our_key is null then raise exception 'One of the two parts was not found'; end if;

  -- Already done? Then stop, so running this twice doesn't add the photo twice.
  execute format('select count(*) from product_images p where p.%I::text = $1 and p.storage_path in (select storage_path from product_images g where g.%I::text = $2 and g.position = 1)', fk, fk)
    into n using our_key, gs_key;
  if n > 0 then raise notice 'Photo already there; nothing to do.'; return; end if;

  -- Move our photos down one (in two steps, so no two photos ever share a position).
  execute format('update product_images set position = position + 100 where %I::text = $1', fk) using our_key;
  execute format('update product_images set position = position - 99 where %I::text = $1', fk) using our_key;

  -- Add Golden Star's photo 1 as our photo 1 (the file itself stays where it is).
  execute format(
    'insert into product_images (%1$I, position, source_url, storage_path)
     select (select %2$I from products where handle = $1), 1, source_url, storage_path
     from product_images where %1$I::text = $2 and position = 1',
    fk, pk) using 'mcintyre-convertible-rear-seat-back-bracket', gs_key;
  get diagnostics n = row_count;
  raise notice 'Added % photo(s) to our part.', n;
  execute format('update products set updated_at = now() where %I::text = $1', pk) using our_key;
end $$;

-- 3. Check: Golden Star's should say false, ours true.
select handle, supplier_id, is_published
from products
where handle in ('1955-1957-chevy-convertible-rear-seat-floor-bracket', 'mcintyre-convertible-rear-seat-back-bracket');
