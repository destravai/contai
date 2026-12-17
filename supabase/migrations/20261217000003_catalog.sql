-- ContAI — catálogos padrão (não são dados de usuário)

insert into public.categories (household_id, slug, name, kind, icon, color, sort_order) values
  -- Receitas
  (null, 'salario',            'Salário',                 'income',   'briefcase',     '#1E8A5A', 10),
  (null, 'renda-extra',        'Renda extra',             'income',   'sparkles',      '#2F9E6E', 20),
  (null, 'beneficios',         'Benefícios',              'income',   'gift',          '#3FAF80', 30),
  (null, 'outras-receitas',    'Outras receitas',         'income',   'plus-circle',   '#5BBE94', 90),
  -- Gastos fixos (segmentos)
  (null, 'habitacao',          'Habitação',               'fixed',    'home',          '#0F5C5D', 10),
  (null, 'educacao',           'Educação',                'fixed',    'graduation-cap','#2F6FB3', 20),
  (null, 'transporte',         'Transporte',              'fixed',    'car',           '#5B6CB0', 30),
  (null, 'saude',              'Saúde',                   'fixed',    'heart-pulse',   '#C8463D', 40),
  (null, 'dividas-bancarias',  'Dívidas bancárias',       'fixed',    'landmark',      '#8A5A44', 50),
  (null, 'outros-fixos',       'Outros compromissos fixos','fixed',   'calendar-check','#6B7280', 90),
  -- Gastos variáveis
  (null, 'mercado',            'Mercado',                 'variable', 'shopping-cart', '#168A8B', 10),
  (null, 'alimentacao-fora',   'Alimentação fora',        'variable', 'utensils',      '#D9822B', 20),
  (null, 'cartao-de-credito',  'Cartão de crédito',       'variable', 'credit-card',   '#7C5CBF', 30),
  (null, 'lazer',              'Lazer',                   'variable', 'party-popper',  '#E8B04A', 40),
  (null, 'beleza',             'Beleza',                  'variable', 'scissors',      '#C2577A', 50),
  (null, 'imprevistos',        'Gastos imprevistos',      'variable', 'alert-triangle','#C98A12', 60),
  (null, 'compras-pessoais',   'Compras pessoais',        'variable', 'shopping-bag',  '#4F8FBF', 70),
  (null, 'pets',               'Pets',                    'variable', 'paw-print',     '#8C6D3F', 80),
  (null, 'assinaturas',        'Assinaturas',             'variable', 'repeat',        '#5B6CB0', 90),
  (null, 'outros-variaveis',   'Outros',                  'variable', 'more-horizontal','#6B7280', 99)
on conflict do nothing;

insert into public.institutions (code, name) values
  ('bradesco',      'Bradesco'),
  ('mercado-pago',  'Mercado Pago'),
  ('google-wallet', 'Carteira Google'),
  ('outra',         'Outra instituição')
on conflict (code) do nothing;
