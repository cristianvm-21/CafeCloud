do $$
declare
  interval_start date;
  interval_end date;
  history_orders integer;
begin
  if (select count(*) from public.stores) <> 10 or exists (
    select 1 from public.stores where code !~ '^sede-(0[1-9]|10)$'
  ) then
    raise exception 'Deben existir las sedes 01 a 10.';
  end if;

  if exists (
    select s.id from public.stores s
    left join public.profiles p on p.store_id = s.id and p.role = 'employee'
    group by s.id having count(p.id) <> 3
  ) or (select count(*) from public.profiles where role = 'employee') <> 30 then
    raise exception 'Deben existir 30 empleados, tres por sede.';
  end if;

  if (select count(*) from public.profiles where role = 'admin' and store_id is null) <> 1 then
    raise exception 'Debe existir un administrador global.';
  end if;

  if exists (
    select 1 from public.profiles p
    left join auth.users u on u.id = p.id
    left join public.stores s on s.id = p.store_id
    where u.id is null or u.email_confirmed_at is null or u.email is null
      or (p.role = 'employee' and (
        coalesce(u.raw_app_meta_data->>'cafecloud_demo_code', '') !~ ('^demo-' || right(s.code, 2) || '-[1-3]$')
        or lower(u.email) !~ '^[a-z0-9]+([.][a-z0-9]+)+@cafecloud[.]com$'
      ))
      or (p.role = 'admin' and lower(u.email) <> 'admin@cafecloud.com')
  ) then
    raise exception 'Existen perfiles sin identidad confirmada.';
  end if;

  if (select count(distinct name) from public.profiles where role = 'employee') <> 30
    or (select count(distinct last_name) from public.profiles where role = 'employee' and btrim(last_name) <> '') <> 30
    or not exists (
      select 1 from public.profiles where role = 'admin' and name = 'Julián Suárez' and last_name = 'González'
    ) then
    raise exception 'Revisa los nombres y apellidos de los perfiles.';
  end if;

  select min((created_at at time zone 'America/Lima')::date),
    max((created_at at time zone 'America/Lima')::date) + 1, count(*)
  into interval_start, interval_end, history_orders from public.orders where request_id is null;
  if interval_start is null or extract(day from interval_start) <> 1
    or interval_end <> (interval_start + interval '3 months')::date
    or history_orders <> (interval_end - interval_start) * 20 then
    raise exception 'El historial tiene una cantidad inesperada de pedidos.';
  end if;

  if exists (
    select s.id, d.day
    from public.stores s
    cross join generate_series(0, interval_end - interval_start - 1) d(day)
    left join public.orders o on o.store_id = s.id and o.request_id is null
      and (o.created_at at time zone 'America/Lima')::date = interval_start + d.day
    group by s.id, d.day having count(o.id) <> 2
  ) then
    raise exception 'Faltan ventas en una o más fechas o sedes.';
  end if;

  if exists (
    select o.id from public.orders o left join public.order_items i on i.order_id = o.id
    join public.profiles p on p.id = o.employee_id
    group by o.id, p.store_id
    having count(i.order_id) < 1 or sum(i.quantity * i.unit_price_cents::bigint) <> o.total * 100
      or (o.request_id is null and p.store_id is distinct from o.store_id)
  ) then
    raise exception 'El historial tiene pedidos sin líneas, importes discrepantes o empleados de otra sede.';
  end if;

  if (select count(distinct employee_id) from public.orders where request_id is null) <> 30
    or (select count(distinct payment_method) from public.orders where request_id is null) <> 4
    or (
      select count(distinct p.category_id)
      from public.order_items i join public.orders o on o.id = i.order_id
      join public.products p on p.id = i.product_id where o.request_id is null
    ) <> 4 then
    raise exception 'El historial debe cubrir a los 30 empleados, cuatro métodos y cuatro categorías.';
  end if;
end
$$;

select s.code, count(p.id) as employees
from public.stores s join public.profiles p on p.store_id = s.id
group by s.code order by s.code;

select p.role, count(*) as confirmed_identities
from public.profiles p join auth.users u on p.id = u.id
where u.email_confirmed_at is not null group by p.role order by p.role;

select min((created_at at time zone 'America/Lima')::date) as first_day,
  max((created_at at time zone 'America/Lima')::date) as last_day,
  count(*) as orders, sum(total) as total_soles,
  md5(string_agg(id::text || ':' || (total * 100)::bigint, '|' order by id)) as fingerprint
from public.orders where request_id is null;

select count(*) as order_lines, sum(i.quantity) as units,
  (sum(i.quantity * i.unit_price_cents::bigint)::numeric / 100)::numeric(14,2) as total_soles
from public.order_items i join public.orders o on o.id = i.order_id
where o.request_id is null;
