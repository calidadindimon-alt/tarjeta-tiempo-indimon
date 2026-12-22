// Salidas ("Voy a salir", dic-2026): qué días se descuentan de vacaciones y cómo cuentan para la meta de la semana.
// Usa las funciones reales de index.html (copiadas tal cual), sin navegador ni base de datos.
import path from 'path';
import { fileURLToPath } from 'url';
import { leerFuente, bloqueBalanceado, hastaPuntoYComa } from './extraer-calculadora.mjs';
const fuente = leerFuente(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'index.html'));
const FESTIVOS = ['2026-12-08', '2026-12-25', '2027-01-01'];
const piezas = ['function diasDeVacaciones(', 'function fechaSiguiente(', 'function getRangoSemana(', 'function metaSemanalOrdinaria(', 'function horasTrabajadasRegistro(', 'function estadoSemana35(',
  'function permisoEsDeLey(', 'function permisoDelDiaSePuedePagar(', 'function horasPermisoPagadoDia(', 'function horasPermisoParaMeta(', 'function esAusenciaSinHoras(', 'function semanaConMetaFestivo35(', 'function planReposicion35(', 'function ordinariasParaMeta(', 'function topeOrdinarioConSemana(', 'function festivoDeSemana(', 'function ultimoLaboralSemana(', 'function faltaPorHorario35(', 'function faltaReponer35(', 'function deudaDeFestivo(', 'function planDeudaFestivo(', 'function camposPagoDeuda('].map(m => bloqueBalanceado(fuente, m))
  .concat(['const FECHA_INICIO_META_FESTIVO_35 =', 'const HORAS_DESCUENTO_FESTIVO =', 'const HORARIO_PACTADO_HORAS =', 'const TIPOS_PERMISO_LEY_MANUAL =', 'const FECHA_INICIO_REPOSICION_35 =', 'const semanaReposicion35 =', 'const TOLERANCIA_SALIDA_MIN ='].map(m => hastaPuntoYComa(fuente, m)));
const f = new Function('FESTIVOS', `const LEY = { JORNADA_ORDINARIA_SEMANAL: 42, JORNADA_ORDINARIA_DIARIA_MAXIMA: 9 }; const esDiaFestivo = x => FESTIVOS.includes(x);
  const esDominicalOFestivo = x => esDiaFestivo(x) || new Date(x + 'T12:00:00').getDay() === 0;
  ${piezas.join('\n')}\nreturn { diasDeVacaciones, estadoSemana35, horasPermisoPagadoDia, planReposicion35, topeOrdinarioConSemana, faltaReponer35, deudaDeFestivo, planDeudaFestivo, camposPagoDeuda };`)(FESTIVOS);
let bien = 0, total = 0;
const caso = (n, a, b) => { total++; const ok = JSON.stringify(a) === JSON.stringify(b); if (ok) bien++; console.log(`${ok ? '✅' : '❌'} ${n}${ok ? '' : ` — esperado ${JSON.stringify(b)}, obtuvo ${JSON.stringify(a)}`}`); };
caso('23 al 30 de dic: 6 días (sin el 25 festivo ni el domingo 27; el sábado 26 sí)', f.diasDeVacaciones('2026-12-23', '2026-12-30').length, 6);
caso('28 de dic al 2 de ene: 5 días (cruza el año, sin el 1 de enero)', f.diasDeVacaciones('2026-12-28', '2027-01-02').length, 5);
caso('Un solo día', f.diasDeVacaciones('2026-12-23', '2026-12-23'), ['2026-12-23']);
caso('Solo un domingo: nada', f.diasDeVacaciones('2026-12-27', '2026-12-27'), []);
caso('Fechas al revés: nada', f.diasDeVacaciones('2026-12-30', '2026-12-23'), []);
const dia = (fecha, ord, x = {}) => ({ fecha, estado: 'completado', horas_ordinarias: ord, ...x });
const libre = (fecha, clase, h) => dia(fecha, 0, { salida_id: 's', salida_clase: clase, horas_meta_salida: h, tipo_permiso: clase === 'vacaciones' ? 'Vacaciones' : 'Día compensado con sábado' });
const lm = [dia('2026-12-21', 8.5), dia('2026-12-22', 8.5)];
caso('De vacaciones desde el 23: no debe horas', f.estadoSemana35([...lm, libre('2026-12-23', 'vacaciones', 8.5), libre('2026-12-24', 'vacaciones', 8.5)], '2026-12-21').faltan, 0);
caso('El 24 pagado con un sábado: 34 de 35 h, falta 1', f.estadoSemana35([...lm, dia('2026-12-23', 8.5), libre('2026-12-24', 'compensado', 8.5)], '2026-12-21').faltan, 1);
caso('Sin cargar el 24: debería 9,5 h', f.estadoSemana35([...lm, dia('2026-12-23', 8.5)], '2026-12-21').faltan, 9.5);
caso('Vacaciones de antes (sin salida): no cambian la meta', f.horasPermisoPagadoDia(dia('2026-12-23', 0, { tipo_permiso: 'Vacaciones' })), 0);
const x = (fecha, ord, ext) => ({ ...dia(fecha, ord), horas_extras_diurnas: ext });
const plan = (regs, faltan) => { const p = f.planReposicion35(regs, faltan); return [p.dias.map(d => `${d.r.fecha.slice(8)}:${d.h}`).join(' '), p.pasan, p.quedaFaltando]; };
caso('35 h · Diego: el viernes pasa 0,63 h y faltan 1,87', plan([x('2026-12-11', 8, 0.63)], 2.5), ['11:0.63', 0.63, 1.87]);
caso('35 h · Bodega: 30 min de almuerzo del lunes y 0,5 del viernes, primero el viernes', plan([x('2026-12-11', 8, 0.5), x('2026-12-07', 8.5, 0.5)], 1.5), ['11:0.5 07:0.5', 1, 0.5]);
caso('35 h · solo pasa lo que falta; lo demás sigue extra', plan([x('2026-12-09', 8.5, 0.5), x('2026-12-11', 8, 2)], 0.8), ['11:0.8', 0.8, 0]);
caso('35 h · el domingo no se toca', plan([x('2026-12-13', 0, 6)], 3), ['', 0, 3]);
caso('35 h · el festivo trabajado no se toca', plan([x('2026-12-08', 7, 2)], 3), ['', 0, 3]);
caso('Semana normal de 42 h: no pasa nada', plan([x('2026-12-04', 8, 0.5)], 3), ['', 0, 3]);
// Domingo o festivo trabajados: no cambian la meta ni completan las 35 h (22-dic-2026).
const sem8 = [dia('2026-12-07', 8.5), dia('2026-12-09', 8.5), dia('2026-12-10', 8.5), dia('2026-12-11', 8)];
const e8 = (x) => { const e = f.estadoSemana35([...sem8, ...x], '2026-12-08'); return [e.meta, e.ord, e.faltan]; };
caso('Semana del 8 de dic, horario normal: 33,5 de 35', e8([]), [35, 33.5, 1.5]);
for (const h of [4, 8, 9]) caso(`Trabajó el festivo ${h} h: sigue debiendo 1,5`, e8([dia('2026-12-08', h, { horas_dominicales: h })]), [35, 33.5, 1.5]);
caso('Trabajó el domingo 9 h: sigue debiendo 1,5', e8([x('2026-12-13', 0, 9)]), [35, 33.5, 1.5]);
caso('El festivo trabajado no le quita cupo al viernes', f.topeOrdinarioConSemana('2026-12-11', [...sem8.slice(0, 3), dia('2026-12-08', 9)].map(r => ({ fecha: r.fecha, horas: r.horas_ordinarias, trabajado: true }))), 9.5);
caso('Semana normal: el tope sigue siendo 42 menos lo trabajado', f.topeOrdinarioConSemana('2026-12-18', ['14', '15', '16', '17'].map(d => ({ fecha: `2026-12-${d}`, horas: 8.5, trabajado: true }))), 8);
// Lo que se debe de un festivo
const LU = '2026-12-07', deuda = (x = []) => f.deudaDeFestivo([...sem8, ...x], LU);
caso('Debe 1,5 h del festivo del 8', deuda(), 1.5);
caso('Faltó un día sin registro: solo debe lo que el horario no alcanza', f.deudaDeFestivo(sem8.slice(1), LU), 1.5);
caso('Ausencia injustificada: el día faltado no se suma', f.estadoSemana35([...sem8.slice(1), dia(LU, 0, { tipo_permiso: 'Ausencia injustificada' })], LU).faltan, 1.5);
caso('Nadie debe si no trabajó ningún día normal', f.deudaDeFestivo([dia('2026-12-13', 0)], LU), 0);
caso('Festivo en viernes (25 de dic): debe 1 h', f.deudaDeFestivo([...lm, dia('2026-12-23', 8.5), dia('2026-12-24', 8.5)], '2026-12-21'), 1);
caso('Vacaciones esa semana: no debe', f.deudaDeFestivo([...lm, libre('2026-12-23', 'vacaciones', 8.5)], '2026-12-21'), 0);
caso('Menos de 15 minutos no se cobra', f.deudaDeFestivo([...sem8, dia('2026-12-12', 1.3)], LU), 0);
const r35 = (regs, hoy) => f.faltaReponer35(f.estadoSemana35(regs, '2026-12-21'), regs, hoy);
caso('Semana en curso: solo puede pasar la hora que el horario no alcanza', r35([dia('2026-12-21', 8.5)], '2026-12-22'), 1);
caso('Semana en curso y ya pasó 0,5: queda 0,5', r35([dia('2026-12-21', 9, { horas_reponen_meta: 0.5 })], '2026-12-22'), 0.5);
caso('Semana terminada: puede pasar todo lo que falta', r35([dia('2026-12-21', 8.5), dia('2026-12-22', 8.5)], '2026-12-26'), 18);
const D8 = { id: 'a_8', festivo: '2026-12-08', lunes: LU, saldo: 1.5 }, D25 = { id: 'a_25', festivo: '2026-12-25', lunes: '2026-12-21', saldo: 1 };
const pd = (regs, ds) => { const p = f.planDeudaFestivo(regs, ds); return [p.dias.map(d => `${d.r.fecha.slice(5)}:${d.h}>${d.deuda.id}`).join(' '), p.pasan, p.quedaDebiendo]; };
caso('Media hora del viernes siguiente', pd([x('2026-12-18', 8, 0.5)], [D8]), ['12-18:0.5>a_8', 0.5, 1]);
caso('Martes con 2 h extra: solo pasa 0,5 (máx. 9 h al día)', pd([x('2027-01-12', 8.5, 2)], [D25]), ['01-12:0.5>a_25', 0.5, 0.5]);
caso('Primero el festivo más viejo; cada día completa uno solo', pd([x('2027-01-05', 8.5, 1), x('2027-01-08', 8, 1), x('2027-01-09', 0, 3)], [D25, D8]), ['01-05:0.5>a_8 01-08:1>a_8 01-09:1>a_25', 2.5, 0]);
caso('Domingo y festivo no se tocan', pd([x('2026-12-20', 0, 8), x('2026-12-25', 8, 2)], [D8]), ['', 0, 1.5]);
caso('Extras de la misma semana o de antes no completan esa deuda', pd([x('2026-12-04', 8, 1), x('2026-12-11', 8, 1)], [D8]), ['', 0, 1.5]);
caso('Un día que ya completó un festivo no se usa otra vez', pd([{ ...x('2026-12-18', 8, 1), horas_reponen_deuda: 0.5 }], [D8]), ['', 0, 1.5]);
caso('Lo que completó otro festivo no cuenta para la semana de 35 h donde se trabajó', f.estadoSemana35([...lm, dia('2026-12-23', 9, { horas_reponen_deuda: 0.5 }), dia('2026-12-24', 8.5)], '2026-12-21').faltan, 1);
const pg = f.camposPagoDeuda({ saldo: 1, pagos: { '2026-12-18': 0.5 }, obras: ['B'], v: 2 }, { '2027-01-08': 1 }, 'u', 'n', 'e');
caso('Al completar: saldo 0, se suman los días y sale de la lista de la obra', [pg.saldo, pg.pagos, pg.obras, pg.v], [0, { '2026-12-18': 0.5, '2027-01-08': 1 }, [], 3]);
console.log(`\n${bien} / ${total} casos correctos`); process.exit(bien === total ? 0 : 1);
