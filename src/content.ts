/**
 * Everything the circuit says about Ryan, in one place.
 *
 * Copy is carried over from the previous portfolio (Nov 2025 résumé era) and
 * follows the same honesty rules: no invented employers, dates, metrics,
 * testimonials, or clients.
 */

export interface Section {
  id: string;
  /** Short label shown on gantries, the HUD and the minimap. */
  tag: string;
  title: string;
  /** One or two lines shown in the compact trackside card. */
  teaser: string;
  /** Full content, rendered as HTML in the pit-stop panel. */
  body: string;
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const chips = (items: string[]) =>
  `<ul class="chips">${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`;

export const LINKS = {
  email: 'ryan.stephens15@gmail.com',
  github: 'https://github.com/ryan-stephens',
  linkedin: 'https://linkedin.com/in/ryan-stephens15',
  rcPaddock: 'https://rc-paddock.com',
};

export const INTRO: Section = {
  id: 'intro',
  tag: 'GRID',
  title: 'Ryan Stephens',
  teaser: 'Senior software engineer. AI & automation builder. Omaha, NE · remote-first.',
  body: `
    <p class="lede">I solve a lot of different kinds of problems.</p>
    <p>Senior software engineer with 10+ years shipping production software:
    full-stack apps, AI systems, and the infrastructure underneath them. I'm a
    quality-first engineer with a QA background — I test what I build, I document
    it, and I don't leave messes behind.</p>
    <p>I also consult on AI and workflow automation, tutor computer science, and
    I'm the person friends and family call when their computer is doing something weird.</p>`,
};

const experience = [
  {
    when: 'Feb 2026 – now',
    what: 'AI tooling — Veterans United Home Loans',
    detail:
      'Building AI tooling in the home-loan world, via a consulting company. Role details are still being written up — ask me.',
  },
  {
    when: 'Aug 2021 – present (as of Nov 2025 résumé)',
    what: 'Senior Software Engineer — KBX Technology Solutions',
    detail:
      'Helped transform a legacy transportation platform into TMS 2.0, a scalable SaaS app: Angular, TypeScript, .NET/C#, Kubernetes, Kafka, and weekly production deployments via GitHub Actions. Also built bid analysis, order management, and pricing tools.',
  },
  {
    when: 'Jan 2017 – Jul 2021',
    what: 'Advanced Programmer Analyst — QAT Global',
    detail:
      'HIPAA-compliant healthcare applications in .NET/C#, including a risk-assessment platform and a home sleep-apnea testing system. Migrated an enterprise app from AWS to Azure solo, with zero downtime.',
  },
  {
    when: 'Aug 2014 – Aug 2015',
    what: 'IT Technician — Iowa State University',
    detail:
      'Supported 3,000+ campus computer systems and advanced to head technician. Where the fix-it habit started.',
  },
  {
    when: 'May 2012 – Dec 2016',
    what: 'Intern — QAT Global',
    detail:
      'Started in QA, writing test suites for a HIPAA-compliant healthcare platform, and automated my way into development.',
  },
  {
    when: '2012 – 2016',
    what: 'Iowa State University',
    detail: "Bachelor's in Management Information Systems.",
  },
];

const projects = [
  {
    name: 'MedExtract',
    detail:
      'Medical data extraction with an AI agent, built for insurance underwriting. Pulls structured data out of messy medical documents, then answers questions about it — with systematic evaluation so you can trust the answers.',
    stack: ['Python', 'FastAPI', 'LangGraph', 'AWS Bedrock', 'pgvector'],
  },
  {
    name: 'AI Infrastructure Template',
    detail:
      'A self-hosted MLOps platform: prompt versioning, evaluation frameworks, tracing and scorecards, response caching, and full observability with Prometheus, Grafana and Loki.',
    stack: ['Python', 'FastAPI', 'Docker', 'Prometheus', 'Grafana'],
  },
  {
    name: 'SpeakEasy',
    detail:
      'Voice-to-text for developers: a desktop app and web SaaS that turns speech into clean, formatted text. Push-to-talk, four context-aware modes, Stripe subscriptions, and 298 end-to-end tests.',
    stack: ['Electron', 'Next.js', 'TypeScript', 'PostgreSQL', 'Stripe'],
  },
  {
    name: 'Second Brain',
    detail:
      'An AI knowledge manager that captures thoughts through Discord, classifies them, and finds them again with semantic search. Open source.',
    stack: ['TypeScript', 'Node.js', 'pgvector', 'Discord.js'],
  },
  {
    name: 'rc-paddock.com',
    detail:
      'A community platform for RC car racers that I built and run: garages, a marketplace, setups, places, events, and racing features. A real product with real users.',
    stack: ['Full-stack', 'Community', 'Marketplace'],
    href: LINKS.rcPaddock,
  },
  {
    name: 'Resume Maker',
    detail:
      'My own job-search machine: finds postings, screens and tailors applications, and pre-fills the forms for my approval — nothing is submitted without a human saying yes.',
    stack: ['React', 'Express', 'PostgreSQL', 'TypeScript'],
  },
];

const skills: Array<[string, string[]]> = [
  ['Languages', ['TypeScript', 'JavaScript', 'Python', 'C# / .NET', 'SQL']],
  ['Front-end', ['Angular', 'React', 'Next.js', 'Tailwind', 'RxJS / NgRx', 'Playwright']],
  ['Back-end & APIs', ['Node.js', 'NestJS', 'Express', 'FastAPI', 'gRPC', 'REST', 'GraphQL']],
  ['AI & automation', ['LangChain', 'LangGraph', 'AWS Bedrock', 'OpenAI API', 'RAG', 'pgvector', 'Systematic evals']],
  ['Data', ['PostgreSQL', 'MongoDB', 'SQL Server', 'Prisma', 'Redis']],
  ['Infrastructure', ['Docker', 'Coolify', 'Kubernetes', 'GitHub Actions', 'AWS', 'Azure', 'Kafka']],
];

/** The three sectors of the lap, in driving order. */
export const SECTORS: Section[] = [
  {
    id: 'experience',
    tag: 'S1',
    title: 'Experience',
    teaser: '10+ years: healthcare, transportation SaaS, and now AI tooling.',
    body: `<ol class="timeline">${experience
      .map(
        (e) =>
          `<li><span class="when">${esc(e.when)}</span><strong>${esc(e.what)}</strong><p>${esc(e.detail)}</p></li>`,
      )
      .join('')}</ol>`,
  },
  {
    id: 'projects',
    tag: 'S2',
    title: 'Projects',
    teaser: 'Six things I have actually built and shipped — watch the boards through this sector.',
    body: `<div class="projects">${projects
      .map(
        (p) =>
          `<article><h3>${p.href ? `<a href="${p.href}" target="_blank" rel="noopener">${esc(p.name)} ↗</a>` : esc(p.name)}</h3><p>${esc(p.detail)}</p>${chips(p.stack)}</article>`,
      )
      .join('')}</div>`,
  },
  {
    id: 'skills',
    tag: 'S3',
    title: 'Skills',
    teaser: 'If it runs on a computer, I have probably built with it, fixed it, or taught it.',
    body: skills.map(([group, items]) => `<h3>${esc(group)}</h3>${chips(items)}`).join(''),
  },
];

export const CONTACT: Section = {
  id: 'contact',
  tag: 'FINISH',
  title: "Let's talk",
  teaser: 'One email is enough to start.',
  body: `
    <p>Hiring, automation work, tutoring, or tech help — tell me what you're trying
    to get done and I'll reply in plain English.</p>
    <ul class="links">
      <li><a href="mailto:${LINKS.email}">${LINKS.email}</a></li>
      <li><a href="${LINKS.github}" target="_blank" rel="noopener">GitHub ↗</a></li>
      <li><a href="${LINKS.linkedin}" target="_blank" rel="noopener">LinkedIn ↗</a></li>
    </ul>`,
};

export const ALL_SECTIONS: Section[] = [INTRO, ...SECTORS, CONTACT];
