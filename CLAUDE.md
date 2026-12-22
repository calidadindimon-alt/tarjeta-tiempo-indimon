# Tarjeta de Tiempo INDIMON

PWA de un solo archivo (`index.html`, JS sin framework) con Firebase Firestore 10.13 (plan Spark), publicada en GitHub Pages.
Reglas de seguridad en `firestore.rules`: las publica el usuario en la consola de Firebase (aquí no se despliegan).

## Cómo trabajar
- Explicar en español sencillo; el usuario está aprendiendo.
- Mostrar capturas antes de implementar y antes de mergear.
- Cambios de nómina o de lógica legal: mostrarlos y explicarlos antes de aplicarlos. Lo legal es solo orientativo.
- Cambios de reglas o de datos reales: solo con autorización explícita; enviar el archivo de reglas completo.
- Nunca pedir ni recibir llaves secretas (reCAPTCHA, tokens). No leer datos reales de producción. No forzar App Check.
- El diagnóstico médico nunca se muestra a supervisores ni sale en exportaciones.
- Flujo: rama `claude/...` → PR → esperar checks (test, humo, reglas) → mergear → revisar el deploy de Pages.
- Antes de hacer push, correr lo mismo que CI: los `node tests/*.mjs` de `.github/workflows/test-jornada.yml` y `node scripts/regenerar-tailwind.mjs --check`.
- Tailwind va compilado dentro de `index.html`: con clases nuevas, `node scripts/regenerar-tailwind.mjs`.
- Al cambiar estáticos importantes, subir `CACHE_NAME` en `service-worker.js` (saca el aviso "Actualizar ahora").
- No subir `firestore-debug.log`.

## Reglas de negocio (decisiones de INDIMON)
- **Jornada**: 42 h/semana por defecto: L–J 8,5 h y viernes 8 h, más 1 h de almuerzo; entrada 07:30 si la obra no tiene otra.
  Máximo 9 h ordinarias al día. Nocturno de 19:00 a 06:00.
- **Horario por obra** (`catalogos/listas.jornadas_obra`): reemplaza el horario por defecto. Lo que pase de la salida
  de la obra es extra, con 15 min de tolerancia. El sábado solo tiene horario si la jornada de la obra lo incluye.
- **Hora del día del supervisor** (`horarios_dia`): cambia la entrada esperada ese día, y la salida se corre lo mismo.
- **Entrada temprana**: lo marcado antes de la hora oficial NO se paga, salvo que Admin marque "Entrada temprana
  autorizada" en el registro o el supervisor haya fijado esa hora para el día.
  Si marca 15 min o más antes (a cualquier hora), la app le pregunta "¿Te citaron a esta hora?" y "¿A qué hora?"
  (propone la siguiente media hora: 6:47 → 7:00; queda en `entrada_temprana_solicitada.citada`). Con la entrada
  autorizada se cuenta desde la hora de citación, nunca antes de lo marcado (`entrada_temprana_citada` en el lote de
  Admin). Marcar 7:21 en una obra de 7:30 no pregunta: entra a las 7:30. El
  supervisor lo aprueba en Extras (`entrada_temprana_decision`) y el día se recalcula; las extras nuevas quedan
  por aprobar. Al corregir un día también se marca "Lo citaron a las…". Admin también puede autorizar en lote en Correcciones → "Entradas antes de la hora oficial".
- **Tardanza**: 15 min de tolerancia.
- **Hora de terminación**: si marca la salida más de 15 min después de su salida a una hora que no es en punto ni y
  media (p. ej. 18:44), se le pregunta "¿A qué hora terminaste?" (18:30 o la marcada) y las horas se cuentan hasta
  esa hora (`salida_trabajo_hasta`); la salida marcada no se borra.
- **Almuerzo**: se descuenta 1 h (a las 12:00 por defecto). Si no almorzó, se marca "sin almuerzo" con quién lo autorizó.
- **Extras**: quedan "por aprobar" (desde 2026-10-21). El supervisor da visto bueno y RRHH aprueba el pago.
- **Semana con un festivo (meta 35 h, desde 2026-12-01)**: lo de después del horario sale como extra. Al dar visto
  bueno, el supervisor escoge de qué días pasan extras diurnas a ordinarias hasta completar 35 h (`horas_reponen_meta`; la
  media hora del viernes va primero, máx. 9 h ordinarias al día); lo que sobra es extra. Cuentan los días "por revisar" con horas.
  Solo cuentan los días normales: el domingo y el festivo TRABAJADOS no se tocan, no completan las 35 h ni cambian la meta.
  La cuenta única es `planReposicion35`. Admin revisa todas las obras en Correcciones → "Semanas con festivo: quién no completó las 35 h".
- **Horas que se deben de las 35 h** (semana con festivo; no es para reponer el festivo sino para completar las 35 h de esa
  semana; en la app siempre se dice así. 22-dic-2026, autorizado por el usuario; riesgo legal avisado, consultar RRHH/abogado):
  lo que falte al cerrar esa semana (máx. lo que el horario no alcanza: 1,5 h, o 1 h si el festivo es viernes) se guarda en
  `deudas_festivo` cuando Admin toca "Guardar lo que deben", y se completa con las próximas extras de días normales
  (`horas_reponen_deuda` + `repone_deuda_festivo` en el día), el festivo más viejo primero (`planDeudaFestivo`). No cuenta
  para la meta de la semana en que se trabaja. Solo Admin puede usar también
  las extras por aprobar de la semana justo anterior (p. ej. el viernes 4-dic para la del 7 al 13), por persona o a todos
  ("Buscar extras para completar a todos"). Admin puede completar, deshacer o "No cobrar" en Correcciones → "Horas que
  faltan para las 35 h". El colaborador ve "Debes…" / "✔ Completaste…". Deber horas NO quita el domingo: ese descuento es solo por
  ausencia injustificada (día + domingo), y el día faltado no se suma a lo que se debe.
- **Permisos** (22-dic-2026, todas las semanas, de 42 h y de 35 h): Admin define cómo se maneja (`permiso_manejo`; función
  `manejoPermiso`): **se paga** (los de ley, por defecto), **se descuenta** del salario o **lo repone** con tiempo. Los tres
  cuentan para la meta de la semana (`horasPermisoCubiertas`), así que las extras de esos días siguen siendo extra. "Se
  descuenta" quita el pago de esas horas, no el domingo. "Lo repone" deja una deuda en `deudas_festivo` (`tipo: 'permiso'`)
  que se completa con sus próximas extras de días normales. Un permiso sin definir no cuenta.
  Las horas van sin el almuerzo y nunca pasan del horario del día (día completo = 8,5 h L–J, 8 h viernes).
  Admin lo cambia con el lápiz del día o en Correcciones → "Permisos del mes" (corrige los viejos de 9,5 h). El día que solo
  tiene permiso se guarda sin obra: el supervisor lo ve por la copia `permisos_supervisores`, nunca por el registro (tiene la nota).
- **Dominical/festivo**: recargo 90 % entre jul-2026 y jun-2027 (Ley 2466); ver `recargoDominicalFestivoPorFecha`.
- **Domingo todo extra (desde 2026-11-01)**: el domingo no completa la meta semanal; todo lo trabajado es extra
  dominical. Si faltan horas para la meta (p. ej. 35 h), se reponen entre semana, normalmente el viernes hasta las 17:00.
  Los días "por revisar" con horas sí suman a la meta. Días ya guardados: Admin → Correcciones → "Corregir sábados,
  domingos, festivos…" por mes.
- **Pasante** (convenio de práctica, no es contrato de trabajo): Admin lo marca en Colaboradores → Pasantes
  (`catalogos/listas.pasantes`). Máx. `horas_dia` (6) de lunes a viernes no festivos = 30 h/semana; sin extras ni
  recargos; lo de más es `excesoPasante` (aviso "🎓 Pasante · X h de más" en los consolidados). Hoy: Cristian Camilo
  Roldán Suárez. El aprendiz SENA en etapa práctica y mayor de edad (Luis Enrique García) se calcula como planta.
- **Día de actividad de la empresa** (p. ej. fiesta de fin de año): el supervisor lo carga a su personal como día
  trabajado (horas normales de ese día, sin extras); `actividad_empresa` en el registro. La nota que se ve
  (`actividad_empresa.motivo`) la escribe el supervisor al cargarlo y Admin la cambia tocándola en el Consolidado.
- **Salidas ("Voy a salir")** (colección `salidas`): la persona pide vacaciones o permiso, el supervisor da el visto bueno
  y Admin aprueba (Admin → Salidas); el supervisor o Admin también la cargan. No reemplaza el formato con 4 firmas de
  Permisos. Solo al aprobar Admin se escriben los días y el saldo; "Anular" lo deshace todo.
  Vacaciones: se descuentan de lunes a sábado (no domingos ni festivos), el saldo puede quedar en negativo y esa semana
  no se deben horas. Día libre (p. ej. el 24-dic): el supervisor escoge
  el día trabajado que lo paga (con horas extra; no domingos ni festivos, por el recargo), que pasa a "por compensar" (no
  se paga además como extra); si faltan horas y lo marca, el día vale completo.
- **Vacaciones por el formato de 4 firmas** (22-dic-2026): al pasar a nómina quedan día por día igual que las de "Voy a salir"
  (`marcarVacacionesFormato`: crea la salida aprobada con el mismo id del permiso, `origen: 'formato_permiso'`, sin la nota).
  El saldo se mueve una sola vez. Si los días no cuadran con las fechas o ya hay algo registrado, queda el primer día y Admin las
  completa en Admin → Salidas → "Vacaciones del formato por completar" (también las viejas, 90 días). Para deshacerlas: "Anular" en
  Salidas, antes de eliminar el formato. Las licencias de varios días todavía quedan solo en el primer día.
- **Geocerca**: margen GPS máximo de 50 m. Marcar lejos de la obra deja el día "por revisar". El supervisor puede mover
  una geocerca máximo 1 km y con precisión de GPS menor a 100 m.
- **Supervisores**: leen solo los registros de sus obras, no sus propios días. Pueden corregir horarios de los últimos
  30 días y aprobar días por revisar de su obra. Solo ven los salarios que Admin comparte (`salarios_supervisores`,
  solo de su obra) y la copia de incapacidades sin diagnóstico (`incapacidades_publicas`).
- **Panel del supervisor**: 5 pestañas con icono. Pendientes (todo lo que espera su decisión, con selección de varias
  personas), Consolidado (por semana y colaborador; al tocar a la persona se decide ahí mismo), Permisos, Hoy y Más
  (alertas, cambiar de obra, salidas y día libre, actividad, tabla del mes y Excel, semanas con festivo, obras, dashboard).
- **Motivo de las extras** (dic-2026): el supervisor escoge un motivo obligatorio al dar el visto bueno (`MOTIVOS_EXTRA`, uno
  para varias personas; queda en `extras_supervisor.motivo`). RRHH lo ve antes de aprobar y sale en los Excel.
- **Obra equivocada** (dic-2026): el supervisor pasa a la obra correcta a una o varias personas de SUS obras, últimos 30 días
  (`obra_cambiada_supervisor`). Si la obra nueva es suya queda listo; si es de otro, el día cerrado queda por revisar para
  ese supervisor. Se recalcula con el horario de la obra nueva. `obraEquivocadaDe` compara el GPS con las geocercas, también en
  días de antes del 14-dic-2026 (cuando la app empezó a preguntar "¿Estás en otra obra?"); "Está bien así" lo quita de la
  lista. Admin lo revisa por mes en Correcciones → "Obra equivocada según el GPS".
- **Permisos para supervisores** (`permisos_supervisores`): copia sin la nota, el sustento ni las imágenes de las firmas; solo
  se ve el tipo y qué firmas faltan. Se actualiza al firmar; los viejos los comparte Admin en Permisos → Historial →
  "Compartir con supervisores" (90 días).
- **Excel del supervisor GH-F-016**: un solo libro (Registro por obra con subtotales, Calendario y Datos). Factores
  1,25 / 1,35 / 1,75 / 1,9 / 2,15 / 2,65; valor hora = salario ÷ 30 ÷ 7.
