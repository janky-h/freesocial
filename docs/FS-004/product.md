# FS-004 · Video Studio 1.0

[Desktop scope](../FS-001/product.md) · [Design and tasks](design.md) · [Verification](verification.md)

An operator can turn a script or local media into a short, captioned video in Content. Start from an empty workspace without an account. Reopen a project after restarting, compare shots, revise the cut and take the finished MP4 to a new campaign or export it independently.

- Show loading, empty, error with retry, projects, revision and render history. Use a right drawer for all edits. Support English and Simplified Chinese while preserving the content language.
- Script. Enter a title, frame shape and script. Split lines locally or request a structured storyboard from one explicitly selected engine after reviewing the text and possible charges. Preview proposals before applying. Declining, invalid output or failure preserves edits. No media goes to the engine.
- Storyboard. Review the ordered timeline, edit direction, caption and duration, reorder shots and compare local takes. Support text cards, stills, trimmed clips, original sound and mute. Save incomplete work. Render only a valid cut of up to 20 shots and 120 seconds.
- Review. Render a saved revision locally with visible progress and stop. Verify playback, aspect, duration, captions and sound. Keep originals and prior outputs. A missing encoder, invalid range, canceled or stale render must leave the project usable. Export a separate folder with MP4 and timed subtitles. Hand off an exact render to campaign creation without scheduling or publishing.

Acceptance requires real media decode, SQLite restart, workspace and stale-write rejection, cancellation and retry, no automatic provider calls, no browser activity, campaign attachment and bilingual editor checks. Licensed stock, full multitrack editing and publication are outside this local workflow.

## 1.1 · Optional generated takes

The operator can configure a workspace video key in Agents & models or within a shot. Support Seedance 2.0 text-to-video in Beijing and Singapore. Save, replace or remove an encrypted key locally. Changing region requires a fresh key. Distinguish saved credentials from tested access. Confirm one exact direction, regional destination, duration, model and potential charge before each submission. Show queued, running, uncertain, failed and saved states. Resume status checks after restart, keep remote work separate from local cancellation and let the operator select a downloaded take. No live test or expenditure is authorized by implementation.

## 1.2 · Image-guided video

A creator can choose ordered image references from the active workspace library separately for each shot. Default to visual guidance with up to nine images. Offer an explicit frame mode for one opening image or an opening and closing pair. No images keeps text-only generation. Show searchable choices, order, previews, removal, limits, empty and invalid states, and a bilingual upload disclosure.

Saving, reopening, moving a shot and selecting a generated take preserve that shot's references. Referenced assets cannot be deleted. Approval identifies the originals to send, their roles, the prompt, provider destination and possible charge. Never send a take or another shot's images implicitly. A denied approval, stale revision, invalid image or excessive request stops before submission. Verify both regional payloads using local fixtures, plus saved selection, legacy projects and the offline render path. No live task is authorized.
