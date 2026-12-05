/**
 * Everything the circuit says about Ryan, in one place.
 *
 * Copy follows public/resume.pdf (Nov 2026) plus the earlier portfolio, under
 * the same honesty rules: no invented employers, dates, metrics,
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
  linkedin: 'https://linkedin.com/in/ryan-stephens-4a518359',
  rcPaddock: 'https://rc-paddock.com',
  medextract: 'https://medextract.ryan-stephens.dev',
  home: 'https://ryan-stephens.dev',
};

export const INTRO: Section = {
  id: 'intro',
  tag: 'GRID',
  title: 'Ryan Stephens',
  teaser: 'Senior software engineer: agentic AI & full-stack. Omaha, NE · remote-first.',
  body: `
    <p class="lede">I solve a lot of different kinds of problems.</p>
    <p>Senior full-stack software engineer with 10+ years shipping production
    software across financial services, defense, transportation and healthcare:
    Angular, TypeScript, .NET/C#, Node.js, Python, and the cloud infrastructure
    underneath them.</p>
    <p>I'm an AI-first engineer. I orchestrate AI agents across the whole
    development lifecycle (planning, implementation, code review, testing and
    release) and build the tooling, context and guardrails that make agentic
    development reliable for whole teams. Quality-first, with a QA background:
    I test what I build, I document it, and I don't leave messes behind.</p>
    <p>I also consult on AI and workflow automation, tutor computer science, and
    I'm the person friends and family call when their computer is doing something weird.</p>`,
};

const experience = [
  {
    when: 'Feb 2026 – present',
    what: 'Senior Software Engineer (contract) — Veterans United Home Loans',
    detail:
      'A mortgage loan processing platform relied on by more than 5,000 employees: Angular (NgRx, Nx) on .NET microservices with RabbitMQ, Redis and SQL Server on Kubernetes. Built the Workspaces Harness from the ground up, an AI agent harness for Claude Code used by 15–30 developers that more than doubled sprint throughput (4 stories to 8–10). Added a Redis caching layer that took a core service call from about 60 seconds to under one, led the move to automated Playwright end-to-end tests, and helped migrate .NET services onto the Kubernetes platform.',
  },
  {
    when: 'Dec 2025 – Feb 2026',
    what: 'Senior Software Engineer / AI Engineer (contract) — BAM Technologies',
    detail:
      "Full-stack work for a Small Business Innovation Research (SBIR) program serving US Air Force members: Angular on C#/.NET Core microservices, PostgreSQL, Docker and Kubernetes on AWS. Contributed to the architecture of the OnePass Portal, built a RAG chatbot on AWS Bedrock and Lambda with pgvector, and brought AI agents and MCP servers into the team's workflow.",
  },
  {
    when: 'Aug 2021 – Nov 2025',
    what: 'Senior Software Engineer — KBX Technology Solutions (Koch)',
    detail:
      'Rebuilt a legacy transportation management system as TMS 2.0, a SaaS platform: Angular and NgRx on .NET/C# microservices with Kubernetes, Kafka and ArgoCD. Built a bid analysis tool, an order management system and a competitive pricing engine; ran weekly production deployments through GitHub Actions; added DataDog monitoring and LaunchDarkly feature flags; mentored junior developers.',
  },
  {
    when: 'May 2012 – Jul 2021',
    what: 'QA intern → Software Engineer — QAT Global',
    detail:
      'Started in QA, designing test suites and automating them with Selenium, then built HIPAA-compliant healthcare apps: a risk assessment platform for health insurers and a home sleep apnea testing system. Migrated an enterprise .NET app from AWS to Azure as the sole developer with zero downtime, cutting hosting costs by more than $12,000 a year.',
  },
  {
    when: 'Aug 2014 – Aug 2015',
    what: 'IT Technician — Iowa State University',
    detail:
      'Supported 3,000+ campus computer systems and advanced to head technician. Where the fix-it habit started.',
  },
  {
    when: '2012 – 2016',
    what: 'Iowa State University',
    detail: 'Bachelor of Science in Management Information Systems.',
  },
];

const projects = [
  {
    name: 'Workspaces Harness',
    detail:
      "Internal AI tooling I built from the ground up at Veterans United. It gives Claude Code agents a developer's tools (tickets, implementation, PR feedback, deployments and Playwright QA) and is used by 15–30 developers. Sprint throughput went from 4 stories to 8–10.",
    stack: ['Claude Code', 'AI agents', 'MCP', 'Playwright'],
  },
  {
    name: 'rc-paddock.com',
    detail:
      'A live marketplace and community for RC car racers: listings, offers and orders, garages, setups and events. Built solo by orchestrating Claude Code agents, including an unattended nightly agent run that ships verified improvements within set guardrails.',
    stack: ['Angular', 'NestJS', 'GraphQL', 'Prisma', 'PostgreSQL', 'Docker'],
    href: LINKS.rcPaddock,
  },
  {
    name: 'MedExtract',
    detail:
      'Clinical notes in, validated structured data out, with every fact traced to a quote in the source. Schema-constrained output, a deterministic grounding check against hallucinations, rule-based risk flags and an eval harness. Rebuilt from a multi-service AWS Bedrock stack into a single container.',
    stack: ['Python', 'FastAPI', 'Structured outputs', 'Evals', 'Pydantic'],
    href: LINKS.medextract,
  },
  {
    name: 'Second Brain',
    detail:
      'A personal knowledge system: capture thoughts through Discord, classify them automatically, and find them again with semantic search over pgvector. Open source.',
    stack: ['TypeScript', 'Node.js', 'AWS Bedrock', 'pgvector', 'Docker'],
    href: 'https://github.com/ryan-stephens/second-brain',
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
    name: 'Resume Maker',
    detail:
      'My own job-search machine: finds postings, screens and tailors applications, and pre-fills the forms for my approval — nothing is submitted without a human saying yes.',
    stack: ['React', 'Express', 'PostgreSQL', 'TypeScript'],
  },
];

const skills: Array<[string, string[]]> = [
  ['Agentic AI', ['Claude Code', 'AI agent orchestration', 'Agent harness design', 'MCP servers']],
  ['LLM integration', ['Claude & OpenAI APIs', 'RAG', 'Vector search', 'LLM evals', 'LangGraph', 'LangSmith', 'AWS Bedrock', 'SageMaker']],
  ['Front-end', ['Angular', 'TypeScript', 'NgRx', 'RxJS', 'Nx monorepo', 'React', 'Next.js', 'Tailwind']],
  ['Back-end', ['C# / .NET', 'ASP.NET Core', 'Node.js', 'NestJS', 'Python', 'FastAPI', 'REST', 'gRPC', 'GraphQL', 'RabbitMQ', 'Kafka']],
  ['Databases', ['PostgreSQL', 'pgvector', 'Redis', 'SQL Server', 'MongoDB', 'Prisma']],
  ['Cloud & DevOps', ['AWS', 'Azure', 'Docker', 'Kubernetes', 'GitHub Actions', 'Azure DevOps', 'ArgoCD', 'Terraform', 'Coolify']],
  ['Testing & observability', ['Playwright', 'Jest', 'Cypress', 'Selenium', 'Grafana', 'DataDog', 'Splunk']],
];

/** The three sectors of the lap, in driving order. */
export const SECTORS: Section[] = [
  {
    id: 'experience',
    tag: 'S1',
    title: 'Experience',
    teaser: '10+ years across financial services, defense, transportation and healthcare.',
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
    teaser: 'Things I have actually built and shipped. Watch the boards through this sector.',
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
      <li><a href="${LINKS.home}">ryan-stephens.dev: the quick version</a></li>
      <li><a href="${LINKS.github}" target="_blank" rel="noopener">GitHub ↗</a></li>
      <li><a href="${LINKS.linkedin}" target="_blank" rel="noopener">LinkedIn ↗</a></li>
    </ul>`,
};

export const ALL_SECTIONS: Section[] = [INTRO, ...SECTORS, CONTACT];

/** Shown on the approach to the pit lane and on entering it. */
export const PIT_INFO: Section = {
  id: 'pit',
  tag: 'PIT',
  title: 'Pit lane',
  teaser: 'Six garages on the right of the main straight. Keep right, then stop in a glowing box to open one.',
  body: `
    <p>The pit lane runs alongside the main straight, behind the pit wall. Keep
    right after the last chicane, stay under the 60 km/h limiter, and stop in a
    garage's glowing box: the door rolls up and that part of the story opens.</p>
    <ol class="garages">
      <li><strong>Driver</strong>: who I am</li>
      <li><strong>Experience</strong>: where I've worked</li>
      <li><strong>Projects</strong>: things I've built</li>
      <li><strong>Skills</strong>: what I work with</li>
      <li><strong>Résumé</strong>: everything on one page, plus the PDF</li>
      <li><strong>Contact</strong>: let's talk</li>
    </ol>`,
};

export type BoardKind = 'experience' | 'project' | 'skill';

/**
 * Trackside LED boards: the headlines of the story, in lap order. `at` is the
 * rough spot (fraction of the lap); scenery nudges each board to the
 * straightest nearby approach so it can actually be read; on autopilot the
 * camera glances at each one in slow motion.
 */
export interface Board {
  at: number;
  kind: BoardKind;
  title: string;
  sub: string;
}

export const BOARDS: Board[] = [
  { at: 0.035, kind: 'experience', title: '2012 · QAT GLOBAL', sub: 'QA intern → healthcare apps' },
  { at: 0.085, kind: 'experience', title: '2016 · IOWA STATE', sub: 'B.S. Management Info Systems' },
  { at: 0.14, kind: 'experience', title: '2021 · KBX', sub: 'Senior engineer, TMS 2.0' },
  { at: 0.21, kind: 'experience', title: '2025 · BAM TECHNOLOGIES', sub: 'US Air Force SBIR · RAG' },
  { at: 0.265, kind: 'experience', title: '2026 · VETERANS UNITED', sub: 'AI agent harness · 2× sprints' },
  { at: 0.315, kind: 'project', title: 'WORKSPACES HARNESS', sub: 'Claude Code for a whole team' },
  { at: 0.36, kind: 'project', title: 'RC-PADDOCK.COM', sub: 'Live marketplace, agent-built' },
  { at: 0.405, kind: 'project', title: 'MEDEXTRACT', sub: 'Grounded LLM extraction' },
  { at: 0.445, kind: 'project', title: 'SECOND BRAIN', sub: 'AI knowledge system' },
  { at: 0.49, kind: 'project', title: 'SPEAKEASY', sub: 'Voice-to-text SaaS' },
  { at: 0.525, kind: 'project', title: 'AI INFRA TEMPLATE', sub: 'Self-hosted MLOps' },
  { at: 0.61, kind: 'skill', title: 'CLAUDE CODE · MCP · AGENTS', sub: 'Agentic AI' },
  { at: 0.67, kind: 'skill', title: 'RAG · LANGGRAPH · EVALS', sub: 'LLM integration' },
  { at: 0.73, kind: 'skill', title: 'ANGULAR · TYPESCRIPT · NGRX', sub: 'Front-end' },
  { at: 0.79, kind: 'skill', title: '.NET · NODE · PYTHON', sub: 'Back-end' },
  { at: 0.835, kind: 'skill', title: 'DOCKER · K8S · KAFKA', sub: 'Cloud & DevOps' },
];

export const BOARD_COLORS: Record<BoardKind, string> = {
  experience: '#00e5ff',
  project: '#ff2bd6',
  skill: '#ffb000',
};
