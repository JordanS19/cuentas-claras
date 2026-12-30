-- Las cuentas de débito y ahorro también pueden generar intereses (nómina en CETES, cuentas remuneradas).
alter table accounts drop constraint tasa_solo_en_deudas;
alter table accounts add constraint tasa_en_deudas_y_disponible check (annual_rate is null or type in ('debito','ahorro','tarjeta','prestamo'));
