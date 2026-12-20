-- اشريلي — 20 déc 2026 — demandé par Mohamedou (« Ok go » sur les 3 propositions du chef produit)
-- 1) Code promo par star (ex. -10 % sur les produits de sa vitrine). La remise est prise sur la part
--    de Chrili : la commission de la star et la part du fournisseur ne changent pas.
-- 2) Paniers abandonnés : le panier est copié en base pour relancer le client (notification après 2 h,
--    bouton WhatsApp dans l'admin).

-- ===== 1. Code promo =====
alter table public.celebrities add column if not exists promo_code text;
alter table public.celebrities add column if not exists promo_percent numeric(5,2) not null default 0;
do $$ begin
  alter table public.celebrities add constraint celebrities_promo_percent_chk check (promo_percent >= 0 and promo_percent <= 50);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.celebrities add constraint celebrities_promo_code_chk check (promo_code is null or promo_code ~ '^[A-Z0-9]{3,20}$');
exception when duplicate_object then null; end $$;
create unique index if not exists celebrities_promo_code_uq on public.celebrities (promo_code) where promo_code is not null;

alter table public.orders add column if not exists promo_code text;
alter table public.orders add column if not exists discount numeric(12,2) not null default 0;

drop function if exists public.place_order(jsonb, text);
create or replace function public.place_order(items jsonb, p_address text default null, p_promo text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_order uuid; v_sub numeric(12,2) := 0; v_ship numeric(12,2); v_disc numeric(12,2) := 0;
  v_price numeric(12,2); v_qty integer; v_offer uuid; v_pid uuid; v_cel uuid; it jsonb;
  v_pc uuid; v_pp numeric := 0; v_code text := nullif(upper(btrim(coalesce(p_promo,''))), '');
  v_fee numeric := coalesce((select value from app_settings where key = 'shipping_fee'), 120);
  v_free numeric := coalesce((select value from app_settings where key = 'free_shipping_from'), 10000);
begin
  if auth.uid() is null then raise exception 'يجب تسجيل الدخول'; end if;
  if items is null or jsonb_array_length(items) = 0 then raise exception 'السلة فارغة'; end if;
  if v_code is not null then
    select id, promo_percent into v_pc, v_pp from celebrities where promo_code = v_code and active and promo_percent > 0;
    if v_pc is null then raise exception 'كود التخفيض غير صالح'; end if;
  end if;
  insert into orders (user_id, total, phone, address, customer_name)
  select auth.uid(), 0, p.phone, p_address, p.full_name from profiles p where p.id = auth.uid()
  returning id into v_order;
  if v_order is null then raise exception 'الملف الشخصي غير موجود'; end if;
  for it in select * from jsonb_array_elements(items) loop
    v_qty := (it->>'qty')::integer; v_pid := (it->>'product_id')::uuid;
    if v_qty is null or v_qty <= 0 or v_qty > 100 then raise exception 'كمية غير صحيحة'; end if;
    v_price := null; v_offer := null; v_cel := null;
    select price, offer_id, celebrity_id into v_price, v_offer, v_cel from products
    where id = v_pid and active and review_status = 'approved' for update;
    if v_price is null then raise exception 'منتج غير متوفر أو الكمية غير كافية'; end if;
    if v_offer is not null then
      update offers set stock = stock - v_qty where id = v_offer and active and stock >= v_qty;
    else
      update products set stock = stock - v_qty where id = v_pid and stock >= v_qty;
    end if;
    if not found then raise exception 'منتج غير متوفر أو الكمية غير كافية'; end if;
    insert into order_items (order_id, product_id, qty, unit_price) values (v_order, v_pid, v_qty, v_price);
    v_sub := v_sub + v_price * v_qty;
    if v_pc is not null and v_cel = v_pc then v_disc := v_disc + v_price * v_qty * v_pp / 100; end if;
  end loop;
  if v_pc is not null and v_disc = 0 then raise exception 'هذا الكود خاص بمنتجات واجهة أخرى'; end if;
  v_disc := round(v_disc);
  v_ship := case when v_sub >= v_free then 0 else v_fee end;   -- seuil de livraison gratuite : avant remise
  update orders set total = v_sub - v_disc + v_ship, discount = v_disc, promo_code = case when v_disc > 0 then v_code end
   where id = v_order;
  delete from carts where user_id = auth.uid();
  return v_order;
end $$;

-- Livraison = total + remise − produits (sinon la remise apparaîtrait comme une baisse du revenu livraison)
create or replace function public.admin_shipping_income(p_from timestamptz default null, p_to timestamptz default null)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare v numeric;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  select coalesce(sum(o.total + o.discount - (select coalesce(sum(qty*unit_price),0) from public.order_items where order_id = o.id)),0) into v
  from public.orders o where o.status = 'delivered'
    and (p_from is null or o.created_at >= p_from) and (p_to is null or o.created_at < p_to);
  return v;
end $$;

-- Remises accordées (commandes livrées), par code
create or replace function public.admin_promo_discounts(p_from timestamptz default null, p_to timestamptz default null)
returns table(promo_code text, orders bigint, discount numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  return query select o.promo_code, count(*), coalesce(sum(o.discount),0)
    from orders o where o.status = 'delivered' and o.discount > 0
     and (p_from is null or o.created_at >= p_from) and (p_to is null or o.created_at < p_to)
   group by o.promo_code order by 3 desc;
end $$;

-- ===== 2. Paniers =====
create table if not exists public.carts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  items jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  reminded_at timestamptz
);
alter table public.carts enable row level security;
drop policy if exists carts_own on public.carts;
create policy carts_own on public.carts for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Le client enregistre son panier (vide = supprimé). L'heure vient du serveur.
create or replace function public.save_cart(p_items jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'object' or p_items = '{}'::jsonb then
    delete from carts where user_id = auth.uid(); return;
  end if;
  if length(p_items::text) > 20000 then raise exception 'السلة كبيرة جداً'; end if;
  insert into carts (user_id, items, updated_at) values (auth.uid(), p_items, now())
  on conflict (user_id) do update set items = excluded.items, updated_at = now();
end $$;

-- Valeur d'un panier {product_id: qty}
create or replace function public.cart_value(p_items jsonb)
returns table(n integer, value numeric) language sql stable security definer set search_path = public as $$
  with q as (select e.key, case when jsonb_typeof(e.value) = 'number'
                       then least(greatest(floor((e.value)::text::numeric)::integer, 0), 100) else 0 end as qty
              from jsonb_each(p_items) e)
  select coalesce(sum(q.qty),0)::integer, coalesce(sum(p.price * q.qty),0)
    from q join products p on p.id::text = q.key and p.active and p.stock > 0;
$$;
revoke all on function public.cart_value(jsonb) from public, anon, authenticated;

-- Appelé par la fonction pay-remind (service_role) : paniers à relancer, marqués comme relancés.
-- Panier inchangé depuis 2 h (et moins de 3 jours), aucune commande depuis, une relance max par 24 h
-- et seulement si le panier a changé depuis la dernière relance.
create or replace function public.claim_cart_reminders()
returns table(user_id uuid, n integer, value numeric)
language plpgsql security definer set search_path = public as $$
begin
  return query
  with due as (
    select c.user_id from carts c
     where c.updated_at < now() - interval '2 hours' and c.updated_at > now() - interval '3 days'
       and (c.reminded_at is null or (c.reminded_at < c.updated_at and c.reminded_at < now() - interval '24 hours'))
       and not exists (select 1 from orders o where o.user_id = c.user_id and o.created_at > c.updated_at)
     for update skip locked
  ), upd as (
    update carts c set reminded_at = now() from due where c.user_id = due.user_id returning c.user_id, c.items
  )
  select u.user_id, v.n, v.value from upd u cross join lateral public.cart_value(u.items) v where v.n > 0;
end $$;
revoke all on function public.claim_cart_reminders() from public, anon, authenticated;
grant execute on function public.claim_cart_reminders() to service_role;

-- Admin : paniers abandonnés (plus d'1 h, 7 derniers jours, sans commande depuis)
create or replace function public.admin_abandoned_carts()
returns table(user_id uuid, full_name text, phone text, n integer, value numeric, updated_at timestamptz, reminded_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'غير مسموح'; end if;
  return query select c.user_id, p.full_name, p.phone, v.n, v.value, c.updated_at, c.reminded_at
    from carts c left join profiles p on p.id = c.user_id cross join lateral public.cart_value(c.items) v
   where c.updated_at < now() - interval '1 hour' and c.updated_at > now() - interval '7 days' and v.n > 0
     and not exists (select 1 from orders o where o.user_id = c.user_id and o.created_at > c.updated_at)
   order by v.value desc limit 100;
end $$;

revoke all on function public.place_order(jsonb, text, text) from public, anon;
grant execute on function public.place_order(jsonb, text, text) to authenticated;
revoke all on function public.save_cart(jsonb) from public, anon;
grant execute on function public.save_cart(jsonb) to authenticated;
revoke all on function public.admin_promo_discounts(timestamptz, timestamptz) from public, anon;
grant execute on function public.admin_promo_discounts(timestamptz, timestamptz) to authenticated;
revoke all on function public.admin_abandoned_carts() from public, anon;
grant execute on function public.admin_abandoned_carts() to authenticated;
