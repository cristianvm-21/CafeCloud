begin;

insert into public.stores (code, name, address) values
  ('sede-01', 'Miraflores', 'Av. Mirador 101, Miraflores'),
  ('sede-02', 'Barranco', 'Jr. La Pérgola 202, Barranco'),
  ('sede-03', 'San Isidro', 'Av. El Cafetal 303, San Isidro'),
  ('sede-04', 'Surco', 'Jr. Los Tostadores 404, Santiago de Surco'),
  ('sede-05', 'San Borja', 'Av. Las Semillas 505, San Borja'),
  ('sede-06', 'La Molina', 'Calle El Molino 606, La Molina'),
  ('sede-07', 'Jesús María', 'Jr. Los Aromas 707, Jesús María'),
  ('sede-08', 'Magdalena', 'Av. Patio Norte 808, Magdalena del Mar'),
  ('sede-09', 'Pueblo Libre', 'Calle Las Tazas 909, Pueblo Libre'),
  ('sede-10', 'Centro de Lima', 'Jr. Grano Andino 110, Cercado de Lima')
on conflict (code) do nothing;

insert into public.categories (slug, name) values
  ('cafes-calientes', 'Cafés calientes'),
  ('cafes-frios', 'Cafés fríos'),
  ('frappes', 'Frappés'),
  ('tes-infusiones', 'Tés e infusiones')
on conflict (slug) do nothing;

insert into public.products (category_id, slug, name, description, presentation, price_cents)
select c.id, p.slug, p.name, p.description, p.presentation, p.price_cents
from (values
  ('cafes-calientes', 'espresso', 'Espresso', 'Café concentrado de tueste medio.', '60 ml', 650),
  ('cafes-calientes', 'latte', 'Latte', 'Espresso con leche vaporizada y espuma fina.', '300 ml', 1050),
  ('cafes-frios', 'cold-brew', 'Cold brew', 'Café extraído lentamente en frío.', '350 ml', 1200),
  ('cafes-frios', 'latte-helado', 'Latte helado', 'Espresso, leche fría y hielo.', '350 ml', 1150),
  ('frappes', 'frappe-moca', 'Frappé de moca', 'Café batido con chocolate y hielo.', '400 ml', 1550),
  ('frappes', 'frappe-vainilla', 'Frappé de vainilla', 'Café batido con vainilla y hielo.', '400 ml', 1450),
  ('tes-infusiones', 'manzanilla', 'Infusión de manzanilla', 'Flores de manzanilla en infusión.', '300 ml', 750),
  ('tes-infusiones', 'te-verde', 'Té verde', 'Hojas de té verde de sabor suave.', '300 ml', 850)
) as p(category_slug, slug, name, description, presentation, price_cents)
join public.categories c on c.slug = p.category_slug
on conflict (slug) do nothing;

commit;
