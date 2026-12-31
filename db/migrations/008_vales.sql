-- Vales de despensa: solo pagan ciertas categorías y no cuentan como dinero disponible ni como patrimonio.
alter table accounts drop constraint accounts_type_check;
alter table accounts add constraint accounts_type_check check (type in ('debito','efectivo','ahorro','inversion','vales','tarjeta','prestamo'));
create table voucher_categories (
  user_id uuid not null,
  account_id uuid not null,
  category_id uuid not null,
  primary key (account_id, category_id),
  foreign key (user_id, account_id) references accounts(user_id, id) on delete cascade,
  foreign key (user_id, category_id) references categories(user_id, id) on delete cascade
);
create index on voucher_categories (user_id);
