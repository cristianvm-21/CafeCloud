begin;

insert into public.products (category_id, slug, name, description, presentation, price_cents, image_path, enabled)
select c.id, p.slug, p.name, p.description, p.presentation, p.price_cents, 'demo/' || p.slug || '.webp', true
from (values
  ('cafes-calientes', 'espresso', 'Espresso', 'Café concentrado de tueste medio.', '60 ml', 650),
  ('cafes-calientes', 'latte', 'Latte', 'Espresso con leche vaporizada y espuma fina.', '300 ml', 1050),
  ('cafes-calientes', 'americano', 'Americano', 'Espresso aligerado con agua caliente.', '250 ml', 750),
  ('cafes-calientes', 'cappuccino', 'Cappuccino', 'Espresso, leche y una capa espesa de espuma.', '250 ml', 1100),
  ('cafes-calientes', 'moca', 'Moca', 'Espresso con chocolate y leche vaporizada.', '300 ml', 1250),
  ('cafes-calientes', 'flat-white', 'Flat white', 'Doble espresso con leche de textura sedosa.', '200 ml', 1150),
  ('cafes-calientes', 'cortado', 'Cortado', 'Espresso suavizado con un toque de leche.', '100 ml', 850),
  ('cafes-frios', 'cold-brew', 'Cold brew', 'Café extraído lentamente en frío.', '350 ml', 1200),
  ('cafes-frios', 'latte-helado', 'Latte helado', 'Espresso, leche fría y hielo.', '350 ml', 1150),
  ('cafes-frios', 'americano-helado', 'Americano helado', 'Espresso, agua fría y hielo.', '350 ml', 950),
  ('cafes-frios', 'moca-helado', 'Moca helado', 'Espresso con chocolate, leche y hielo.', '350 ml', 1350),
  ('cafes-frios', 'espresso-tonic', 'Espresso tonic', 'Espresso sobre tónica con una rodaja de limón.', '350 ml', 1400),
  ('cafes-frios', 'cafe-naranja', 'Café naranja', 'Espresso frío sobre jugo de naranja.', '350 ml', 1400),
  ('frappes', 'frappe-moca', 'Frappé de moca', 'Café batido con chocolate y hielo.', '400 ml', 1550),
  ('frappes', 'frappe-vainilla', 'Frappé de vainilla', 'Café batido con vainilla y hielo.', '400 ml', 1450),
  ('frappes', 'frappe-caramelo', 'Frappé de caramelo', 'Café batido con caramelo y crema.', '400 ml', 1550),
  ('frappes', 'frappe-cafe', 'Frappé de café', 'Café batido con leche y hielo.', '400 ml', 1350),
  ('frappes', 'frappe-fresa', 'Frappé de fresa', 'Fresas batidas con leche y hielo.', '400 ml', 1450),
  ('frappes', 'frappe-chocolate', 'Frappé de chocolate', 'Chocolate batido con leche y hielo.', '400 ml', 1500),
  ('tes-infusiones', 'manzanilla', 'Infusión de manzanilla', 'Flores de manzanilla en infusión.', '300 ml', 750),
  ('tes-infusiones', 'te-verde', 'Té verde', 'Hojas de té verde de sabor suave.', '300 ml', 850),
  ('tes-infusiones', 'te-negro', 'Té negro', 'Infusión de hojas negras con notas tostadas.', '300 ml', 850),
  ('tes-infusiones', 'te-chai', 'Té chai', 'Té negro con leche, canela y especias.', '300 ml', 1150),
  ('tes-infusiones', 'menta', 'Infusión de menta', 'Infusión fresca de hojas de menta.', '300 ml', 750),
  ('tes-infusiones', 'hierba-luisa', 'Infusión de hierba luisa', 'Infusión de hierba luisa con notas cítricas.', '300 ml', 750)
) as p(category_slug, slug, name, description, presentation, price_cents)
join public.categories c on c.slug = p.category_slug
on conflict (slug) do update set image_path = excluded.image_path, enabled = true
where products.image_path is null;

commit;
