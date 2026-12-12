# Nomina

> Split, rename and sort your files, without them ever leaving your computer.

Nomina is a web app (PWA) for the file chores that pile up in an office: splitting a big PDF into one named file per person, renaming hundreds of photos in one go, merging and stamping PDFs, converting images. It was built for teams that handle sensitive documents, like certificates, payslips and participant lists.

**Everything runs in your browser.** There is no server and no upload: your files are read and written on your own machine. Once installed, the app works offline too.

The interface is in French.

**Try it: [nomina-101.netlify.app](https://nomina-101.netlify.app)**, or **[download the desktop app](https://github.com/KoassiAkakpo/nomina/releases/latest)** for macOS, Windows and Linux.

![Splitting a PDF into one certificate per participant, named from a spreadsheet](docs/screenshots/decouper-un-pdf.png)

## What it does

### Split a PDF into named files

- **One file per row of a spreadsheet** (.xlsx, .xls, .ods, .csv). Pages are shared evenly between the rows, or matched by their text: each page goes to the row whose name, ID or other chosen columns appear on it. The PDF can be in any order.
- **Scanned PDFs** are read with OCR (French), on your computer.
- **Every N pages** or **one file per bookmark**, no spreadsheet needed.
- File names come from a template built with the spreadsheet columns, for example `{n:001} {Nom|maj} {Prénom}`.
- Optional sorting into folders (`{Service}/{Année}`), a ZIP download and an Excel summary.

The screenshot at the top of this page shows this tool.

### Rename files in bulk

- Name templates with a counter, today's date, the file's date, the photo's capture date and camera model, search and replace, and filters (uppercase, no accents, no spaces…).
- Rename from a spreadsheet: one row per file, old name and new name.
- **Directly in a folder** (Chrome and Edge on desktop), with undo right away or later from the CSV log. Every other browser gets a renamed copy in a ZIP.
- Sort files into subfolders, find duplicate files by content, and export an Excel summary.
- Saved templates, which you can export and share with your team as a small JSON file.

![Renaming photos with a name template, with a preview of every new name](docs/screenshots/renommer-des-fichiers.png)

### Merge and organize PDFs

- Merge several PDFs, then reorder, rotate or delete pages from thumbnails (drag and drop, keyboard, multi-selection).
- Add images (JPG, PNG, WebP, HEIC) as A4 pages.
- Add page numbers, a text stamp, a watermark or an image (logo, signature). Stamps work in Arabic, Hebrew, Greek, Cyrillic and African Latin letters too.
- Make the PDF lighter by recompressing its images.
- Export the final pages as JPG or PNG images.

![Merging two PDFs, with page thumbnails to reorder, rotate or delete](docs/screenshots/fusionner-et-organiser.png)

### Convert images

- JPG, PNG, WebP, GIF, BMP, AVIF and HEIC (iPhone photos) to JPG, WebP or PNG, with a quality setting and an optional maximum size.

![Converting photos to JPG, with thumbnails and the output size of each image](docs/screenshots/convertir-des-images.png)

### Privacy by default

- Converted images lose their metadata (GPS position, camera, capture date). Generated PDFs carry no author, title, software or dates.
- Heavy add-ons (OCR engine, HEIC decoder, extra fonts) are downloaded from Nomina itself the first time they're needed, never from a third-party CDN, then kept for offline use.

The question mark in the top right corner opens a short guide to every tool. The app has a light and a dark theme, and follows your system by default.

![The help dialog, in the dark theme](docs/screenshots/aide-theme-sombre.png)

The full feature list, with every rule, is in [FEATURE.md](FEATURE.md) (in French).

## Getting started

You need a recent version of Node.js (developed with Node 26).

```bash
npm install
npm run dev        # development server
```

To try the installable, offline version, build it and serve the production build:

```bash
npm run build
npm run preview    # http://localhost:4173
```

The service worker is off in development, so use `preview` to test anything related to the PWA.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Type check, then production build (with the service worker and manifest) |
| `npm run preview` | Serves the production build on port 4173 |
| `npm run lint` | Lints with oxlint |
| `npm run typecheck` | Type check only |
| `npm test` | Unit tests (Vitest) |
| `npm run test:e2e` | End-to-end tests (Playwright, Chromium) |

Before the first end-to-end run on a new machine, install the browser with `npx playwright install chromium`.

## Desktop app

A desktop version built with [Tauri](https://tauri.app) lives in [src-tauri/](src-tauri/), for macOS, Windows and Linux. Installers are on the [Releases](https://github.com/KoassiAkakpo/nomina/releases) page. It wraps the same interface and ships everything inside the app (OCR, HEIC decoder, fonts). The page itself can't open any network connection; the app only asks GitHub whether a newer version exists, and installs it only if its signature checks out. It renames files in place on every OS (not just Chrome and Edge), saves results through a native « Save as » dialog, and writes WebP everywhere.

Building it needs [Rust](https://www.rust-lang.org/tools/install).

```bash
npm run tauri dev      # run it with hot reload
npm run tauri:build    # build the app and installers for your OS
```

The app isn't signed by Apple or Microsoft yet, so the first launch shows a security warning (macOS: System Settings > Privacy & Security > Open Anyway; Windows: More info > Run anyway).

### Releasing

1. Bump `version` in [package.json](package.json) (the app reads it from there) and push.
2. Run the **Publier une version** workflow (Actions tab). It builds the three OSes and creates a draft release with the installers and `latest.json`.
3. Review the draft and publish it. Installed apps see the update once it's published.

## Deployment

Nomina is hosted on Netlify as a static site. [netlify.toml](netlify.toml) holds the build settings and the HTTP headers: the service worker and the manifest are never cached, so a new version reaches users on their next visit, and fingerprinted files in `assets/` are cached for good.

## How it's built

- **Vite**, **React 19**, **TypeScript**, **Tailwind CSS 4** and **shadcn/ui**.
- **vite-plugin-pwa** (Workbox) for offline use and installation.
- **pdf-lib** to write PDFs, **pdf.js** to read their text, render pages and thumbnails.
- **SheetJS** for spreadsheets, **fflate** for ZIP files, **tesseract.js** for OCR, **heic-to** (libheif) for HEIC photos, **exifr** for photo metadata, **fontkit** and **bidi-js** for non-Latin stamps.
- Heavy work runs in **Web Workers** through **Comlink**, so the page stays responsive.

The code is organized like this:

```text
src/lib/          pure logic (no React, no DOM), unit-tested in Node
src/workers/      Web Workers wrapping the heavy parts of lib/
src/platform/     browser-only helpers (downloads, File System Access API, pdf.js…)
src/components/   shared UI
src/features/     one folder per tool: its page and a pure, tested plan.ts
```

Each tool keeps its logic in a pure `plan.ts` (inputs in, what will be produced out, with errors and warnings), tested with Vitest. Full flows are tested with Playwright, with test files generated on the fly rather than committed.

The PWA precaches everything, so bundle size matters: large libraries (pdf-lib, SheetJS, pdf.js, the HEIC decoder) are kept out of the main bundle and loaded only when needed. [CLAUDE.md](CLAUDE.md) explains the architecture and its rules in more detail.

## Contributing

- Keep everything client-side. No server, no third-party API call, no file upload.
- User-facing text, error messages and test names are in French. Code stays in English.
- Run `npm run lint`, `npm test` and `npm run test:e2e` before you push.
- When you ship a feature, update its status in [FEATURE.md](FEATURE.md).

## License

Nomina is released under the [MIT License](LICENSE).

The HEIC decoder (libheif, through heic-to) is under LGPL-3.0, which the app mentions in the image tool. The bundled fonts (Atkinson Hyperlegible, Noto Sans) are under the SIL Open Font License.
