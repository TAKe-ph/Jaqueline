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
  referencia  text,                              -- referencia del proveedor (p. ej. 2701E)
  fotos       text[] not null default '{}',     -- img/… (catálogo) o rutas del bucket "fotos"
  colores     jsonb not null default '[]',      -- [{ "nombre": "Aceite", "fotos": ["img/…"] }]
  estado      text not null default 'disponible' check (estado in ('disponible', 'reservado', 'vendido')),
  novedad     boolean not null default false,
  visible     boolean not null default true,    -- false = oculta en la web pública
  precio_rebaja numeric(10,2) check (precio_rebaja >= 0),  -- si tiene valor, sale en Rebajas
  orden       integer not null default 0,
  created_at  timestamptz not null default now()
);
alter table public.prendas enable row level security;

create policy "prendas: todo el mundo ve las visibles" on public.prendas
  for select to anon, authenticated using (visible or (select public.es_admin()));
create policy "prendas: la tienda las crea" on public.prendas
  for insert to authenticated with check ((select public.es_admin()));
create policy "prendas: la tienda las cambia" on public.prendas
  for update to authenticated using ((select public.es_admin())) with check ((select public.es_admin()));
create policy "prendas: la tienda las borra" on public.prendas
  for delete to authenticated using ((select public.es_admin()));

-- Costes: referencia, precio de compra y datos del proveedor. SOLO la tienda los ve.
create table if not exists public.costes (
  referencia            text primary key,
  precio_compra         numeric(10,2) check (precio_compra >= 0),
  descripcion_proveedor text,
  tallaje               text
);
alter table public.costes enable row level security;
create policy "costes: solo la tienda" on public.costes
  for all to authenticated using ((select public.es_admin())) with check ((select public.es_admin()));

grant execute on function public.es_admin() to anon, authenticated;

-- Ajustes de la web (tipo de letra, portada, categorías). Una sola fila.
create table if not exists public.ajustes (
  id    integer primary key default 1 check (id = 1),
  datos jsonb not null default '{}'
);
alter table public.ajustes enable row level security;
create policy "ajustes: todo el mundo los lee" on public.ajustes for select to anon, authenticated using (true);
create policy "ajustes: la tienda los cambia" on public.ajustes for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));
grant select on public.ajustes to anon, authenticated;
grant insert, update on public.ajustes to authenticated;

-- Permisos de la API (los proyectos nuevos de Supabase ya no los dan solos).
grant usage on schema public to anon, authenticated;
grant select on public.prendas to anon, authenticated;
grant insert, update, delete on public.prendas to authenticated;
grant select, insert, update, delete on public.costes to authenticated;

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
