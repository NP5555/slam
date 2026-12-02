# Slam

Slam is a desktop control room for the local services running on your machine.
It lists **frontend and backend web servers**, plus the **databases, caches, and
queues** they talk to — Next.js, Vite, Nest, Express, Postgres, Redis, MySQL,
MongoDB, RabbitMQ, and friends — together with the project each one belongs to.
Stop a process or a Docker container with one click. A second screen reclaims
disk space from rebuildable caches.

Built with Electron and plain HTML/CSS/JavaScript. No build step.

## Download

[![Download for Windows](https://img.shields.io/badge/Download-Slam--Setup--1.0.0.exe-0078D4?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/NP5555/slam/releases/download/v1.0.0-win/Slam-Setup-1.0.0.exe)

- **Direct download**: [Slam-Setup-1.0.0.exe](https://github.com/NP5555/slam/releases/download/v1.0.0-win/Slam-Setup-1.0.0.exe)
- **Release page**: [v1.0.0-win](https://github.com/NP5555/slam/releases/tag/v1.0.0-win)
- **Local build artifact**: `release/Slam-Setup-1.0.0.exe` (generated on this branch)

> Windows preview build from the `windows-support` branch. Linux remains the primary supported runtime; Windows service/port scanning adapters are still pending.

## Screenshots

![Slam services dashboard](assets/screenshots/slam.png)

![Slam cache cleaner](assets/screenshots/slam-cleaner.png)

## Install the `slam` command

From the project directory:

```bash
npm link
```

This registers `slam` on your `PATH`. Then open any terminal and run:

```bash
slam
```

If you move the project later, run `npm link` again. You can also launch the
project directly without installing:

```bash
cd /home/naeem/code/slam
npm start
```

If Electron's sandbox helper is unavailable, the `slam` launcher falls back to
`--no-sandbox` automatically so the app still opens.

## What Slam lists

A listening socket is shown when it matches one of these:

- a **web port** (`3000`–`3011`, `3100`, `4000`, `4100`, `5173`, `8000`, `8080`,
  …) with a web runtime behind it;
- a strong framework signature (`next-server`, `vite`, `uvicorn`, `nestjs`,
  `fastify`, `express`, …) on any port;
- a **known service port** — Postgres (`5432`–`5434`), Redis (`6379`, `6380`),
  MySQL (`3306`), MongoDB (`27017`), RabbitMQ (`5672`), Elasticsearch (`9200`),
  and more;
- or a **Docker-published port**, so containerised databases and caches appear
  next to the apps that use them.

Each row is tagged **Frontend**, **Backend**, **Database**, **Cache**, **Queue**,
**Search**, or **Storage**. Processes such as Chrome, VS Code, Electron,
OpenCode, and system daemons are always excluded.

### Project detection

Every row shows the project behind the port. Slam resolves it from the process
working directory, preferring, in order:

1. the nearest **git root**;
2. a **Compose root** (`docker-compose.yml` / `docker-compose.yaml`);
3. a **project marker** (`package.json`, `go.mod`, `Cargo.toml`,
   `pyproject.toml`, `composer.json`, …).

The workspace (for example `apps/web` or `backend`) is shown as a sub-line.
Containers take their project from the Compose project labels and working
directory, so `smart-home-postgis` shows as **HMS · infra** and
`cricapp-redis` as **Cricapp**.

## Features

- Live scan every three seconds, with manual refresh (`Ctrl+R`)
- All / Frontend / Backend / Data / Exposed filters and full-text search across
  ports, processes, projects, and containers
- Per-port details: address, exposure, PID, user, CPU, memory, uptime, command,
  executable, working directory
- Project and container sections in the detail drawer, plus the exact
  `docker stop <name>` command
- One-click `SIGTERM` for processes (with explicit force-kill), `docker stop`
  for containers, and **Stop all** to clear every stoppable service at once
- Cache cleanup for `~/.cache`, npm, VS Code, Gradle, pnpm, and Trash
- Dark and light themes (`Ctrl+J`)
- Keyboard shortcuts: `/` to search, `Esc` to close panels

## Safety

- Killing is limited to processes owned by the current user.
- A PID must be present in the latest scan; stale PIDs are rejected.
- Process start time is checked before signalling to avoid killing a reused PID.
- Slam never kills PID 1 or itself.
- Containers are only stopped by name, using a name validated against the latest
  scan; Slam never removes containers or volumes.
- Cache cleaning only touches an allowlist of known cache directories and
  preserves `ms-playwright`, `puppeteer`, `electron`, and `huggingface`.
- The renderer is sandboxed with context isolation and a restrictive CSP.

## Limitations

- Linux only. Port discovery uses `ss -H -tulpn`, process data comes from
  `/proc`, and container data comes from the Docker CLI. Non-root users cannot
  inspect root-owned sockets, so those rows show as System-owned and locked.
- Only TCP/UDP listeners are shown; outbound-only connections are not listed.
- Docker integration requires a running daemon and permission to use the
  `docker` CLI. Podman is not detected yet.
- "Active connections" counts established sockets whose local or peer port
  belongs to a listed service port.

## Desktop icon

The app already ships with `assets/icon.png` and uses it in Electron. To
install a desktop launcher with that icon for your user:

```bash
cp assets/icon.png ~/.local/share/icons/hicolor/512x512/apps/slam.png
cp assets/slam.desktop ~/.local/share/applications/slam.desktop
update-desktop-database ~/.local/share/applications
```

## Layout

```
bin/slam                 Global `slam` command launcher
assets/slam.desktop      Linux desktop launcher
src/main.js              Electron window and IPC
src/preload.js           Sandboxed bridge
src/services/ports.js    Socket scanning, classification, termination, stop
src/services/projects.js Project and workspace detection
src/services/docker.js   Docker scan, container classification, stop
src/services/cache.js    Cache allowlist, scanning, cleaning
src/services/system.js   Host, memory, disk, and network stats
src/renderer/            UI (index.html, styles.css, app.js)
assets/                  App icon and screenshots
```
