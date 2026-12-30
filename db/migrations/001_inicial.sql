-- PostgreSQL estándar: corre igual en PGlite (local) y en RDS.
-- Las llaves compuestas (user_id, id) impiden, desde la base, ligar datos de otro usuario.

create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  password_hash text not null,
  time_zone text not null,
  created_at timestamptz not null default clock_timestamp()
);

create table sessions (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null
);

create table password_resets (
  token_hash text primary key,
  user_id uuid not null references users(id) on delete cascade,
  expires_at timestamptz not null
);

create table accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  name text not null,
  institution text not null default '',
  type text not null check (type in ('debito','efectivo','ahorro','inversion','tarjeta','prestamo')),
  currency text not null default 'MXN' check (currency in ('MXN','USD','EUR')),
  archived_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  unique (user_id, id)
);

-- Saldos capturados por el usuario. Las deudas se guardan en negativo.
create table account_snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  account_id uuid not null,
  balance_cents bigint not null,
  as_of date not null,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (user_id, account_id) references accounts(user_id, id) on delete cascade
);
create index on account_snapshots (user_id, account_id, as_of desc, created_at desc);

create table exchange_rates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  currency text not null check (currency in ('USD','EUR')),
  rate numeric(14,6) not null check (rate > 0),
  as_of date not null,
  created_at timestamptz not null default clock_timestamp()
);

create table categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  name text not null,
  type text not null check (type in ('gasto','ingreso')),
  color text not null,
  archived_at timestamptz,
  unique (user_id, id)
);
create unique index on categories (user_id, type, lower(name));

create table goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  name text not null,
  kind text not null check (kind in ('ahorro','inversion')),
  target_cents bigint not null check (target_cents > 0),
  target_date date not null,
  initial_cents bigint not null default 0 check (initial_cents >= 0),
  -- El saldo inicial ya está dentro de una cuenta capturada (no se suma otra vez al patrimonio).
  initial_in_account boolean not null default true,
  annual_rate numeric(6,3) not null default 0 check (annual_rate >= 0),
  linked_account_id uuid,
  plan_start date not null,
  plan_initial_cents bigint not null,
  deleted_at timestamptz,
  created_at timestamptz not null default clock_timestamp(),
  unique (user_id, id),
  foreign key (user_id, linked_account_id) references accounts(user_id, id)
);
create unique index goals_una_por_cuenta on goals (linked_account_id) where deleted_at is null;

create table recurrences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  type text not null check (type in ('gasto','ingreso')),
  amount_cents bigint not null check (amount_cents > 0),
  category_id uuid not null,
  account_id uuid,
  description text not null default '',
  merchant text not null default '',
  payment_method text not null default '',
  frequency text not null check (frequency in ('semanal','quincenal','mensual','anual')),
  anchor_day int not null,
  next_date date not null,
  active boolean not null default true,
  created_at timestamptz not null default clock_timestamp(),
  unique (user_id, id),
  foreign key (user_id, category_id) references categories(user_id, id),
  foreign key (user_id, account_id) references accounts(user_id, id)
);

create table movements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  type text not null check (type in ('gasto','ingreso','traspaso')),
  amount_cents bigint not null check (amount_cents > 0),
  -- Monto que llega cuando el destino usa otra moneda.
  received_cents bigint check (received_cents > 0),
  date date not null,
  category_id uuid,
  account_id uuid,
  to_account_id uuid,
  goal_id uuid,
  from_goal_id uuid,
  description text not null default '',
  merchant text not null default '',
  payment_method text not null default '',
  origin text not null default 'manual' check (origin in ('manual','recurrente','bot','importacion','correo')),
  recurrence_id uuid references recurrences(id) on delete set null,
  recurrence_date date,
  created_at timestamptz not null default clock_timestamp(),
  deleted_at timestamptz,
  foreign key (user_id, category_id) references categories(user_id, id),
  foreign key (user_id, account_id) references accounts(user_id, id),
  foreign key (user_id, to_account_id) references accounts(user_id, id),
  foreign key (user_id, goal_id) references goals(user_id, id),
  foreign key (user_id, from_goal_id) references goals(user_id, id),
  check (
    (type in ('gasto','ingreso') and category_id is not null and num_nonnulls(to_account_id, goal_id, from_goal_id, received_cents) = 0)
    or
    (type = 'traspaso' and category_id is null and num_nonnulls(account_id, from_goal_id) <= 1
      and num_nonnulls(to_account_id, goal_id) <= 1 and num_nonnulls(account_id, from_goal_id, to_account_id, goal_id) >= 1)
  ),
  check (account_id is distinct from to_account_id or account_id is null)
);
create index on movements (user_id, date desc, created_at desc) where deleted_at is null;
create unique index on movements (recurrence_id, recurrence_date);

create table budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  category_id uuid not null,
  limit_cents bigint not null check (limit_cents > 0),
  start_month date not null,
  end_month date,
  foreign key (user_id, category_id) references categories(user_id, id)
);
create unique index on budgets (category_id) where end_month is null;

create table budget_alerts (
  user_id uuid not null references users(id) on delete cascade,
  category_id uuid not null,
  month date not null,
  threshold int not null check (threshold in (80, 100)),
  dismissed_at timestamptz,
  primary key (user_id, category_id, month, threshold),
  foreign key (user_id, category_id) references categories(user_id, id)
);

create table positions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  account_id uuid not null,
  instrument text not null,
  units numeric(20,8) not null check (units > 0),
  cost_cents bigint not null check (cost_cents >= 0),
  closed_on date,
  created_at timestamptz not null default clock_timestamp(),
  unique (user_id, id),
  foreign key (user_id, account_id) references accounts(user_id, id) on delete cascade
);

create table position_values (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  position_id uuid not null,
  value_cents bigint not null check (value_cents >= 0),
  as_of date not null,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (user_id, position_id) references positions(user_id, id) on delete cascade
);
create index on position_values (position_id, as_of desc, created_at desc);

-- Aportaciones y retiros son traspasos en movements; aquí va lo que ocurre dentro de la cuenta.
create table investment_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  account_id uuid not null,
  position_id uuid,
  type text not null check (type in ('dividendo','comision','compra','venta')),
  amount_cents bigint not null check (amount_cents >= 0),
  date date not null,
  note text not null default '',
  created_at timestamptz not null default clock_timestamp(),
  foreign key (user_id, account_id) references accounts(user_id, id) on delete cascade,
  foreign key (user_id, position_id) references positions(user_id, id) on delete cascade
);

create table net_calculations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  input jsonb not null,
  result jsonb not null,
  params_id text not null,
  created_at timestamptz not null default clock_timestamp()
);

-- Entradas y salidas de cada cuenta, en su propia moneda y con signo.
create view account_flows as
  select user_id, account_id, date, created_at,
         case type when 'ingreso' then amount_cents else -amount_cents end as delta
    from movements where deleted_at is null and account_id is not null
  union all
  select user_id, to_account_id, date, created_at, coalesce(received_cents, amount_cents)
    from movements where deleted_at is null and to_account_id is not null
  union all
  select user_id, account_id, date, created_at,
         case when type in ('dividendo','venta') then amount_cents else -amount_cents end
    from investment_events;
