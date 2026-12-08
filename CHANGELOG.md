# Cambios

Todos los cambios importantes de Mareola. El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y las versiones, [SemVer](https://semver.org/lang/es/).

## [Sin publicar]

## [1.0.14] - 2026-12-07

### Cambios
- Arranque más fiable al encender o reiniciar el equipo: Mareola se marca como habilitada en las apps de inicio de Windows (si estuviera desactivada en el Administrador de tareas, Windows no la abriría), Windows la vuelve a abrir si se cierra por un fallo o tras reiniciar por una actualización, y si el Explorador de Windows se reinicia, la barra vuelve a ocultarse y el dock recupera su espacio.

## [1.0.13] - 2026-12-06

### Cambios
- Dependencias al día: `windows` y `windows-core` 0.62, `png` 0.18 y `base64` 0.23, las mismas que ya usa Tauri (antes había dos copias de cada una). Publicación con `tauri-action` v1.

## [1.0.12] - 2026-12-06

### Cambios
- Al abrir el Island con una actualización pendiente aparece arriba el botón «Mareola X disponible · Actualizar»: con un clic empieza a actualizarse y el Island muestra una pantalla de carga con el porcentaje de descarga y luego «Instalando…». Si algo falla, se ve el motivo con «Reintentar».
- La actualización se instala en silencio: ya no se abre la ventana del instalador; el progreso se ve solo en el Island y Mareola se vuelve a abrir sola.
- Las actualizaciones se buscan cada 15 minutos (antes cada 2 h): una versión nueva se anuncia sola poco después de publicarse, sin tener que buscarla a mano. Cada versión se anuncia una sola vez.

## [1.0.11] - 2026-12-06

### Arreglos
- El fondo de la pestaña Música ya no gira: al girar asomaban las esquinas de la carátula (una franja diagonal) y obligaba a repintar el Island abierto en cada fotograma.

## [1.0.10] - 2026-12-06

### Cambios
- Más fluido con música: la letra y las barras del visualizador comparten un mismo reloj (~30 por segundo) y se pintan en el mismo fotograma; antes iban por separado. Cerca de un tercio menos de CPU con letra y visualizador a la vez.

## [1.0.9] - 2026-12-06

### Cambios
- Más fluido: la carátula del satélite gira por CSS en el compositor en lugar de con JavaScript (menos de un tercio del trabajo con música sonando).
- El aviso de actualización aparece unos segundos en primer plano y luego se queda discreto; se busca cada 2 h y, tras «Luego», no se repite esa versión hasta reiniciar.

## [1.0.8] - 2026-12-06

### Novedades
- El Island se aparta en navegadores y apps con pestañas arriba (Chrome, Edge, Firefox, Terminal, VS Code…) cuando su ventana llega al borde superior: queda una rayita que lo abre al pasar el cursor. Se activa en Ajustes → Island → «Apartarse de las ventanas».
- Nueva sección «Acerca de» en Ajustes, con la versión, las actualizaciones y los créditos.

### Cambios
- Dock rediseñado, más sobrio: superficie con borde fino, indicadores de ventanas discretos (una línea bajo la app activa, puntos para las demás), animación de apertura suave y botón de Windows monocromo.
- Vistas previas de ventanas más limpias: borde de acento al pasar el cursor y botón de cerrar que solo aparece al pasar por encima.
- Ajustes rediseñados: encabezado por sección, opciones agrupadas por tema, controles más finos y textos más cortos. Los selectores de estilo muestran miniaturas sobrias con un anillo de acento en la opción elegida.

## [1.0.7] - 2026-12-05

### Arreglos
- El botón de Windows del dock abre y cierra el menú Inicio: al pulsarlo con el menú abierto ya no se vuelve a abrir.

## [1.0.6] - 2026-12-05

### Novedades
- Nueva opción «Qué usar» (Ajustes → General y bienvenida): Island y dock, solo el Island o solo el dock. Con solo el Island la barra de Windows se queda; con solo el dock, el volumen y el brillo vuelven a los avisos de Windows.

### Cambios
- La bienvenida de la primera ejecución se abre encima de las demás ventanas (antes podía quedar tapada y parecía que el dock y la barra de Windows convivían por error) y trae marcadas las opciones recomendadas: el dock en lugar de la barra, las teclas de volumen y abrirse al iniciar Windows. Nada se aplica hasta pulsar «Listo».

## [1.0.5] - 2026-12-04

### Arreglos
- Con las teclas Fn de brillo del portátil ya solo aparece el indicador de Mareola. Esas teclas las maneja el firmware y no se pueden interceptar, así que Mareola oculta el aviso de Windows (abajo al centro) mientras «Indicador de brillo» está activado, y lo devuelve a la normalidad al cerrarse o al apagar la opción.

## [1.0.4] - 2026-12-04

### Rendimiento
- Con música sonando, Mareola gasta unas 3 veces menos CPU (de ~44 % a ~13 % de un núcleo) y unas 6 veces menos en el proceso gráfico de WebView2. En pantallas de alta frecuencia (120–165 Hz) las barras del visualizador y la letra ya no se redibujan en cada fotograma: van a ritmo fijo (30 y 40 por segundo).

## [1.0.3] - 2026-12-03

### Arreglos
- El dock muestra el icono y el nombre reales de las apps de Windows que corren dentro de ApplicationFrameHost (Calculadora, Configuración y otras de la Tienda), en vez de un icono genérico.

### Licencias
- El instalador incluye los avisos de las librerías de terceros (`THIRD-PARTY-LICENSES.txt`).
- Ajustes muestra el crédito a Open-Meteo (CC BY 4.0) y a GeoNames.

## [1.0.2] - 2026-12-02

### Island
- **Hora y batería con música**: la píldora de música también muestra la hora y la batería (se puede desactivar en Ajustes).
- Dos diseños para elegir en Ajustes:
  - **Actividad**: título arriba; hora, artista y batería debajo.
  - **Reproductor**: hora y batería a la derecha y una barra fina con el avance de la canción.
- Batería estilo barra de estado, con el porcentaje dentro del icono (verde al cargar y rojo cuando queda poca).
- **Nueva forma «muesca»**: pegada arriba con curvas suaves, como la de un teléfono. Funciona con los 10 estilos y los bordes de luz siguen solo los lados y la base.

### Accesibilidad
- Los controles de volumen y brillo de la pestaña Control se pueden usar con el teclado (flechas, Re Pág/Av Pág, Inicio y Fin).
- Los botones declaran su tipo y los iconos decorativos se ocultan a los lectores de pantalla.

### Proyecto
- Formato y lint en la CI: Biome para la interfaz, `rustfmt` y Clippy sin avisos para el backend.
- La publicación comprueba que la etiqueta coincide con la versión del código y con el CHANGELOG.
- Guías de contribución, seguridad y publicación, plantillas de issues y PRs, y Dependabot.
- README con GIF, capturas y un escaparate con datos de ejemplo para generarlas.

## [1.0.1] - 2026-12-02

### Rendimiento
- Mucho más fluido: con la píldora y música sonando gasta unas 4 veces menos CPU.
  - Las barras del visualizador y la letra ya no vuelven a dibujar el Island entero en cada fotograma.
  - Los fondos ya no usan desenfoques en vivo.
  - El reloj se actualiza por minutos, salvo cuando hace falta el segundero.
  - El Pomodoro se actualiza una vez por segundo en vez de cuatro.

### Arreglos
- Actualizar o desinstalar ya no puede dejar oculta la barra de tareas: el instalador pide a Mareola que se cierre ordenadamente y, si no responde, usa su nuevo modo de rescate (`mareola.exe --restaurar-barra`).
- Si un apagado se cancela (otra app lo impide), el dock y la barra oculta vuelven a su sitio.
- Abrir Mareola cuando ya está abierta ya no arranca una segunda copia: abre los Ajustes de la que ya funciona.
- Si no hay conexión al empezar una canción, la letra se vuelve a buscar sola.
- La línea de la letra que se va de la píldora ya no salta al principio mientras desaparece.
- El aviso de descarga de una actualización ya no se actualiza en cada trozo descargado, y no se puede lanzar dos veces la misma instalación.

## [1.0.0] - 2026-12-02

Primera versión pública.

### Island
- Píldora que cambia según lo que pasa: reposo (hora, batería y clima), música, actividades, volumen y brillo, cargador, avisos de dispositivos y batería baja. Si hay dos cosas a la vez, la segunda sale en una burbuja al lado.
- Al pasar el cursor se abre con cinco pestañas: **Hoy** (día, clima, semana, widgets y tareas con recordatorio), **Música**, **Agenda** (calendario y Pomodoro), **Archivos** y **Control** (volumen, brillo, Wi-Fi, Bluetooth, batería, CPU y RAM).
- Música de cualquier app (Spotify, navegador, reproductor de Windows…) con carátula, controles, barra de progreso en forma de onda y visualizador que reacciona al audio real.
- **Letra sincronizada** tipo karaoke: la línea que suena se llena de color, las largas se deslizan como un letrero, las pausas instrumentales se ven como puntos y al pulsar una línea la canción salta a ella. También puede verse la línea actual en la píldora.
- **Archivos**: suelta archivos sobre el Island para tenerlos a mano y arrástralos después a cualquier app.
- 10 estilos y 3 formas, fondos vivos según la pestaña y el clima, y brillo del color de la carátula.
- Se aparta en pantalla completa (juegos, vídeos, presentaciones).

### Dock
- Reemplaza la barra de tareas de Windows: ventanas abiertas agrupadas por app, apps ancladas, vista previa en vivo, zona de estado y accesos rápidos.
- Modos fijo, inteligente (se esconde cuando una ventana lo tapa) y auto-ocultar.
- Un dock por monitor, atajos **Win + 1…9**, 8 estilos y 3 formas.

### Sistema
- Bienvenida inicial: nada del sistema se toca antes de elegirlo.
- Abrir al iniciar Windows.
- La barra de Windows se restaura al salir, al apagar o cerrar sesión, si la app falla y al volver a abrirla tras un cierre inesperado.
- **Actualizaciones automáticas** desde GitHub Releases, firmadas: el Island avisa cuando hay una versión nueva.
- **API local** (`127.0.0.1:47800`) para que cualquier app o script muestre actividades con progreso y botones en el Island.

[Sin publicar]: https://github.com/afedo-al/mareola/compare/v1.0.14...HEAD
[1.0.14]: https://github.com/afedo-al/mareola/compare/v1.0.13...v1.0.14
[1.0.13]: https://github.com/afedo-al/mareola/compare/v1.0.12...v1.0.13
[1.0.12]: https://github.com/afedo-al/mareola/compare/v1.0.11...v1.0.12
[1.0.11]: https://github.com/afedo-al/mareola/compare/v1.0.10...v1.0.11
[1.0.10]: https://github.com/afedo-al/mareola/compare/v1.0.9...v1.0.10
[1.0.9]: https://github.com/afedo-al/mareola/compare/v1.0.8...v1.0.9
[1.0.8]: https://github.com/afedo-al/mareola/compare/v1.0.7...v1.0.8
[1.0.7]: https://github.com/afedo-al/mareola/compare/v1.0.6...v1.0.7
[1.0.6]: https://github.com/afedo-al/mareola/compare/v1.0.5...v1.0.6
[1.0.5]: https://github.com/afedo-al/mareola/compare/v1.0.4...v1.0.5
[1.0.4]: https://github.com/afedo-al/mareola/compare/v1.0.3...v1.0.4
[1.0.3]: https://github.com/afedo-al/mareola/compare/v1.0.2...v1.0.3
[1.0.2]: https://github.com/afedo-al/mareola/compare/v1.0.1...v1.0.2
[1.0.1]: https://github.com/afedo-al/mareola/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/afedo-al/mareola/releases/tag/v1.0.0
