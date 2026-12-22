// Salidas ("Voy a salir", dic-2026): qué días se descuentan de vacaciones y cómo cuentan para la meta de la semana.
// Usa las funciones reales de index.html (copiadas tal cual), sin navegador ni base de datos.
import path from 'path';
import { fileURLToPath } from 'url';
import { leerFuente, bloqueBalanceado, hastaPuntoYComa } from './extraer-calculadora.mjs';
const fuente = leerFuente(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'index.html'));
const FESTIVOS = ['2026-12-08', '2026-12-25', '2027-01-01'];
const piezas = ['function diasDeVacaciones(', 'function fechaSiguiente(', 'function getRangoSemana(', 'function metaSemanalOrdinaria(', 'function horasTrabajadasRegistro(', 'function estadoSemana35(',
  'function permisoEsDeLey(', 'function permisoDelDiaSePuedePagar(', 'function horasPermisoPagadoDia(', 'function horasPermisoParaMeta(', 'function esAusenciaSinHoras(', 'function semanaConMetaFestivo35(', 'function planReposicion35('].map(m => bloqueBalanceado(fuente, m))
  .concat(['const FECHA_INICIO_META_FESTIVO_35 =', 'const HORAS_DESCUENTO_FESTIVO =', 'const HORARIO_PACTADO_HORAS =', 'const TIPOS_PERMISO_LEY_MANUAL =', 'const FECHA_INICIO_REPOSICION_35 =', 'const semanaReposicion35 ='].map(m => hastaPuntoYComa(fuente, m)));
const f = new Function('FESTIVOS', `const LEY = { JORNADA_ORDINARIA_SEMANAL: 42, JORNADA_ORDINARIA_DIARIA_MAXIMA: 9 }; const esDiaFestivo = x => FESTIVOS.includes(x);
  const esDominicalOFestivo = x => esDiaFestivo(x) || new Date(x + 'T12:00:00').getDay() === 0;
  ${piezas.join('\n')}\nreturn { diasDeVacaciones, estadoSemana35, horasPermisoPagadoDia, planReposicion35 };`)(FESTIVOS);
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
caso('35 h · Bodega: 30 min de almuerzo del lunes y 0,5 del viernes, en orden', plan([x('2026-12-11', 8, 0.5), x('2026-12-07', 8.5, 0.5)], 1.5), ['07:0.5 11:0.5', 1, 0.5]);
caso('35 h · solo pasa lo que falta; lo demás sigue extra', plan([x('2026-12-09', 8.5, 0.5), x('2026-12-11', 8, 2)], 0.8), ['09:0.5 11:0.3', 0.8, 0]);
caso('35 h · el domingo no se toca', plan([x('2026-12-13', 0, 6)], 3), ['', 0, 3]);
caso('35 h · el festivo trabajado no se toca', plan([x('2026-12-08', 7, 2)], 3), ['', 0, 3]);
caso('Semana normal de 42 h: no pasa nada', plan([x('2026-12-04', 8, 0.5)], 3), ['', 0, 3]);
console.log(`\n${bien} / ${total} casos correctos`); process.exit(bien === total ? 0 : 1);
