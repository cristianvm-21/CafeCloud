begin;

create table public.stores (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null check (length(trim(name)) > 0),
  address text not null
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete restrict,
  name text not null check (length(trim(name)) > 0),
  last_name text not null default '',
  role text not null check (role in ('employee', 'admin')),
  store_id uuid references public.stores (id),
  check ((role = 'employee' and store_id is not null) or (role = 'admin' and store_id is null))
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null unique check (length(trim(name)) > 0)
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.categories (id),
  slug text not null unique,
  name text not null check (length(trim(name)) > 0),
  description text not null,
  presentation text not null,
  price_cents integer not null check (price_cents > 0),
  image_path text unique check (image_path ~ '\.webp$'),
  enabled boolean not null default false,
  constraint enabled_product_image_required check (not enabled or image_path is not null)
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  employee_id uuid not null references public.profiles (id),
  customer_name text not null check (length(trim(customer_name)) between 1 and 100),
  notes text not null default '' check (length(notes) <= 500),
  total numeric(12,2) not null check (total > 0),
  payment_method text not null check (payment_method in ('efectivo', 'tarjeta', 'yape', 'plin')),
  status text not null default 'pending' check (status in ('pending', 'preparing', 'ready')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  request_id uuid,
  request_payload jsonb
);

create index orders_created_at_idx on public.orders (created_at desc);
create index orders_store_created_at_idx on public.orders (store_id, created_at desc);

create unique index orders_employee_request_id_idx on public.orders (employee_id, request_id);

create table public.order_items (
  order_id uuid not null references public.orders (id) on delete cascade,
  product_id uuid not null references public.products (id),
  product_name text not null,
  presentation text not null,
  quantity integer not null check (quantity between 1 and 99),
  unit_price_cents integer not null check (unit_price_cents > 0),
  primary key (order_id, product_id)
);

alter table public.stores enable row level security;
alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;

revoke all on public.stores, public.profiles, public.categories, public.products,
  public.orders, public.order_items from public, anon, authenticated;
grant select, insert, update, delete on public.stores, public.profiles, public.categories,
  public.products, public.orders, public.order_items to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('catalog-images', 'catalog-images', true, 2097152, array['image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.record_sale(
  actor_id uuid, confirmation_id uuid, customer text, instructions text, payment text, items jsonb
)
returns table (order_id uuid, created boolean)
language plpgsql
set search_path = ''
as $$
declare
  employee public.profiles%rowtype;
  existing public.orders%rowtype;
  normalized_items jsonb;
  payload jsonb;
  product record;
  snapshots jsonb := '[]';
  item_count integer := 0;
  total_cents integer := 0;
  id uuid;
begin
  select p.* into employee from public.profiles p where p.id = actor_id and p.role = 'employee';
  if not found then
    raise exception using errcode = '42501', message = 'employee_required';
  end if;

  if confirmation_id is null or customer is null or char_length(btrim(customer)) not between 1 and 100
    or instructions is null or char_length(instructions) > 500
    or payment is null or payment not in ('efectivo', 'tarjeta', 'yape', 'plin')
    or items is null or jsonb_typeof(items) <> 'array' then
    raise exception using errcode = '22023', message = 'invalid_sale';
  end if;
  if jsonb_array_length(items) not between 1 and 25 then
    raise exception using errcode = '22023', message = 'invalid_sale';
  end if;

  select jsonb_agg(jsonb_build_object('product_id', i.product_id, 'quantity', i.quantity) order by i.product_id),
    count(distinct i.product_id)
  into normalized_items, item_count
  from jsonb_to_recordset(items) as i(product_id uuid, quantity integer)
  where i.quantity between 1 and 99 and i.product_id is not null;

  if item_count <> jsonb_array_length(items) or jsonb_array_length(normalized_items) <> item_count then
    raise exception using errcode = '22023', message = 'invalid_sale';
  end if;

  payload := jsonb_build_object('customer', btrim(customer), 'notes', instructions,
    'payment', payment, 'items', normalized_items);
  perform pg_advisory_xact_lock(hashtextextended(actor_id::text || ':' || confirmation_id::text, 0));

  select o.* into existing from public.orders o where o.employee_id = actor_id and o.request_id = confirmation_id;
  if found then
    if existing.request_payload is distinct from payload then
      raise exception using errcode = '23505', message = 'confirmation_reused';
    end if;
    return query select existing.id, false;
    return;
  end if;

  for product in
    select p.id, p.name, p.presentation, p.price_cents, i.quantity
    from jsonb_to_recordset(normalized_items) as i(product_id uuid, quantity integer)
    join public.products p on p.id = i.product_id and p.enabled
    order by p.id
    for share of p
  loop
    if product.price_cents::bigint * product.quantity + total_cents > 2147483647 then
      raise exception using errcode = '22023', message = 'total_out_of_range';
    end if;
    total_cents := total_cents + product.price_cents * product.quantity;
    snapshots := snapshots || jsonb_build_array(jsonb_build_object(
      'product_id', product.id, 'product_name', product.name, 'presentation', product.presentation,
      'unit_price_cents', product.price_cents, 'quantity', product.quantity
    ));
  end loop;
  if jsonb_array_length(snapshots) <> item_count then
    raise exception using errcode = 'P0002', message = 'product_unavailable';
  end if;

  insert into public.orders (
    store_id, employee_id, customer_name, notes,
    total, payment_method, request_id, request_payload
  ) values (
    employee.store_id, employee.id, btrim(customer), instructions,
    total_cents::numeric / 100, payment, confirmation_id, payload
  ) returning orders.id into id;

  insert into public.order_items (order_id, product_id, product_name, presentation, quantity, unit_price_cents)
  select id, i.product_id, i.product_name, i.presentation, i.quantity, i.unit_price_cents
  from jsonb_to_recordset(snapshots) as i(
    product_id uuid, product_name text, presentation text, quantity integer, unit_price_cents integer
  );
  return query select id, true;
end
$$;

revoke all on function public.record_sale(uuid, uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.record_sale(uuid, uuid, text, text, text, jsonb) to service_role;

create or replace function public.sales_metrics(first_day date, last_day date)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with sales as materialized (
    select o.id, o.store_id, o.employee_id, o.payment_method, o.status, (o.total * 100)::bigint as amount_cents,
      (o.created_at at time zone 'America/Lima')::date as sale_date,
      (select coalesce(sum(i.quantity), 0) from public.order_items i where i.order_id = o.id) as units
    from public.orders o
    where o.created_at >= (first_day::timestamp at time zone 'America/Lima')
      and o.created_at < ((last_day + 1)::timestamp at time zone 'America/Lima')
  ),
  groups as (
    select 'store' as axis, s.store_id::text as id, st.name as label,
      sum(s.amount_cents) as revenue, sum(s.units) as units, count(*) as orders
    from sales s join public.stores st on st.id = s.store_id group by s.store_id, st.name
    union all
    select 'employee', s.employee_id::text, concat_ws(' ', p.name, nullif(p.last_name, '')), sum(s.amount_cents), sum(s.units), count(*)
    from sales s join public.profiles p on p.id = s.employee_id group by s.employee_id, p.name, p.last_name
    union all
    select 'payment', payment_method, payment_method, sum(amount_cents), sum(units), count(*)
    from sales group by payment_method
    union all
    select 'date', sale_date::text, sale_date::text, sum(amount_cents), sum(units), count(*)
    from sales group by sale_date
    union all
    select 'status', status, status, sum(amount_cents), sum(units), count(*)
    from sales group by status
  ),
  breakdowns as (
    select axis, jsonb_agg(jsonb_build_object(
      'id', id, 'label', label, 'revenueCents', revenue, 'units', units, 'orders', orders
    ) order by id) as rows
    from groups group by axis
  )
  select jsonb_build_object(
    'revenueCents', coalesce(sum(amount_cents), 0),
    'units', coalesce(sum(units), 0),
    'orders', count(*),
    'byStore', coalesce((select rows from breakdowns where axis = 'store'), '[]'::jsonb),
    'byEmployee', coalesce((select rows from breakdowns where axis = 'employee'), '[]'::jsonb),
    'byPayment', coalesce((select rows from breakdowns where axis = 'payment'), '[]'::jsonb),
    'byDate', coalesce((select rows from breakdowns where axis = 'date'), '[]'::jsonb),
    'byStatus', coalesce((select rows from breakdowns where axis = 'status'), '[]'::jsonb)
  ) from sales;
$$;

revoke all on function public.sales_metrics(date, date) from public, anon, authenticated;
grant execute on function public.sales_metrics(date, date) to service_role;

notify pgrst, 'reload schema';

commit;
