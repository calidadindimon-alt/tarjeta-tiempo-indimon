// Prueba de las reglas de seguridad de Firestore (firestore.rules) en el emulador de Firebase: no toca la base real.
//
// Comprueba, con datos ficticios, quién puede leer y escribir qué: alguien sin sesión, un colaborador con su PIN, un
// intruso que creó una cuenta con la cédula de alguien que todavía no tenía PIN, y Admin. Cubre la privacidad (sueldos,
// GPS, selfies, diagnósticos) y que lo que la app necesita siga funcionando (ingreso, fichar, enlaces de firma…).
//
// Uso (necesita Java):
//   npm install --no-save firebase-tools@13.29.1 @firebase/rules-unit-testing@3.0.4 firebase@10.13.0
//   npx firebase emulators:exec --only firestore --project demo-indimon "node tests/test-reglas-firestore.mjs"
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, collection, collectionGroup, query, where, writeBatch, arrayUnion } from 'firebase/firestore';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':');
const env = await initializeTestEnvironment({
  projectId: 'demo-indimon',
  firestore: { rules: fs.readFileSync(path.join(RAIZ, 'firestore.rules'), 'utf8'), host, port: Number(port) },
});

const FIRMANTES = (rrhh) => ({ trabajador: { firmado: true }, jefe: { firmado: true }, supervisor: { firmado: true }, rrhh: { firmado: rrhh } });
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'admins/adm1'), { rol: 'admin' });
  await setDoc(doc(db, 'empleados/111'), { nombre: 'ANA PRUEBA', cargo: 'AUXILIAR', sueldo_base: 1750905, authUid: 'u111', activo: true, dias_vacaciones_disponibles: 15 });
  await setDoc(doc(db, 'empleados/222'), { nombre: 'BETO PRUEBA', cargo: 'SOLDADOR', sueldo_base: 2500000, authUid: 'u222', activo: true });
  await setDoc(doc(db, 'empleados/333'), { nombre: 'CAMI SIN PIN', cargo: 'AYUDANTE', sueldo_base: 1750905, authUid: null, activo: true });
  await setDoc(doc(db, 'empleados_publico/111'), { nombre: 'ANA PRUEBA', authUid: 'u111', cargo: 'AUXILIAR', dias_vacaciones_disponibles: 15 });
  await setDoc(doc(db, 'empleados/111/registros/2026-10-20'), { fecha: '2026-10-20', estado: 'completado', horas_ordinarias: 8, loc_entrada: { lat: 4.6, lng: -74 }, foto_entrada: 'data:image/jpeg;base64,xx' });
  await setDoc(doc(db, 'empleados/222/registros/2026-10-20'), { fecha: '2026-10-20', estado: 'completado', horas_ordinarias: 8 });
  await setDoc(doc(db, 'incapacidades/i1'), { trabajador_cedula: '111', diagnostico: 'confidencial', fecha_inicio: '2026-10-01', fecha_fin: '2026-10-03' });
  await setDoc(doc(db, 'incapacidades/i2'), { trabajador_cedula: '222', diagnostico: 'confidencial' });
  await setDoc(doc(db, 'permisos/p1'), { trabajador: 'ANA PRUEBA', trabajador_cedula: '111', estado: 'pendiente', fecha: '2026-10-28', firmantes: FIRMANTES(false) });
  await setDoc(doc(db, 'permisos/p2'), { trabajador: 'BETO PRUEBA', trabajador_cedula: '222', estado: 'pendiente', firmantes: FIRMANTES(false) });
  await setDoc(doc(db, 'permisos/p3'), { trabajador: 'Ana Prueba', trabajador_cedula: null, estado: 'aprobado' });
  await setDoc(doc(db, 'desprendibles/d1'), { trabajador_cedula: '111', estado: 'pendiente', enlace_documento: 'https://drive.google.com/x' });
  await setDoc(doc(db, 'desprendibles_archivos/d1__0'), { desprendible_id: 'd1', trabajador_cedula: '111', parte: 0, total: 1, datos: 'JVBERi0=' });
  await setDoc(doc(db, 'desprendibles_archivos/d9__0'), { desprendible_id: 'd9', trabajador_cedula: '222', parte: 0, total: 1, datos: 'JVBERi0=' });
  await setDoc(doc(db, 'catalogos/listas'), { obras: ['BODEGA'] });
  // Supervisores: sup1 activo con BODEGA; sup2 desactivado.
  await setDoc(doc(db, 'supervisores/sup1'), { nombre: 'SUPER UNO', correo: 'super1@indimon.com', cedula: '5050', obras: ['BODEGA'], activo: true, debe_cambiar_clave: true });
  await setDoc(doc(db, 'supervisores/sup2'), { nombre: 'SUPER DOS', correo: 'super2@indimon.com', obras: ['BODEGA'], activo: false });
  await setDoc(doc(db, 'empleados/111/registros/2026-10-21'), { fecha: '2026-10-21', obra: 'BODEGA', estado: 'completado', horas_ordinarias: 8.5, horas_extras_diurnas: 2, extras_estado: 'por_aprobar' });
  await setDoc(doc(db, 'empleados/222/registros/2026-10-21'), { fecha: '2026-10-21', obra: 'PLANTA NORTE', estado: 'completado', horas_ordinarias: 8.5, horas_extras_diurnas: 1, extras_estado: 'por_aprobar' });
});

const anon = env.unauthenticatedContext().firestore();
const ana = env.authenticatedContext('u111', { email: 'emp111@indimon-tiempo.app' }).firestore();
const intruso = env.authenticatedContext('uX', { email: 'emp333@indimon-tiempo.app' }).firestore();
const admin = env.authenticatedContext('adm1', { email: 'admin@indimon.com' }).firestore();
const sup = env.authenticatedContext('sup1', { email: 'super1@indimon.com' }).firestore();
const supOff = env.authenticatedContext('sup2', { email: 'super2@indimon.com' }).firestore();

const resultados = [];
const caso = async (grupo, nombre, esperado, fn) => {
  try { await (esperado ? assertSucceeds(fn()) : assertFails(fn())); resultados.push(true); console.log(`✅ ${grupo} · ${nombre}`); }
  catch (e) { resultados.push(false); console.log(`❌ ${grupo} · ${nombre} — ${String(e.message || e).split('\n')[0]}`); }
};
const SI = true, NO = false;
const registros = (db, ced) => collection(db, 'empleados', ced, 'registros');
// "Hoy" en Colombia (UTC-5): las reglas solo dejan crear el día de hoy (con margen), así que la prueba no puede usar
// una fecha fija.
const diaColombia = (desplazamientoDias) => new Date(Date.now() - 5 * 3600000 + desplazamientoDias * 86400000).toISOString().slice(0, 10);
const HOY = diaColombia(0), MANANA = diaColombia(1);

// ---------- Sin sesión (internet, o quien abre un enlace de firma) ----------
const G = 'Sin sesión';
await caso(G, 'NO lee la ficha con sueldo (empleados/111)', NO, () => getDoc(doc(anon, 'empleados/111')));
await caso(G, 'NO lista todas las fichas', NO, () => getDocs(collection(anon, 'empleados')));
await caso(G, 'NO lee registros (GPS, selfies)', NO, () => getDoc(doc(anon, 'empleados/111/registros/2026-10-20')));
await caso(G, 'NO lista los registros de todos (collectionGroup)', NO, () => getDocs(collectionGroup(anon, 'registros')));
await caso(G, 'NO lee incapacidades (diagnóstico)', NO, () => getDoc(doc(anon, 'incapacidades/i1')));
await caso(G, 'NO lista incapacidades', NO, () => getDocs(collection(anon, 'incapacidades')));
await caso(G, 'NO lista permisos', NO, () => getDocs(collection(anon, 'permisos')));
await caso(G, 'NO lista desprendibles', NO, () => getDocs(collection(anon, 'desprendibles')));
await caso(G, 'NO crea desprendibles', NO, () => setDoc(doc(anon, 'desprendibles/falso'), { trabajador_cedula: '111' }));
await caso(G, 'NO marca un permiso como pasado a nómina', NO, () => updateDoc(doc(anon, 'permisos/p2'), { nomina_sincronizada: true }));
await caso(G, 'sí lista nombres para el ingreso (empleados_publico)', SI, () => getDocs(collection(anon, 'empleados_publico')));
await caso(G, 'sí lee catálogos (obras, horarios)', SI, () => getDoc(doc(anon, 'catalogos/listas')));
await caso(G, 'sí abre UN permiso por su enlace', SI, () => getDoc(doc(anon, 'permisos/p1')));
await caso(G, 'sí abre UN desprendible por su enlace', SI, () => getDoc(doc(anon, 'desprendibles/d1')));
await caso(G, 'NO abre el ARCHIVO del desprendible sin sesión', NO, () => getDoc(doc(anon, 'desprendibles_archivos/d1__0')));
await caso(G, 'sí crea una solicitud de permiso pendiente', SI, () => setDoc(doc(anon, 'permisos/nuevo'), { trabajador: 'ANA PRUEBA', trabajador_cedula: '111', tipo: 'Cita médica (urgencia o especialista)', fecha: '2026-11-20', estado: 'pendiente', firmantes: FIRMANTES(false) }));
await caso(G, 'sí firma de último y aprueba (con aprobado_en)', SI, () => updateDoc(doc(anon, 'permisos/p1'), { 'firmantes.rrhh.firmado': true, estado: 'aprobado', aprobado_en: '2026-10-30T12:00:00Z' }));
await caso(G, 'sí firma un desprendible por su enlace', SI, () => updateDoc(doc(anon, 'desprendibles/d1'), { firmado_por: 'ANA', firma: 'x', estado: 'firmado', firmado_en: '2026-10-30' }));

// ---------- Colaborador con su PIN (ANA, cédula 111) ----------
const C = 'Colaborador';
await caso(C, 'sí lee su propia ficha', SI, () => getDoc(doc(ana, 'empleados/111')));
await caso(C, 'NO lee la ficha de otro (sueldo de 222)', NO, () => getDoc(doc(ana, 'empleados/222')));
await caso(C, 'sí lee sus registros (mes, rango de fechas)', SI, () => getDocs(query(registros(ana, '111'), where('fecha', '>=', '2026-10-01'), where('fecha', '<=', '2026-10-31'))));
await caso(C, 'sí lee su registro de hoy aunque no exista todavía', SI, () => getDoc(doc(ana, `empleados/111/registros/${HOY}`)));
await caso(C, 'NO lee registros de otro', NO, () => getDoc(doc(ana, 'empleados/222/registros/2026-10-20')));
await caso(C, 'NO usa la consulta de registros de todos', NO, () => getDocs(collectionGroup(ana, 'registros')));
await caso(C, 'sí busca SU incapacidad activa', SI, () => getDocs(query(collection(ana, 'incapacidades'), where('trabajador_cedula', '==', '111'))));
await caso(C, 'NO busca incapacidades de otro', NO, () => getDocs(query(collection(ana, 'incapacidades'), where('trabajador_cedula', '==', '222'))));
await caso(C, 'sí lista SUS permisos (Mi historial)', SI, () => getDocs(query(collection(ana, 'permisos'), where('trabajador_cedula', '==', '111'))));
await caso(C, 'NO lista permisos sin cédula de toda la empresa', NO, () => getDocs(query(collection(ana, 'permisos'), where('trabajador_cedula', '==', null))));
await caso(C, 'NO lista permisos de otro', NO, () => getDocs(query(collection(ana, 'permisos'), where('trabajador_cedula', '==', '222'))));
await caso(C, 'sí lista SUS desprendibles (Mi nómina)', SI, () => getDocs(query(collection(ana, 'desprendibles'), where('trabajador_cedula', '==', '111'))));
await caso(C, 'sí abre el archivo de SU desprendible', SI, () => getDoc(doc(ana, 'desprendibles_archivos/d1__0')));
await caso(C, 'NO abre el archivo del desprendible de otro', NO, () => getDoc(doc(ana, 'desprendibles_archivos/d9__0')));
await caso(C, 'NO lista los archivos de desprendibles', NO, () => getDocs(collection(ana, 'desprendibles_archivos')));
await caso(C, 'NO sube archivos de desprendibles', NO, () => setDoc(doc(ana, 'desprendibles_archivos/x__0'), { trabajador_cedula: '111', datos: 'x' }));
await caso(C, 'NO cambia el archivo de su desprendible', NO, () => updateDoc(doc(ana, 'desprendibles_archivos/d1__0'), { datos: 'otro' }));
await caso(C, 'NO lee la lista de incapacidades para supervisores', NO, () => getDocs(collection(ana, 'incapacidades_publicas')));
await caso(G, 'NO lee la lista de incapacidades para supervisores sin sesión', NO, () => getDocs(collection(anon, 'incapacidades_publicas')));
await caso(C, 'sí marca su entrada (escribe su registro de hoy)', SI, () => setDoc(doc(ana, `empleados/111/registros/${HOY}`), { fecha: HOY, entrada: '07:30', estado: 'activo', horas_ordinarias: 0 }));

await caso(C, 'sí sale a una cita y vuelve (salidas_permiso en su registro de hoy)', SI, () => updateDoc(doc(ana, `empleados/111/registros/${HOY}`), { salidas_permiso: [{ motivo: 'Cita médica', sale: '10:00', vuelve: '12:00' }] }));
await caso(C, 'sí marca "Entendido" en la decisión de RRHH (decisiones_vistas)', SI, () => updateDoc(doc(ana, `empleados/111/registros/${HOY}`), { decisiones_vistas: ['0:descuenta'] }));
await caso(C, 'NO marca su propio permiso como pagado (permiso_remunerado es de Admin)', NO, () => updateDoc(doc(ana, `empleados/111/registros/${HOY}`), { permiso_remunerado: true }));
await caso(C, 'NO se pone a sí mismo "Aprobado por" un supervisor', NO, () => updateDoc(doc(ana, `empleados/111/registros/${HOY}`), { revision_aprobada_por_supervisor: { uid: 'sup1', nombre: 'X' } }));
await caso('Admin', 'Admin sí marca un permiso como pagado', SI, () => updateDoc(doc(admin, 'empleados/111/registros/2026-10-21'), { permiso_remunerado: true }));
await caso(C, 'NO cambia la decisión de RRHH sobre su permiso', NO, () => updateDoc(doc(ana, `empleados/111/registros/${HOY}`), { 'decisiones_permiso.0': { decision: 'no_descuenta' } }));
await caso(C, 'NO crea un registro ya con una decisión de RRHH', NO, () => setDoc(doc(ana, `empleados/111/registros/${MANANA}`), { fecha: MANANA, entrada: '07:00', estado: 'activo', horas_ordinarias: 0, decisiones_permiso: { 0: { decision: 'no_descuenta' } } }));

// ---------- Intruso: creó la cuenta emp333 (Cami aún no tenía PIN) ----------
const I = 'Intruso con cédula ajena';
await caso(I, 'NO lee la ficha de Cami', NO, () => getDoc(doc(intruso, 'empleados/333')));
await caso(I, 'NO lee registros de Cami', NO, () => getDocs(registros(intruso, '333')));

// ---------- Admin ----------
const A = 'Admin';
await caso(A, 'sí lista todas las fichas', SI, () => getDocs(collection(admin, 'empleados')));
await caso(A, 'sí lista los registros de todos (Consolidado)', SI, () => getDocs(collectionGroup(admin, 'registros')));
await caso(A, 'sí lista incapacidades', SI, () => getDocs(collection(admin, 'incapacidades')));
await caso(A, 'sí lista permisos (también los sin cédula)', SI, () => getDocs(collection(admin, 'permisos')));
await caso(A, 'sí crea desprendibles', SI, () => setDoc(doc(admin, 'desprendibles/d2'), { trabajador_cedula: '222', estado: 'pendiente' }));
await caso(A, 'sí sube el archivo de un desprendible', SI, () => setDoc(doc(admin, 'desprendibles_archivos/d2__0'), { desprendible_id: 'd2', trabajador_cedula: '222', parte: 0, total: 1, datos: 'JVBERi0=' }));
await caso(A, 'sí abre cualquier archivo de desprendible', SI, () => getDoc(doc(admin, 'desprendibles_archivos/d9__0')));
await caso(A, 'NO modifica un archivo ya subido', NO, () => updateDoc(doc(admin, 'desprendibles_archivos/d2__0'), { datos: 'otro' }));
await caso(A, 'sí borra el archivo de un desprendible', SI, () => deleteDoc(doc(admin, 'desprendibles_archivos/d2__0')));
await caso(A, 'sí pasa un permiso a nómina (marca)', SI, () => updateDoc(doc(admin, 'permisos/p1'), { nomina_sincronizada: true }));
await caso(A, 'sí vincula un permiso sin cédula', SI, () => updateDoc(doc(admin, 'permisos/p3'), { trabajador_cedula: '111' }));
await caso(A, 'sí decide sobre el permiso personal de un colaborador', SI, () => updateDoc(doc(admin, `empleados/111/registros/${HOY}`), { 'decisiones_permiso.0': { decision: 'descuenta', horas: 2 } }));
await caso(A, 'sí copia cargo y saldo a la ficha pública', SI, () => setDoc(doc(admin, 'empleados_publico/111'), { cargo: 'AUXILIAR', dias_vacaciones_disponibles: 10 }, { merge: true }));

// Después de la decisión de RRHH, el colaborador sigue pudiendo guardar su día (sin tocar la decisión).
await caso(C, 'sí marca "Entendido" y sigue fichando con la decisión de RRHH ya guardada', SI, () => updateDoc(doc(ana, `empleados/111/registros/${HOY}`), { decisiones_vistas: ['0:descuenta'], salida: '17:00' }));

// ---------- Candados del colaborador sobre su propio día (auditoría nov-2026, hallazgo 3) ----------
// Primero, que TODO lo que la app hace normalmente desde el celular siga funcionando; después, que lo que no hace se rechace.
// Los días cerrados usan fechas fijas (las reglas no miran la fecha al recalcular); los que se crean, la fecha de hoy.
const beto = env.authenticatedContext('u222', { email: 'emp222@indimon-tiempo.app' }).firestore();
const CERO = { horas_ordinarias: 0, horas_extras_diurnas: 0, horas_extras_nocturnas: 0, horas_recargo_nocturno: 0, horas_dominicales: 0 };
const reg = (ced, f) => `empleados/${ced}/registros/${f}`;
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, 'catalogos/listas'), { obras: ['BODEGA'], festivos: ['2026-11-25'] }); // festivo regional agregado por Admin (miércoles)
  // Turnos abiertos (el celular los cierra): martes, domingo, sábado de noche, víspera de festivo y uno abierto 4 días.
  await setDoc(doc(db, reg('222', '2026-11-10')), { fecha: '2026-11-10', entrada: '07:30', estado: 'activo', ...CERO });
  await setDoc(doc(db, reg('222', '2026-11-15')), { fecha: '2026-11-15', entrada: '07:00', estado: 'activo', ...CERO });
  await setDoc(doc(db, reg('222', '2026-11-14')), { fecha: '2026-11-14', entrada: '20:00', estado: 'activo', ...CERO });
  await setDoc(doc(db, reg('222', '2026-11-24')), { fecha: '2026-11-24', entrada: '20:00', estado: 'activo', ...CERO });
  await setDoc(doc(db, reg('222', '2026-11-03')), { fecha: '2026-11-03', entrada: '07:30', estado: 'activo', ...CERO });
  // Días cerrados de Ana: uno con 1 h extra ya aprobada, uno con extras de antes de la aprobación, una ausencia, uno
  // "por revisar" y uno con una salida a permiso que RRHH decidió descontar.
  for (const f of ['2026-11-09', '2026-11-10']) {
    await setDoc(doc(db, reg('111', f)), { fecha: f, estado: 'completado', entrada: '07:30', salida: '18:00', ...CERO, horas_ordinarias: 8.5, horas_extras_diurnas: 1, extras_estado: 'aprobada', extras_revisada_por: 'rrhh@indimon.com', extras_revisada_en: '2026-11-11T10:00:00Z' });
  }
  await setDoc(doc(db, reg('111', '2026-10-15')), { fecha: '2026-10-15', estado: 'completado', entrada: '07:30', salida: '18:00', ...CERO, horas_ordinarias: 8.5, horas_extras_diurnas: 1 });
  await setDoc(doc(db, reg('111', '2026-11-04')), { fecha: '2026-11-04', estado: 'completado', tipo_permiso: 'Ausencia injustificada', horas_permiso: 8, ...CERO });
  await setDoc(doc(db, reg('111', '2026-11-12')), { fecha: '2026-11-12', estado: 'requiere_revision_admin', entrada: '07:30', salida: '21:00', ...CERO, horas_ordinarias: 8.5, horas_extras_diurnas: 2, horas_extras_nocturnas: 2, extras_estado: 'por_aprobar', salida_declarada_por_colaborador: true });
  await setDoc(doc(db, reg('111', '2026-11-13')), { fecha: '2026-11-13', estado: 'completado', entrada: '07:30', salida: '16:30', ...CERO, horas_ordinarias: 6, horas_permiso_turno: 2, salidas_permiso: [{ motivo: 'Permiso personal', sale: '09:00', vuelve: '11:00' }], decisiones_permiso: { 0: { decision: 'descuenta', por: 'rrhh@indimon.com' } } });
  // Día viejo con datos que no cumplirían los candados nuevos (8 h en un turno de 30 min, guardado antes de ellos).
  await setDoc(doc(db, reg('111', '2026-09-30')), { fecha: '2026-09-30', estado: 'completado', entrada: '07:30', salida: '08:00', ...CERO, horas_ordinarias: 8, decisiones_permiso: { 0: { decision: 'descuenta' } } });
  // Hoy: Beto tiene una ausencia que puso Admin a media mañana. Mañana: un permiso por horas aprobado de antemano.
  await setDoc(doc(db, reg('222', HOY)), { fecha: HOY, estado: 'completado', tipo_permiso: 'Ausencia injustificada', horas_permiso: 8, nota_permiso: 'No llegó', ...CERO });
  await setDoc(doc(db, reg('222', MANANA)), { fecha: MANANA, estado: 'completado', tipo_permiso: 'Cita médica (urgencia o especialista)', horas_permiso: 2, permiso_id: 'p1', entrada: null, salida: null, ...CERO });
});

const F = 'Fichaje normal (debe seguir funcionando)';
await caso(F, 'sí inicia y termina el almuerzo', SI, () => updateDoc(doc(beto, reg('222', '2026-11-10')), { almuerzo_inicio: '12:00', almuerzo_fin: '13:00' }));
await caso(F, 'sí cambia la obra del turno abierto', SI, () => updateDoc(doc(beto, reg('222', '2026-11-10')), { obra: 'BODEGA', cliente: 'INDIMON', autoriza: 'JLAF' }));
await caso(F, 'sí marca "hoy no tomo almuerzo" (con quién autorizó)', SI, () => setDoc(doc(beto, reg('222', '2026-11-10')), { almuerzo_omitido: true, almuerzo_omitido_autoriza: 'JLAF' }, { merge: true }));
await caso(F, 'sí cierra el día con 8,5 h y 2 h extra por aprobar (07:30–19:00)', SI, () => setDoc(doc(beto, reg('222', '2026-11-10')), { salida: '19:00', estado: 'completado', horas_ordinarias: 8.5, horas_extras_diurnas: 2, horas_extras_nocturnas: 0, horas_recargo_nocturno: 0, horas_dominicales: 0, es_dominical_festivo: false, extras_estado: 'por_aprobar', extras_autoriza: 'JLAF' }, { merge: true }));
await caso(F, 'sí cierra un domingo trabajado (horas dominicales)', SI, () => updateDoc(doc(beto, reg('222', '2026-11-15')), { salida: '16:00', estado: 'completado', horas_ordinarias: 9, horas_dominicales: 9, es_dominical_festivo: true }));
await caso(F, 'sí cierra un sábado 20:00 → domingo 06:00 (6 h dominicales)', SI, () => updateDoc(doc(beto, reg('222', '2026-11-14')), { salida: '06:00', estado: 'completado', horas_extras_nocturnas: 10, horas_dominicales: 6, extras_estado: 'por_aprobar' }));
await caso(F, 'sí cierra la víspera de un festivo de Admin, 20:00 → 06:00', SI, () => updateDoc(doc(beto, reg('222', '2026-11-24')), { salida: '06:00', estado: 'completado', horas_ordinarias: 8, horas_recargo_nocturno: 8, horas_extras_nocturnas: 2, horas_dominicales: 6, extras_estado: 'por_aprobar' }));
await caso(F, 'sí cierra un turno que quedó abierto 4 días (queda por revisar, sin horas)', SI, () => updateDoc(doc(beto, reg('222', '2026-11-03')), { salida: '08:00', estado: 'requiere_revision_admin', nota_revision: 'Turno quedó abierto 4 días', ...CERO }));
await caso(F, 'sí marca entrada hoy aunque Admin le había puesto ausencia (la app la quita)', SI, () => setDoc(doc(beto, reg('222', HOY)), { entrada: '09:10', estado: 'activo', tipo_permiso: null, horas_permiso: 0, nota_permiso: null, obra: 'BODEGA' }, { merge: true }));
await caso(F, 'sí marca entrada sobre el día de un permiso por horas aprobado de antemano', SI, () => setDoc(doc(beto, reg('222', MANANA)), { entrada: '07:30', estado: 'activo', obra: 'BODEGA' }, { merge: true }));
await caso(F, 'sí recalcula un día cerrado (las extras cambian y vuelven a "por aprobar")', SI, () => updateDoc(doc(ana, reg('111', '2026-11-09')), { horas_ordinarias: 8, horas_extras_diurnas: 1.5, extras_estado: 'por_aprobar' }));
await caso(F, 'sí recalcula un día cerrado sin cambiar sus extras', SI, () => updateDoc(doc(ana, reg('111', '2026-10-15')), { minutos_tarde: 0, horas_descuento_tardanza: 0 }));
await caso(F, 'sí marca "Entendido" en un día viejo que no cumpliría los candados nuevos', SI, () => updateDoc(doc(ana, reg('111', '2026-09-30')), { decisiones_vistas: ['0:descuenta'] }));
await caso(F, 'sí marca "Entendido" en un día por revisar', SI, () => updateDoc(doc(ana, reg('111', '2026-11-12')), { decisiones_vistas: ['0:descuenta'] }));

const X = 'Colaborador saltándose la app (debe rechazarse)';
// (Las cifras caben entre la entrada y la salida, para que lo que se pruebe sea la regla de las extras.)
await caso(X, 'NO sube las extras de un día ya aprobado dejándolo "aprobada"', NO, () => updateDoc(doc(ana, reg('111', '2026-11-10')), { horas_extras_diurnas: 0, horas_extras_nocturnas: 2 }));
await caso(X, 'NO cambia extras diurnas por nocturnas dejándolas aprobadas', NO, () => updateDoc(doc(ana, reg('111', '2026-11-10')), { horas_extras_diurnas: 0, horas_extras_nocturnas: 1, extras_estado: 'aprobada' }));
await caso(X, 'NO sube las extras de un día anterior a la aprobación sin dejarlas "por aprobar"', NO, () => updateDoc(doc(ana, reg('111', '2026-10-15')), { horas_extras_diurnas: 0, horas_extras_nocturnas: 2 }));
await caso(X, 'NO marca horas dominicales en un martes', NO, () => updateDoc(doc(ana, reg('111', '2026-10-15')), { horas_dominicales: 8.5, horas_recargo_nocturno: 8.5 }));
await caso(X, 'NO marca un martes como dominical (sin horas dominicales)', NO, () => updateDoc(doc(ana, reg('111', '2026-10-15')), { es_dominical_festivo: true }));
await caso(X, 'NO pasa de las horas que hay entre su entrada y su salida', NO, () => updateDoc(doc(ana, reg('111', '2026-10-15')), { horas_ordinarias: 12 }));
await caso(X, 'NO crea un día pasado con horas (14-oct-2026)', NO, () => setDoc(doc(ana, reg('111', '2026-10-14')), { fecha: '2026-10-14', estado: 'completado', entrada: '07:00', salida: '23:00', ...CERO, horas_extras_nocturnas: 10, extras_estado: 'por_aprobar' }));
await caso(X, 'NO crea un domingo "trabajado" sin fichar', NO, () => setDoc(doc(ana, reg('111', '2026-11-08')), { fecha: '2026-11-08', estado: 'completado', ...CERO, horas_ordinarias: 9, horas_dominicales: 9, es_dominical_festivo: true }));
await caso(X, 'NO abre un turno de hace 10 días', NO, () => setDoc(doc(ana, reg('111', diaColombia(-10))), { fecha: diaColombia(-10), entrada: '07:30', estado: 'activo', ...CERO }));
await caso(X, 'NO crea un día con una fecha distinta a la del documento', NO, () => setDoc(doc(ana, reg('111', MANANA)), { fecha: '2026-10-01', entrada: '07:30', estado: 'activo', ...CERO }));
await caso(X, 'NO se quita la ausencia injustificada de un día pasado', NO, () => updateDoc(doc(ana, reg('111', '2026-11-04')), { tipo_permiso: null, horas_permiso: 0 }));
await caso(X, 'NO se autoriza la entrada temprana en un día cerrado', NO, () => updateDoc(doc(ana, reg('111', '2026-10-15')), { entrada_temprana_autorizada: true }));
await caso(X, 'NO marca "sin almuerzo" en un día cerrado', NO, () => updateDoc(doc(ana, reg('111', '2026-10-15')), { almuerzo_omitido: true, almuerzo_omitido_autoriza: 'JLAF' }));
await caso(X, 'NO cambia la hora de entrada de un día cerrado', NO, () => updateDoc(doc(ana, reg('111', '2026-10-15')), { entrada: '05:00' }));
await caso(X, 'NO se aprueba un día por revisar', NO, () => updateDoc(doc(ana, reg('111', '2026-11-12')), { estado: 'completado' }));
await caso(X, 'NO pone en 0 las horas del permiso que RRHH decidió descontar', NO, () => updateDoc(doc(ana, reg('111', '2026-11-13')), { horas_permiso_turno: 0 }));
await caso(X, 'NO cambia la hora de entrada de su turno abierto', NO, () => updateDoc(doc(beto, reg('222', HOY)), { entrada: '07:00' }));
await caso(X, 'NO se autoriza la entrada temprana en su turno abierto', NO, () => updateDoc(doc(beto, reg('222', HOY)), { entrada_temprana_autorizada: true }));
await caso(X, 'NO se pone un tipo de permiso en su turno abierto', NO, () => updateDoc(doc(beto, reg('222', HOY)), { tipo_permiso: 'Cita médica (urgencia o especialista)', horas_permiso: 4 }));
await caso(X, 'NO reabre un día cerrado con horas', NO, () => updateDoc(doc(beto, reg('222', '2026-11-10')), { estado: 'activo' }));

// ---------- Permiso falso (auditoría nov-2026, hallazgo 4) ----------
// Sin sesión se puede crear y firmar un permiso (así funcionan los enlaces), pero ya no se puede usar para escribir en el
// día de nadie: eso lo hace solo Admin. Y un permiso nuevo tiene que ser de un tipo del catálogo.
const P = 'Permiso falso sin sesión (debe rechazarse)';
await caso(P, 'NO crea un "permiso" de tipo Ausencia injustificada', NO, () => setDoc(doc(anon, 'permisos/falsoAusencia'), { trabajador: 'BETO PRUEBA', trabajador_cedula: '222', tipo: 'Ausencia injustificada', fecha: '2026-11-18', estado: 'pendiente', firmantes: FIRMANTES(false) }));
await caso(P, 'sí crea un permiso de un tipo del catálogo (la firma por enlace sigue igual)', SI, () => setDoc(doc(anon, 'permisos/falso2'), { trabajador: 'BETO PRUEBA', trabajador_cedula: '222', tipo: 'Calamidad doméstica', fecha: '2026-11-18', estado: 'pendiente', firmantes: FIRMANTES(false) }));
await caso(P, '… y le pone las 4 firmas y lo aprueba (no se puede verificar quién firma sin servidor)', SI, () => updateDoc(doc(anon, 'permisos/falso2'), { firmantes: FIRMANTES(true), estado: 'aprobado', aprobado_en: '2026-11-12T12:00:00Z' }));
await caso(P, 'NO usa ese permiso para crearle a Beto un día con ausencia', NO, () => setDoc(doc(anon, reg('222', '2026-11-18')), { fecha: '2026-11-18', cedula: '222', estado: 'completado', tipo_permiso: 'Ausencia injustificada', horas_permiso: 8, permiso_id: 'falso2', ...CERO }));
await caso(P, 'NO usa ese permiso para cambiar el día que Beto SÍ trabajó', NO, () => updateDoc(doc(anon, reg('222', '2026-11-10')), { tipo_permiso: 'Ausencia injustificada', horas_permiso: 8, permiso_id: 'falso2' }));
await caso(P, 'NO usa ese permiso para quitar la ausencia de Ana', NO, () => updateDoc(doc(anon, reg('111', '2026-11-04')), { tipo_permiso: 'Calamidad doméstica', horas_permiso: 8, permiso_id: 'falso2' }));
await caso(A, 'sí pasa un permiso aprobado a nómina (Admin escribe en el día)', SI, () => updateDoc(doc(admin, reg('222', MANANA)), { tipo_permiso: 'Calamidad doméstica', horas_permiso: 2, permiso_id: 'falso2' }));

// ---------- Supervisores ----------
const S = 'Supervisor';
const vb = (uid, estado = 'aprobada') => ({ extras_supervisor: { estado, uid, nombre: 'SUPER UNO', horas: 2, en: '2026-10-22T10:00:00Z' } });
await caso(S, 'sí lee su propia ficha de supervisor', SI, () => getDoc(doc(sup, 'supervisores/sup1')));
await caso(S, 'NO lee la ficha de otro supervisor', NO, () => getDoc(doc(sup, 'supervisores/sup2')));
await caso(S, 'sí marca que ya cambió la clave inicial', SI, () => updateDoc(doc(sup, 'supervisores/sup1'), { debe_cambiar_clave: false, clave_cambiada_en: '2026-10-22' }));
await caso(S, 'NO se asigna otra obra', NO, () => updateDoc(doc(sup, 'supervisores/sup1'), { obras: ['BODEGA', 'PLANTA NORTE'] }));
await caso(S, 'NO se crea como supervisor', NO, () => setDoc(doc(intruso, 'supervisores/uX'), { nombre: 'X', obras: ['BODEGA'], activo: true }));
await caso(S, 'sí consulta los registros de SU obra (collectionGroup por obra)', SI, () => getDocs(query(collectionGroup(sup, 'registros'), where('obra', '==', 'BODEGA'))));
await caso(S, 'NO consulta los registros de otra obra', NO, () => getDocs(query(collectionGroup(sup, 'registros'), where('obra', '==', 'PLANTA NORTE'))));
const incPub = { trabajador: 'ANA PRUEBA', trabajador_cedula: '111', fecha_inicio: '2026-11-10', fecha_fin: '2026-11-15' };
await env.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(ctx.firestore(), 'incapacidades_publicas/ip1'), incPub); });
await caso(S, 'sí ve quién está incapacitado (copia sin datos de salud)', SI, () => getDocs(collection(sup, 'incapacidades_publicas')));
await caso(S, 'NO ve la incapacidad completa (con diagnóstico)', NO, () => getDoc(doc(sup, 'incapacidades/i2')));
await caso(S, 'NO escribe en la copia de incapacidades', NO, () => setDoc(doc(sup, 'incapacidades_publicas/x'), incPub));
await caso(S, 'desactivado: NO ve las incapacidades', NO, () => getDocs(collection(supOff, 'incapacidades_publicas')));
await caso(A, 'Admin sí guarda la copia sin datos de salud', SI, () => setDoc(doc(admin, 'incapacidades_publicas/ip2'), incPub));
await caso(A, 'Admin NO puede meter el diagnóstico en la copia', NO, () => setDoc(doc(admin, 'incapacidades_publicas/ip3'), { ...incPub, diagnostico: 'X' }));
await caso(A, 'Admin sí borra la copia', SI, () => deleteDoc(doc(admin, 'incapacidades_publicas/ip2')));
// Salarios para el formato GH-F-016 (dic-2026): solo los de quienes marcaron en SUS obras.
const salBodega = { sueldo_base: 2000000, tarifa_hora: null, tipo_vinculacion: 'Directo', obras: ['BODEGA'], actualizado: '2026-12-17' };
await caso(A, 'Admin sí comparte el salario de un colaborador', SI, () => setDoc(doc(admin, 'salarios_supervisores/111'), salBodega));
await caso(A, 'Admin sí comparte el de alguien de otra obra', SI, () => setDoc(doc(admin, 'salarios_supervisores/222'), { ...salBodega, obras: ['PLANTA NORTE'] }));
await caso(A, 'Admin NO puede meter otros datos (PIN, correo…) en la copia', NO, () => setDoc(doc(admin, 'salarios_supervisores/333'), { ...salBodega, pin: '1234' }));
await caso(S, 'sí lee el salario de quien trabajó en SU obra', SI, () => getDoc(doc(sup, 'salarios_supervisores/111')));
await caso(S, 'NO lee el salario de quien trabajó en otra obra', NO, () => getDoc(doc(sup, 'salarios_supervisores/222')));
await caso(S, 'NO cambia un salario', NO, () => updateDoc(doc(sup, 'salarios_supervisores/111'), { sueldo_base: 9000000 }));
await caso(S, 'desactivado: NO lee salarios', NO, () => getDoc(doc(supOff, 'salarios_supervisores/111')));
await caso(C, 'un colaborador NO lee salarios de la copia', NO, () => getDoc(doc(ana, 'salarios_supervisores/111')));
await caso(G, 'sin sesión NO lee salarios', NO, () => getDoc(doc(anon, 'salarios_supervisores/111')));
await caso(A, 'Admin sí borra la copia del salario', SI, () => deleteDoc(doc(admin, 'salarios_supervisores/222')));
// Día de actividad de la empresa (dic-2026, fiesta de fin de año): el supervisor carga el día como trabajado.
const DFIESTA = diaColombia(2), DLEJOS = diaColombia(20);
const fiesta = (ced, f = DFIESTA, extra = {}) => ({ fecha: f, cedula: ced, empleado_nombre: 'X', obra: 'BODEGA', cliente: 'C', autoriza: 'JLAF', estado: 'completado',
  horas_ordinarias: 8, horas_extras_diurnas: 0, horas_extras_nocturnas: 0, horas_recargo_nocturno: 0, horas_dominicales: 0, es_dominical_festivo: false, minutos_tarde: 0,
  actividad_empresa: { motivo: 'Fiesta de fin de año', uid: 'sup1', nombre: 'SUPER UNO', en: '2026-12-17T12:00:00Z' }, ...extra });
await caso(S, 'sí carga el día de la fiesta (8 h) a alguien de su obra', SI, () => setDoc(doc(sup, reg('111', DFIESTA)), fiesta('111')));
await caso(S, 'NO lo carga con horas extra', NO, () => setDoc(doc(sup, reg('222', DFIESTA)), fiesta('222', DFIESTA, { horas_extras_diurnas: 2 })));
await caso(S, 'NO lo carga con más de 9 h', NO, () => setDoc(doc(sup, reg('222', DFIESTA)), fiesta('222', DFIESTA, { horas_ordinarias: 10 })));
await caso(S, 'NO lo carga en una obra que no es suya', NO, () => setDoc(doc(sup, reg('222', DFIESTA)), fiesta('222', DFIESTA, { obra: 'PLANTA NORTE' })));
await caso(S, 'NO lo carga para dentro de 20 días', NO, () => setDoc(doc(sup, reg('222', DLEJOS)), fiesta('222', DLEJOS)));
await caso(S, 'NO se lo carga a sí mismo', NO, () => setDoc(doc(sup, reg('5050', DFIESTA)), fiesta('5050')));
await caso(S, 'NO lo firma a nombre de otro supervisor', NO, () => setDoc(doc(sup, reg('222', DFIESTA)), fiesta('222', DFIESTA, { actividad_empresa: { motivo: 'x', uid: 'sup2' } })));
await caso(S, 'NO pisa un día que ya existe', NO, () => setDoc(doc(sup, reg('111', DFIESTA)), fiesta('111', DFIESTA, { horas_ordinarias: 7 })));
await caso(S, 'desactivado: NO carga la fiesta', NO, () => setDoc(doc(supOff, reg('222', DFIESTA)), fiesta('222', DFIESTA, { actividad_empresa: { motivo: 'x', uid: 'sup2' } })));
await caso(C, 'un colaborador NO se carga la fiesta a sí mismo', NO, () => setDoc(doc(ana, reg('111', diaColombia(3))), fiesta('111', diaColombia(3), { actividad_empresa: { motivo: 'x', uid: 'u111' } })));
await caso(S, 'sí quita el día de fiesta que él cargó', SI, () => deleteDoc(doc(sup, reg('111', DFIESTA))));
await caso(S, 'NO borra un día normal de su obra', NO, () => deleteDoc(doc(sup, reg('111', '2026-10-15'))));
// Reposición de las 35 h (semana con festivo): el visto bueno pasa extras diurnas a ordinarias.
await env.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(ctx.firestore(), reg('111', '2026-12-09')), { fecha: '2026-12-09', cedula: '111', obra: 'BODEGA', estado: 'completado', entrada: '07:00', salida: '17:30', ...CERO, horas_ordinarias: 8.5, horas_extras_diurnas: 0.5, extras_estado: 'por_aprobar' }); });
const vbR = { estado: 'aprobada', uid: 'sup1', nombre: 'SUPER UNO', horas: 0, en: '2026-12-17T12:00:00Z' };
await caso(S, 'NO repone metiendo más horas de las que había (el total cambia)', NO, () => updateDoc(doc(sup, reg('111', '2026-12-09')), { horas_ordinarias: 9, horas_extras_diurnas: 0.5, horas_reponen_meta: 0.5, extras_supervisor: vbR }));
await caso(S, 'NO repone más que las extras diurnas del día', NO, () => updateDoc(doc(sup, reg('111', '2026-12-09')), { horas_ordinarias: 9.5, horas_extras_diurnas: -0.5, horas_reponen_meta: 1, extras_supervisor: vbR }));
await caso(S, 'NO repone sin dar visto bueno de aprobada', NO, () => updateDoc(doc(sup, reg('111', '2026-12-09')), { horas_ordinarias: 9, horas_extras_diurnas: 0, horas_reponen_meta: 0.5, extras_supervisor: { ...vbR, estado: 'no_autorizada' } }));
await caso(S, 'sí pasa 0,5 h extra a completar las 35 h con su visto bueno', SI, () => updateDoc(doc(sup, reg('111', '2026-12-09')), { horas_ordinarias: 9, horas_extras_diurnas: 0, horas_reponen_meta: 0.5, extras_supervisor: vbR }));
await caso(S, 'NO repone en un día de otra obra', NO, () => updateDoc(doc(sup, reg('111', '2026-10-15')), { horas_ordinarias: 9, horas_extras_diurnas: 0.5, horas_reponen_meta: 0.5, extras_supervisor: vbR }));
// Entrada temprana (dic-2026): el colaborador la pide y el supervisor de la obra la decide.
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  await setDoc(doc(db, reg('111', '2026-12-15')), { fecha: '2026-12-15', cedula: '111', obra: 'BODEGA', estado: 'completado', entrada: '07:00', salida: '18:00', ...CERO, horas_ordinarias: 8.5, horas_extras_diurnas: 1, extras_estado: 'aprobada', entrada_temprana_solicitada: { hora_oficial: '07:30', marcada: '07:00', minutos: 30 } });
  await setDoc(doc(db, reg('111', '2026-12-16')), { fecha: '2026-12-16', cedula: '111', obra: 'BODEGA', estado: 'completado', entrada: '07:00', salida: '18:00', ...CERO, horas_ordinarias: 8.5, horas_extras_diurnas: 1, extras_estado: 'aprobada' });
});
const decET = (estado, uid = 'sup1') => ({ entrada_temprana_decision: { estado, uid, nombre: 'SUPER UNO', en: '2026-12-21T12:00:00Z' } });
await caso(C, 'el colaborador NO se aprueba su propia entrada temprana', NO, () => updateDoc(doc(ana, reg('111', '2026-12-15')), { entrada_temprana_autorizada: true, ...decET('aprobada', 'u111') }));
await caso(S, 'NO aprueba una entrada temprana que nadie pidió', NO, () => updateDoc(doc(sup, reg('111', '2026-12-16')), { entrada_temprana_autorizada: true, ...decET('aprobada') }));
await caso(S, 'NO aprueba subiendo las extras sin dejarlas por aprobar', NO, () => updateDoc(doc(sup, reg('111', '2026-12-15')), { entrada_temprana_autorizada: true, ...decET('aprobada'), horas_extras_diurnas: 1.5 }));
await caso(S, 'NO cambia la hora de entrada al aprobar', NO, () => updateDoc(doc(sup, reg('111', '2026-12-15')), { entrada_temprana_autorizada: true, ...decET('aprobada'), entrada: '06:00' }));
await caso(S, 'sí aprueba la entrada temprana y recalcula (extras por aprobar)', SI, () => updateDoc(doc(sup, reg('111', '2026-12-15')), { entrada_temprana_autorizada: true, ...decET('aprobada'), horas_extras_diurnas: 1.5, extras_estado: 'por_aprobar' }));
await caso(S, 'NO la vuelve a decidir', NO, () => updateDoc(doc(sup, reg('111', '2026-12-15')), { ...decET('rechazada') }));
// Corregir el horario (dic-2026): días cerrados de SU obra, de los últimos 30 días, solo horas.
const HACE3 = diaColombia(-3), HACE20 = diaColombia(-20), HACE35 = diaColombia(-35);
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  const base = (obra, estado = 'completado') => ({ fecha: HACE3, obra, estado, entrada: '07:30', salida: '17:00', almuerzo_inicio: '12:30', almuerzo_fin: '13:30', horas_ordinarias: 8.5, horas_extras_diurnas: 0, horas_extras_nocturnas: 0, horas_recargo_nocturno: 0, horas_dominicales: 0, es_dominical_festivo: false });
  await setDoc(doc(db, `empleados/111/registros/${HACE3}`), base('BODEGA'));
  await setDoc(doc(db, `empleados/333/registros/${HACE3}`), base('BODEGA', 'requiere_revision_admin'));
  await setDoc(doc(db, `empleados/222/registros/${HACE3}`), base('PLANTA NORTE'));
  await setDoc(doc(db, `empleados/111/registros/${HACE20}`), { ...base('BODEGA'), fecha: HACE20, salida_trabajo_hasta: '16:30' });
  await setDoc(doc(db, `empleados/111/registros/${HACE35}`), { ...base('BODEGA'), fecha: HACE35 });
});
const corr = (uid = 'sup1', extra = {}) => ({ entrada: '07:00', salida: '17:00', horas_ordinarias: 9, horas_extras_diurnas: 0, corregido_supervisor: { uid, nombre: 'SUPER UNO', en: '2026-12-02T10:00:00Z', antes: '07:30–17:00' }, ...extra });
await caso(S, 'sí corrige el horario de un día cerrado reciente de su obra', SI, () => updateDoc(doc(sup, `empleados/111/registros/${HACE3}`), corr()));
await caso(S, 'sí corrige y las extras quedan por aprobar', SI, () => updateDoc(doc(sup, `empleados/111/registros/${HACE3}`), corr('sup1', { salida: '18:00', horas_extras_diurnas: 1, extras_estado: 'por_aprobar' })));
await caso(S, 'NO aprueba extras al corregir', NO, () => updateDoc(doc(sup, `empleados/111/registros/${HACE3}`), corr('sup1', { salida: '19:00', horas_extras_diurnas: 2, extras_estado: 'aprobada' })));
await caso(S, 'NO cambia la obra del día', NO, () => updateDoc(doc(sup, `empleados/111/registros/${HACE3}`), corr('sup1', { obra: 'PLANTA NORTE' })));
await caso(S, 'NO aprueba un día por revisar (cambiarlo a completado)', NO, () => updateDoc(doc(sup, `empleados/333/registros/${HACE3}`), corr('sup1', { estado: 'completado', nota_revision: null })));
await caso(S, 'NO corrige un día por revisar aunque no cambie el estado', NO, () => updateDoc(doc(sup, `empleados/333/registros/${HACE3}`), corr()));
await caso(S, 'NO corrige un día de hace 35 días', NO, () => updateDoc(doc(sup, `empleados/111/registros/${HACE35}`), corr()));
await caso(S, 'NO inventa una hora de terminación al corregir', NO, () => updateDoc(doc(sup, `empleados/111/registros/${HACE20}`), corr('sup1', { salida_trabajo_hasta: '18:00' })));
await caso(S, 'sí corrige un día de hace 20 días y quita la hora de terminación', SI, () => updateDoc(doc(sup, `empleados/111/registros/${HACE20}`), corr('sup1', { salida_trabajo_hasta: null })));
await caso(S, 'sí corrige diciendo que lo citó a esa hora', SI, () => updateDoc(doc(sup, `empleados/111/registros/${HACE20}`), corr('sup1', { entrada_temprana_autorizada: true, entrada_temprana_citada: '07:00' })));
await caso(S, 'NO guarda una citación que no es una hora', NO, () => updateDoc(doc(sup, `empleados/111/registros/${HACE20}`), corr('sup1', { entrada_temprana_citada: 'siempre' })));
await env.withSecurityRulesDisabled(async (ctx) => { const db = ctx.firestore(); for (const f of ['2026-12-11', '2026-12-13']) await setDoc(doc(db, `empleados/111/registros/${f}`), { fecha: f, obra: 'BODEGA', estado: 'completado', entrada: '07:30', salida: '17:00', ...CERO, horas_ordinarias: 8, horas_extras_diurnas: 0.5, extras_estado: 'por_aprobar' }); });
const pasa35 = { horas_ordinarias: 8.5, horas_extras_diurnas: 0, horas_reponen_meta: 0.5, extras_supervisor: { estado: 'aprobada', uid: 'sup1', horas: 0 } };
await caso(S, 'sí pasa la media hora del viernes a las 35 h', SI, () => updateDoc(doc(sup, 'empleados/111/registros/2026-12-11'), pasa35));
await caso(S, 'NO pasa horas del domingo a las 35 h', NO, () => updateDoc(doc(sup, 'empleados/111/registros/2026-12-13'), pasa35));
// Motivo de las extras, cambio de obra y permisos para supervisores (dic-2026).
const HACE4 = diaColombia(-4), HACE5 = diaColombia(-5), HACE6 = diaColombia(-6);
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore(), base = (f, x = {}) => ({ fecha: f, cedula: '111', obra: 'BODEGA', autoriza: 'X', estado: 'completado', entrada: '07:30', salida: '17:00', ...CERO, es_dominical_festivo: false, horas_ordinarias: 8.5, ...x });
  await setDoc(doc(db, 'supervisores/sup3'), { nombre: 'TRES', activo: true, cedula: '777', obras: ['BODEGA', 'OBRA DOS'] });
  await setDoc(doc(db, 'catalogos/listas'), { obras: ['BODEGA', 'PLANTA NORTE', 'OBRA DOS'] }, { merge: true });
  await setDoc(doc(db, reg('111', HACE4)), base(HACE4)); await setDoc(doc(db, reg('111', HACE5)), base(HACE5)); await setDoc(doc(db, reg('111', HACE6)), base(HACE6, { estado: 'activo', salida: null, horas_ordinarias: 0 }));
  const f = (n, si) => ({ nombre: n, cedula: '1', firma: si ? 'data:x' : null, firmado: si, firmado_en: null });
  await setDoc(doc(db, 'permisos/pp1'), { trabajador: 'ANA', trabajador_cedula: '111', tipo: 'Vacaciones', fecha: '2026-12-23', horas: '2', dias_vacaciones: null, estado: 'pendiente', creado_en: 'x', nota: 'SECRETO', firmantes: { trabajador: f('A', true), jefe: f('B', false), supervisor: f('C', false), rrhh: f('D', false) } });
});
const sup3 = env.authenticatedContext('sup3').firestore(), nadie = env.unauthenticatedContext().firestore();
const mueve = (a, uid = 'sup1', x = {}) => ({ obra: a, autoriza: 'Y', estado: 'requiere_revision_admin', nota_revision: 'x', geocerca_entrada_excedida: false, horas_ordinarias: 8, obra_cambiada_supervisor: { de: 'BODEGA', a, uid, nombre: 'S', motivo: 'mal marcada', en: 'x' }, ...x });
await caso(S, 'sí aprueba extras con motivo', SI, () => updateDoc(doc(sup, reg('111', HACE4)), { extras_supervisor: { estado: 'aprobada', uid: 'sup1', motivo: 'Entrega urgente' } }));
await caso(S, 'NO guarda un motivo larguísimo', NO, () => updateDoc(doc(sup, reg('111', HACE4)), { extras_supervisor: { estado: 'aprobada', uid: 'sup1', motivo: 'x'.repeat(300) } }));
await caso(S, 'NO cambia la obra sin firmar el cambio', NO, () => updateDoc(doc(sup, reg('111', HACE4)), { obra: 'PLANTA NORTE' }));
await caso(S, 'NO pasa a la obra de otro dejando el día aprobado', NO, () => updateDoc(doc(sup, reg('111', HACE4)), mueve('PLANTA NORTE', 'sup1', { estado: 'completado' })));
await caso(S, 'NO pasa a una obra que no existe', NO, () => updateDoc(doc(sup, reg('111', HACE4)), mueve('INVENTADA')));
await caso(S, 'NO cambia la entrada al cambiar la obra', NO, () => updateDoc(doc(sup, reg('111', HACE4)), mueve('PLANTA NORTE', 'sup1', { entrada: '06:00' })));
await caso(S, 'NO firma el cambio de obra como otro', NO, () => updateDoc(doc(sup, reg('111', HACE4)), mueve('PLANTA NORTE', 'otro')));
await caso(S, 'NO trae a su obra un día de otra obra', NO, () => updateDoc(doc(sup, reg('222', HACE3)), { ...mueve('BODEGA'), obra_cambiada_supervisor: { de: 'PLANTA NORTE', a: 'BODEGA', uid: 'sup1', motivo: 'x' } }));
await caso(S, 'sí confirma que la obra está bien', SI, () => updateDoc(doc(sup, reg('111', HACE4)), { obra_confirmada_supervisor: { obra: 'BODEGA', uid: 'sup1' } }));
await caso(S, 'sí pasa el día a la obra de otro supervisor (queda por revisar)', SI, () => updateDoc(doc(sup, reg('111', HACE4)), mueve('PLANTA NORTE')));
await caso(S, 'NO sigue tocando el día que ya pasó', NO, () => updateDoc(doc(sup, reg('111', HACE4)), { extras_supervisor: { estado: 'aprobada', uid: 'sup1' } }));
await caso(S, 'sí pasa el día entre dos obras suyas y queda listo', SI, () => updateDoc(doc(sup3, reg('111', HACE5)), mueve('OBRA DOS', 'sup3', { estado: 'completado' })));
await caso(S, 'sí cambia la obra de un turno abierto (solo la obra)', SI, () => updateDoc(doc(sup, reg('111', HACE6)), { obra: 'PLANTA NORTE', autoriza: 'Y', obra_cambiada_supervisor: mueve('PLANTA NORTE').obra_cambiada_supervisor }));
await caso(C, 'NO se cambia la obra con la firma del supervisor', NO, () => updateDoc(doc(ana, reg('111', HACE5)), { obra_cambiada_supervisor: { de: 'a', a: 'b', uid: 'u111' } }));
const copia = (x = {}) => ({ cedula: '111', trabajador: 'ANA', tipo: 'Vacaciones', fecha: '2026-12-23', horas: '2', dias: null, estado: 'pendiente', creado_en: 'x', obra: 'BODEGA', firmas: { trabajador: { nombre: 'A', firmado: true }, jefe: { nombre: 'B', firmado: false }, supervisor: { nombre: 'C', firmado: false }, rrhh: { nombre: 'D', firmado: false } }, ...x });
const pps = (db) => doc(db, 'permisos_supervisores/pp1');
await caso(S, 'la copia del permiso NO acepta la nota', NO, () => setDoc(pps(ana), copia({ nota: 'SECRETO' })));
await caso(S, 'la copia NO puede decir que está aprobado si no lo está', NO, () => setDoc(pps(ana), copia({ estado: 'aprobado' })));
await caso(S, 'la copia NO puede inventar una firma', NO, () => setDoc(pps(ana), copia({ firmas: { ...copia().firmas, jefe: { nombre: 'B', firmado: true } } })));
await caso(S, 'sí se crea la copia fiel del permiso (aunque sea sin sesión)', SI, () => setDoc(pps(nadie), copia()));
await caso(S, 'NO se le cambia la obra a la copia', NO, () => updateDoc(pps(ana), { obra: 'PLANTA NORTE' }));
await caso(S, 've los permisos de sus obras', SI, () => getDocs(query(collection(sup, 'permisos_supervisores'), where('obra', '==', 'BODEGA'))));
await caso(S, 'NO ve los permisos de otra obra', NO, () => getDocs(query(collection(sup, 'permisos_supervisores'), where('obra', '==', 'PLANTA NORTE'))));
await caso(S, 'NO lista los permisos completos (con la nota)', NO, () => getDocs(collection(sup, 'permisos')));
await caso(C, 'un colaborador NO lee la copia', NO, () => getDoc(pps(ana)));
await caso(S, 'NO borra la copia', NO, () => deleteDoc(pps(sup)));
// Horas que se deben de un festivo (deudas_festivo).
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore(), dd = (cedula, obras) => ({ cedula, nombre: 'X', obra: obras[0], obras, festivo: '2026-12-08', lunes: '2026-12-07', debe: 1.5, saldo: 1.5, pagos: {}, estado: 'activa', v: 1 });
  await setDoc(doc(db, 'deudas_festivo/111_2026-12-08'), dd('111', ['BODEGA'])); await setDoc(doc(db, 'deudas_festivo/222_2026-12-08'), dd('222', ['PLANTA NORTE'])); await setDoc(doc(db, 'deudas_festivo/5050_2026-12-08'), dd('5050', ['BODEGA']));
  for (const f of ['2026-12-18', '2026-12-20', '2026-12-21']) await setDoc(doc(db, reg('111', f)), { fecha: f, cedula: '111', obra: 'BODEGA', estado: 'completado', entrada: '07:30', salida: '17:00', ...CERO, horas_ordinarias: 8, horas_extras_diurnas: 0.5, extras_estado: 'por_aprobar', es_dominical_festivo: f === '2026-12-20' });
});
const deu = (id) => doc(sup, `deudas_festivo/${id}_2026-12-08`), pagoD = (extra = {}) => ({ saldo: 1, pagos: { '2026-12-18': 0.5 }, obras: ['BODEGA'], v: 2, actualizado: { uid: 'sup1', nombre: 'S', en: 'x' }, ...extra });
const diaD = (extra = {}) => ({ horas_ordinarias: 8.5, horas_extras_diurnas: 0, horas_reponen_deuda: 0.5, repone_deuda_festivo: '2026-12-08', extras_supervisor: vbR, ...extra });
await caso(C, 've lo que debe de un festivo', SI, () => getDocs(query(collection(ana, 'deudas_festivo'), where('cedula', '==', '111'))));
await caso(C, 'NO ve lo que debe otra persona', NO, () => getDoc(doc(ana, 'deudas_festivo/222_2026-12-08')));
await caso(C, 'NO se borra ni se baja lo que debe', NO, () => updateDoc(doc(ana, 'deudas_festivo/111_2026-12-08'), { saldo: 0 }));
await caso(C, 'NO se pone horas de festivo en su día', NO, () => updateDoc(doc(ana, reg('111', '2026-12-18')), { horas_reponen_deuda: 0.5 }));
await caso(S, 've lo que debe la gente de sus obras', SI, () => getDocs(query(collection(sup, 'deudas_festivo'), where('obras', 'array-contains-any', ['BODEGA']))));
await caso(S, 'NO ve lo de otra obra', NO, () => getDoc(deu('222')));
await caso(S, 'NO crea una deuda', NO, () => setDoc(doc(sup, 'deudas_festivo/111_2027-01-01'), { cedula: '111', saldo: 1 }));
await caso(S, 'NO perdona lo que debe (sin anotar un día)', NO, () => updateDoc(deu('111'), pagoD({ saldo: 0, pagos: {}, obras: [] })));
await caso(S, 'NO sube lo que debe', NO, () => updateDoc(deu('111'), pagoD({ saldo: 3 })));
await caso(S, 'NO baja lo de sí mismo', NO, () => updateDoc(deu('5050'), pagoD()));
await caso(S, 'NO firma con otro nombre', NO, () => updateDoc(deu('111'), pagoD({ actualizado: { uid: 'otro' } })));
await caso(S, 'sí pasa la media hora de un viernes normal y baja la deuda en el mismo lote', SI, () => { const b = writeBatch(sup); b.update(doc(sup, reg('111', '2026-12-18')), diaD()); b.update(deu('111'), pagoD()); return b.commit(); });
await caso(S, 'NO guarda dos veces a partir del mismo saldo viejo (v)', NO, () => updateDoc(deu('111'), pagoD({ saldo: 0.5, pagos: { '2026-12-18': 0.5, '2026-12-21': 0.5 } })));
await caso(S, 'NO quita un día ya anotado', NO, () => updateDoc(deu('111'), pagoD({ saldo: 0.5, v: 3, pagos: { '2026-12-21': 1 } })));
await caso(S, 'NO usa el domingo para completar un festivo', NO, () => updateDoc(doc(sup, reg('111', '2026-12-20')), diaD()));
await caso(S, 'NO pasa horas sin decir de qué festivo', NO, () => updateDoc(doc(sup, reg('111', '2026-12-21')), diaD({ repone_deuda_festivo: null })));
await caso(S, 'NO corrige el horario de un día que ya completó un festivo', NO, () => updateDoc(doc(sup, reg('111', '2026-12-18')), corr()));
await caso(S, 'NO corrige un día de otra obra', NO, () => updateDoc(doc(sup, `empleados/222/registros/${HACE3}`), corr()));
await caso(S, 'NO firma la corrección con el nombre de otro', NO, () => updateDoc(doc(sup, `empleados/111/registros/${HACE3}`), corr('otro')));
await caso(S, 'NO pone más horas que las del turno', NO, () => updateDoc(doc(sup, `empleados/111/registros/${HACE3}`), corr('sup1', { horas_ordinarias: 14 })));
await caso(S, 'desactivado: NO corrige', NO, () => updateDoc(doc(supOff, `empleados/111/registros/${HACE3}`), corr('sup2')));
await caso(S, 'NO consulta los registros de todos', NO, () => getDocs(collectionGroup(sup, 'registros')));
await caso(S, 'sí abre un día de su obra', SI, () => getDoc(doc(sup, 'empleados/111/registros/2026-10-21')));
await caso(S, 'NO abre un día de otra obra', NO, () => getDoc(doc(sup, 'empleados/222/registros/2026-10-21')));
await caso(S, 'NO lee fichas con sueldo', NO, () => getDoc(doc(sup, 'empleados/111')));
await caso(S, 'sí da su visto bueno a las extras de su obra', SI, () => updateDoc(doc(sup, 'empleados/111/registros/2026-10-21'), vb('sup1')));
await caso(S, 'NO aprueba para pago (extras_estado es de RRHH)', NO, () => updateDoc(doc(sup, 'empleados/111/registros/2026-10-21'), { extras_estado: 'aprobada' }));
await caso(S, 'NO cambia las horas', NO, () => updateDoc(doc(sup, 'empleados/111/registros/2026-10-21'), { horas_extras_diurnas: 5 }));
await caso(S, 'NO firma a nombre de otro supervisor', NO, () => updateDoc(doc(sup, 'empleados/111/registros/2026-10-21'), vb('otro')));
await caso(S, 'NO da visto bueno en otra obra', NO, () => updateDoc(doc(sup, 'empleados/222/registros/2026-10-21'), vb('sup1')));
await caso(S, 'desactivado: NO lee su obra', NO, () => getDocs(query(collectionGroup(supOff, 'registros'), where('obra', '==', 'BODEGA'))));
await caso(S, 'desactivado: NO da visto bueno', NO, () => updateDoc(doc(supOff, 'empleados/111/registros/2026-10-21'), { extras_supervisor: { estado: 'aprobada', uid: 'sup2' } }));
// Aprobar días por revisar (dic-2026): salida olvidada, salida declarada y fuera de la geocerca de SU obra (no los propios).
const HACE50 = diaColombia(-50), HACE45 = diaColombia(-45);
await env.withSecurityRulesDisabled(async (ctx) => {
  const db = ctx.firestore();
  const pend = (obra, fecha, extra = {}) => ({ fecha, obra, estado: 'requiere_revision_admin', entrada: '07:30', salida: null, almuerzo_inicio: null, almuerzo_fin: null, horas_ordinarias: 0, horas_extras_diurnas: 0, horas_extras_nocturnas: 0, horas_recargo_nocturno: 0, horas_dominicales: 0, es_dominical_festivo: false, ...extra });
  await setDoc(doc(db, `empleados/444/registros/${HACE3}`), pend('BODEGA', HACE3, { nota_revision: 'Turno quedó abierto 2 días. Las horas NO se calcularon.' }));
  await setDoc(doc(db, `empleados/555/registros/${HACE3}`), pend('BODEGA', HACE3, { salida: '17:00', horas_ordinarias: 8.5, salida_declarada_por_colaborador: true, nota_revision: 'Salida declarada por el colaborador.' }));
  await setDoc(doc(db, `empleados/666/registros/${HACE3}`), pend('BODEGA', HACE3, { salida: '17:00', horas_ordinarias: 8.5, nota_revision: 'Marcó la salida a 100 m de la obra (fuera de la geocerca).' }));
  await setDoc(doc(db, `empleados/777/registros/${HACE50}`), pend('BODEGA', HACE50, { salida: '17:00', horas_ordinarias: 8.5, salida_declarada_por_colaborador: true, nota_revision: 'Salida declarada.' }));
  await setDoc(doc(db, `empleados/888/registros/${HACE3}`), pend('PLANTA NORTE', HACE3, { salida: '17:00', horas_ordinarias: 8.5, salida_declarada_por_colaborador: true, nota_revision: 'Salida declarada.' }));
  await setDoc(doc(db, `empleados/999/registros/${HACE3}`), pend('BODEGA', HACE3, { salida: '17:00', horas_ordinarias: 8.5, salida_declarada_por_colaborador: true, nota_revision: 'Salida declarada.' }));
  // Entrada marcada fuera de la geocerca y después salida olvidada / declarada: también las aprueba el supervisor de su obra.
  await setDoc(doc(db, `empleados/1001/registros/${HACE3}`), pend('BODEGA', HACE3, { geocerca_entrada_excedida: true, nota_revision: 'Turno quedó abierto 2 días.' }));
  await setDoc(doc(db, `empleados/1002/registros/${HACE3}`), pend('BODEGA', HACE3, { salida: '17:00', horas_ordinarias: 8.5, geocerca_entrada_excedida: true, salida_declarada_por_colaborador: true, nota_revision: 'Salida olvidada: el colaborador declaró que salió a las 17:00.' }));
  // El supervisor también marca tarjeta en su obra (cédula 5050): su propio día no lo aprueba él.
  await setDoc(doc(db, `empleados/5050/registros/${HACE3}`), pend('BODEGA', HACE3, { salida: '17:00', horas_ordinarias: 8.5, salida_declarada_por_colaborador: true, nota_revision: 'Salida declarada.' }));
  await setDoc(doc(db, `empleados/1003/registros/${HACE45}`), pend('BODEGA', HACE45, { salida: '17:00', horas_ordinarias: 8.5, salida_declarada_por_colaborador: true, nota_revision: 'Salida declarada.' }));
});
const aprob = (uid = 'sup1', extra = {}) => ({ estado: 'completado', nota_revision: null, revision_aprobada_por_supervisor: { uid, nombre: 'SUPER UNO', en: '2026-12-06T10:00:00Z', motivo: 'Salida declarada.', antes: '07:30–17:00' }, revision_aprobada_en: '2026-12-06T10:00:00Z', ...extra });
await caso(S, 'sí aprueba una salida declarada de su obra', SI, () => updateDoc(doc(sup, `empleados/555/registros/${HACE3}`), aprob()));
await caso(S, 'sí pone la salida de una salida olvidada de su obra y la aprueba', SI, () => updateDoc(doc(sup, `empleados/444/registros/${HACE3}`), aprob('sup1', { entrada: '07:30', salida: '17:00', almuerzo_inicio: '12:30', almuerzo_fin: '13:30', horas_ordinarias: 8.5, horas_extras_diurnas: 0 })));
await caso(S, 'sí aprueba fuera de la geocerca de su obra', SI, () => updateDoc(doc(sup, `empleados/666/registros/${HACE3}`), aprob()));
await caso(S, 'sí aprueba salida olvidada si la ENTRADA fue fuera de la geocerca', SI, () => updateDoc(doc(sup, `empleados/1001/registros/${HACE3}`), aprob('sup1', { entrada: '07:30', salida: '17:00', horas_ordinarias: 8.5 })));
await caso(S, 'sí aprueba salida declarada si la ENTRADA fue fuera de la geocerca', SI, () => updateDoc(doc(sup, `empleados/1002/registros/${HACE3}`), aprob()));
await caso(S, 'NO aprueba su PROPIO día por revisar (lo aprueba RRHH)', NO, () => updateDoc(doc(sup, `empleados/5050/registros/${HACE3}`), aprob()));
await caso(A, 'Admin sí aprueba el día del supervisor', SI, () => updateDoc(doc(admin, `empleados/5050/registros/${HACE3}`), { estado: 'completado', revision_aprobada_por: 'admin@x.com', revision_aprobada_en: '2026-12-07T10:00:00Z' }));
await caso(S, 'NO corrige el horario de su propio día', NO, () => updateDoc(doc(sup, `empleados/5050/registros/${HACE3}`), corr()));
await caso(S, 'sí da visto bueno a sus propias extras (RRHH decide el pago)', SI, () => updateDoc(doc(sup, `empleados/5050/registros/${HACE3}`), vb('sup1')));
await caso(S, 'sí aprueba el último día de la ventana (hace 45 días)', SI, () => updateDoc(doc(sup, `empleados/1003/registros/${HACE45}`), aprob()));
await caso(S, 'NO aprueba con la firma de otro supervisor', NO, () => updateDoc(doc(sup, `empleados/999/registros/${HACE3}`), aprob('otro')));
await caso(S, 'NO aprueba un día de hace 50 días', NO, () => updateDoc(doc(sup, `empleados/777/registros/${HACE50}`), aprob()));
await caso(S, 'NO aprueba un día de otra obra', NO, () => updateDoc(doc(sup, `empleados/888/registros/${HACE3}`), aprob()));
await caso(S, 'NO cambia la obra al aprobar', NO, () => updateDoc(doc(sup, `empleados/999/registros/${HACE3}`), aprob('sup1', { obra: 'PLANTA NORTE' })));
await caso(S, 'NO pone más horas que las del turno al aprobar', NO, () => updateDoc(doc(sup, `empleados/999/registros/${HACE3}`), aprob('sup1', { horas_ordinarias: 14 })));
await caso(S, 'NO aprueba extras (queda como estaba)', NO, () => updateDoc(doc(sup, `empleados/999/registros/${HACE3}`), aprob('sup1', { extras_estado: 'aprobada' })));
await caso(S, 'NO aprueba un día que ya está completado (ni usa la ruta de revisión)', NO, () => updateDoc(doc(sup, 'empleados/111/registros/' + HACE3), aprob()));
await caso(supOff, 'desactivado: NO aprueba', NO, () => updateDoc(doc(supOff, `empleados/999/registros/${HACE3}`), aprob('sup2')));
await caso(C, 'colaborador: NO aprueba su propio día por revisar', NO, () => updateDoc(doc(ana, `empleados/111/registros/${HACE3}`), aprob('u111')));
// Supervisor crea obra y pone geocercas (nov-2026)
const crearObraSup = (ctx, uid, obraCatalogo, obraPropia) => { const b = writeBatch(ctx); b.update(doc(ctx, 'catalogos/listas'), { obras: arrayUnion(obraCatalogo) }); b.update(doc(ctx, `supervisores/${uid}`), { obras: arrayUnion(obraPropia) }); return b.commit(); };
await caso(S, 'NO agrega una obra al catálogo sin quedar asignado', NO, () => updateDoc(doc(sup, 'catalogos/listas'), { obras: arrayUnion('OBRA SUELTA') }));
await caso(S, 'NO crea una obra y se asigna otra que ya existía', NO, () => crearObraSup(sup, 'sup1', 'OBRA X', 'PLANTA NORTE'));
await caso(S, 'sí crea una obra nueva y queda asignado a ella', SI, () => crearObraSup(sup, 'sup1', 'OBRA SUP', 'OBRA SUP'));
await caso(S, 'NO agrega dos obras de una vez', NO, () => { const b = writeBatch(sup); b.update(doc(sup, 'catalogos/listas'), { obras: arrayUnion('O1', 'O2') }); b.update(doc(sup, 'supervisores/sup1'), { obras: arrayUnion('O1', 'O2') }); return b.commit(); });
await caso(S, 'NO borra obras del catálogo', NO, () => updateDoc(doc(sup, 'catalogos/listas'), { obras: ['BODEGA'] }));
await caso(S, 'sí pone la geocerca de su obra', SI, () => updateDoc(doc(sup, 'catalogos/listas'), { 'geocercas_obra.BODEGA': { lat: 4.6, lng: -74.1 } }));
await caso(S, 'sí cambia la geocerca de su obra nueva', SI, () => updateDoc(doc(sup, 'catalogos/listas'), { 'geocercas_obra.OBRA SUP': { lat: 4.7, lng: -74.0 } }));
await caso(S, 'NO pone la geocerca de otra obra', NO, () => updateDoc(doc(sup, 'catalogos/listas'), { 'geocercas_obra.PLANTA NORTE': { lat: 4.6, lng: -74.1 } }));
await caso(S, 'NO cambia otros ajustes del catálogo', NO, () => updateDoc(doc(sup, 'catalogos/listas'), { email_rrhh: 'yo@x.com' }));
await caso(S, 'desactivado: NO pone geocercas', NO, () => updateDoc(doc(supOff, 'catalogos/listas'), { 'geocercas_obra.BODEGA': { lat: 1, lng: 1 } }));
await caso(C, 'colaborador: NO pone geocercas', NO, () => updateDoc(doc(ana, 'catalogos/listas'), { 'geocercas_obra.BODEGA': { lat: 1, lng: 1 } }));
// Hora de entrada del día (nov-2026)
const hd = (obra, uid, extra = {}) => ({ obra, fecha: '2026-11-29', entrada: '07:00', por_uid: uid, por_nombre: 'SUPER UNO', en: '2026-11-27T10:00:00Z', ...extra });
await caso(S, 'sí fija la hora de entrada de un día en SU obra', SI, () => setDoc(doc(sup, 'horarios_dia/2026-11-29__BODEGA'), hd('BODEGA', 'sup1')));
await caso(S, 'sí la cambia otra vez', SI, () => setDoc(doc(sup, 'horarios_dia/2026-11-29__BODEGA'), hd('BODEGA', 'sup1', { entrada: '06:30' })));
await caso(S, 'NO fija la hora en otra obra', NO, () => setDoc(doc(sup, 'horarios_dia/2026-11-29__PLANTA'), hd('PLANTA NORTE', 'sup1')));
await caso(S, 'NO firma a nombre de otro', NO, () => setDoc(doc(sup, 'horarios_dia/2026-11-30__BODEGA'), hd('BODEGA', 'otro')));
await caso(S, 'NO guarda una hora mal escrita', NO, () => setDoc(doc(sup, 'horarios_dia/2026-11-30__BODEGA'), hd('BODEGA', 'sup1', { entrada: '7am' })));
await caso(S, 'NO agrega campos de más', NO, () => setDoc(doc(sup, 'horarios_dia/2026-11-30__BODEGA'), hd('BODEGA', 'sup1', { horas_extra: 5 })));
await caso(S, 'desactivado: NO fija horas', NO, () => setDoc(doc(supOff, 'horarios_dia/2026-11-30__BODEGA'), hd('BODEGA', 'sup2')));
await caso(C, 'colaborador: NO fija la hora de su obra', NO, () => setDoc(doc(ana, 'horarios_dia/2026-11-30__BODEGA'), hd('BODEGA', 'u111')));
await caso(C, 'cualquiera lee las horas del día (el cálculo las necesita)', SI, () => getDoc(doc(anon, 'horarios_dia/2026-11-29__BODEGA')));
await caso(S, 'sí quita la hora de su obra', SI, () => deleteDoc(doc(sup, 'horarios_dia/2026-11-29__BODEGA')));
await caso(A, 'Admin sí fija la hora de cualquier obra', SI, () => setDoc(doc(admin, 'horarios_dia/2026-11-29__PLANTA'), hd('PLANTA NORTE', 'adm1')));
await caso(A, 'sí crea un supervisor y le cambia la obra', SI, async () => { await setDoc(doc(admin, 'supervisores/sup3'), { nombre: 'TRES', obras: ['BODEGA'], activo: true }); await updateDoc(doc(admin, 'supervisores/sup3'), { obras: ['PLANTA NORTE'] }); });
await caso(C, 'NO se pone el visto bueno del supervisor en su propio día', NO, () => updateDoc(doc(ana, 'empleados/111/registros/2026-10-21'), vb('u111')));

// Salidas ("Voy a salir", dic-2026): la persona pide, el supervisor de su obra da el visto bueno y Admin aprueba.
const SAL = 'Salidas';
const sal = (extra = {}) => ({ cedula: '111', nombre: 'ANA PRUEBA', obra: 'BODEGA', clase: 'vacaciones', desde: '2026-12-23', hasta: '2026-12-30', dias: 6, nota: '', estado: 'pendiente', creado_en: '2026-12-21T10:00:00Z', creado_por: 'colaborador', ...extra });
const visto = (uid) => ({ uid, nombre: 'SUPER', en: '2026-12-21T11:00:00Z' });
await caso(SAL, 'la persona sí pide sus vacaciones', SI, () => setDoc(doc(ana, 'salidas/s1'), sal()));
await caso(SAL, 'la persona sí pide un permiso', SI, () => setDoc(doc(ana, 'salidas/s2'), sal({ clase: 'permiso', tipo: 'Calamidad doméstica', hasta: '2026-12-23', hora_salida: '08:00', hora_regreso: '10:00', horas: 2 })));
await caso(SAL, 'la persona NO la crea ya aprobada', NO, () => setDoc(doc(ana, 'salidas/s3'), sal({ estado: 'aprobada' })));
await caso(SAL, 'la persona NO la crea con el visto bueno puesto', NO, () => setDoc(doc(ana, 'salidas/s3'), sal({ estado: 'visto_supervisor', supervisor: visto('u111') })));
await caso(SAL, 'la persona NO pide a nombre de otro', NO, () => setDoc(doc(ana, 'salidas/s3'), sal({ cedula: '222' })));
await caso(SAL, 'la persona NO se compensa un sábado sola', NO, () => setDoc(doc(ana, 'salidas/s3'), sal({ clase: 'compensado', sabado: '2026-12-19' })));
await caso(SAL, 'NO agrega campos de más', NO, () => setDoc(doc(ana, 'salidas/s3'), sal({ saldo: 99 })));
await caso(SAL, 'NO con las fechas al revés', NO, () => setDoc(doc(ana, 'salidas/s3'), sal({ hasta: '2026-12-01' })));
await caso(SAL, 'sin sesión NO crea', NO, () => setDoc(doc(anon, 'salidas/s3'), sal()));
await caso(SAL, 'un intruso NO crea para quien no tiene PIN', NO, () => setDoc(doc(intruso, 'salidas/s3'), sal({ cedula: '333' })));
await caso(SAL, 'la persona sí lista las suyas', SI, () => getDocs(query(collection(ana, 'salidas'), where('cedula', '==', '111'))));
await caso(SAL, 'la persona NO lista las de otro', NO, () => getDocs(query(collection(ana, 'salidas'), where('cedula', '==', '222'))));
await caso(SAL, 'sin sesión NO lee', NO, () => getDoc(doc(anon, 'salidas/s1')));
await caso(SAL, 'el supervisor sí lista las de SU obra', SI, () => getDocs(query(collection(sup, 'salidas'), where('obra', '==', 'BODEGA'))));
await caso(SAL, 'el supervisor NO lista las de otra obra', NO, () => getDocs(query(collection(sup, 'salidas'), where('obra', '==', 'PLANTA NORTE'))));
await caso(SAL, 'supervisor desactivado NO lista', NO, () => getDocs(query(collection(supOff, 'salidas'), where('obra', '==', 'BODEGA'))));
await caso(SAL, 'la persona NO se aprueba a sí misma', NO, () => updateDoc(doc(ana, 'salidas/s1'), { estado: 'aprobada' }));
await caso(SAL, 'la persona NO cambia las fechas después de enviar', NO, () => updateDoc(doc(ana, 'salidas/s1'), { hasta: '2026-12-31' }));
await caso(SAL, 'la persona sí cancela lo pendiente', SI, () => updateDoc(doc(ana, 'salidas/s2'), { estado: 'cancelada' }));
await caso(SAL, 'el supervisor NO aprueba del todo (eso es de Admin)', NO, () => updateDoc(doc(sup, 'salidas/s1'), { estado: 'aprobada', supervisor: visto('sup1') }));
await caso(SAL, 'el supervisor NO firma con el uid de otro', NO, () => updateDoc(doc(sup, 'salidas/s1'), { estado: 'visto_supervisor', supervisor: visto('sup2') }));
await caso(SAL, 'el supervisor NO cambia los días al dar el visto bueno', NO, () => updateDoc(doc(sup, 'salidas/s1'), { estado: 'visto_supervisor', supervisor: visto('sup1'), dias: 1 }));
await caso(SAL, 'el supervisor sí da el visto bueno', SI, () => updateDoc(doc(sup, 'salidas/s1'), { estado: 'visto_supervisor', supervisor: visto('sup1') }));
await caso(SAL, 'la persona ya NO cancela después del visto bueno', NO, () => updateDoc(doc(ana, 'salidas/s1'), { estado: 'cancelada' }));
await caso(SAL, 'el supervisor sí carga un día pagado con sábado', SI, () => setDoc(doc(sup, 'salidas/s4'), sal({ clase: 'compensado', desde: '2026-12-24', hasta: '2026-12-24', sabado: '2026-12-19', horas_sabado: 8, estado: 'visto_supervisor', creado_por: 'supervisor', supervisor: visto('sup1') })));
await caso(SAL, 'el supervisor NO carga en otra obra', NO, () => setDoc(doc(sup, 'salidas/s5'), sal({ obra: 'PLANTA NORTE', estado: 'visto_supervisor', supervisor: visto('sup1') })));
await caso(SAL, 'el supervisor NO se carga a sí mismo', NO, () => setDoc(doc(sup, 'salidas/s5'), sal({ cedula: '5050', estado: 'visto_supervisor', supervisor: visto('sup1') })));
await caso(SAL, 'el supervisor NO escribe el saldo de vacaciones', NO, () => updateDoc(doc(sup, 'empleados_publico/111'), { dias_vacaciones_disponibles: 99 }));
await caso(SAL, 'el supervisor NO borra', NO, () => deleteDoc(doc(sup, 'salidas/s4')));
await caso(SAL, 'Admin sí aprueba', SI, () => updateDoc(doc(admin, 'salidas/s1'), { estado: 'aprobada', dias_descontados: 6 }));
await caso(SAL, 'Admin sí lista todas', SI, () => getDocs(collection(admin, 'salidas')));

await env.cleanup();
const ok = resultados.filter(Boolean).length;
console.log(`\n${ok} / ${resultados.length} comprobaciones de reglas correctas`);
process.exit(ok === resultados.length ? 0 : 1);
