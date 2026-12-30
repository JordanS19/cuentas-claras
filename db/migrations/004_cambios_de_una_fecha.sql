-- Cambio a una sola fecha de un programado: otro monto, o que esa vez no ocurra.
create table recurrence_overrides (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  recurrence_id uuid not null,
  date date not null,
  amount_cents bigint check (amount_cents > 0),
  skipped boolean not null default false,
  created_at timestamptz not null default clock_timestamp(),
  check (skipped or amount_cents is not null),
  unique (recurrence_id, date),
  foreign key (user_id, recurrence_id) references recurrences(user_id, id) on delete cascade
);
create index on recurrence_overrides (user_id);
