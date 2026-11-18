import type { Profile } from '@/data/profile';

/** schema.org ProfilePage + Person, so search engines can show the role, employer and credentials. */
export const profileSchema = (p: Profile, imageUrl: string) => {
  const credentials = p.certifications.flatMap((g) => g.items);
  return {
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    '@id': `${p.url}/#page`,
    url: p.url,
    name: `${p.name} – ${p.role}`,
    inLanguage: 'en',
    isPartOf: { '@type': 'WebSite', '@id': `${p.url}/#website`, name: p.siteTitle, url: p.url, inLanguage: 'en' },
    mainEntity: {
      '@type': 'Person',
      '@id': `${p.url}/#person`,
      name: p.name,
      url: p.url,
      image: imageUrl,
      email: `mailto:${p.email}`,
      jobTitle: p.role,
      description: p.description,
      worksFor: { '@type': 'Organization', name: p.employer, url: p.experience[0]?.url },
      address: { '@type': 'PostalAddress', addressLocality: p.location.city, addressCountry: p.location.countryCode },
      alumniOf: p.education.map((e) => ({ '@type': 'EducationalOrganization', name: e.school })),
      award: [`${p.award.name} (${p.award.issuer})`],
      knowsLanguage: p.languages.map((l) => l.name),
      knowsAbout: [...new Set(p.skills.flatMap((s) => s.items))],
      hasCredential: credentials.map((c) => ({
        '@type': 'EducationalOccupationalCredential',
        name: c.name,
        credentialCategory: 'certification',
        recognizedBy: { '@type': 'Organization', name: c.issuer },
        ...(c.verifyUrl && { url: c.verifyUrl }),
      })),
      sameAs: [p.links.linkedin, p.links.github],
    },
  };
};

type Crumb = { name: string; path: string };

/** schema.org BreadcrumbList for a trail of pages, home first. */
export const breadcrumbSchema = (base: string, crumbs: Crumb[]) => ({
  '@type': 'BreadcrumbList',
  itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: new URL(c.path, base).href })),
});

/** The author as a reference to the Person described on the home page, with enough detail to stand alone. */
export const authorSchema = (p: Profile) => ({
  '@type': 'Person',
  '@id': `${p.url}/#person`,
  name: p.name,
  url: p.url,
  jobTitle: p.role,
  sameAs: [p.links.linkedin, p.links.github],
});

/** The devlog as a schema.org Blog. */
export const blogRef = (p: Profile) => ({ '@type': 'Blog', '@id': `${p.url}/devlog#blog`, name: `${p.name} – Devlog`, url: `${p.url}/devlog` });
