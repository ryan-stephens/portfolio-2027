# portfolio-2027 — Ryan Stephens

A fresh, from-scratch portfolio for Ryan Stephens: senior software engineer,
consultant, tutor, and tech-help human — all in one page.

**Live site (once deployed):** https://ryan-stephens.dev/

## What it is

The site is written up as an **engineering datasheet** for part "RS-2027". Its job
is to start conversations an interviewer wants to have: every system on it is real,
has a clickable architecture schematic, and an "Ask me about" list of talking points.

- **3.1 RC Paddock** — the production platform (rc-hub repo)
- **3.2 The night shift** — the unattended weekly agent run and its guardrails
- **3.3 Tally** — YNAB replacement with a 2,169/2,169 parity check
- **4 Guardrail demo** — `script.js` ports the rules of `rc-hub/tools/daily-loop/policy.mjs`
  to the browser. Host-specific paths, addresses and owner overrides are removed;
  keep it that way when syncing changes, because this repo is public.

The "Measured on your visit" panel reads the visitor's own Performance API.
Plain HTML, one stylesheet, one small script, self-hosted IBM Plex fonts
(SIL OFL 1.1, in `fonts/`). No framework, no build step, no trackers.

### Résumé

Links point to `public/Ryan-Stephens-Resume.pdf`, which is **not in the repo
yet**. Add it (Nov 2025 version, or newer) before deploying.

### Content rules (so the site stays honest)

- No invented employers, titles, dates, metrics, testimonials, or clients.
- Every number on the page is either from the résumé or measured live.

## Run it locally

```bash
# Option A — any static server
python3 -m http.server 8000
# then open http://localhost:8000

# Option B — Docker (matches production)
docker compose up --build
# then open http://localhost:8080
```

## Deploy on Coolify (VPS)

The repo is built to be deployed as-is. No environment variables are needed.

1. **In Coolify, add a new application:**
   - Source: GitHub → `ryan-stephens/portfolio-2027`
   - Branch: `main`
   - Build pack / type: **Dockerfile** (or **Docker Compose** — both work;
     the Dockerfile is the simpler path)
2. **If you pick Dockerfile:**
   - Dockerfile location: `./Dockerfile` (repo root)
   - Port: `80`
3. **If you pick Docker Compose:**
   - Compose file: `./docker-compose.yml`
   - Coolify will map the port itself; the `8080:80` line in the file is
     only for local runs.
4. **Domain:** add `ryan-stephens.dev` (and `www.ryan-stephens.dev` if wanted)
   and let Coolify provision the Let's Encrypt certificate.
5. **Deploy.** Every push to `main` redeploys automatically.

That is the whole deploy. The image is `nginx:alpine` serving static files.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The whole page |
| `styles.css` | All styling (dark theme, responsive, accessible contrast) |
| `script.js` | Theme toggle, live telemetry, schematic notes |
| `nginx.conf` | Static serving, caching, security headers, gzip |
| `Dockerfile` | nginx:alpine image, exposes port 80 |
| `docker-compose.yml` | Local run (`localhost:8080`) + Coolify Compose option |
| `.dockerignore` | Keeps git/README out of the image |
| `fonts/` | Self-hosted IBM Plex Sans/Mono (woff2) |
| `public/Ryan-Stephens-Resume.pdf` | Résumé download (add this file) |

## Contact

- Email: ryan.stephens15@gmail.com
- GitHub: https://github.com/ryan-stephens
- LinkedIn: https://linkedin.com/in/ryan-stephens15
