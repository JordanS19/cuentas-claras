-- Límite puesto para un solo mes. Los demás se repiten hasta que otro los reemplace.
alter table budgets add column single boolean not null default false;
