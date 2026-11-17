/**
 * Every fact on the site lives here, once. Components read from this file; nothing is retyped in markup.
 * Source: the public LinkedIn profile (linkedin.com/in/andreibadescu) and public GitHub activity.
 * Add only what is true and public. When LinkedIn changes, change this file.
 */
import { type YearMonth, yearsSince } from '@/lib/dates';

export interface Highlight {
  /** Short lead-in, read by people who skim. */
  title: string;
  text: string;
}

export interface Position {
  title: string;
  start: YearMonth;
  /** Leave out for the current role. */
  end?: YearMonth;
}

export interface Role {
  company: string;
  url: string;
  location: string;
  positions: Position[];
  summary: string;
  projects?: string[];
  highlights?: Highlight[];
  stack?: string[];
}

export interface Certification {
  code: string;
  name: string;
  issuer: string;
  /** Golden Kubestronaut requires this one. */
  golden: boolean;
  issued?: YearMonth;
  note?: string;
  /** Public verification page (Credly). */
  verifyUrl?: string;
}

export interface CertificationGroup {
  title: string;
  note?: string;
  items: Certification[];
}

const LF = 'The Linux Foundation';
/** First DevOps role; the years-of-experience figure is computed from it at build time. */
const CAREER_START: YearMonth = '2021-07';
const DEVICES_COUNT = 120_000;
const DEVICES = `${DEVICES_COUNT.toLocaleString('en-US')}+`;
const YEARS = `${yearsSince(CAREER_START)}+`;
const credly = (id: string) => `https://www.credly.com/badges/${id}`;
/** Checks a list against its type and widens it, so components see Role[] rather than literal unions. */
const list = <T>(items: T[]) => items;

const certifications = list<CertificationGroup>([
  {
    title: 'Kubernetes',
    note: 'Kubestronaut: all five Kubernetes certifications.',
    items: [
      { code: 'CKA', name: 'Certified Kubernetes Administrator', issuer: LF, golden: true, issued: '2026-08', verifyUrl: credly('f677c530-0852-4b4a-b688-56abbc08e5c0') },
      { code: 'CKS', name: 'Certified Kubernetes Security Specialist', issuer: LF, golden: true, issued: '2026-08', note: '93/100, six days after the CKA', verifyUrl: credly('377b1bea-a1f6-4f6b-9f37-31f4d0776080') },
      { code: 'CKAD', name: 'Certified Kubernetes Application Developer', issuer: LF, golden: true, issued: '2026-05', verifyUrl: credly('4c094e7f-fcb3-4449-8e7e-3e0f186dcb21') },
      { code: 'KCSA', name: 'Kubernetes and Cloud Native Security Associate', issuer: LF, golden: true },
      { code: 'KCNA', name: 'Kubernetes and Cloud Native Associate', issuer: LF, golden: true },
    ],
  },
  {
    title: 'Platform engineering and Linux',
    items: [
      { code: 'CNPE', name: 'Certified Cloud Native Platform Engineer', issuer: LF, golden: true, issued: '2026-09', verifyUrl: credly('6e61011b-8bc7-4cf8-a8b5-661cb770dd59') },
      { code: 'CNPA', name: 'Certified Cloud Native Platform Engineering Associate', issuer: LF, golden: true },
      { code: 'LFCS', name: 'Linux Foundation Certified System Administrator', issuer: LF, golden: true, issued: '2026-09', verifyUrl: credly('3ab2dedc-be80-4a6d-8983-57905184d526') },
    ],
  },
  {
    title: 'Cloud native projects',
    items: [
      { code: 'CAPA', name: 'Certified Argo Project Associate', issuer: LF, golden: true },
      { code: 'CGOA', name: 'Certified GitOps Associate', issuer: LF, golden: true },
      { code: 'PCA', name: 'Prometheus Certified Associate', issuer: LF, golden: true },
      { code: 'OTCA', name: 'OpenTelemetry Certified Associate', issuer: LF, golden: true },
      { code: 'ICA', name: 'Istio Certified Associate', issuer: LF, golden: true },
      { code: 'CCA', name: 'Cilium Certified Associate', issuer: LF, golden: true },
      { code: 'KCA', name: 'Kyverno Certified Associate', issuer: LF, golden: true },
      { code: 'CBA', name: 'Certified Backstage Associate', issuer: LF, golden: true },
    ],
  },
  {
    title: 'Infrastructure as code',
    items: [
      { code: 'Terraform', name: 'HashiCorp Certified: Terraform Associate (004)', issuer: 'HashiCorp, an IBM company', golden: false, issued: '2026-10', verifyUrl: credly('d2412022-350c-4d65-bb52-822bb1e515cc') },
    ],
  },
]);
const CERT_COUNT = certifications.flatMap((g) => g.items).length;

export const profile = {
  name: 'Andrei Badescu',
  /** Browser tab and link-preview title of the home page. */
  siteTitle: 'Andrei Badescu - DevOps',
  role: 'Senior DevOps Engineer',
  employer: 'The Access Group',
  url: 'https://andreibadescu.com',
  email: 'andrei@andreibadescu.com',
  location: { city: 'Bucharest', country: 'Romania', countryCode: 'RO', timezone: 'EET/EEST (UTC+2/+3)' },
  careerStart: CAREER_START,
  devices: DEVICES,
  devicesCount: DEVICES_COUNT,
  /** '5+', from careerStart. */
  years: YEARS,

  links: {
    linkedin: 'https://www.linkedin.com/in/andreibadescu/',
    github: 'https://github.com/andreibadescu',
    repo: 'https://github.com/andreibadescu/andreibadescu.com',
    kubestronaut: 'https://www.cncf.io/training/kubestronaut/',
  },

  photo: { alt: 'Andrei Badescu' },

  hero: {
    summary: 'I build and run the Kubernetes, cloud and CI/CD platforms behind healthcare and personal-safety devices across the UK and Spain.',
    stack: ['Kubernetes', 'Azure', 'AWS', 'Terraform', 'GitOps'],
  },

  award: {
    name: 'Golden Kubestronaut',
    issuer: LF,
    issued: '2026-10' as YearMonth,
    claim: 'first in Romania',
    text: 'Awarded for earning all 16 certifications in the programme, including the complete CNCF portfolio and the full Kubernetes track.',
  },

  /** One sentence for search results and link previews. */
  description:
    `Senior DevOps Engineer in Bucharest. Kubernetes, Azure, AWS, Terraform, GitOps and CI/CD for ${DEVICES} healthcare and personal-safety IoT devices. Romania’s first Golden Kubestronaut.`,

  /** Shown under the contact heading. Edit freely; it is the only line about availability. */
  availability: 'Open to conversations about senior DevOps, platform engineering and SRE roles.',

  stats: [
    { count: DEVICES_COUNT, suffix: '+', label: 'IoT devices on infrastructure I manage across the UK and Spain' },
    { count: CERT_COUNT, suffix: '', label: 'active certifications, including all 16 for Golden Kubestronaut' },
    { count: yearsSince(CAREER_START), suffix: '+', label: 'years of enterprise DevOps at Bitdefender, Luxoft and The Access Group' },
    { count: 3, suffix: '', label: 'hosting platforms in production: Azure, AWS and bare metal' },
  ],

  experience: list<Role>([
    {
      company: 'The Access Group',
      url: 'https://www.theaccessgroup.com/',
      location: 'Bucharest, Romania',
      positions: [{ title: 'Senior DevOps Engineer', start: '2024-12' }],
      summary:
        `Manage and modernise the infrastructure behind ${DEVICES} IoT devices across the UK and Spain, on four healthcare and personal-safety projects.`,
      projects: ['IntelliCare', 'Oysta', 'Assure', 'DV, a domestic-violence protection service with Vodafone Spain'],
      highlights: [
        { title: 'Multi-cloud ownership', text: 'Own the infrastructure in every environment, from development to production, across Azure, AWS and Vodafone-hosted bare metal: Linux, mostly self-managed Kubernetes, and AKS.' },
        { title: 'Infrastructure as code', text: 'Standardised IaC and configuration management with Terraform, Terragrunt and Ansible, backed by Bash and Python automation and reproducible environments, to cut configuration drift and manual changes.' },
        { title: 'Kubernetes upgrades', text: 'Lead phased Kubernetes and Docker/containerd upgrades and workload tuning, with compatibility checks, etcd recovery rehearsals and tested rollback plans.' },
        { title: 'GitOps and progressive delivery', text: 'Introduced Argo CD, Argo Rollouts, Helm and Kustomize, with canary and blue-green releases and trunk-based development.' },
        { title: 'CI/CD', text: 'Improved Azure DevOps pipelines with automated testing, private build agents, immutable image promotion and gated database migrations.' },
        { title: 'Database resilience', text: 'Led the PostgreSQL migration to Azure managed services, with high availability, replication, failover and verified disaster recovery.' },
        { title: 'DevSecOps', text: 'Distroless images, vulnerability remediation, IAM/RBAC, network security, and central secrets with Entra ID, Key Vault and the Secrets Store CSI Driver.' },
        { title: 'Observability', text: 'Built metrics, logs, dashboards and alerting with OpenTelemetry, Grafana, New Relic and EFK (Elasticsearch, Fluent Bit, Kibana).' },
        { title: 'Incident response', text: 'Lead on-call incident response and root-cause analysis across Kubernetes, networking, databases and messaging, turning findings into preventive fixes and runbooks.' },
        { title: 'Developer experience and FinOps', text: 'Improved developer experience and release management, and drove cloud cost optimisation through capacity planning, consolidation and decommissioning.' },
      ],
      stack: ['Kubernetes', 'AKS', 'Azure', 'AWS', 'Terraform', 'Terragrunt', 'Ansible', 'Argo CD', 'Argo Rollouts', 'Helm', 'Kustomize', 'Azure DevOps', 'PostgreSQL', 'OpenTelemetry', 'Grafana', 'EFK'],
    },
    {
      company: 'Luxoft',
      url: 'https://www.luxoft.com/',
      location: 'Bucharest, Romania',
      positions: [{ title: 'DevOps Engineer', start: '2022-06', end: '2024-12' }],
      summary: 'Moved into a more senior role with greater responsibility, and completed my Computer Science degree on schedule while working as a DevOps Engineer.',
    },
    {
      company: 'Bitdefender',
      url: 'https://www.bitdefender.com/',
      location: 'Cluj-Napoca, Romania',
      positions: [
        { title: 'Junior DevOps Engineer', start: '2021-10', end: '2022-06' },
        { title: 'DevOps Engineer Intern', start: '2021-07', end: '2021-10' },
      ],
      summary: 'Started my DevOps career at 19, while still at university, at one of the world’s leading cybersecurity companies.',
    },
  ]),

  certifications,

  /** How the Golden Kubestronaut happened, month by month (public LinkedIn posts and credential dates). */
  certJourney: [
    { when: '2026-05' as YearMonth, title: 'CKAD', text: 'Certified Kubernetes Application Developer.' },
    {
      when: '2026-08' as YearMonth,
      title: 'Kubestronaut',
      text: 'CKA, then CKS six days later with 93/100. In the same month, KCA and CAPA, and two days after that, five more CNCF exams in a single day.',
    },
    { when: '2026-09' as YearMonth, title: 'Linux and platform engineering', text: 'LFCS and CNPE, the hands-on Linux and platform engineer exams.' },
    {
      when: '2026-10' as YearMonth,
      title: 'Golden Kubestronaut',
      text: 'All 16 certifications in the programme, the first in Romania. Plus HashiCorp Terraform Associate.',
    },
  ],

  skills: [
    { area: 'Cloud and hosting', items: ['Azure', 'AKS', 'AWS', 'Bare metal', 'Entra ID', 'Key Vault', 'Ubuntu Server', 'Talos Linux'] },
    { area: 'Kubernetes and containers', items: ['Kubernetes', 'Docker', 'containerd', 'etcd', 'Helm', 'Kustomize', 'Cilium', 'Istio'] },
    { area: 'Infrastructure as code', items: ['Terraform', 'Terragrunt', 'Ansible', 'Bash', 'Python'] },
    { area: 'CI/CD and GitOps', items: ['Azure DevOps', 'GitHub Actions', 'Argo CD', 'Argo Rollouts', 'Canary and blue-green', 'Trunk-based development', 'Immutable image promotion'] },
    { area: 'Observability', items: ['OpenTelemetry', 'Prometheus', 'Grafana', 'New Relic', 'Elasticsearch', 'Fluent Bit', 'Kibana'] },
    { area: 'Security', items: ['Distroless images', 'Vulnerability remediation', 'IAM and RBAC', 'Network security', 'Secrets Store CSI Driver', 'Kyverno'] },
    { area: 'Data and reliability', items: ['PostgreSQL', 'High availability', 'Replication and failover', 'Disaster recovery', 'Incident response', 'Root-cause analysis'] },
    { area: 'Ways of working', items: ['FinOps', 'Capacity planning', 'Release management', 'Developer experience', 'AI-assisted engineering'] },
  ],

  /** "What I do" cards. The id picks the animated diagram drawn for each one (src/components/visuals). */
  capabilities: [
    {
      id: 'kubernetes',
      title: 'Kubernetes at scale',
      text: 'Self-managed clusters and AKS across Azure, AWS and bare metal. Phased upgrades with compatibility checks, etcd recovery rehearsals and tested rollback plans.',
      tags: ['Kubernetes', 'AKS', 'containerd', 'etcd'],
    },
    {
      id: 'gitops',
      title: 'GitOps and progressive delivery',
      text: 'Argo CD and Argo Rollouts with Helm and Kustomize: canary and blue-green releases on trunk-based development.',
      tags: ['Argo CD', 'Argo Rollouts', 'Helm'],
    },
    {
      id: 'iac',
      title: 'Infrastructure as code',
      text: 'Terraform, Terragrunt and Ansible, backed by Bash and Python, so environments are reproducible and drift stays out.',
      tags: ['Terraform', 'Terragrunt', 'Ansible'],
    },
    {
      id: 'observability',
      title: 'Observability',
      text: 'Metrics, logs, dashboards and alerting with OpenTelemetry, Grafana, New Relic and EFK.',
      tags: ['OpenTelemetry', 'Grafana', 'EFK'],
    },
    {
      id: 'security',
      title: 'DevSecOps',
      text: 'Distroless images, vulnerability remediation, RBAC, network security and central secrets with Entra ID and Key Vault.',
      tags: ['Distroless', 'RBAC', 'Key Vault'],
    },
    {
      id: 'cicd',
      title: 'CI/CD',
      text: 'Azure DevOps pipelines with automated tests, private build agents, immutable image promotion and gated database migrations.',
      tags: ['Azure DevOps', 'GitHub Actions'],
    },
    {
      id: 'reliability',
      title: 'Reliability and on-call',
      text: 'Incident response and root-cause analysis across Kubernetes, networking, databases and messaging, turned into preventive fixes and runbooks. PostgreSQL on Azure with high availability and verified disaster recovery.',
      tags: ['Incident response', 'RCA', 'PostgreSQL HA', 'DR'],
    },
  ],

  /** Everything I work with, shown as a list under "What I do". */
  toolkit: [
    'Kubernetes', 'Terraform', 'Argo CD', 'Helm', 'Azure', 'AKS', 'AWS', 'Ansible', 'Terragrunt', 'Docker', 'containerd',
    'Kustomize', 'Argo Rollouts', 'Azure DevOps', 'GitHub Actions', 'OpenTelemetry', 'Prometheus', 'Grafana', 'Elasticsearch',
    'Fluent Bit', 'Kibana', 'Istio', 'Cilium', 'Kyverno', 'PostgreSQL', 'Key Vault', 'Talos Linux', 'Linux', 'Bash', 'Python',
  ],

  projects: [
    {
      name: 'Homelab',
      kind: 'Since 2021',
      text: 'Kubernetes on Talos Linux running the self-hosted apps I use every day. Set up the way I would for a customer: infrastructure and configuration as code, GitOps, monitoring, and backups I have actually restored from.',
      tags: ['Talos Linux', 'Kubernetes', 'GitOps', 'Monitoring', 'Backups'],
    },
    {
      name: 'kubectl-validate',
      kind: 'Open-source contribution, in review',
      text: 'Pull request to the Kubernetes SIG manifest validator that adds stdin support: pass `-` to validate piped YAML, JSON or multi-document streams alongside files and directories, with docs and regression tests. Closes a feature request open since 2023.',
      tags: ['Go', 'Kubernetes', 'Open source'],
      url: 'https://github.com/kubernetes-sigs/kubectl-validate/pull/184',
      linkLabel: 'View the pull request',
    },
    {
      name: 'andreibadescu.com',
      kind: 'This site',
      text: 'Static Astro site with CSS-first animations and one tiny script, behind a strict hash-based Content Security Policy. Every push is type-checked and unit- and browser-tested in GitHub Actions with SHA-pinned actions, and only a passing commit is deployed to Cloudflare Pages.',
      tags: ['Astro', 'Tailwind', 'GitHub Actions', 'Playwright', 'Cloudflare Pages'],
      url: 'https://github.com/andreibadescu/andreibadescu.com',
      linkLabel: 'View the source',
    },
  ],

  recommendations: [
    {
      quote:
        'Working with Andrei was great. He has exceptional Kubernetes knowledge and personally drove major improvements across our platforms, from upgrades to important architectural changes. He’s practical and always ready to help. A great person to have on the team!',
      name: 'Sabou Sergiu',
      context: 'Recommendation on LinkedIn',
    },
    {
      quote:
        'Worked with Andrei on our DevOps team at The Access Group. He knows his stuff, keeps things running smoothly and is always reliable when tackling problems. A solid engineer and a good teammate!',
      name: 'Florin Marinescu',
      context: 'DevOps team, The Access Group',
    },
  ],
  recommendationCount: 4,

  bio: [
    'I started writing JavaScript games at 13 and spent high school competing in C++ programming contests across Romania. At 19, still at university, I began my DevOps career at Bitdefender.',
    'Today I manage and modernise production platforms for healthcare and personal-safety devices at The Access Group, and I hold every certification in the CNCF portfolio. I care about the boring things done well: reproducible infrastructure, safe releases, and incidents that only happen once.',
  ],

  journey: [
    { age: '13', text: 'Started coding in JavaScript, building small Facebook games.' },
    { age: '14–18', text: 'Learned C++ and competed in major competitive programming contests across Romania, earning prizes in most of them.' },
    { age: '18', text: 'Entered university on a scholarship and finished the first year with a 9.83/10 average.' },
    { age: '19', text: 'Began my DevOps career at Bitdefender.' },
    { age: '20', text: 'Joined Luxoft in a more senior role with greater responsibility.' },
    { age: '21', text: 'Completed my bachelor’s degree on schedule while working as a DevOps Engineer: 9/10 thesis, 10/10 final exam.' },
    { age: '22', text: 'Built AI-powered workflows into my daily engineering work.' },
    { age: '23', text: `Became a Senior DevOps Engineer at The Access Group, on infrastructure for ${DEVICES} IoT devices.` },
    { age: '24', text: 'Became Romania’s first Golden Kubestronaut after earning all 16 certifications.' },
  ],

  education: [
    { school: 'West University of Timisoara', degree: 'Bachelor’s degree, Computer Science', years: '2020–2023', detail: '9.5/10 overall, 10/10 final exam' },
    { school: 'Spiru Haret National College', degree: 'Mathematics and Computer Science', years: '2016–2020', detail: '9.95/10 in the national mathematics exam' },
  ],

  languages: [
    { name: 'English', level: 'Native or bilingual' },
    { name: 'Romanian', level: 'Native or bilingual' },
    { name: 'French', level: 'Professional working' },
  ],
};

export type Profile = typeof profile;
