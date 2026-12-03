# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

**Nomina** (tagline: « Découpe, renomme et range tes fichiers, sans qu’ils quittent ton ordinateur. ») is a PWA for splitting PDFs into individually named files (names built from Excel rows) and for batch-renaming files with name templates. Feature list and status live in [FEATURE.md](FEATURE.md) (French). Keep its status markers up to date when you ship something.

**Everything runs client-side.** There is no backend, and files must never be uploaded anywhere: users process sensitive documents (certificates, payslips, participant lists). Don't add a server or a third-party API call without being asked.

## Commands

```bash
npm run dev          # dev server (the service worker is off in dev)
npm run build        # tsc -b, then vite build (also generates sw.js + manifest)
npm run preview      # serve the production build on :4173 (use this to test the PWA)
npm run lint         # oxlint
npm run typecheck    # tsc -b only
npm test             # vitest, single run
npx vitest run src/lib/template              # one folder / file
npx vitest run -t "dédoublonne"              # tests whose name matches
npm run test:e2e     # playwright: builds, starts preview, runs e2e/ (Chromium)
```

First e2e run on a new machine: `npx playwright install chromium`. To shake out timing bugs, run the suite several times under load: `npx playwright test --repeat-each=3`.

## Stack

Vite 8, React 19, TypeScript 7, Tailwind CSS 4 (via `@tailwindcss/vite`, no tailwind config file), vite-plugin-pwa (Workbox `generateSW`, `autoUpdate`), pdf-lib, pdfjs-dist (text extraction), SheetJS, fflate, Comlink, exifr, heic-to (libheif), tesseract.js (OCR), @pdf-lib/fontkit and bidi-js (non-Latin stamps). Vitest for unit tests, Playwright for e2e, oxlint for linting.

- **SheetJS is vendored** as [vendor/xlsx-0.20.3.tgz](vendor/xlsx-0.20.3.tgz). The `xlsx` package on npm is stale and npm 12 refuses remote tarball URLs, so to upgrade: download the new tgz from cdn.sheetjs.com into `vendor/` and `npm install ./vendor/xlsx-<version>.tgz`.
- **shadcn/ui** (Radix base) lives in [src/components/ui/](src/components/ui/). Add components with `npx shadcn@latest add <component>`. After adding, check that the new files import `cn` from `@/lib/utils`: the CLI once rewrote them to import from the unrelated npm package `cn`, and that package must not come back. The `@/` alias must stay declared in the root [tsconfig.json](tsconfig.json) too, or the CLI writes files into a literal `@/` folder. Use the theme tokens (`text-muted-foreground`, `bg-primary`, `border-destructive`…) rather than raw Tailwind colors.
- **Look (« le classeur »)**: tokens in [src/index.css](src/index.css): indigo ink `primary` (#1f2a5c), cool paper `background`, white `sheet` for the tool panel, and the amber `label` from the logo (with `label-foreground`, `label-soft`) for step numbers, the active tab and the highlighted new names. Never amber text on white (contrast). Fonts are Atkinson Hyperlegible Next and Mono, self-hosted with `@fontsource-variable` (no third-party request; `woff2` is in the precache globs). Its zero is slashed by design, there's no alternate.
- **Theme**: `.dark` on `<html>` swaps the tokens (« le classeur la nuit »: deep indigo paper, periwinkle `primary`, same amber `label`). The choice (`nomina:theme` in `localStorage`: `clair`, `sombre`, or absent for the system) is applied before first paint by an inline script in [index.html](index.html) and then by [src/platform/theme.ts](src/platform/theme.ts) (`useTheme()`, follows `prefers-color-scheme` changes, other tabs, and the `theme-color` meta). Keep the key and the colors in step between both. Transitions are off while switching (`data-theme-switching`). Every color must come from a token that has a dark value: warnings use `text-warning` / `border-warning-border`, not raw amber.
- **Checkboxes and radios** are native `<input>`s restyled globally in `index.css` (`appearance: none`, check mark as an SVG mask, system look back under `forced-colors`). Don't swap them for Radix components: keyboard, labels and Playwright's `getByLabel().check()` rely on native inputs. A small set of exclusive choices uses [ChoiceRow](src/components/ChoiceRow.tsx) (radio pills).
- Planned but not installed yet, add it when a feature needs it: `zustand` (state).
- **exifr** is imported from `exifr/dist/lite.esm.mjs` (JPEG and HEIC, ~15 kB gzip, typed by [src/types/exifr-lite.d.ts](src/types/exifr-lite.d.ts)), with a dynamic `import()`. In the lite build the global `pick` option crashes (« undefined is not iterable »): pick per block (`ifd0`, `exif`) instead. Saved templates use `localStorage` rather than `idb-keyval`: they're tiny strings, and a synchronous read needs no effect.
- PWA icons in `public/` were generated from `public/favicon.svg` with `npx @vite-pwa/assets-generator --preset minimal-2023`. Regenerate them if the logo changes.

## Architecture

```text
src/lib/          pure logic, no React or DOM, unit-tested with Vitest in Node
src/workers/      Web Workers (Comlink) that wrap heavy lib/ functions
src/platform/     browser-only helpers (downloads, File System Access API)
src/components/   shared UI (FileDropZone, TemplateField) + shadcn in ui/
src/features/     one folder per tool: the page, plus a pure plan.ts with its tests
src/App.tsx       shell with a tab per tool
```

Keep `src/lib/` free of DOM and React so it stays testable in Node. Features call lib/ directly for light work and go through a worker for heavy work.

Each feature keeps its logic in a pure `plan.ts` (inputs → what will be produced, with errors and warnings and a `ready` flag) and its page only holds state and renders the plan. Test the plan with Vitest, and the full flow with Playwright in `e2e/` (fixtures are generated in the test with pdf-lib and SheetJS, no binary files committed). Playwright can't drive the native folder picker, so [e2e/batch-rename.spec.ts](e2e/batch-rename.spec.ts) replaces `window.showDirectoryPicker` with the browser's private storage (OPFS), which exposes the same directory API.

**Bundle size matters (it's a PWA, everything is precached).** pdf-lib (~430 kB) must only be reached from the worker, SheetJS (~360 kB) is loaded with a dynamic `import()` when the user adds a spreadsheet, and so is pdf.js (~470 kB plus its 1.3 MB worker) when the user picks the text mode. The Workbox `globPatterns` in [vite.config.ts](vite.config.ts) include `.mjs` so pdf.js's worker is precached and the text mode works offline. That's why pure helpers live in their own files ([src/lib/pdf/ranges.ts](src/lib/pdf/ranges.ts), [src/lib/pdf/errors.ts](src/lib/pdf/errors.ts), [compress-levels.ts](src/lib/pdf/compress-levels.ts)): importing anything from `split.ts` in UI code pulls pdf-lib into the main bundle. Check `npm run build` output after adding imports.

### Name template engine ([src/lib/template/](src/lib/template/))

The shared core of every feature. The flow is always:

1. `parseTemplate(src)` → tokens. Throws `TemplateSyntaxError` with a `position` (show it to the user).
2. `renderTemplate(tokens, vars)` → `{ output, missing, empty }`. It never throws on missing data, it reports it, so the UI can warn per file.
3. `sanitizeBaseName(output)` + original extension.
4. `dedupeFileNames(allNames)` on the whole batch (case-insensitive, like macOS/Windows file systems).

The engine works on the **base name only**. Callers split the extension with `splitExtension()` and append it back. Template syntax (`{Var:format|filter|filter:arg}`, filters `maj`/`min`/`titre`/`sansaccents`/`sansespace[:_|-]`, date tokens `AAAA`/`MM`/`JJ`…) is user-facing and in French. Filter parameters are validated against `FILTER_ARGS` in [parse.ts](src/lib/template/parse.ts): add allowed values there when a filter gets one. Variable lookup falls back to a case/accent/whitespace-insensitive match because Excel headers are messy.

`compileTemplate()` wraps `parseTemplate()` and returns `{ tokens }` or `{ error }`, which is what the plans store.

The engine is generic: it knows nothing about counters, files or Excel. Each feature builds its own `vars` object (e.g. batch rename passes `nom`, `ext`, `n`, `date`; PDF split passes the Excel row plus `n`).

### PDF split

Page ranges are **1-based and inclusive**. `rangesForRows()` spreads pages evenly across Excel rows and throws when it doesn't divide. `splitPdf()` loads the source once, emits one PDF per range and reports progress. In the browser, go through `pdfWorker()` ([src/workers/pdf.ts](src/workers/pdf.ts)): `splitToZip()` splits and zips inside the worker and transfers back a single buffer. Pass progress callbacks wrapped in Comlink's `proxy()`.

Errors crossing the worker boundary lose their class, so `describePdfError()` matches on the message (encrypted PDF, not a PDF).

The tool has three sources: one file per Excel row, every N pages, or one file per bookmark. Excel rows get their pages in one of the `PageAssignment` modes of [plan.ts](src/features/pdf-split/plan.ts):

- `egal`: `rangesForRows()`, evenly and in order.
- `texte`: [src/platform/pdfjs.ts](src/platform/pdfjs.ts) extracts each page's text with pdf.js (lazy-loaded, it runs its own worker, so it's not in our Comlink worker), then the pure [src/lib/pdf/match.ts](src/lib/pdf/match.ts) `matchPages()` finds, for each page, the row whose chosen column values all appear in it as whole words (case, accents and punctuation ignored by `normalizeText()`). The longest match wins, a tie is reported as ambiguous. Unmatched pages continue the previous row's file, pages before the first match are set aside. Ambiguous pages, rows found in two separate places and text-less PDFs block the split; rows not found only produce a warning and no file (`notFound`, excluded from dedupe).
- `fixe`: ranges computed beforehand. The sources without Excel use it: `everyNPages()` (`rangesEvery()` in [ranges.ts](src/lib/pdf/ranges.ts)) and `byBookmarks()` (`rangesFromBookmarks()` in [src/lib/pdf/bookmarks.ts](src/lib/pdf/bookmarks.ts), bookmarks read by `extractBookmarks()` in [pdfjs.ts](src/platform/pdfjs.ts)) build fake rows (`nom`, `signet`) plus the ranges, then go through the same `buildSplitPlan()`. A bookmark covers its page up to the next kept bookmark; `maxLevel` keeps bookmarks down to that outline depth.

pdf.js reads are started from event handlers (not effects, the linter forbids setState in effects) through the [useJob](src/features/pdf-split/useJob.ts) hook, which ignores results that arrive after a `reset()` (another PDF loaded). The loaded PDF, source and mode are mirrored in a `latest` ref: a click right after a load can run with the previous render's closure (no PDF yet), and the end of a load must see a mode picked meanwhile. Both races were real, caught by e2e runs under load.

The page is [src/features/pdf-split/](src/features/pdf-split/), with one template per source (the suggested one applies until the user edits it). `buildSplitPlan()` adds the builtin variables `n`, `pages` and `date` to each row, unless a column already has that name (the column wins). It works without a page count, so names can be previewed before the PDF is loaded.

### OCR of scanned pages

In text mode, pages with no text (`pagesWithoutText()` in [src/lib/pdf/ocr.ts](src/lib/pdf/ocr.ts)) can be OCR'd on request: [src/platform/ocr.ts](src/platform/ocr.ts) `recognizePages()` renders them with pdf.js (`renderPages()`, long side 2400 px) and reads them with tesseract.js (French, LSTM only), and `withRecognizedText()` fills only the empty pages. `useJob` passes an `AbortSignal` so « Arrêter » and loading another PDF stop the run. tesseract.js fetches its worker, WASM core and language data by URL and defaults to jsDelivr: never let it. The `lazyAssets()` plugin in [vite.config.ts](vite.config.ts) serves them under `ocr/` with fixed names (dev middleware, emitted at build), `corePath` is that folder so tesseract.js picks the SIMD variant itself, and `cacheMethod: 'none'` because the service worker caches `ocr/` at runtime (`CacheFirst`, `nomina-ocr`, excluded from the precache). The e2e test draws the scans with the browser's canvas, embeds them as images with pdf-lib, and fails if any request leaves the app's origin.

### Excel ([src/lib/excel/read.ts](src/lib/excel/read.ts))

`readWorkbook()` returns every sheet as `{ name, columns, rows }`. The first non-empty row is the header, headers are trimmed, blank ones become `Colonne N`, duplicates get a "(2)" suffix, and `{ } | :` are replaced with spaces so every header stays usable in a template. Dates come back as `Date` objects (`cellDates: true`), which the template engine formats.

Writing: [src/lib/excel/write.ts](src/lib/excel/write.ts) `writeWorkbook()` (one sheet, column widths, autofilter). Call it through `downloadWorkbook()` in [download.ts](src/platform/download.ts), which imports it dynamically. The « Récapitulatif (Excel) » buttons build their grid with the pure `splitSummary()` ([pdf-split/summary.ts](src/features/pdf-split/summary.ts), Excel columns or `signet` appended) and `renameSummary()` ([batch-rename/summary.ts](src/features/batch-rename/summary.ts)).

### Merge and organize ([src/features/pdf-merge/](src/features/pdf-merge/))

The page holds the loaded files and a flat list of `PageItem` (`fileId`, source `index`, extra `rotation`, `deleted`). [plan.ts](src/features/pdf-merge/plan.ts) has the pure operations (`movePage`, `rotatePages`, `toggleDeleted`, `resetPages`) and `buildMergePlan()`, which turns the kept pages into `PageSpec`s for [src/lib/pdf/assemble.ts](src/lib/pdf/assemble.ts). Every PDF we write starts from `createCleanDocument()` and adds pages through `cleanPage()` ([src/lib/pdf/clean.ts](src/lib/pdf/clean.ts)): no Info dictionary (no author, title, producer or dates) and no page-level `/Metadata`, `/PieceInfo`, `/LastModified`. Keep it that way in new PDF code. `assemblePdf()` runs in the worker (`pdfWorker().assemble()`): it loads each source once, copies the used pages in one `copyPages` call per source, and adds the extra rotation to the page's own `/Rotate`. Deleted pages stay in the list (struck through) so they can be restored.

Multi-selection lives in `PageGrid` (a `Set` of page ids plus the last clicked one as the Shift anchor, pruned against the current pages on read). The pure helpers are `clickSelect()` (click toggles, Shift+click gives the range the anchor's state), `movePages()` (moves a block where a single `movePage()` would put the page), `movePagesToEdge()`, `setDeleted()`, and `rotatePages()` taking one id, a set, or nothing for all. Drag and drop carries the moved page ids (a JSON array: the whole selection when the dragged page is selected) in `dataTransfer` (not only in React state). The page-number placeholder stays mounted under the thumbnail: removing the mousedown target when a thumbnail arrives aborts an HTML5 drag in Chromium.

Compression: `assemblePdf(..., { compression })` runs `compressImages()` ([src/lib/pdf/compress.ts](src/lib/pdf/compress.ts)) on the assembled document, before the stamps. `readImage()` only accepts what it can read back safely: 8-bit DeviceRGB/DeviceGray/ICCBased N=1|3, DCTDecode or FlateDecode (PNG predictors undone by `unfilterPng()`), no `/Decode`, `/Mask` or `/ImageMask`, at least 20 kB, and never an image used as another's SMask. Decoding and JPEG encoding go through the `ImageCodec` interface (the worker's `canvasCodec`, a fake one in tests); a result is kept only if it saves 10 %. The rewritten stream keeps the other dictionary keys (SMask, Interpolate…).

Images are accepted next to PDFs: `imageAsPdf()` in the page sends them through `imageWorker().convert()` (HEIC, EXIF rotation, max 3508 px, metadata stripped), then `pdfWorker().imageToPdf()` ([src/lib/pdf/from-image.ts](src/lib/pdf/from-image.ts), A4 in the photo's orientation from `imagePageLayout()` in [image-page.ts](src/lib/pdf/image-page.ts)), and from there they're ordinary one-page PDF entries. « Ou les pages en images » assembles the final PDF (`finalPdf()`, stamps included) and renders each page with `renderPages()` at `renderScale()` (dpi, capped at `MAX_RENDER_SIDE`), named by `pageImageNames()`. Comlink progress callbacks can land after the call resolved: only update progress state while the job is still running (functional `setState`), in every tool. Thumbnails come from `renderThumbnails()` in [pdfjs.ts](src/platform/pdfjs.ts) as blob URLs, one file at a time and abortable. The page revokes them when a file is removed and on unmount. The preview shows the user's rotation with a CSS transform; pdf.js already applies the page's own rotation. `FileDropZone` takes `multiple` + `onFiles` for multi-file input.

Page numbers, a text stamp and a watermark are applied by `assemblePdf(..., { stamps })` after the pages are assembled ([src/lib/pdf/stamp.ts](src/lib/pdf/stamp.ts), pdf-lib, worker only). Everything that doesn't need pdf-lib is in [src/lib/pdf/stamp-layout.ts](src/lib/pdf/stamp-layout.ts) so the UI can import it: the stamp texts (`stampTexts()`, templates from the name engine with `n`, `total`, `date`), template checks, and the geometry. Positions are computed in the page as seen (after `/Rotate`, using the CropBox) and converted with `toPdf()`, so stamps stay upright on rotated pages. Text that fits WinAnsi (`isWinAnsi()`) is drawn with Helvetica as before. Anything else goes through Noto fonts (latin, which also covers Greek, Cyrillic and African letters like ŋ ɓ; arabic; hebrew; regular and bold for the watermark), see the next paragraph. [stamp.test.ts](src/lib/pdf/stamp.test.ts) reads the result back with `pdfjs-dist/legacy/build/pdf.mjs` in Node to check text and on-screen position; reuse that to test anything drawn into PDFs.

Image stamp: `StampOptions.image` (`ImageStamp` in stamp-layout: PNG or JPEG bytes, pixel size for the ratio, `position`, `widthCm`, `pages`). `placeImage()` sizes and places it (shrinks to fit the margins, upright on rotated pages through `toPdf()`), `imagePageIndices()` picks the pages, and `stampDocument()` embeds it once and draws it under the texts. The page prepares the file with [src/platform/stamp-image.ts](src/platform/stamp-image.ts) `loadStampImage()` (decoded by the browser so EXIF rotation applies, max 1600 px, re-encoded PNG or JPEG). The settings keep the `File` and preview URL so the block can be toggled; `checkStamps()` passes only the bytes and layout to the worker.

Non-Latin stamps: the pure [src/lib/pdf/text-runs.ts](src/lib/pdf/text-runs.ts) picks a font per character (`scriptsOf()`: ASCII digits, spaces and punctuation follow a neighbouring Arabic or Hebrew letter so a word isn't split across fonts), and `visualRuns()` runs the Unicode bidi algorithm (bidi-js) and returns same-font, same-direction runs in visual order (rule L2). `stampFonts()` in stamp-layout lists the font files a stamp needs. The page fetches them with [src/platform/fonts.ts](src/platform/fonts.ts) from `polices/<script>-<weight>.ttf` (served by the `lazyAssets()` plugin in [vite.config.ts](vite.config.ts) from the `@expo-google-fonts` TTFs, excluded from the precache, cached at runtime in `nomina-polices`) and passes them to the worker. In [stamp.ts](src/lib/pdf/stamp.ts), fontkit (`@pdf-lib/fontkit`, ~700 kB, imported dynamically and kept out of the precache too) shapes each run, and the glyphs are written with raw operators (`Tm` + `Tj`) because `drawText` ignores the GPOS offsets: Noto Sans Arabic decomposes letters into a skeleton plus dots that only land in the right place with those offsets. fontkit picks the direction from the script and neither mirrors brackets nor follows the bidi levels, so RTL runs are mirrored first and a run laid out in the wrong direction is reversed and shaped again (`laidOutBackwards()` compares glyph code points with the input). Fonts are embedded as subsets, which needs [fontkit-fix.ts](src/lib/pdf/fontkit-fix.ts): fontkit 1.1.1 writes a short `loca` without padding odd-length glyphs, so every glyph after one is lost (Noto Sans's « i » is 57 bytes). The fix pads them, patching the subset class once. To eyeball shaping, render the PDF in Node with pdf.js and `@napi-rs/canvas` (installed with pdfjs-dist): text extraction alone can't show broken shaping or a missing glyph.

### Photo variables

[src/lib/photo.ts](src/lib/photo.ts) turns raw EXIF into `{ dateprise, appareil }` (`toPhotoInfo()`: DateTimeOriginal then CreateDate, unset-clock dates dropped, brand not repeated in the model). [src/platform/exif.ts](src/platform/exif.ts) reads one file. The rename page reads photos as soon as they're added (event handlers, not effects), one at a time, into a `Map<File, PhotoInfo | null>` flushed every 25 files, and passes `photos` aligned with `files` to the plan: `null` means no data, `undefined` means still reading. The plan sets `waitingForPhotos` (and isn't `ready`) when the name, the folder or the `prise` sort needs photos that aren't read yet. The e2e test builds a JPEG that is only an EXIF block (`jpegWithExif()` in [e2e/batch-rename.spec.ts](e2e/batch-rename.spec.ts)).

### Image conversion ([src/features/image-convert/](src/features/image-convert/))

The pure [plan.ts](src/features/image-convert/plan.ts) filters readable images, swaps the extension and dedupes; `fitWithin()` ([src/lib/image/size.ts](src/lib/image/size.ts)) computes the target size and never upscales. The work runs in [src/workers/image.worker.ts](src/workers/image.worker.ts) (`imageWorker().convert()`): decode with `createImageBitmap` (applies EXIF orientation) or, for HEIC/HEIF, `heic-to/next` (the worker-safe build of libheif, LGPL-3.0, ~3.2 MB of JS, imported dynamically), draw on an `OffscreenCanvas` (white background for JPEG), `convertToBlob`, and keep the original bytes if they're smaller at the same size and format. A browser that can't encode the format silently returns PNG: the worker checks `blob.type` and throws. Thumbnails come from the same worker module's `thumbnail()` (decode, shrink to 96 px, WebP) through a second instance, `thumbnailWorker()`, so a conversion never waits behind the thumbnail queue. The page makes them one at a time in a promise chain started from the add handler, keyed by `File`, and « Vider la liste » aborts the chain and revokes the blob URLs. Outputs never carry metadata: a re-encoded image has none, and a kept original goes through `stripImageMetadata()` ([src/lib/image/metadata.ts](src/lib/image/metadata.ts): JPEG APP1/APP13/COM, PNG text/eXIf/tIME chunks, WebP EXIF/XMP chunks and VP8X flags; ICC profiles kept). It returns `null` when the EXIF orientation isn't 1, so the worker sends the re-encoded, upright version instead. Outputs are zipped with `zipLazy()`, whose `read()` may return `null` to skip a failed file. The HEIC chunk is excluded from the precache (`globIgnores`) and cached at runtime (`CacheFirst`, cache `nomina-heic`) in [vite.config.ts](vite.config.ts): keep that rule if the chunk name changes. The e2e tests generate PNGs in Node; HEIC can't be generated there, so it was checked by hand with a file made by macOS `sips -s format heic`.

### Saved templates

`TemplateField` takes an optional `storageKey`: it then shows « Mes modèles » and « Enregistrer ce modèle ». One list per key (`renommage`, `renommage-excel`, `dossiers-renommage`, `decoupe-<source>`, `dossiers-decoupe`), because variables differ. The pure list operations are in [src/lib/saved-templates.ts](src/lib/saved-templates.ts); [src/platform/saved-templates.ts](src/platform/saved-templates.ts) reads `localStorage` through `useSyncExternalStore` (cached per key so the snapshot stays stable, refreshed by the `storage` event from other tabs) and never throws when storage is blocked. « Exporter mes modèles » / « Importer » (`ShareTemplates` in TemplateField) act on every key at once: `exportTemplates()` writes `{ type: 'nomina-modeles', version: 1, modeles: { <key>: [...] } }`, `parseTemplateExport()` validates it (French error messages, rejects a newer `version`), and `mergeTemplates()` appends imported templates after the user's own, deduped and capped at `MAX_SAVED_TEMPLATES`. Bump `version` only for a format change older Nomina can't read.

### Folders ([src/lib/template/folders.ts](src/lib/template/folders.ts))

Both batch rename and PDF split take an optional `folderTemplate` (undefined means the option is off). It's rendered with the same vars as the name, then `folderSegments()` splits on `/` and `\`, drops empty, `.` and `..` levels (never leave the root, this matters for ZIP paths) and sanitizes each level. `placeFiles()` replaces `dedupeFileNames()` when folders are involved: it dedupes per folder, case-insensitively, reuses the spelling of the first writer or of an existing folder, reserves folder names against files in the same parent, and reports `conflicts` (a file already holds a folder's name: the plan blocks) and `newFolders`. Items carry `folder` plus the full path (`newPath` in rename, `path` in split), which is what goes into the ZIP or the rename ops.


[src/features/batch-rename/plan.ts](src/features/batch-rename/plan.ts) builds the vars `nom` (after the search/replace option), `ext`, `n`, `date`, `datefichier`, `dateprise`, `appareil`, sorts with a numeric-aware French collator, keeps the original extension and dedupes against `existing` (what's in the folder besides the batch).

Two output modes:

- **In place** (Chromium only, `supportsDirectoryAccess()`): [src/platform/fs-access.ts](src/platform/fs-access.ts) lists the folder: top-level files are the batch, everything else goes to `existing` as `{ path, kind }`, including the names inside subfolders (walked recursively, names only, hidden folders skipped) so files sorted into an existing subfolder don't clash. Its `RenameTarget` takes relative paths (`2026/12/a.jpg`) and creates missing folders. It uses `FileSystemFileHandle.move()` (with a parent handle when the folder changes) and falls back to copy-then-delete. It refuses to overwrite an existing entry, because `move()` would do it silently. After an undo or a failure, `removeEmptyFolders()` deletes the folders the batch created, if they're empty. The result alert (undo, CSV log) is rendered outside the steps: once every file has moved into subfolders, the top level is empty and the steps disappear.
- **ZIP**: imported files are zipped with `zipLazy()`, which reads one file at a time so big photo batches don't sit twice in memory.

Naming from Excel: [excel.ts](src/features/batch-rename/excel.ts) indexes the rows by a key column (`indexRows()`, case-insensitive) and finds each file by its full name, then its name without extension (`matchingRows()`). `buildRenamePlan({ excel })` then renders the template with the row's columns on top of the builtins (a column wins, like in PDF split). Files with no row or a blank result keep their name and stay at the root (`keep` in `placeFiles()`, so no other file can take it); a file matched by two rows, or a key on two rows, goes into `excel.duplicates` and blocks. Row numbers shown to users are data rows (header excluded), in every tool.

[src/lib/rename/apply.ts](src/lib/rename/apply.ts) is the in-place engine, written against the tiny `RenameTarget` interface so it's unit-tested with an in-memory fake. It renames in two passes through hidden temp names (`.renommage-<id>-<i>`), which makes swaps, chains and case-only changes safe. On failure it rolls back and throws a `RenameError` (with `rolledBack` and the `stranded` files if the rollback failed too). Undo is just `applyRenames` with the ops reversed. Never rename in place without going through it.

[src/lib/rename/log.ts](src/lib/rename/log.ts) writes the CSV log (`renameLogCsv()`) and reads it back (`parseRenameLog()`, tolerant of Excel re-saves: `,` or tab separator, no BOM, no header). Undoing later from a log: [undo.ts](src/features/batch-rename/undo.ts) `buildUndoPlan()` checks each line against the folder listing (`ok`, `deja`, `introuvable`, `pris`, `doublon`). An old name held by a file that isn't itself moving back blocks that line, iterated until stable so blocked chains cascade; swaps and case-only changes go through. Only `ok` lines are applied, then the folders the files left are removed if empty. The panel ([UndoFromLog.tsx](src/features/batch-rename/UndoFromLog.tsx)) replaces steps 2 and 3 and doesn't need any file at the top level. Duplicate search: [src/lib/duplicates.ts](src/lib/duplicates.ts) `findDuplicates()` groups by size, then hashes (`sha256()`, `crypto.subtle`) only files sharing a size, one at a time; groups come oldest first (the default keeper). [duplicates.ts](src/features/batch-rename/duplicates.ts) picks who's set aside and `setAsidePlan()` builds the moves into `Doublons/` with `placeFiles()`. [DuplicatesPanel.tsx](src/features/batch-rename/DuplicatesPanel.tsx) moves them through `applyRenames` in folder mode (undo, CSV log) or drops them from the import list. A search result remembers the `files` array it analysed and is ignored once the list changes, instead of resetting in an effect. Both panels take the place of steps 2 and 3 (`panel` state in the page). The e2e OPFS mock seeds the folder once per test (`window.opfsSeed` overrides the default files) (flag in `sessionStorage`) so a page reload finds it as it was.

### Output

Results are downloaded as a ZIP ([src/lib/zip.ts](src/lib/zip.ts): `zipFiles()` for in-memory outputs, `zipLazy()` for user files), stored without compression on purpose (PDFs and images are already compressed). Renaming files in place is only possible with the File System Access API (Chrome/Edge desktop). Every other browser falls back to the ZIP, so always keep that path working.

## Conventions

- UI text, error messages shown to users, test names and the template syntax are in **French**. Code identifiers stay in English.
- Use "Gorée Institute" (never "Institut Gorée") in any copy.
- Don't use em dashes (—) in user-facing text.
