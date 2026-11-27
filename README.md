# portfolio-2027 — Ryan Stephens

A fresh, from-scratch portfolio for Ryan Stephens: senior software engineer,
consultant, tutor, and tech-help human — all in one page.

**Live site (once deployed):** https://ryan-stephens.dev/

## What it is

A single static page — plain HTML, CSS, and JavaScript. No database, no build
step, no chatbot, no external fonts or CDN. It loads fast, works offline, and
there is almost nothing that can break at deploy time.

### Sections

- **Hero** — "I solve a lot of different kinds of problems", plus a
  "pick your problem" chooser that jumps to the right card
- **Four ways to work with me**
  1. **Hire me** — Senior Software Engineer, full-time, remote
  2. **Consult with me** — AI / workflow automation, fixed deliverables
  3. **Learn with me** — personal tutoring in computer science / programming
  4. **Tech help** — fixing computers and untangling tech problems, remote-first
- **Selected projects** — MedExtract, AI Infrastructure Template, SpeakEasy,
  Second Brain, rc-paddock.com, Resume Maker (with a working category filter)
- **Skills** — grouped by area, not a giant wall of badges
- **Experience** — timeline drawn from Ryan's November 2025 résumé only
- **About** — short and human
- **Contact** — email, GitHub, LinkedIn, résumé download

### Résumé

`public/Ryan-Stephens-Resume.pdf` is the **November 2025** version of Ryan's
résumé. The page labels it as such wherever it is linked, so it is never
presented as current. To update it, replace that file with a newer PDF of the
same name and redeploy.

### Content rules (so the site stays honest)

- No invented employers, titles, dates, metrics, testimonials, or clients.
- The Veterans United work is described only as "building AI tooling in the
  home-loan world, via a consulting company, since Feb 2026" — no title claimed.
- KBX is listed as "Aug 2021 – present (as listed in my Nov 2025 résumé)"
  because the KBX end date is not confirmed anywhere.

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
| `script.js` | Scroll reveal, project filter, problem chooser, mobile menu |
| `nginx.conf` | Static serving, caching, security headers, gzip |
| `Dockerfile` | nginx:alpine image, exposes port 80 |
| `docker-compose.yml` | Local run (`localhost:8080`) + Coolify Compose option |
| `.dockerignore` | Keeps git/README out of the image |
| `public/Ryan-Stephens-Resume.pdf` | Résumé download (Nov 2025 version) |

## Contact

- Email: ryan.stephens15@gmail.com
- GitHub: https://github.com/ryan-stephens
- LinkedIn: https://linkedin.com/in/ryan-stephens15
