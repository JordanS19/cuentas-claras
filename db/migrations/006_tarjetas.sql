-- Datos de una tarjeta de crédito. Los días son del mes; si el mes es más corto se usa el último.
alter table accounts add column credit_limit_cents bigint check (credit_limit_cents > 0);
alter table accounts add column cut_day int check (cut_day between 1 and 31);
alter table accounts add column due_day int check (due_day between 1 and 31);
alter table accounts add constraint datos_solo_de_tarjeta check (type = 'tarjeta' or (credit_limit_cents is null and cut_day is null and due_day is null));
