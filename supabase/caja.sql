-- Caja registradora (carpeta caja/). Pegar entero en Supabase → SQL Editor → Run.
-- Se puede ejecutar varias veces sin romper nada. Todo es privado: solo la tienda (es_admin) lo ve.

-- Ventas: una fila por ticket. El id lo pone la caja (así funciona sin internet).
create table if not exists public.ventas (
  id           uuid primary key,
  numero       text not null,                 -- nº de ticket, p. ej. T-2026-000012
  fecha        timestamptz not null default now(),
  lineas       jsonb not null default '[]',   -- [{ prenda_id, nombre, referencia, variante, cantidad, precio, descuento }]
  total        numeric(10,2) not null,
  descuento    numeric(10,2) not null default 0,
  metodo_pago  text not null default 'efectivo' check (metodo_pago in ('efectivo', 'tarjeta', 'bizum', 'otro')),
  entregado    numeric(10,2),
  cambio       numeric(10,2),
  anulada      boolean not null default false,
  dispositivo  text,
  created_at   timestamptz not null default now()
);
create index if not exists ventas_fecha on public.ventas (fecha desc);
alter table public.ventas enable row level security;
drop policy if exists "ventas: solo la tienda" on public.ventas;
create policy "ventas: solo la tienda" on public.ventas for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));
grant select, insert, update on public.ventas to authenticated;

-- Stock: cada entrada de género (+), venta (−) o ajuste se apunta como un movimiento.
-- El stock de cada prenda/talla/color es la suma. Así la caja y el panel nunca se pisan.
create table if not exists public.movimientos_stock (
  id         uuid primary key,
  prenda_id  uuid not null references public.prendas (id) on delete cascade,
  variante   text not null default '',          -- "40 · Aceite", "M", o '' si es talla única
  cantidad   integer not null,                  -- +3 entrada, −1 venta
  motivo     text not null default 'ajuste' check (motivo in ('entrada', 'venta', 'anulacion', 'ajuste')),
  venta_id   uuid references public.ventas (id) on delete set null,
  fecha      timestamptz not null default now()
);
create index if not exists movimientos_prenda on public.movimientos_stock (prenda_id);
alter table public.movimientos_stock enable row level security;
drop policy if exists "movimientos: solo la tienda" on public.movimientos_stock;
create policy "movimientos: solo la tienda" on public.movimientos_stock for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));
grant select, insert, update on public.movimientos_stock to authenticated;

-- Stock actual por prenda y variante (lo lee la caja y el panel).
create or replace view public.stock_actual with (security_invoker = true) as
  select prenda_id, variante, sum(cantidad)::integer as cantidad
  from public.movimientos_stock group by prenda_id, variante;
grant select on public.stock_actual to authenticated;

-- Reservas: prendas que una clienta deja apartadas (con o sin señal).
create table if not exists public.reservas (
  id          uuid primary key,
  fecha       timestamptz not null default now(),
  producto    text not null,
  precio      numeric(10,2) not null default 0,
  entregado   numeric(10,2) not null default 0,   -- lo que ha dejado a cuenta
  nombre      text not null,
  telefono    text,
  descripcion text,
  prendas     jsonb,   -- varias prendas en una reserva: [{producto, precio}]
  estado      text not null default 'activa' check (estado in ('activa', 'recogida', 'cancelada')),
  recogida    timestamptz,
  actualizado timestamptz not null default now()
);
alter table public.reservas add column if not exists prendas jsonb;
alter table public.reservas enable row level security;
drop policy if exists "reservas: solo la tienda" on public.reservas;
create policy "reservas: solo la tienda" on public.reservas for all to authenticated
  using ((select public.es_admin())) with check ((select public.es_admin()));
grant select, insert, update on public.reservas to authenticated;
