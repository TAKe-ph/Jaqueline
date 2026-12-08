-- Tienda Jaque_line: prendas del catálogo y sus fotos.
-- Cualquiera puede VER el catálogo; solo los correos de la tabla "admins" pueden cambiarlo.

create table if not exists public.admins (
  email text primary key
);
alter table public.admins enable row level security;   -- nadie la lee desde la web

-- El correo de la tienda es la administradora.
insert into public.admins (email) values ('ch.jacqueline.store@gmail.com') on conflict do nothing;

create or replace function public.es_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins where email = lower((select auth.jwt() ->> 'email')));
$$;

create table if not exists public.prendas (
  id          uuid primary key default gen_random_uuid(),
  nombre      text not null,
  precio      numeric(10,2) check (precio >= 0),
  categoria   text,
  tallas      text[] not null default '{}',
  descripcion text,
  fotos       text[] not null default '{}',     -- rutas dentro del bucket "fotos"
  estado      text not null default 'disponible' check (estado in ('disponible', 'reservado', 'vendido')),
  novedad     boolean not null default false,
  orden       integer not null default 0,
  created_at  timestamptz not null default now()
);
alter table public.prendas enable row level security;

create policy "prendas: todo el mundo las ve" on public.prendas
  for select to anon, authenticated using (true);
create policy "prendas: la tienda las crea" on public.prendas
  for insert to authenticated with check ((select public.es_admin()));
create policy "prendas: la tienda las cambia" on public.prendas
  for update to authenticated using ((select public.es_admin())) with check ((select public.es_admin()));
create policy "prendas: la tienda las borra" on public.prendas
  for delete to authenticated using ((select public.es_admin()));

-- Fotos: bucket público para leer, solo la tienda sube y borra.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "fotos: la tienda sube" on storage.objects
  for insert to authenticated with check (bucket_id = 'fotos' and (select public.es_admin()));
create policy "fotos: la tienda cambia" on storage.objects
  for update to authenticated using (bucket_id = 'fotos' and (select public.es_admin()));
create policy "fotos: la tienda borra" on storage.objects
  for delete to authenticated using (bucket_id = 'fotos' and (select public.es_admin()));
