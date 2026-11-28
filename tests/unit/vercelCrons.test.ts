import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Vercel registers crons from the committed vercel.json. teachwithsol serves
 * from the root, so a `/learning/...` cron path gets a 307 and never runs.
 */
const root = join(__dirname, '..', '..');
const vercel = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')) as {
  crons?: Array<{ path: string; schedule: string }>;
};

describe('committed vercel.json crons', () => {
  const crons = vercel.crons ?? [];

  it('use root paths (no basePath prefix)', () => {
    expect(crons.length).toBeGreaterThan(0);
    for (const c of crons) expect(c.path, c.path).toMatch(/^\/api\/cron\/[a-z-]+$/);
  });

  it('point at real cron routes', () => {
    for (const c of crons) {
      expect(existsSync(join(root, 'app', `${c.path}`, 'route.ts')), c.path).toBe(true);
    }
  });

  it('include the job-queue sweep every 10 minutes', () => {
    expect(crons).toContainEqual({ path: '/api/cron/jobs', schedule: '*/10 * * * *' });
  });
});
