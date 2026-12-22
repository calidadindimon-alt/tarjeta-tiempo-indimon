// Prueba de regresión de calcularJornadaDiaria() — la función que liquida cada día de nómina.
//
// No reimplementa la función: la EXTRAE textualmente del index.html real en cada corrida (ver
// extraer-calculadora.mjs) y prueba esa copia exacta. Si alguien cambia la lógica de horas en el
// futuro, esta prueba corre en segundos (`node tests/test-jornada-diaria.mjs`) y avisa antes de
// que un cálculo equivocado llegue a la nómina de un colaborador real.
import fs from 'fs';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { leerFuente, extraerCalculadora } from './extraer-calculadora.mjs';

const DIR_TESTS = dirname(fileURLToPath(import.meta.url));
const RUTA_INDEX = process.argv[2] || join(DIR_TESTS, '..', 'index.html');
const RUTA_EXTRAIDO = join(DIR_TESTS, '_extraido.cjs');

const fuente = leerFuente(RUTA_INDEX);
fs.writeFileSync(RUTA_EXTRAIDO, extraerCalculadora(fuente));
const require = createRequire(import.meta.url);
delete require.cache[RUTA_EXTRAIDO];
const { calcularJornadaDiaria, setCatalogosCache, setHorariosDiaCache } = require('./_extraido.cjs');

const results = [];
function aprox(a, b, eps = 0.01) { return Math.abs(a - b) <= eps; }

function caso(nombre, { catalogos = {}, reg, tope = 8, horariosDia = {} }, esperado) {
  setCatalogosCache({ horarios_obra: {}, festivos: [], ...catalogos });
  setHorariosDiaCache(horariosDia);
  const r = calcularJornadaDiaria(reg, tope);
  const campos = ['ord', 'extD', 'extN', 'recNoct', 'dominical', 'horas_dominicales', 'minutosTarde', 'horasDescontadasTardanza'];
  const diffs = [];
  for (const campo of campos) {
    const a = r[campo], e = esperado[campo];
    const ok = typeof e === 'boolean' ? a === e : aprox(a, e);
    if (!ok) diffs.push(`${campo}: esperado ${e}, obtuvo ${a}`);
  }
  const ok = diffs.length === 0;
  results.push({ nombre, ok, diffs, obtenido: r });
  console.log(`${ok ? '✅ PASS' : '❌ FAIL'} — ${nombre}`);
  if (!ok) diffs.forEach((d) => console.log(`      ${d}`));
}

// ---------------------------------------------------------------
// 1. Día normal, almuerzo asumido de 1h (nadie marcó almuerzo real)
// ---------------------------------------------------------------
caso('1. Jornada normal 7am-4pm, almuerzo asumido', {
  reg: { fecha: '2026-06-01', entrada: '07:00', salida: '16:00' },
}, { ord: 8, extD: 0, extN: 0, recNoct: 0, dominical: false, horas_dominicales: 0, minutosTarde: 0, horasDescontadasTardanza: 0 });

// ---------------------------------------------------------------
// 2. Jornada larga -> genera horas extra diurnas
// ---------------------------------------------------------------
caso('2. Jornada 7am-6pm (lunes, obra sin horario) -> salida pactada 16:30: 8,5 ordinarias y 1,5 extra diurnas', {
  reg: { fecha: '2026-06-01', entrada: '07:00', salida: '18:00' },
}, { ord: 8.5, extD: 1.5, extN: 0, recNoct: 0, dominical: false, horas_dominicales: 0, minutosTarde: 0, horasDescontadasTardanza: 0 });

// ---------------------------------------------------------------
// 3. Turno nocturno completo cruzando medianoche (bug de la "madrugada")
// ---------------------------------------------------------------
caso('3. Turno nocturno 8pm-4am, cruza medianoche', {
  reg: { fecha: '2026-06-01', entrada: '20:00', salida: '04:00' },
}, { ord: 7, extD: 0, extN: 0, recNoct: 7, dominical: false, horas_dominicales: 0, minutosTarde: 0, horasDescontadasTardanza: 0 });

// ---------------------------------------------------------------
// 4. Domingo con horas extra -> el recargo dominical se acumula con el de extra (Art. 179 CST)
// ---------------------------------------------------------------
caso('4. Domingo 7am-7pm -> dominical se paga sobre ordinarias Y extra', {
  reg: { fecha: '2026-06-07', entrada: '07:00', salida: '19:00' },
}, { ord: 8, extD: 4, extN: 0, recNoct: 0, dominical: true, horas_dominicales: 12, minutosTarde: 0, horasDescontadasTardanza: 0 });

// ---------------------------------------------------------------
// 5. Tardanza: se detecta y queda informativa, pero YA NO se descuenta del pago del día
// ---------------------------------------------------------------
caso('5. Llega 40min tarde -> tardanza informativa, ord NO se descuenta', {
  catalogos: { horarios_obra: { 'OBRA TEST': '07:00' } },
  reg: { fecha: '2026-01-19', obra: 'OBRA TEST', entrada: '07:40', salida: '16:00' },
}, { ord: 7.33, extD: 0, extN: 0, recNoct: 0, dominical: false, horas_dominicales: 0, minutosTarde: 40, horasDescontadasTardanza: 0.67 });

// ---------------------------------------------------------------
// 6. Llega temprano -> no se paga tiempo no autorizado antes de la hora oficial
// ---------------------------------------------------------------
caso('6. Llega 30min antes -> no infla las horas pagadas', {
  catalogos: { horarios_obra: { 'OBRA TEST': '07:00' } },
  reg: { fecha: '2026-01-19', obra: 'OBRA TEST', entrada: '06:30', salida: '15:00' },
}, { ord: 7, extD: 0, extN: 0, recNoct: 0, dominical: false, horas_dominicales: 0, minutosTarde: 0, horasDescontadasTardanza: 0 });

// ---------------------------------------------------------------
// 7. Almuerzo real marcado (1h exacta) -> se descuenta lo marcado, no el legal a ciegas
// ---------------------------------------------------------------
caso('7. Almuerzo real de 12 a 1pm (7:00-17:00, salida pactada 16:30) -> 8,5 ordinarias y 0,5 extra', {
  reg: { fecha: '2026-06-02', entrada: '07:00', salida: '17:00', almuerzo_inicio: '12:00', almuerzo_fin: '13:00' },
}, { ord: 8.5, extD: 0.5, extN: 0, recNoct: 0, dominical: false, horas_dominicales: 0, minutosTarde: 0, horasDescontadasTardanza: 0 });

// ---------------------------------------------------------------
// 8. Almuerzo demasiado corto (10 min, dos toques por error) -> se ignora, aplica el legal (bug C1)
// ---------------------------------------------------------------
caso('8. Almuerzo de 10min se ignora, aplica el legal de 1h', {
  reg: { fecha: '2026-06-02', entrada: '07:00', salida: '16:00', almuerzo_inicio: '12:00', almuerzo_fin: '12:10' },
}, { ord: 8, extD: 0, extN: 0, recNoct: 0, dominical: false, horas_dominicales: 0, minutosTarde: 0, horasDescontadasTardanza: 0 });

// ---------------------------------------------------------------
// 9. Almuerzo invertido (fin antes que inicio, error de digitación) -> se descarta (bug A1)
// ---------------------------------------------------------------
caso('9. Almuerzo invertido (13:00 -> 12:00) se descarta', {
  reg: { fecha: '2026-06-02', entrada: '07:00', salida: '16:00', almuerzo_inicio: '13:00', almuerzo_fin: '12:00' },
}, { ord: 8, extD: 0, extN: 0, recNoct: 0, dominical: false, horas_dominicales: 0, minutosTarde: 0, horasDescontadasTardanza: 0 });

// ---------------------------------------------------------------
// 10. Sin entrada o sin salida -> día sin liquidar, todo en cero
// ---------------------------------------------------------------
caso('10a. Sin hora de entrada', {
  reg: { fecha: '2026-06-01', entrada: null, salida: '16:00' },
}, { ord: 0, extD: 0, extN: 0, recNoct: 0, dominical: false, horas_dominicales: 0, minutosTarde: 0, horasDescontadasTardanza: 0 });

caso('10b. Sin hora de salida', {
  reg: { fecha: '2026-06-01', entrada: '07:00', salida: null },
}, { ord: 0, extD: 0, extN: 0, recNoct: 0, dominical: false, horas_dominicales: 0, minutosTarde: 0, horasDescontadasTardanza: 0 });

// ---------------------------------------------------------------
// 11. Recargo nocturno ORDINARIO (parte de la jornada normal cae de noche, sin ser turno completo)
// ---------------------------------------------------------------
caso('11. Turno 2pm-10pm -> 3h de recargo nocturno ordinario', {
  reg: { fecha: '2026-06-01', entrada: '14:00', salida: '22:00' },
}, { ord: 7, extD: 0, extN: 0, recNoct: 3, dominical: false, horas_dominicales: 0, minutosTarde: 0, horasDescontadasTardanza: 0 });

// ---------------------------------------------------------------
// 12. Horas EXTRA que caen en horario nocturno (75% recargo extra nocturna)
// ---------------------------------------------------------------
caso('12. Turno 10am-9pm (salida pactada 19:30) -> 1,5 h extra nocturnas y 0,5 h de recargo nocturno ordinario', {
  reg: { fecha: '2026-06-01', entrada: '10:00', salida: '21:00' },
}, { ord: 8.5, extD: 0, extN: 1.5, recNoct: 0.5, dominical: false, horas_dominicales: 0, minutosTarde: 0, horasDescontadasTardanza: 0 });

// ---------------------------------------------------------------
// 13+. Clasificación por SEMANA: ordinarias hasta la meta semanal (tope diario de 9 h), extras solo lo que pase
// ---------------------------------------------------------------
const CERO = { extN: 0, recNoct: 0, dominical: false, horas_dominicales: 0, minutosTarde: 0, horasDescontadasTardanza: 0 };
caso('13. Día de 8,5 h con meta semanal por cumplir (quedan 33,5 h) -> 8,5 ordinarias, 0 extras', {
  reg: { fecha: '2026-10-13', entrada: '07:30', salida: '17:00', almuerzo_inicio: '12:00', almuerzo_fin: '13:00' }, tope: 33.5,
}, { ord: 8.5, extD: 0, ...CERO });
caso('14. Martes 7:00-18:00 (10 h) aunque falte meta semanal -> 8,5 ordinarias (horario pactado), 1,5 extra', {
  reg: { fecha: '2026-10-13', entrada: '07:00', salida: '18:00', almuerzo_inicio: '12:00', almuerzo_fin: '13:00' }, tope: 42,
}, { ord: 8.5, extD: 1.5, ...CERO });

// Opción B con los casos reales de la semana del 12 al 18 de octubre de 2026 (BODEGA, hora oficial 07:30).
const BODEGA = { horarios_obra: { BODEGA: '07:30' } };
caso('24. Viernes 7:30-18:30 (Jovanny) -> 8 ordinarias y 2 extra (salida pactada del viernes 16:30)', {
  catalogos: BODEGA, reg: { fecha: '2026-10-16', obra: 'BODEGA', entrada: '07:30', salida: '18:30', almuerzo_inicio: '12:00', almuerzo_fin: '13:00' }, tope: 9,
}, { ord: 8, extD: 2, ...CERO });
caso('25. Viernes 7:30-17:30 (Brayan) -> 8 ordinarias y 1 extra (antes 9 y 0)', {
  catalogos: BODEGA, reg: { fecha: '2026-10-16', obra: 'BODEGA', entrada: '07:30', salida: '17:30', almuerzo_inicio: '12:00', almuerzo_fin: '13:00' }, tope: 9,
}, { ord: 8, extD: 1, ...CERO });
caso('26. Viernes 7:25-19:26 con almuerzo de 62 min (Sandra) -> 7,97 ordinarias, 2,5 extra diurnas, 0,43 extra nocturnas', {
  catalogos: BODEGA, reg: { fecha: '2026-10-16', obra: 'BODEGA', entrada: '07:25', salida: '19:26', almuerzo_inicio: '12:11', almuerzo_fin: '13:13' }, tope: 9,
}, { ord: 7.97, extD: 2.5, ...CERO, extN: 0.43 });
caso('27. Sábado 7:30-18:30 con 30 min de almuerzo, aunque falte meta semanal -> todo extra (10,5)', {
  catalogos: BODEGA, reg: { fecha: '2026-10-17', obra: 'BODEGA', entrada: '07:30', salida: '18:30', almuerzo_inicio: '14:00', almuerzo_fin: '14:30' }, tope: 24,
}, { ord: 0, extD: 10.5, ...CERO });
caso('28. Llega tarde (9:00) y se queda hasta 18:30 -> 7 ordinarias y 1,5 extra; la tardanza queda aparte para RRHH', {
  catalogos: BODEGA, reg: { fecha: '2026-10-20', obra: 'BODEGA', entrada: '09:00', salida: '18:30', almuerzo_inicio: '12:00', almuerzo_fin: '13:00' }, tope: 42,
}, { ord: 7, extD: 1.5, extN: 0, recNoct: 0, dominical: false, horas_dominicales: 0, minutosTarde: 90, horasDescontadasTardanza: 1.5 });
caso('29. Tolerancia de salida: sale 17:01 un martes -> 8,5 ordinarias y 0 extra (sin 0,02 h sueltas)', {
  catalogos: BODEGA, reg: { fecha: '2026-10-20', obra: 'BODEGA', entrada: '07:30', salida: '17:01', almuerzo_inicio: '12:00', almuerzo_fin: '13:00' }, tope: 42,
}, { ord: 8.5, extD: 0, ...CERO });
caso('30. Tolerancia de salida: sale 17:14 -> todavía sin extra', {
  catalogos: BODEGA, reg: { fecha: '2026-10-20', obra: 'BODEGA', entrada: '07:30', salida: '17:14', almuerzo_inicio: '12:00', almuerzo_fin: '13:00' }, tope: 42,
}, { ord: 8.5, extD: 0, ...CERO });
caso('31. Sale 17:15 -> se paga como extra todo desde las 17:00 (0,25 h)', {
  catalogos: BODEGA, reg: { fecha: '2026-10-20', obra: 'BODEGA', entrada: '07:30', salida: '17:15', almuerzo_inicio: '12:00', almuerzo_fin: '13:00' }, tope: 42,
}, { ord: 8.5, extD: 0.25, ...CERO });
caso('32. Viernes sale 17:02 (salida pactada 16:30) -> 8 ordinarias y 0,53 extra', {
  catalogos: BODEGA, reg: { fecha: '2026-10-16', obra: 'BODEGA', entrada: '07:30', salida: '17:02', almuerzo_inicio: '12:00', almuerzo_fin: '13:00' }, tope: 8.03,
}, { ord: 8, extD: 0.53, ...CERO });
caso('33. Entrada temprana autorizada 7:00 y salida 17:30 -> el horario corre desde las 7:00: 8,5 ordinarias y 1 extra', {
  catalogos: BODEGA, reg: { fecha: '2026-10-20', obra: 'BODEGA', entrada: '07:00', salida: '17:30', almuerzo_inicio: '12:00', almuerzo_fin: '13:00', entrada_temprana_autorizada: true }, tope: 42,
}, { ord: 8.5, extD: 1, ...CERO });
caso('34. Festivo trabajado (lunes 12 oct) sigue la regla anterior: ordinarias con recargo festivo', {
  reg: { fecha: '2026-10-12', entrada: '06:59', salida: '15:07' }, tope: 42,
}, { ord: 7.13, extD: 0, extN: 0, recNoct: 0, dominical: true, horas_dominicales: 7.13, minutosTarde: 0, horasDescontadasTardanza: 0 });
caso('15. Quedan 8 h de meta y se trabajan 8,5 -> 8 ordinarias y 0,5 extra', {
  reg: { fecha: '2026-10-16', entrada: '07:30', salida: '17:00', almuerzo_inicio: '12:00', almuerzo_fin: '13:00' }, tope: 8,
}, { ord: 8, extD: 0.5, ...CERO });
caso('16. Meta semanal ya cumplida -> todo el día (sábado de 4 h) es extra', {
  reg: { fecha: '2026-10-17', entrada: '07:00', salida: '11:00' }, tope: 0,
}, { ord: 0, extD: 4, ...CERO });

// Entrada temprana: BODEGA tiene hora oficial 07:30. Si llegan antes SIN autorización, lo anterior a las 07:30 no se paga;
// si Admin la dejó autorizada (los citaron más temprano), se paga desde la hora real.
caso('21. Entrada 07:00 en BODEGA (oficial 07:30) SIN autorización -> se paga desde las 07:30', {
  catalogos: { horarios_obra: { BODEGA: '07:30' } },
  reg: { fecha: '2026-10-20', obra: 'BODEGA', entrada: '07:00', salida: '16:30', almuerzo_inicio: '12:00', almuerzo_fin: '13:00' }, tope: 33.5,
}, { ord: 8, extD: 0, ...CERO });
caso('22. Entrada 07:00 en BODEGA CON entrada temprana autorizada -> se paga desde las 07:00 (8,5 h)', {
  catalogos: { horarios_obra: { BODEGA: '07:30' } },
  reg: { fecha: '2026-10-20', obra: 'BODEGA', entrada: '07:00', salida: '16:30', almuerzo_inicio: '12:00', almuerzo_fin: '13:00', entrada_temprana_autorizada: true }, tope: 33.5,
}, { ord: 8.5, extD: 0, ...CERO });
caso('23. La autorización no cambia la tardanza: entrada 08:00 con autorización sigue siendo 30 min tarde', {
  catalogos: { horarios_obra: { BODEGA: '07:30' } },
  reg: { fecha: '2026-10-20', obra: 'BODEGA', entrada: '08:00', salida: '16:30', almuerzo_inicio: '12:00', almuerzo_fin: '13:00', entrada_temprana_autorizada: true }, tope: 33.5,
}, { ord: 7.5, extD: 0, extN: 0, recNoct: 0, dominical: false, horas_dominicales: 0, minutosTarde: 30, horasDescontadasTardanza: 0.5 });

caso('43. Almuerzo de 59 min y salida 17:01 (Franklin, 20 oct) -> 8,52 ordinarias, sin 0,02 h de extra', {
  catalogos: { horarios_obra: { PLANTA: '07:30' } }, reg: { fecha: '2026-10-20', obra: 'PLANTA', entrada: '07:26', salida: '17:01', almuerzo_inicio: '12:02', almuerzo_fin: '13:01' }, tope: 42,
}, { ord: 8.52, extD: 0, ...CERO });
caso('44. Almuerzo de 30 min y salida 17:00 -> el sobrante de 30 min sí es extra (pasa la tolerancia)', {
  catalogos: { horarios_obra: { PLANTA: '07:30' } }, reg: { fecha: '2026-10-20', obra: 'PLANTA', entrada: '07:30', salida: '17:00', almuerzo_inicio: '12:00', almuerzo_fin: '12:30' }, tope: 42,
}, { ord: 8.5, extD: 0.5, ...CERO });

// Jornada propia por obra (Admin → "Horarios por Obra").
const POSTOBON = { horarios_obra: { POSTOBON: '07:00' }, jornadas_obra: { POSTOBON: { entrada: '07:00', salida_lj: '16:00', salida_v: '16:00', almuerzo: true, sabado: { entrada: '07:00', salida: '09:00', almuerzo: false } } } };
caso('35. Obra con jornada propia (L-V 7:00-16:00): martes 7:00-18:00 -> 8 ordinarias y 2 extra', {
  catalogos: POSTOBON, reg: { fecha: '2026-10-20', obra: 'POSTOBON', entrada: '07:00', salida: '18:00', almuerzo_inicio: '12:00', almuerzo_fin: '13:00' }, tope: 42,
}, { ord: 8, extD: 2, ...CERO });
caso('36. Sábado pactado 7:00-9:00: trabaja 7:00-11:00 -> 2 ordinarias y 2 extra', {
  catalogos: POSTOBON, reg: { fecha: '2026-10-24', obra: 'POSTOBON', entrada: '07:00', salida: '11:00' }, tope: 42,
}, { ord: 2, extD: 2, ...CERO });
caso('37. Sábado pactado: llega 7:30 (tarde) y sale 9:00 -> 1,5 ordinarias, tardanza de 30 min', {
  catalogos: POSTOBON, reg: { fecha: '2026-10-24', obra: 'POSTOBON', entrada: '07:30', salida: '09:00' }, tope: 42,
}, { ord: 1.5, extD: 0, extN: 0, recNoct: 0, dominical: false, horas_dominicales: 0, minutosTarde: 30, horasDescontadasTardanza: 0.5 });
const SINALMUERZO = { horarios_obra: { TURNO: '06:00' }, jornadas_obra: { TURNO: { entrada: '06:00', salida_lj: '14:00', salida_v: '14:00', almuerzo: false, sabado: null } } };
caso('38. Obra sin almuerzo (6:00-14:00 = 8 h): lunes 6:00-15:00 sin marcar almuerzo -> no se descuenta: 8 ordinarias y 1 extra', {
  catalogos: SINALMUERZO, reg: { fecha: '2026-10-19', obra: 'TURNO', entrada: '06:00', salida: '15:00' }, tope: 42,
}, { ord: 8, extD: 1, ...CERO });
caso('39. Obra sin sábado en su jornada: el sábado sigue siendo todo extra', {
  catalogos: SINALMUERZO, reg: { fecha: '2026-10-24', obra: 'TURNO', entrada: '06:00', salida: '10:00' }, tope: 42,
}, { ord: 0, extD: 4, ...CERO });
// Salidas a cita o permiso dentro del turno ("Salir a una cita o permiso" / "Ya volví"): el tiempo fuera no es
// trabajado (no puede volverse extra), pero dentro del horario pactado es permiso pagado (horasPermiso, aparte).
function casoPermiso(nombre, reg, esperado) {
  setCatalogosCache({ horarios_obra: { BODEGA: '07:00' }, festivos: [] });
  const r = calcularJornadaDiaria(reg, 42);
  const ok = aprox(r.ord, esperado.ord) && aprox(r.extD, esperado.extD) && aprox(r.horasPermiso, esperado.permiso);
  results.push({ nombre, ok, diffs: [], obtenido: r });
  console.log(`${ok ? '✅ PASS' : '❌ FAIL'} — ${nombre}${ok ? '' : `  (esperado ${JSON.stringify(esperado)}, obtuvo ord ${r.ord} extD ${r.extD} permiso ${r.horasPermiso})`}`);
}
casoPermiso('45. Cita 10:00-13:00 sin marcar almuerzo (el almuerzo cae dentro de la cita), sale 16:30 -> 6,5 ord + 2 h de permiso = 8,5 pactadas',
  { fecha: '2026-11-11', obra: 'BODEGA', entrada: '07:00', salida: '16:30', salidas_permiso: [{ motivo: 'Cita médica', sale: '10:00', vuelve: '13:00' }] },
  { ord: 6.5, extD: 0, permiso: 2 });
casoPermiso('46. Cita 8:00-10:00 con almuerzo marcado 12:00-13:00, sale 16:30 -> 6,5 ord + 2 h de permiso = 8,5 pactadas',
  { fecha: '2026-11-11', obra: 'BODEGA', entrada: '07:00', salida: '16:30', almuerzo_inicio: '12:00', almuerzo_fin: '13:00', salidas_permiso: [{ motivo: 'Cita médica', sale: '08:00', vuelve: '10:00' }] },
  { ord: 6.5, extD: 0, permiso: 2 });
casoPermiso('47. Permiso 14:00-16:00 y se queda hasta 18:00 -> el tiempo fuera no se vuelve extra: 6,5 ord + 1,5 extra + 2 h de permiso',
  { fecha: '2026-11-11', obra: 'BODEGA', entrada: '07:00', salida: '18:00', almuerzo_inicio: '12:00', almuerzo_fin: '13:00', salidas_permiso: [{ motivo: 'Permiso personal', sale: '14:00', vuelve: '16:00' }] },
  { ord: 6.5, extD: 1.5, permiso: 2 });
casoPermiso('48. Permiso después de la salida pactada (17:00-18:00, vuelve y trabaja hasta 19:00) -> sin permiso pagado fuera del horario',
  { fecha: '2026-11-11', obra: 'BODEGA', entrada: '07:00', salida: '19:00', almuerzo_inicio: '12:00', almuerzo_fin: '13:00', salidas_permiso: [{ motivo: 'Permiso personal', sale: '17:00', vuelve: '18:00' }] },
  { ord: 8.5, extD: 1.5, permiso: 0 });
casoPermiso('49. "No vuelvo hoy": sale 10:00 a la cita y no regresa -> 3 ord + 5,5 h de permiso (lo que faltaba, sin el almuerzo)',
  { fecha: '2026-11-11', obra: 'BODEGA', entrada: '07:00', salida: '10:00', salidas_permiso: [{ motivo: 'Cita médica', sale: '10:00', vuelve: null, sin_regreso: true }] },
  { ord: 3, extD: 0, permiso: 5.5 });
casoPermiso('50. "No vuelvo hoy" habiendo llegado tarde (8:00) -> el permiso no cubre la tardanza: 2 ord + 5,5 h',
  { fecha: '2026-11-11', obra: 'BODEGA', entrada: '08:00', salida: '10:00', salidas_permiso: [{ motivo: 'Cita médica', sale: '10:00', vuelve: null, sin_regreso: true }] },
  { ord: 2, extD: 0, permiso: 5.5 });
casoPermiso('51. Día sin salidas a permiso -> horasPermiso 0 y todo igual que antes',
  { fecha: '2026-11-11', obra: 'BODEGA', entrada: '07:00', salida: '16:30' },
  { ord: 8.5, extD: 0, permiso: 0 });
const NOCHE = { horarios_obra: { NOCHE: '22:00' }, jornadas_obra: { NOCHE: { entrada: '22:00', salida_lj: '06:00', salida_v: '06:00', almuerzo: false, sabado: null } } };
caso('40. Obra de turno nocturno 22:00-06:00 (cruza medianoche): lunes 22:00-07:00 -> 8 ordinarias con recargo nocturno y 1 extra', {
  catalogos: NOCHE, reg: { fecha: '2026-10-19', obra: 'NOCHE', entrada: '22:00', salida: '07:00' }, tope: 42,
}, { ord: 8, extD: 1, extN: 0, recNoct: 8, dominical: false, horas_dominicales: 0, minutosTarde: 0, horasDescontadasTardanza: 0 });
{
  const { horasPactadasJornadaObra } = require('./_extraido.cjs');
  const t = horasPactadasJornadaObra(POSTOBON.jornadas_obra.POSTOBON);
  const ok = aprox(t.lj, 8) && aprox(t.v, 8) && aprox(t.sab, 2) && aprox(t.total, 42);
  results.push({ nombre: '41. Suma semanal de la jornada POSTOBON = 42 h', ok, diffs: [] });
  console.log(`${ok ? '✅ PASS' : '❌ FAIL'} — 41. Suma semanal de la jornada POSTOBON = 42 h ${ok ? '' : JSON.stringify(t)}`);
  const n = horasPactadasJornadaObra(NOCHE.jornadas_obra.NOCHE);
  const ok2 = aprox(n.lj, 8) && aprox(n.total, 40);
  results.push({ nombre: '42. Jornada nocturna que cruza medianoche suma 8 h por día (40 h)', ok: ok2, diffs: [] });
  console.log(`${ok2 ? '✅ PASS' : '❌ FAIL'} — 42. Jornada nocturna que cruza medianoche suma 8 h por día (40 h) ${ok2 ? '' : JSON.stringify(n)}`);
}

// Semana completa, día por día, igual que se guarda al marcar cada salida (acumulando lo ordinario ya usado).
function semana(meta, dias) {
  let acum = 0, ord = 0, ext = 0;
  for (const [fecha, entrada, salida] of dias) {
    setCatalogosCache({ horarios_obra: {}, festivos: [] });
    const r = calcularJornadaDiaria({ fecha, entrada, salida, almuerzo_inicio: '12:00', almuerzo_fin: '13:00' }, meta - acum);
    acum += r.ord; ord += r.ord; ext += r.extD + r.extN;
  }
  return { ord: Math.round(ord * 100) / 100, ext: Math.round(ext * 100) / 100 };
}
function casoSemana(nombre, meta, dias, esperado) {
  const o = semana(meta, dias);
  const ok = aprox(o.ord, esperado.ord) && aprox(o.ext, esperado.ext);
  results.push({ nombre, ok, diffs: [], obtenido: o });
  console.log(`${ok ? '✅ PASS' : '❌ FAIL'} — ${nombre}${ok ? '' : `  (esperado ${JSON.stringify(esperado)}, obtuvo ${JSON.stringify(o)})`}`);
}
casoSemana('17. Semana normal 8,5 h lun-jue + 8 h vie (42 h) -> 42 ordinarias, 0 extras', 42,
  [['2026-10-19', '07:30', '17:00'], ['2026-10-20', '07:30', '17:00'], ['2026-10-21', '07:30', '17:00'], ['2026-10-22', '07:30', '17:00'], ['2026-10-23', '07:30', '16:30']],
  { ord: 42, ext: 0 });
casoSemana('18. Semana con lunes festivo (meta 33,5) y 33,5 h trabajadas -> 33,5 ordinarias, 0 extras', 33.5,
  [['2026-10-13', '07:30', '17:00'], ['2026-10-14', '07:30', '17:00'], ['2026-10-15', '07:30', '17:00'], ['2026-10-16', '07:30', '16:30']],
  { ord: 33.5, ext: 0 });
casoSemana('19. Semana con tardanza (menos de la meta) -> todo ordinario, sin extras inventadas', 42,
  [['2026-10-19', '08:00', '17:00'], ['2026-10-20', '07:30', '17:00'], ['2026-10-21', '07:30', '17:00'], ['2026-10-22', '07:30', '17:00'], ['2026-10-23', '07:30', '16:30']],
  { ord: 41.5, ext: 0 });
casoSemana('20. Obra con sábado: lun-vie 8,5 h + sábado 7:00-14:00 (6 h netas) = 48,5 h -> 42 ordinarias y 6,5 extras (lo que pasa de la meta)', 42,
  [['2026-10-19', '07:00', '16:30'], ['2026-10-20', '07:00', '16:30'], ['2026-10-21', '07:00', '16:30'], ['2026-10-22', '07:00', '16:30'], ['2026-10-23', '07:00', '16:30'], ['2026-10-24', '07:00', '14:00']],
  { ord: 42, ext: 6.5 });

// Domingo todo extra (dic-2026, desde el 01-nov-2026): el domingo no completa la meta de la semana.
caso('D1. Domingo 13-dic 07:01–13:59 con 1,5 h faltantes -> todo extra dominical (0 ord)', {
  reg: { fecha: '2026-12-13', entrada: '07:01', salida: '13:59' }, tope: 1.5,
}, { ord: 0, extD: 6.97, extN: 0, recNoct: 0, dominical: true, horas_dominicales: 6.97, minutosTarde: 0, horasDescontadasTardanza: 0 });
caso('D2. Domingo 20-dic 07:00–21:00 -> todo extra: diurna hasta 19:00 y nocturna después', {
  reg: { fecha: '2026-12-20', entrada: '07:00', salida: '21:00' },
}, { ord: 0, extD: 12, extN: 2, recNoct: 0, dominical: true, horas_dominicales: 14, minutosTarde: 0, horasDescontadasTardanza: 0 });
caso('D3. Domingo de octubre (antes del cambio) -> sigue igual: ordinarias hasta el tope', {
  reg: { fecha: '2026-10-25', entrada: '07:00', salida: '19:00' },
}, { ord: 8, extD: 4, extN: 0, recNoct: 0, dominical: true, horas_dominicales: 12, minutosTarde: 0, horasDescontadasTardanza: 0 });
caso('D4. Festivo entre semana (martes 8-dic) -> no cambia: ordinarias hasta el tope', {
  reg: { fecha: '2026-12-08', entrada: '07:00', salida: '12:00' },
}, { ord: 5, extD: 0, extN: 0, recNoct: 0, dominical: true, horas_dominicales: 5, minutosTarde: 0, horasDescontadasTardanza: 0 });

// 35 h (dic-2026): el sábado respeta lo que el visto bueno pasó a completar la meta; el domingo nunca.
caso('E1. Sábado 12-dic con 2 h que completaron las 35 -> 2 ord y 3 extra', {
  reg: { fecha: '2026-12-12', entrada: '07:30', salida: '12:30', horas_reponen_meta: 2 }, tope: 35,
}, { ord: 2, extD: 3, extN: 0, recNoct: 0, dominical: false, horas_dominicales: 0, minutosTarde: 0, horasDescontadasTardanza: 0 });
caso('E2. Domingo 13-dic con horas_reponen_meta -> no se toca: todo extra', {
  reg: { fecha: '2026-12-13', entrada: '07:30', salida: '12:30', horas_reponen_meta: 2 }, tope: 35,
}, { ord: 0, extD: 5, extN: 0, recNoct: 0, dominical: true, horas_dominicales: 5, minutosTarde: 0, horasDescontadasTardanza: 0 });

console.log('\n========== RESUMEN ==========');
// Hora de entrada del día (nov-2026): el horario de la obra rige TODOS los días (también sábado, domingo y festivo), salvo
// que el supervisor fije para ese día otra hora de entrada (horarios_dia): ahí se paga desde esa hora y la tardanza se mide
// contra ella.
const CORRUGADOS = { horarios_obra: { CORR: '07:30' }, jornadas_obra: { CORR: { entrada: '07:30', salida_lj: '17:00', salida_v: '16:30', hora_almuerzo: '12:30', almuerzo: true, sabado: null } } };
const HD = (fecha, entrada) => ({ [`${fecha}|CORR`]: { obra: 'CORR', fecha, entrada, por_nombre: 'SUPERVISOR' } });
const t0 = { recNoct: 0, dominical: false, horas_dominicales: 0 };
caso('53. Sábado sin hora del supervisor, 7:00–15:00 -> cuenta desde las 7:30 de la obra: 7,5 h extra', {
  catalogos: CORRUGADOS, reg: { fecha: '2026-11-21', obra: 'CORR', entrada: '07:00', salida: '15:00' }, tope: 42,
}, { ord: 0, extD: 7.5, extN: 0, ...t0, minutosTarde: 0, horasDescontadasTardanza: 0 });
caso('54. Sábado con hora del supervisor 7:00, entra 7:00–15:00 -> cuenta desde las 7:00: 8 h extra', {
  catalogos: CORRUGADOS, horariosDia: HD('2026-11-21', '07:00'), reg: { fecha: '2026-11-21', obra: 'CORR', entrada: '07:00', salida: '15:00' }, tope: 42,
}, { ord: 0, extD: 8, extN: 0, ...t0, minutosTarde: 0, horasDescontadasTardanza: 0 });
caso('55. Sábado con hora del supervisor 7:00, llega 7:20 -> tardanza de 20 min (contra las 7:00, no las 7:30)', {
  catalogos: CORRUGADOS, horariosDia: HD('2026-11-21', '07:00'), reg: { fecha: '2026-11-21', obra: 'CORR', entrada: '07:20', salida: '13:00' }, tope: 42,
}, { ord: 0, extD: 5.67, extN: 0, ...t0, minutosTarde: 20, horasDescontadasTardanza: 0.33 });
caso('56. Sábado sin hora del supervisor, llega 7:50 -> tardanza de 20 min contra las 7:30 de la obra', {
  catalogos: CORRUGADOS, reg: { fecha: '2026-11-21', obra: 'CORR', entrada: '07:50', salida: '13:00' }, tope: 42,
}, { ord: 0, extD: 5.17, extN: 0, ...t0, minutosTarde: 20, horasDescontadasTardanza: 0.33 });
caso('57. Martes con hora del supervisor 6:00: entra 6:00–15:30 -> 8,5 ordinarias, la salida pactada se corre a las 15:30', {
  catalogos: CORRUGADOS, horariosDia: HD('2026-11-24', '06:00'), reg: { fecha: '2026-11-24', obra: 'CORR', entrada: '06:00', salida: '15:30', almuerzo_inicio: '12:00', almuerzo_fin: '13:00' }, tope: 42,
}, { ord: 8.5, extD: 0, extN: 0, ...t0, minutosTarde: 0, horasDescontadasTardanza: 0 });
caso('58. Martes sin hora del supervisor no cambia: 7:00–17:00 sigue contando desde las 7:30', {
  catalogos: CORRUGADOS, reg: { fecha: '2026-11-24', obra: 'CORR', entrada: '07:00', salida: '17:00', almuerzo_inicio: '12:30', almuerzo_fin: '13:30' }, tope: 42,
}, { ord: 8.5, extD: 0, extN: 0, ...t0, minutosTarde: 0, horasDescontadasTardanza: 0 });
caso('59. Festivo con hora del supervisor 6:50: 6:52–16:39 -> cuenta desde las 6:52 (8,78 h de festivo)', {
  catalogos: CORRUGADOS, horariosDia: HD('2026-11-16', '06:50'), reg: { fecha: '2026-11-16', obra: 'CORR', entrada: '06:52', salida: '16:39', almuerzo_inicio: '12:00', almuerzo_fin: '13:00' }, tope: 42,
}, { ord: 8.78, extD: 0, extN: 0, recNoct: 0, dominical: true, horas_dominicales: 8.78, minutosTarde: 0, horasDescontadasTardanza: 0 });
caso('60. La hora del supervisor es solo de SU obra: otra obra el mismo día sigue con su horario', {
  catalogos: { ...CORRUGADOS, horarios_obra: { CORR: '07:30', OTRA: '07:30' }, jornadas_obra: { ...CORRUGADOS.jornadas_obra, OTRA: CORRUGADOS.jornadas_obra.CORR } }, horariosDia: HD('2026-11-21', '07:00'),
  reg: { fecha: '2026-11-21', obra: 'OTRA', entrada: '07:00', salida: '15:00' }, tope: 42,
}, { ord: 0, extD: 7.5, extN: 0, ...t0, minutosTarde: 0, horasDescontadasTardanza: 0 });

// Semana con un festivo desde dic-2026 (meta 35 h). Decisión del 17-dic-2026 (aplica desde el 01-dic): lo de después del
// horario sale como EXTRA; solo pasa a ordinario lo que el supervisor usó para completar las 35 h (horas_reponen_meta).
const tz = { minutosTarde: 0, horasDescontadasTardanza: 0, ...t0 };
caso('61. Viernes 11-dic-2026 (semana del festivo 8-dic), obra sale 16:30, sale 17:00, sin visto bueno -> 8 ordinarias, 0,5 extra', {
  catalogos: CORRUGADOS, reg: { fecha: '2026-12-11', obra: 'CORR', entrada: '07:30', salida: '17:00' }, tope: 35 - 25.5,
}, { ord: 8, extD: 0.5, extN: 0, ...tz });
caso('61b. Mismo viernes con 0,5 h repuestas por el supervisor -> 8,5 ordinarias, 0 extra', {
  catalogos: CORRUGADOS, reg: { fecha: '2026-12-11', obra: 'CORR', entrada: '07:30', salida: '17:00', horas_reponen_meta: 0.5 }, tope: 35 - 25.5,
}, { ord: 8.5, extD: 0, extN: 0, ...tz });
caso('62. Mismo viernes saliendo 18:00, sin visto bueno -> 8 ordinarias, 1,5 extra', {
  catalogos: CORRUGADOS, reg: { fecha: '2026-12-11', obra: 'CORR', entrada: '07:30', salida: '18:00' }, tope: 35 - 25.5,
}, { ord: 8, extD: 1.5, extN: 0, ...tz });
caso('62b. Saliendo 18:00 con 1,5 h repuestas -> máximo 9 h ordinarias al día, 0,5 extra', {
  catalogos: CORRUGADOS, reg: { fecha: '2026-12-11', obra: 'CORR', entrada: '07:30', salida: '18:00', horas_reponen_meta: 1.5 }, tope: 35 - 25.5,
}, { ord: 9, extD: 0.5, extN: 0, ...tz });
caso('62c. Repuestas 1 h pero solo le faltaban 0,5 h a la semana (tope 8,5) -> 8,5 ordinarias, 1 extra', {
  catalogos: CORRUGADOS, reg: { fecha: '2026-12-11', obra: 'CORR', entrada: '07:30', salida: '18:00', horas_reponen_meta: 1 }, tope: 8.5,
}, { ord: 8.5, extD: 1, extN: 0, ...tz });
caso('63. Semana del festivo pero ya completó las 35 h (tope 8) -> lo de después del horario sí es extra', {
  catalogos: CORRUGADOS, reg: { fecha: '2026-12-11', obra: 'CORR', entrada: '07:30', salida: '17:00' }, tope: 8,
}, { ord: 8, extD: 0.5, extN: 0, ...tz });
caso('63b. Viernes normal 18-dic que completa 0,5 h de un festivo anterior -> 8,5 ordinarias (aunque pase de 42)', {
  catalogos: CORRUGADOS, reg: { fecha: '2026-12-18', obra: 'CORR', entrada: '07:30', salida: '17:00', horas_reponen_deuda: 0.5 }, tope: 8,
}, { ord: 8.5, extD: 0, extN: 0, ...tz });
caso('63c. Sábado que completa 1 h de un festivo anterior -> 1 ordinaria, lo demás extra', {
  catalogos: CORRUGADOS, reg: { fecha: '2026-12-19', obra: 'OTRA', entrada: '07:30', salida: '12:30', horas_reponen_deuda: 1 }, tope: 0,
}, { ord: 1, extD: 4, extN: 0, ...tz });
caso('63d. Domingo con horas_reponen_deuda -> no se toca: todo extra dominical', {
  catalogos: CORRUGADOS, reg: { fecha: '2026-12-20', obra: 'CORR', entrada: '07:30', salida: '12:30', horas_reponen_deuda: 1 }, tope: 0,
}, { ord: 0, extD: 5, extN: 0, recNoct: 0, dominical: true, horas_dominicales: 5, minutosTarde: 0, horasDescontadasTardanza: 0 });
caso('64. Semana normal (viernes 4-dic, sin festivo) -> sigue igual: 0,5 extra', {
  catalogos: CORRUGADOS, reg: { fecha: '2026-12-04', obra: 'CORR', entrada: '07:30', salida: '17:00' }, tope: 42 - 34,
}, { ord: 8, extD: 0.5, extN: 0, ...tz });
caso('65. Semana del festivo 16-nov-2026 (antes de diciembre) -> sigue igual: 0,5 extra', {
  catalogos: CORRUGADOS, reg: { fecha: '2026-11-20', obra: 'CORR', entrada: '07:30', salida: '17:00' }, tope: 33.5 - 25.5,
}, { ord: 8, extD: 0.5, extN: 0, ...tz });
caso('66. Semana Santa 2028 (dos festivos) -> sigue igual: lo de después del horario es extra', {
  catalogos: CORRUGADOS, reg: { fecha: '2028-04-12', obra: 'CORR', entrada: '07:30', salida: '18:00' }, tope: 25.5,
}, { ord: 8.5, extD: 1, extN: 0, ...tz });

// Pasantes (dic-2026): convenio de práctica, máx. 6 h por día de lunes a viernes (30 h/semana), sin extras ni recargos.
const PAS = { horarios_obra: { BOD: '07:30' }, jornadas_obra: { BOD: { entrada: '07:30', salida_lj: '17:00', salida_v: '16:30', hora_almuerzo: '12:00', almuerzo: true, sabado: null } },
  pasantes: { '555': { nombre: 'PASANTE PRUEBA', horas_dia: 6, horas_semana: 30 } } };
function casoPasante(nombre, reg, esperado) {
  setCatalogosCache({ festivos: [], ...PAS });
  setHorariosDiaCache({});
  const r = calcularJornadaDiaria({ obra: 'BOD', almuerzo_inicio: '12:00', almuerzo_fin: '13:00', ...reg }, 42);
  const ok = aprox(r.ord, esperado.ord) && aprox(r.extD, esperado.extD || 0) && aprox(r.extN, 0) && aprox(r.recNoct, 0) && aprox(r.horas_dominicales, 0) && aprox(r.excesoPasante ?? 0, esperado.exceso ?? 0);
  results.push({ nombre, ok, diffs: [], obtenido: r });
  console.log(`${ok ? '✅ PASS' : '❌ FAIL'} — ${nombre}${ok ? '' : `  (esperado ${JSON.stringify(esperado)}, obtuvo ord ${r.ord} extD ${r.extD} extN ${r.extN} recNoct ${r.recNoct} exceso ${r.excesoPasante})`}`);
}
casoPasante('P1. Pasante lunes 7:30–14:30 con almuerzo -> 6 h de práctica, sin exceso', { cedula: '555', fecha: '2026-12-14', entrada: '07:30', salida: '14:30' }, { ord: 6, exceso: 0 });
casoPasante('P2. Pasante se queda hasta las 17:00 -> 6 h, las 2,5 h de más no son extra (exceso)', { cedula: '555', fecha: '2026-12-14', entrada: '07:30', salida: '17:00' }, { ord: 6, exceso: 2.5 });
casoPasante('P3. Pasante el sábado 8:00–12:00 -> 0 h (solo lunes a viernes), 4 h de exceso', { cedula: '555', fecha: '2026-12-19', entrada: '08:00', salida: '12:00', almuerzo_inicio: null, almuerzo_fin: null }, { ord: 0, exceso: 4 });
casoPasante('P4. Pasante de noche 18:00–22:00 -> sin recargo nocturno ni extra nocturna', { cedula: '555', fecha: '2026-12-15', entrada: '18:00', salida: '22:00', almuerzo_inicio: null, almuerzo_fin: null }, { ord: 4, exceso: 0 });
casoPasante('P5. Pasante el festivo 25-dic -> 0 h, todo exceso', { cedula: '555', fecha: '2026-12-25', entrada: '08:00', salida: '12:00', almuerzo_inicio: null, almuerzo_fin: null }, { ord: 0, exceso: 4 });
casoPasante('P6. Mismo día de P2 pero NO es pasante -> 8,5 ord + 1 extra como siempre', { cedula: '999', fecha: '2026-12-14', entrada: '07:30', salida: '18:00' }, { ord: 8.5, extD: 1, exceso: 0 });

// Hora de citación y hora de terminación (dic-2026). BODEGA entra 07:30, sale 17:00 L–J.
function casoCitacion(nombre, reg, esperado) {
  setCatalogosCache({ festivos: [], horarios_obra: { BOD: '07:30' }, jornadas_obra: PAS.jornadas_obra });
  setHorariosDiaCache({});
  const r = calcularJornadaDiaria({ obra: 'BOD', cedula: '999', fecha: '2026-12-15', almuerzo_inicio: '12:00', almuerzo_fin: '13:00', ...reg }, 42);
  const ok = aprox(r.ord, esperado.ord) && aprox(r.extD, esperado.extD) && aprox(r.extN, esperado.extN || 0);
  results.push({ nombre, ok, diffs: [], obtenido: r });
  console.log(`${ok ? '✅ PASS' : '❌ FAIL'} — ${nombre}${ok ? '' : `  (esperado ${JSON.stringify(esperado)}, obtuvo ord ${r.ord} extD ${r.extD} extN ${r.extN})`}`);
}
casoCitacion('C1. Marcó 6:47–18:06 sin autorizar -> desde 7:30: 8,5 ord + 1,1 extra', { entrada: '06:47', salida: '18:06' }, { ord: 8.5, extD: 1.1 });
casoCitacion('C2. Autorizada desde la hora marcada (sin citación) -> 8,5 + 1,82', { entrada: '06:47', salida: '18:06', entrada_temprana_autorizada: true }, { ord: 8.5, extD: 1.82 });
casoCitacion('C3. Autorizada y citado a las 7:00 -> cuenta desde 7:00: 8,5 + 1,6', { entrada: '06:47', salida: '18:06', entrada_temprana_autorizada: true, entrada_temprana_citada: '07:00' }, { ord: 8.5, extD: 1.6 });
casoCitacion('C4. Citación de la solicitud del colaborador (7:00) -> igual que C3', { entrada: '06:47', salida: '18:06', entrada_temprana_autorizada: true, entrada_temprana_solicitada: { citada: '07:00' } }, { ord: 8.5, extD: 1.6 });
casoCitacion('C5. Citación SIN autorización -> no cambia nada (desde 7:30)', { entrada: '06:47', salida: '18:06', entrada_temprana_citada: '07:00' }, { ord: 8.5, extD: 1.1 });
casoCitacion('C6. Marcó 18:44 y dijo que terminó a las 18:30 -> extras hasta 18:30: 8,5 + 1,5', { entrada: '07:30', salida: '18:44', salida_trabajo_hasta: '18:30' }, { ord: 8.5, extD: 1.5 });
casoCitacion('C7. Hora de terminación después de la salida marcada -> se ignora (hasta 18:00)', { entrada: '07:30', salida: '18:00', salida_trabajo_hasta: '19:00' }, { ord: 8.5, extD: 1 });
casoCitacion('C8. Citado 7:00 y terminó 18:30 (marcó 6:47–18:44) -> 8,5 + 2', { entrada: '06:47', salida: '18:44', entrada_temprana_autorizada: true, entrada_temprana_citada: '07:00', salida_trabajo_hasta: '18:30' }, { ord: 8.5, extD: 2 });

const fails = results.filter((r) => !r.ok);
console.log(`${results.length - fails.length} / ${results.length} casos correctos`);
if (fails.length > 0) {
  console.log('\nFALLARON:');
  fails.forEach((f) => console.log(` - ${f.nombre}`));
  process.exit(1);
} else {
  console.log(`\ncalcularJornadaDiaria() sigue calculando exactamente lo esperado en los ${results.length} casos probados.`);
  process.exit(0);
}
