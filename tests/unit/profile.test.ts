import { describe, expect, it } from 'vitest';
import { profile } from '@/data/profile';
import { monthsBetween } from '@/lib/dates';
import { profileSchema } from '@/lib/schema';

const certs = profile.certifications.flatMap((g) => g.items);
const GOLDEN = ['CKA', 'CKAD', 'CKS', 'KCNA', 'KCSA', 'CNPE', 'CNPA', 'LFCS', 'CAPA', 'CGOA', 'PCA', 'OTCA', 'ICA', 'CCA', 'KCA', 'CBA'];

describe('certifications', () => {
  it('lists exactly the 16 Golden Kubestronaut certifications, once each', () => {
    const golden = certs.filter((c) => c.golden).map((c) => c.code);
    expect([...golden].sort()).toEqual([...GOLDEN].sort());
    expect(new Set(certs.map((c) => c.code)).size).toBe(certs.length);
  });

  it('keeps the five Kubestronaut certifications together', () => {
    expect(profile.certifications[0]?.items.map((c) => c.code).sort()).toEqual(['CKA', 'CKAD', 'CKS', 'KCNA', 'KCSA']);
  });

  it('links verification to Credly badge pages', () => {
    for (const c of certs.filter((c) => c.verifyUrl)) expect(c.verifyUrl).toMatch(/^https:\/\/www\.credly\.com\/badges\/[0-9a-f-]{36}$/);
  });
});

describe('experience', () => {
  it('runs newest first, with only the first role current', () => {
    const roles = profile.experience;
    expect(roles[0]?.company).toBe(profile.employer);
    expect(roles[0]?.positions[0]?.end).toBeUndefined();
    roles.forEach((role, i) => {
      for (const p of role.positions) if (p.end) expect(monthsBetween(p.start, p.end)).toBeGreaterThan(0);
      // Within a role, newest position first, and only the first can be open-ended.
      expect(role.positions.slice(1).every((p) => p.end && p.end <= role.positions[0]!.start)).toBe(true);
      if (i > 0) expect(role.positions[0]!.end! <= roles[i - 1]!.positions.at(-1)!.start).toBe(true);
    });
  });
});

describe('facts', () => {
  it('uses one device count everywhere', () => {
    expect(profile.description).toContain(profile.devices);
    expect(profile.stats[0]?.count).toBe(profile.devicesCount);
    expect(profile.devices).toBe(`${profile.devicesCount.toLocaleString('en-US')}+`);
    expect(profile.experience[0]?.summary).toContain(profile.devices);
  });

  it('uses https for every link', () => {
    const urls = [...Object.values(profile.links), profile.url, ...profile.experience.map((r) => r.url), ...profile.projects.flatMap((p) => ('url' in p ? [p.url] : []))];
    for (const url of urls) expect(url).toMatch(/^https:\/\//);
  });
});

describe('page structure', () => {
  it('counts every certification in the stats', () => {
    expect(profile.stats[1]?.count).toBe(certs.length);
  });

  it('has a capability card for each animated diagram, once each', () => {
    // Capabilities.astro maps these ids to the components in src/components/visuals.
    expect(profile.capabilities.map((c) => c.id)).toEqual(['kubernetes', 'gitops', 'iac', 'observability', 'security', 'cicd', 'reliability']);
  });

  it('tells the certification story in date order, ending with the award', () => {
    const months = profile.certJourney.map((m) => m.when);
    expect([...months].sort()).toEqual(months);
    expect(profile.certJourney.at(-1)?.title).toBe(profile.award.name);
    expect(profile.certJourney.at(-1)?.when).toBe(profile.award.issued);
  });
});

describe('structured data', () => {
  const schema = profileSchema(profile, 'https://andreibadescu.com/a.jpg');

  it('describes a ProfilePage about the person', () => {
    expect(schema['@type']).toBe('ProfilePage');
    expect(schema.mainEntity.name).toBe(profile.name);
    expect(schema.mainEntity.jobTitle).toBe(profile.role);
    expect(schema.mainEntity.sameAs).toEqual([profile.links.linkedin, profile.links.github]);
  });

  it('lists every certification as a credential', () => {
    expect(schema.mainEntity.hasCredential).toHaveLength(certs.length);
    expect(JSON.parse(JSON.stringify(schema))).toEqual(schema);
  });
});
