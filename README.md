# Shift

Fast, 100% local browser-based BPM/key detector, pitch shifter with formant lock, and track matcher. Zero uploads, zero ads, zero accounts, and works offline once loaded.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![100% Local](https://img.shields.io/badge/privacy-100%25%20local-15803D)
![Offline PWA](https://img.shields.io/badge/PWA-offline%20ready-111418)

## Features

- **Fast local BPM & key detection** — Runs off the main thread in a Web Worker on a downsampled mono excerpt, showing top-3 key candidates, Camelot codes, and compatible keys.
- **Signalsmith Stretch WASM (`AudioWorklet`)** — Real-time pitch/tempo shifting with **Formant Lock** and **Tape Link** (BPM ↔ Pitch), plus clean offline rendering (~112 KB DSP engine instead of multi-megabyte FFmpeg).
- **Metronome click verification** — Toggle `Click` with visual beat indicators right over your loop to verify detected tempo against transients.
- **Tap BPM & Mic Listen** — Distraction-free Tap Tempo modal (press any key, median of recent taps, auto-reset after 2 s, `½×` / `2×`) and live local microphone key/BPM detection.
- **Batch & Match #1** — Drop 2+ files to reveal the queue with `Per File`, `Sync All`, and `Match #1` (snaps BPM using closest `1×`/`2×`/`½×` ratio and computes shortest consonant semitone shift, with live `Play with #1` A/B mix and ZIP export).
- **FL Studio-ready WAV export** — Pure JS 16-bit / 24-bit PCM encoder with a 24-byte `acid` BPM chunk so FL Studio auto-reads tempo, plus automatic naming like `loop_146bpm_Gmin.wav`.
- **Offline PWA & zero external requests** — Local `@fontsource/inter` fonts, precached service worker (`shift-app-<buildId>`), and dark/light theme with circular View Transition and reactive mascot.

## Local Development

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
npm run preview
```

`npm install` and `npm run build` automatically copy the unmodified `SignalsmithStretch.mjs` file into `public/dsp/` (gitignored) so AudioWorklet serialization stays intact.

## Deploy to Cloudflare Pages

1. Push this repository to GitHub.
2. Open the Cloudflare dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
3. Select `Blxrrd/shift` with:
   - **Framework preset:** `None` (or `React (Vite)`)
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
4. Deploy. `public/_headers` configures `COOP: same-origin` / `COEP: credentialless` and `Cache-Control: no-cache` on `/sw.js`.

## License

[MIT](LICENSE)
