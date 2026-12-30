-- Tasa anual que cobra una deuda, en porcentaje. Vacía si no se conoce; 0 si es sin intereses.
alter table accounts add column annual_rate numeric(6,3) check (annual_rate >= 0 and annual_rate <= 500);
alter table accounts add constraint tasa_solo_en_deudas check (annual_rate is null or type in ('tarjeta','prestamo'));

-- Último día en que un programado puede registrarse, incluido. Vacía si no termina.
alter table recurrences add column end_date date;
