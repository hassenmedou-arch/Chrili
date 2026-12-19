-- اشريلي — 19 déc 2026 — appliquée le 19/12 avec l'accord de Mohamedou
-- 1) Annulation automatique à 48 h des commandes « paiement par application » sans paiement
-- 2) Candidatures « Devenir star »

-- ===== 1. Paiement par application : on note le choix du client à la commande =====
-- Aujourd'hui une commande Bankily/Masrvi/Sedad sans capture garde payment_method = 'cod',
-- impossible à distinguer d'un paiement à la livraison. Cette fonction enregistre le choix.
create or replace function public.set_pay_intent(p_order uuid, p_method text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'يجب تسجيل الدخول'; end if;
  if p_method not in ('bankily','masrvi','sedad') then raise exception 'طريقة دفع غير معروفة'; end if;
  update orders set payment_method = p_method
   where id = p_order and user_id = (select auth.uid()) and status = 'new' and payment_status = 'unpaid';
end $$;
revoke all on function public.set_pay_intent(uuid, text) from public, anon;
grant execute on function public.set_pay_intent(uuid, text) to authenticated;

-- Annule les commandes « nouvelle » payables par application, sans paiement envoyé (unpaid)
-- ou avec paiement refusé (rejected), 48 h après la commande (ou après le refus).
-- Jamais : paiement à la livraison (cod), capture en cours de vérification (pending), payé.
-- Le stock revient sur l'offre ou le produit.
create or replace function public.expire_unpaid_orders()
returns integer language plpgsql security definer set search_path = public as $$
declare o record; it record; n integer := 0;
begin
  for o in
    select id from orders
     where status = 'new'
       and payment_method in ('bankily','masrvi','sedad')
       and payment_status in ('unpaid','rejected')
       and greatest(created_at, coalesce(payment_submitted_at, created_at)) < now() - interval '48 hours'
     for update skip locked
  loop
    update orders set status = 'cancelled' where id = o.id and status = 'new';
    if not found then continue; end if;
    for it in select product_id, offer_id, qty from order_items where order_id = o.id loop
      if it.offer_id is not null then
        update offers set stock = stock + it.qty where id = it.offer_id;
      else
        update products set stock = stock + it.qty where id = it.product_id;
      end if;
    end loop;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.expire_unpaid_orders() from public, anon, authenticated;

-- Passe toutes les heures (minute 7)
select cron.schedule('chrili-expire-unpaid', '7 * * * *', $cron$select public.expire_unpaid_orders()$cron$);

-- ===== 2. Candidatures « Devenir star » =====
create table if not exists public.star_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  platform text not null check (platform in ('snapchat','tiktok','instagram','facebook','youtube','other')),
  handle text not null check (length(btrim(handle)) between 2 and 80),
  followers text not null check (followers in ('lt1k','1k-10k','10k-50k','50k-200k','gt200k')),
  category text check (category is null or length(category) <= 80),
  message text check (message is null or length(message) <= 600),
  status text not null default 'pending' check (status in ('pending','accepted','rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid
);
create unique index if not exists star_applications_one_pending on public.star_applications(user_id) where status = 'pending';
alter table public.star_applications enable row level security;

create policy star_app_insert_own on public.star_applications for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'pending' and reviewed_at is null and reviewed_by is null);
create policy star_app_select on public.star_applications for select to authenticated
  using (user_id = (select auth.uid()) or public.is_staff());

-- Décision du staff (seule façon de changer le statut)
create or replace function public.review_star_application(p_id uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'غير مسموح'; end if;
  update star_applications set status = case when p_accept then 'accepted' else 'rejected' end,
         reviewed_at = now(), reviewed_by = auth.uid()
   where id = p_id and status = 'pending';
  if not found then raise exception 'الطلب غير موجود أو سبقت مراجعته'; end if;
end $$;
revoke all on function public.review_star_application(uuid, boolean) from public, anon;
grant execute on function public.review_star_application(uuid, boolean) to authenticated;

-- Liste pour l'admin, avec le nom et le téléphone du compte
create or replace function public.admin_star_applications()
returns table(id uuid, full_name text, phone text, platform text, handle text, followers text, category text, message text, status text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'غير مسموح'; end if;
  return query select a.id, p.full_name, p.phone, a.platform, a.handle, a.followers, a.category, a.message, a.status, a.created_at
    from star_applications a left join profiles p on p.id = a.user_id
   order by (a.status = 'pending') desc, a.created_at desc limit 200;
end $$;
revoke all on function public.admin_star_applications() from public, anon;
grant execute on function public.admin_star_applications() to authenticated;
