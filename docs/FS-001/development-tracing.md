# FS-001 · Development diagnostics · v1

The desktop maintainer owns this development feature. A developer needs to follow a desktop command or scheduled operation through concurrent jobs and external calls, measure delays and identify the first failing boundary. No user interface, IPC, permission, storage schema or release setting changes are required.

## Acceptance

- An unpackaged start records a build identifier. Operation start and completion or failure share a trace ID. Child spans carry a parent ID and a duration on completion. Queue wait, running and authentication transitions are distinguishable.
- Logging accepts only internal event names, generated identifiers, timestamps, timings, status codes and build metadata. Invalid request names, operation arguments, results, identities, page data, URLs, prompts, credentials, paths, raw errors and stacks stay out of the log.
- Packaged builds and disabled sessions produce no trace files. Local diagnostics are bounded. Logging failures cannot change return values or trigger retries of a business operation.
- The runtime owns correlation at dispatch and queue boundaries. Adapters record their own calls. The Electron main process owns the local file and its lifetime. Disable tracing to roll back diagnostics without migrating any workspace data.

## Find a trace

Run `pnpm build` followed by `pnpm start`, or use `pnpm dev`. Tracing is on by default for these unpackaged launches. Set `FREESOCIAL_TRACE=0` in the launch environment to disable it. Packaged applications ignore the setting and never start this logger.

Follow the log in a second terminal on macOS.

```sh
tail -F "$HOME/Library/Application Support/FreeSocial/logs/development.log"
```

On Windows, open PowerShell after the app starts.

```powershell
Get-Content -LiteralPath "$env:APPDATA\FreeSocial\logs\development.log" -Tail 40 -Wait
```

FreeSocial uses the current Electron user data directory, so isolated profiles have their own logs. Each line is a JSON object with a UTC timestamp. The logger batches writes for up to 200 ms, flushes on normal quit and keeps one previous file named `development.previous.log`. Each file is capped at 2 MiB. A hard crash can lose the last buffer. If writing fails, tracing stops for that process. The app never uploads these logs.

## Read a trace

1. Locate the most recent `app.start` for the build, platform and architecture. Check `database.open` and `renderer.ready` when diagnosing startup.
2. Locate the command by time and event name, such as `ipc.delivery.approveBatch` or `scheduler.social.due`. Filter both files for that line's `traceId`. Invalid requests use a fixed rejection event and omit untrusted names.
3. Match each `start` with its `end` or `error` using `spanId`. A child's `parentId` points to its enclosing operation. Compare the queue start with `queue.running` to separate waiting from execution. Compare `durationMs` for agent calls, model requests and DSphere steps. Check `provider.response` for the HTTP status.
4. For an interrupted delivery, look for `queue.waiting-auth`, `delivery.submit.running` and `delivery.verify.done`. A completed call records that the function returned. Always consult the saved queue state and receipt before retrying a delivery.

## Integration and verification

The Electron entry point installs the writer in `src/main/diagnostics.ts`. The runtime trace helper maintains async context across dispatch, scheduling, queue work and adapters. The operation registry gates request names, and the delivery logger allows only known step keys. No raw console message or exception text is recorded.

The local build and TypeScript checks passed. A manual in-memory workspace preview produced start, end and validation error lines with distinct request IDs. The new `tests/development-tracing.test.ts` covers concurrent spans, privacy, disabled sessions, file rotation and sink failure. Automated tests, Windows execution and live platform checks remain unverified.
