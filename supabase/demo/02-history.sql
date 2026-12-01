begin;

select pg_advisory_xact_lock(hashtext('cafecloud_demo_history_seed'));

do $$
begin
  if (
    select count(*)
    from public.profiles p
    join auth.users u on u.id = p.id
    join public.stores s on s.id = p.store_id
    where p.role = 'employee' and s.code ~ '^sede-(0[1-9]|10)$'
      and u.raw_app_meta_data->>'cafecloud_demo_code' ~ ('^demo-' || right(s.code, 2) || '-[1-3]$')
  ) <> 30 then
    raise exception 'Ejecuta pnpm demo:users antes de cargar el historial.';
  end if;
end
$$;

with period as (
  select (current_month - interval '3 months')::date as start_date, current_month::date as end_date
  from (select date_trunc('month', now() at time zone 'America/Lima') as current_month) as month
  where not exists (select 1 from public.orders where request_id is null)
),
beverages as (
  select p.id, p.name, p.presentation, demo.position, demo.price_cents
  from (values
    (0, 'espresso', 650), (1, 'latte', 1050), (2, 'cold-brew', 1200),
    (3, 'latte-helado', 1150), (4, 'frappe-moca', 1550),
    (5, 'frappe-vainilla', 1450), (6, 'manzanilla', 750), (7, 'te-verde', 850)
  ) as demo(position, slug, price_cents)
  join public.products p on p.slug = demo.slug
),
sales as (
  select
    gen_random_uuid() as order_id,
    s.id as store_id, e.id as employee_id,
    (array['Ana', 'Luis', 'Micaela', 'José', 'Valeria', 'Diego'])[
      1 + (day.offset_days + seat.number + shift.number) % 6
    ] as customer_name,
    case when (day.offset_days + seat.number) % 5 = 0 then 'Sin azúcar' else '' end as notes,
    (array['efectivo', 'tarjeta', 'yape', 'plin'])[
      1 + (day.offset_days + seat.number + shift.number) % 4
    ] as payment_method,
    ((period.start_date + day.offset_days) + time '08:30'
      + make_interval(hours => shift.number * 5, mins => (seat.number * 3 + day.offset_days) % 50))
      at time zone 'America/Lima' as created_at,
    first.id as first_id, first.name as first_name, first.presentation as first_presentation,
    first.price_cents as first_price, 1 + (day.offset_days + seat.number) % 3 as first_quantity,
    second.id as second_id, second.name as second_name, second.presentation as second_presentation,
    second.price_cents as second_price, 1 + shift.number as second_quantity
  from period
  cross join lateral generate_series(0, period.end_date - period.start_date - 1) as day(offset_days)
  cross join generate_series(1, 10) as seat(number)
  cross join generate_series(0, 1) as shift(number)
  join public.stores s on s.code = 'sede-' || lpad(seat.number::text, 2, '0')
  join auth.users u on u.raw_app_meta_data->>'cafecloud_demo_code' = 'demo-' || right(s.code, 2) || '-'
    || (1 + (day.offset_days + shift.number) % 3)::text
  join public.profiles e on e.id = u.id and e.store_id = s.id and e.role = 'employee'
  join beverages first on first.position = (day.offset_days + seat.number + shift.number) % 8
  join beverages second on second.position = (first.position + 1 + day.offset_days % 7) % 8
),
inserted_orders as (
  insert into public.orders (
    id, store_id, employee_id, customer_name,
    notes, total, payment_method, status, created_at, updated_at
  )
  select order_id, store_id, employee_id, customer_name,
    notes, (first_price * first_quantity + second_price * second_quantity)::numeric / 100,
    payment_method, 'ready', created_at, created_at + interval '10 minutes'
  from sales
  returning id
)
insert into public.order_items (order_id, product_id, product_name, presentation, quantity, unit_price_cents)
select o.id, item.id, item.name, item.presentation, item.quantity, item.price_cents
from inserted_orders o
join sales s on s.order_id = o.id
cross join lateral (values
  (s.first_id, s.first_name, s.first_presentation, s.first_quantity, s.first_price),
  (s.second_id, s.second_name, s.second_presentation, s.second_quantity, s.second_price)
) as item(id, name, presentation, quantity, price_cents);

commit;
