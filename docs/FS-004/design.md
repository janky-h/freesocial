# FS-004 · Desktop design and tasks 1.0

Baseline 8d06ffb plus ongoing FS-003 edits. One desktop implementer and integrator owns this slice. Preserve unrelated analytics, reply, lifecycle, storage and test work. No external writes, paid runs, commits or release. Follow the [desktop gates](../engineering-standards/adoption.md).

1. Video feature and declarations own script planning, typed storyboard, save, readback, render, stop and export. Register once in runtime composition. Derive bridge types. Use the existing engine approval with a distinct storyboard purpose and strict response validation. A proposal has no effect on project state.
2. Add isolated SQLite tables at operations schema initialization. Validate brand and expected revision transactionally. Protect current takes with scoped references and report usage in Assets. Keep a snapshot with each rendered asset so later edits cannot change captions or campaign source. Preserve the existing schema version and asset contract. Older builds can ignore the additive tables. Roll back by removing registration and UI together and retaining data.
3. Local renderer uses a fixed encoder and probe pair, never shell input. Stage workspace bytes privately. Use fixed formats, bounded durations, native canvas caption rasters, normalized video and audio, cancellation, full decode and metadata checks. Recheck brand and revision before committing a fresh MP4 and metadata. Clean temporary files on exit. Export through the existing folder chooser with readback and atomic rename.
4. Content UI owns drawer, script and shot controls, previews, progress, errors, render history and campaign prefill. Campaign creation keeps its review and account rules. No changes to the social automation route, preload, dispatch or design study.
5. Test operations through production composition, renderer through the built bundle, local codecs with synthetic inputs and isolated desktop launch. Record integrated checks and gaps in [verification](verification.md).

### 1.1 · Video provider

Use fixed regional task endpoints, OS vault slots scoped by brand and a separate video configuration revision. Reserve one job before dispatch. Persist the provider reference, never the key or signed result URL. Accept only matching task status, constrain downloads to regional media storage without credentials and validate a bounded MP4 before committing the asset. Never replay an uncertain submission. Test with a simulated provider. No new social data path.

### 1.2 · Reference selection

The video feature owner extends the shot declaration and existing source links. Ordered asset IDs and an optional frame mode live in the saved cut. Older cuts default to no images. Reuse the asset selector, preview, approval and generation path. Resolve the saved images by workspace, validate file types, sizes, dimensions and encoded request limits, and bind review to the bytes, order and roles. Recheck after approval and before the single POST. Record image identity and role per task without storing a second image or a data URL. Preserve status checking, cancellation and download behavior. The shared approval contract adds optional image metadata. No dispatch, preload, site adapter or publication changes. Roll back with a compatible reader or restore the pre-upgrade copy. Older strict readers cannot open cuts containing the new fields.
