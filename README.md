<div align="center">

# Mareola

**Un Island dinámico y un dock para Windows.**<br>
El Island muestra en la parte de arriba de la pantalla lo que pasa en cada momento: música, descargas, temporizadores y avisos. El dock sustituye a la barra de tareas.

[![Última versión](https://img.shields.io/github/v/release/afedo-al/mareola?label=versi%C3%B3n&color=7c5cff)](https://github.com/afedo-al/mareola/releases/latest)
[![Descargas](https://img.shields.io/github/downloads/afedo-al/mareola/total?label=descargas&color=22c55e)](https://github.com/afedo-al/mareola/releases)
[![CI](https://github.com/afedo-al/mareola/actions/workflows/ci.yml/badge.svg)](https://github.com/afedo-al/mareola/actions/workflows/ci.yml)
[![Release](https://github.com/afedo-al/mareola/actions/workflows/release.yml/badge.svg)](https://github.com/afedo-al/mareola/actions/workflows/release.yml)
[![Licencia: MIT](https://img.shields.io/badge/licencia-MIT-blue)](LICENSE)
![Windows 11](https://img.shields.io/badge/Windows-11-0078D4?logo=windows11&logoColor=white)
![Tauri v2](https://img.shields.io/badge/Tauri-v2-24C8DB?logo=tauri&logoColor=white)

[**Descargar**](https://github.com/afedo-al/mareola/releases/latest) · [Cambios](CHANGELOG.md) · [API local](#api-local) · [Desarrollo](#desarrollo) · [Contribuir](CONTRIBUTING.md)

</div>

<div align="center">

<img src="docs/screenshots/demo.gif" width="500" alt="Animación: la píldora muestra la letra que suena, el Island se abre en Hoy, pasa a Música con la letra sincronizada y a Control, y vuelve a la píldora">

<br>

<table>
  <tr>
    <td><img src="docs/screenshots/music.png" width="300" alt="Pestaña Música con letra sincronizada tipo karaoke"></td>
    <td><img src="docs/screenshots/today.png" width="300" alt="Pestaña Hoy con clima, semana, reloj mundial, fase de la luna y tareas"></td>
    <td><img src="docs/screenshots/control.png" width="300" alt="Pestaña Control con volumen, brillo, Wi-Fi, Bluetooth, batería, CPU y RAM"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Música</b> · letra sincronizada</sub></td>
    <td align="center"><sub><b>Hoy</b> · clima, widgets y tareas</sub></td>
    <td align="center"><sub><b>Control</b> · sistema de un vistazo</sub></td>
  </tr>
</table>

<table>
  <tr>
    <td><img src="docs/screenshots/pill-live.png" width="290" alt="Píldora de música en diseño Actividad: título arriba y hora, artista y batería debajo"></td>
    <td><img src="docs/screenshots/pill-player.png" width="290" alt="Píldora de música en diseño Reproductor: hora y batería a la derecha y barra de progreso"></td>
    <td><img src="docs/screenshots/pill-notch.png" width="290" alt="Píldora en forma de muesca pegada al borde de arriba con borde de neón"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Actividad</b> · hora y batería con música</sub></td>
    <td align="center"><sub><b>Reproductor</b> · con avance de la canción</sub></td>
    <td align="center"><sub><b>Muesca</b> · pegada arriba</sub></td>
  </tr>
</table>

<img src="docs/screenshots/dock.png" width="800" alt="El dock con apps ancladas, accesos rápidos y zona de estado">

<sub>Capturas generadas con datos de ejemplo (canción, letra e iconos ficticios).</sub>

</div>

---

## Por qué Mareola

- **Nativa y ligera.** El backend está en Rust y usa directamente las APIs de Windows (SMTC, WASAPI, DWM, AppBar y WMI). No es Electron: la interfaz corre en WebView2, que ya viene con el sistema.
- **Fluida.** Las animaciones son de resorte. Lo que cambia en cada fotograma (visualizador, letra, progreso) se dibuja fuera del ciclo de React, así que en reposo apenas usa CPU.
- **Segura con tu escritorio.** La barra de Windows se restaura siempre: al salir, al apagar, al actualizar, si la app falla e incluso tras un cierre forzado.
- **Privada.** No pide cuenta ni recoge analíticas o telemetría. Solo se conecta a tres servicios, y dos de ellos se pueden desactivar.
- **Extensible.** Tiene una API HTTP local para que cualquier script o app muestre actividades con progreso y botones.

---

## Contenido

- [Instalación](#instalación)
- [Funciones](#funciones)
- [Uso](#uso)
- [Personalización](#personalización)
- [API local](#api-local)
- [Privacidad](#privacidad)
- [Solución de problemas](#solución-de-problemas)
- [Arquitectura](#arquitectura)
- [Desarrollo](#desarrollo)
- [Limitaciones conocidas](#limitaciones-conocidas)
- [Licencia](#licencia)

---

## Instalación

| | |
|---|---|
| **Sistema** | Windows 11 (probado). Windows 10 debería funcionar, pero no se ha probado. |
| **Dependencias** | WebView2, que ya viene con Windows 11. |
| **Instalador** | `Mareola_x.y.z_x64-setup.exe` en la [última versión](https://github.com/afedo-al/mareola/releases/latest). |

1. Descarga y abre el instalador.
2. El instalador todavía no tiene firma de código, así que Windows puede mostrar el aviso **«Windows protegió tu PC»**. Pulsa *Más información → Ejecutar de todos modos*.
3. La primera vez que se abre, Mareola muestra una **bienvenida** donde eliges qué usar (Island y dock, solo el Island o solo el dock) y qué puede tocar: reemplazar la barra, el modo del dock, las teclas de volumen y si se abre al iniciar Windows. Vienen marcadas las opciones recomendadas (el dock en lugar de la barra, las teclas de volumen y abrirse con Windows); puedes desmarcarlas. **No cambia nada del sistema hasta que pulsas «Listo».**

**Actualizaciones.** Mareola busca versiones nuevas al arrancar y cada 15 minutos. Cuando hay una, el Island la anuncia unos segundos con los botones *Actualizar* y *Luego*. También puedes buscarlas en *Ajustes → Acerca de → Actualizaciones*. Los paquetes van firmados con minisign y la app rechaza cualquiera que no venga de este repositorio.

**Desinstalar.** Desde *Configuración → Aplicaciones → Aplicaciones instaladas → Mareola*. El desinstalador cierra la app de forma ordenada y deja la barra de Windows como estaba.

---

## Funciones

### Island

La píldora cambia según lo más importante en cada momento:

| Estado | Qué muestra |
|---|---|
| **Reposo** | Hora (los dígitos ruedan al cambiar), batería y clima |
| **Música** | Carátula, título o **la línea de la letra que suena** (si no cabe, se desliza como un letrero), un **visualizador que reacciona al audio real** y, si quieres, **la hora y la batería** |
| **Actividad** | Descargas, compilaciones, Pomodoro… con su progreso y botones |
| **Volumen y brillo** | Indicador propio que sustituye al de Windows |
| **Cargador** | Una batería que se llena al conectarlo |
| **Dispositivos** | Aviso al conectar o retirar un USB y al cambiar la salida de audio |
| **Batería baja** | Aviso al bajar del nivel elegido y cada 5 % menos |
| **Satélite** | Si hay dos cosas a la vez, la segunda sale en una burbuja al lado |

Con música, la píldora tiene dos diseños:

- **Actividad**: título arriba; hora, artista y batería debajo, como una actividad en vivo del teléfono.
- **Reproductor**: título y artista a la izquierda, hora y batería a la derecha, y una barra fina con el avance de la canción.

La batería se ve como en una barra de estado: el porcentaje va dentro del icono, que se pone verde al cargar y rojo cuando queda poca.

Hay tres **formas**: *Píldora* (flota bajo el borde), *Muesca* (pegada arriba, con curvas suaves que la unen al borde de la pantalla, como la de un teléfono) y *Suave* (esquinas menos redondas). Las tres funcionan con los 10 estilos.

Al **pasar el cursor** se abre con cinco pestañas:

- **Hoy**: fecha, clima, la semana, dos widgets a elegir y la lista de tareas con **recordatorios**. Cuando llega la hora, el Island la muestra con los botones *Hecho* y *+10 min*.
- **Música**: controles, barra de progreso en forma de onda y **letra sincronizada tipo karaoke**. La línea que suena se llena de color, las pausas instrumentales se ven como puntos y **al pulsar una línea la canción salta a ella**.
- **Agenda**: calendario del mes y temporizador **Pomodoro**.
- **Archivos**: suelta archivos sobre el Island para tenerlos a mano y **arrástralos después a cualquier app**.
- **Control**: volumen, brillo, Wi-Fi, Bluetooth, batería, CPU y RAM.

Fuera de la píldora, los clics pasan a la ventana de abajo. En **pantalla completa** (juegos, vídeos, presentaciones) el Island se aparta y vuelve al llevar el cursor al borde superior.

### Dock

- Muestra las ventanas abiertas en tiempo real, agrupadas por app, también las de la Microsoft Store.
- **Apps ancladas** y **vista previa en vivo** de cada ventana.
- **Un dock por monitor**, cada uno con las ventanas de su pantalla.
- **Zona de estado** (Wi-Fi, volumen, batería y reloj) y **accesos rápidos** (Descargas, Documentos y Papelera).
- Tres modos: **fijo**, **inteligente** (se esconde cuando una ventana lo tapa) y **auto-ocultar**.
- **Win + 1…9** para abrir apps y clic central para cerrar ventanas.

---

## Uso

| Acción | Cómo |
|---|---|
| Abrir el Island | Pasar el cursor por encima |
| Abrir Ajustes | Engranaje del Island, menú de la bandeja o volver a abrir Mareola (no se abre otra copia) |
| Ver la letra | Pestaña Música → botón de letra (se recuerda si la dejas abierta) |
| Saltar a una parte de la canción | Pulsar esa línea de la letra |
| Guardar archivos | Soltarlos sobre la píldora |
| Abrir la app N del dock | `Win` + `1`…`9` |
| Cerrar una ventana desde el dock | Clic central sobre su icono |
| Salir | Bandeja → *Salir* (restaura la barra de Windows) |

---

## Personalización

Los cambios se aplican al momento y se guardan en `%APPDATA%\Mareola\settings.json`.

| Sección | Opciones |
|---|---|
| **Apariencia** | Tema oscuro, claro o automático, color de acento, animaciones completas o reducidas |
| **Island** | 10 estilos (Clásico, Vidrio, Neón, Aurora, Holo, Contorno, Degradado, Atardecer, Perla, Terminal), 3 formas (Píldora, Muesca, Suave), hora y batería con música (diseño Actividad o Reproductor), widgets, letra en la píldora, visualizador, avisos, clima |
| **Dock** | 8 estilos (Vidrio, Sólido, Minimal, Neón, Holo, Aurora, Ambiente, Escarcha), 3 formas (Flotante, Barra completa, Cápsulas), modo, multimonitor, vista previa |

Cada módulo se puede activar o desactivar por separado.

---

## API local

Cualquier programa puede mostrar actividades en el Island con una petición HTTP a `127.0.0.1:47800`. Solo escucha en el propio equipo y rechaza peticiones que vengan de páginas web.

```powershell
# Crear o actualizar una actividad
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:47800/activity -ContentType "application/json" `
  -Body '{"id":"build","title":"Compilando proyecto","progress":0.4,"icon":"⚙","priority":5,"ttl":60}'

# Quitarla
Invoke-RestMethod -Method Delete -Uri http://127.0.0.1:47800/activity/build
```

```bash
curl -X POST http://127.0.0.1:47800/activity -H "Content-Type: application/json" \
  -d '{"id":"tests","title":"Tests en curso","progress":0.7,"accent":"#22c55e"}'
```

<details>
<summary><b>Referencia completa</b></summary>

#### Rutas

| Ruta | Qué hace |
|---|---|
| `POST /activity` | Crea o actualiza una actividad |
| `DELETE /activity/<id>` | La quita |
| `GET /activity/<id>/actions` | Devuelve los botones pulsados desde la última consulta y vacía la lista |
| `GET /health` | Comprueba que la app está en marcha |

#### Campos

| Campo | Tipo | Notas |
|---|---|---|
| `id` | texto | **Obligatorio.** Si se repite, actualiza la actividad. Letras, números, `-` `_` `.` `:` |
| `title` | texto | **Obligatorio.** Máximo 80 caracteres |
| `subtitle` | texto | Opcional |
| `source` | texto | Nombre de la app que la envía |
| `icon` | texto | Emoji o de 1 a 4 caracteres |
| `progress` | 0–1 | Anillo o barra de progreso |
| `priority` | -100–100 | La más alta ocupa la píldora; con más de 0 se impone a la música |
| `ttl` | segundos | Se borra sola pasado ese tiempo |
| `accent` | `#RRGGBB` | Color |
| `actions` | lista | Hasta 3 botones `{"id":"…","label":"…"}` |

#### Botones de acción

```powershell
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:47800/activity -ContentType "application/json" `
  -Body '{"id":"deploy","title":"Build listo","actions":[{"id":"ok","label":"Desplegar"},{"id":"no","label":"Luego"}]}'

Invoke-RestMethod http://127.0.0.1:47800/activity/deploy/actions   # → { "actions": ["ok"] }
```

Para ver una demostración: `.\scripts\demo.ps1`.

</details>

---

## Privacidad

Todo funciona en el equipo. Solo estas tres funciones se conectan a internet:

| Función | Servicio | Qué se envía | Se puede desactivar |
|---|---|---|---|
| Clima | [Open-Meteo](https://open-meteo.com) | Nombre de la ciudad al buscarla y sus coordenadas | Sí |
| Letra | [LRCLIB](https://lrclib.net) | Título, artista, álbum y duración de la canción | Sí |
| Actualizaciones | GitHub Releases | Nada: solo descarga el aviso de la última versión | — |

La política de seguridad (CSP) de la interfaz solo le permite conectarse a Open-Meteo y LRCLIB. Los datos locales están en `%APPDATA%\Mareola\`.

---

## Solución de problemas

<details>
<summary><b>Me he quedado sin barra de tareas</b></summary>

Mareola oculta la barra de Windows mientras funciona y la restaura:

- al salir desde la bandeja;
- al apagar, reiniciar o cerrar sesión (si el apagado se cancela, todo vuelve a como estaba);
- al actualizar o desinstalar, porque el instalador le pide que se cierre de forma ordenada;
- si la app falla;
- al volver a abrirla, si la última vez se cerró de golpe.

Si aun así la barra no vuelve, usa el modo de rescate. No abre la app; solo restaura la barra:

```powershell
& "$env:LOCALAPPDATA\Mareola\mareola.exe" --restaurar-barra
```

</details>

<details>
<summary><b>Windows bloquea el instalador</b></summary>

El instalador aún no tiene firma de código (Authenticode). Pulsa *Más información → Ejecutar de todos modos*. Las actualizaciones automáticas sí van firmadas, con la clave de este repositorio.

</details>

<details>
<summary><b>No aparece la letra</b></summary>

La letra viene de LRCLIB y no todas las canciones la tienen sincronizada. Si no había conexión al empezar la canción, Mareola vuelve a intentarlo sola.

</details>

---

## Arquitectura

```mermaid
flowchart LR
    subgraph Windows
        SMTC[SMTC<br>música]
        WASAPI[WASAPI<br>loopback]
        Shell[Shell / DWM<br>ventanas y AppBar]
        Sys[WMI · Batería<br>Radios · USB]
    end
    subgraph Rust["Backend (Rust)"]
        Core[Servicios nativos]
        API[API HTTP<br>127.0.0.1:47800]
        Upd[Actualizador<br>firmado]
    end
    subgraph UI["Interfaz (React + WebView2)"]
        Island
        Dock[Dock × monitor]
        Settings[Ajustes]
    end
    Windows --> Core
    Core -- eventos --> UI
    UI -- comandos --> Core
    Apps[Scripts y apps] --> API --> Core
```

- **Backend (Rust, `windows-rs`)**: habla con Windows y emite eventos como `media-update`, `windows-changed`, `system-stats` y `audio-levels`.
- **Interfaz (React 19 + [`motion`](https://motion.dev))**: cada ventana (Island, un dock por monitor, vistas previas, ajustes) es una página que escucha esos eventos y llama a comandos del backend.
- **Ajustes**: los guarda el backend, que avisa a todas las ventanas con `settings-changed` cuando cambian.
- **Rendimiento**: los datos de alta frecuencia (niveles de audio, avance de la letra) van por suscripciones fuera de React y se escriben en el DOM con `requestAnimationFrame`. Los fondos usan degradados en lugar de `filter: blur` animado.
- **Ciclo de vida**: hay una sola copia (`single-instance`) y una ventana oculta escucha el apagado y el cierre que pide el instalador. Si algo falla, la barra se recupera con un marcador en disco.

<details>
<summary><b>Estructura del código</b></summary>

```
src/
  island/            Island: estados, paneles, música, letra, efectos
  dock/              Dock
  preview/           Vistas previas de ventanas
  settings/          Ventana de ajustes
  welcome/           Bienvenida inicial
  shared/            Tema, ajustes y utilidades
src-tauri/src/
  main.rs            Arranque, bandeja, docks por monitor, limpieza al salir
  session.rs         Apagado, cierre de sesión y cierre ordenado desde el instalador
  updater.rs         Actualizaciones automáticas (GitHub Releases)
  taskbar.rs         Ocultar y restaurar la barra de Windows (con recuperación)
  appbar.rs          Dock fijo (AppBar) o auto-ocultar
  foreground.rs      Pantalla completa y dock inteligente
  island.rs          Posición del Island y detección del cursor
  media.rs           Música del sistema (SMTC), controles y saltos
  visualizer.rs      Captura de audio (WASAPI loopback) + FFT
  audio.rs           Volumen y teclas de volumen
  brightness.rs      Brillo (WMI y DDC/CI)
  system.rs          Batería, CPU y RAM
  radios.rs          Wi-Fi y Bluetooth
  previews.rs        Miniaturas de ventanas (DWM)
  shelf.rs           Archivos del Island
  shelf_drop.rs      Receptor de archivos soltados (OLE)
  devices.rs         Avisos de USB y de salida de audio
  hotkeys.rs         Win + 1…9 y teclas de volumen
  win.rs             Ventanas, iconos, activar y cerrar
  window_watcher.rs  Cambios de ventanas (hooks de Windows)
  events_server.rs   API local
  settings.rs · paths.rs · startup.rs · pins.rs · extras.rs
src-tauri/windows/
  hooks.nsh          Ganchos del instalador NSIS (cierre ordenado y rescate)
```

</details>

---

## Desarrollo

**Requisitos:** Node.js 22+, [Rust](https://rustup.rs) 1.88+ y Visual Studio Build Tools con la carga *Desarrollo para el escritorio con C++*.

```powershell
npm install
npm run tauri dev      # modo desarrollo con recarga en caliente
npm run tauri build    # instalador en src-tauri\target\release\bundle\nsis
```

| Comando | Qué hace |
|---|---|
| `npm run check` | Formato y lint con [Biome](https://biomejs.dev) y tipos con TypeScript |
| `npm run check:rust` | `rustfmt` y Clippy sin avisos |
| `npm run format` | Corrige el formato y lo que Biome sabe arreglar |

**Escaparate.** Con `npm run dev` en marcha, `http://localhost:1420/showcase.html?view=island&open=now` muestra el Island (o `view=dock`, el dock) con un backend simulado y datos de ejemplo, sin tocar el sistema. Es lo que se usa para las capturas y el GIF de este README. Parámetros:

| Parámetro | Valores |
|---|---|
| `open` | `today`, `now`, `calendar`, `files` o `control` |
| `style` | Cualquier estilo del Island (`classic`, `glass`, `neon`…) |
| `shape` | `pill`, `notch` o `squircle` |
| `layout` | Diseño de la píldora de música: `live` o `player` |
| `battery`, `charging`, `paused`, `lyrics` | Nivel de batería (0–100), cargando, música en pausa y letra abierta |

> Detener `tauri dev` cierra la app de golpe. Si la barra de Windows queda oculta, ejecuta `.\scripts\restaurar-barra.ps1`.

### Integración continua

| Workflow | Cuándo | Qué hace |
|---|---|---|
| [`ci.yml`](.github/workflows/ci.yml) | Push a `master` y PR | Interfaz: Biome, TypeScript y build. Backend: `rustfmt` y Clippy con `-D warnings` |
| [`release.yml`](.github/workflows/release.yml) | Etiquetas `v*` | Comprueba que la versión coincide, compila el instalador, lo firma para el actualizador y publica la Release con `latest.json` |

Dependabot propone cada semana las actualizaciones de npm, Cargo y GitHub Actions.

### Contribuir y publicar

- [CONTRIBUTING.md](CONTRIBUTING.md): entorno, estilo, comprobaciones y cómo proponer cambios.
- [docs/RELEASING.md](docs/RELEASING.md): cómo publicar una versión y gestionar la clave de firma.
- [SECURITY.md](SECURITY.md): cómo informar de una vulnerabilidad.

---

## Limitaciones conocidas

- **Iconos de la bandeja de otras apps**: Windows no ofrece una API pública para leerlos.
- **Brillo de monitores externos**: necesita que el monitor tenga DDC/CI activado.
- **Aviso de Windows**: con «Indicador de brillo» activado, Mareola oculta el aviso de volumen y brillo de Windows (las teclas Fn de brillo las gestiona el firmware y no se pueden interceptar). Ese mismo aviso es el que usa Windows para otros avisos rápidos, como el modo avión, que tampoco se verán; al apagar la opción o cerrar Mareola vuelve a aparecer. La primera pulsación tras abrir Mareola puede mostrar un destello.
- **Arrastrar desde el Island**: los archivos salen de uno en uno (se pueden soltar hasta 12 a la vez).
- **Pruebas**: sobre todo en una pantalla de 1920×1080 al 125 %. Con varios monitores y otras escalas se ha probado menos.

---

## Licencia

[MIT](LICENSE) © afedo-al

Las librerías incluidas y sus licencias están en [THIRD-PARTY-LICENSES.txt](THIRD-PARTY-LICENSES.txt). Datos del clima de [Open-Meteo.com](https://open-meteo.com/) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.es)); búsqueda de ciudades con datos de [GeoNames](https://www.geonames.org/).

Proyecto independiente, sin afiliación con Apple, Microsoft, Spotify ni ningún otro servicio mencionado. Algunas ideas se inspiran en otros proyectos de escritorio, como Bloom, pero el código, los textos, los iconos y el diseño son propios.
