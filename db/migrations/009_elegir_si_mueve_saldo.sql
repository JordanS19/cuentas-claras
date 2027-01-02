-- La persona puede decidir si un movimiento cambia el saldo. null: se decide por su fecha contra el saldo capturado.
alter table movements add column moves_balance boolean;
alter table movements add column moves_since timestamptz;
create or replace view account_flows as
  select user_id, account_id, date, created_at,
         case type when 'ingreso' then amount_cents else -amount_cents end as delta, moves_balance, moves_since
    from movements where deleted_at is null and account_id is not null
  union all
  select user_id, to_account_id, date, created_at, coalesce(received_cents, amount_cents), moves_balance, moves_since
    from movements where deleted_at is null and to_account_id is not null
  union all
  select user_id, account_id, date, created_at,
         case when type in ('dividendo','venta') then amount_cents else -amount_cents end, null::boolean, null::timestamptz
    from investment_events;
