-- اشريلي — 20 déc 2026 — appliquée le 20/12 avec l'accord de Mohamedou
-- Jusqu'à 3 photos par produit : image_url (principale) + images (2 photos supplémentaires max)
alter table public.products add column if not exists images text[] not null default '{}';
alter table public.products drop constraint if exists products_images_max2;
alter table public.products add constraint products_images_max2 check (cardinality(images) <= 2);
comment on column public.products.images is 'Photos supplémentaires (max 2) en plus de image_url';
