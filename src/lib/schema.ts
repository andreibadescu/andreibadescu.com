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
