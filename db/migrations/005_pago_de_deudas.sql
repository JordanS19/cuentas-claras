-- Cuenta con la que normalmente se paga una deuda.
alter table accounts add column pay_from_account_id uuid;
alter table accounts add foreign key (user_id, pay_from_account_id) references accounts(user_id, id);
alter table accounts add constraint se_paga_solo_una_deuda check (pay_from_account_id is null or type in ('tarjeta','prestamo'));

-- Un programado también puede ser el pago de una deuda: sale de account_id y baja lo que se debe en to_account_id.
alter table recurrences drop constraint recurrences_type_check;
alter table recurrences add constraint recurrences_type_check check (type in ('gasto','ingreso','traspaso'));
alter table recurrences alter column category_id drop not null;
alter table recurrences add column to_account_id uuid;
alter table recurrences add foreign key (user_id, to_account_id) references accounts(user_id, id);
alter table recurrences add constraint recurrences_forma check (
  case when type = 'traspaso' then category_id is null and account_id is not null and to_account_id is not null and account_id <> to_account_id
       else category_id is not null and to_account_id is null end);
