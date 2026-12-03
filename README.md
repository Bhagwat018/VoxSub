# VoxSub

**100% Free, Zero-Upload Browser AI Video Subtitles & Hindi/Hinglish Translator**

VoxSub runs **Speech-to-Text (`Whisper`)** and **English/Japanese → Hindi (`NLLB-200`)** completely inside your browser via **WebGPU / WebAssembly** (`@huggingface/transformers`), with zero server costs and full privacy.

## Features
- **Zero Server Cost & 100% Private:** Local `.mp4`, `.webm`, `.mov`, `.mkv` videos never leave your device.
- **Progressive Live Subtitles:** Processes audio in 25-second chunks so subtitles stream onto the video player while you watch.
- **3 Display Modes:** **Hinglish (Roman Hindi)**, **Hindi (Devanagari)**, and **Dual Subtitles**.
- **Direct `.SRT` / `.VTT` Translation:** Drop an existing subtitle file to skip speech recognition and translate cues directly.
- **Optional Browser Hindi Voice-Over:** Uses built-in `SpeechSynthesis` (`hi-IN`) with automatic video volume ducking.
- **1-Click Export:** Download `.srt` or `.vtt` in Hinglish, Hindi, or Original.

## Run Locally
```bash
npm install
npm run dev
```

## Free Deployment
- **GitHub Pages:** Included in `.github/workflows/deploy.yml`. Enable **Settings → Pages → Source: GitHub Actions** in your repository, and push to `main`.
- **Cloudflare Pages / Vercel / Netlify:** Connect this repo with build command `npm run build` and output directory `dist`.
