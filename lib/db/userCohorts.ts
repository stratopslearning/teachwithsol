import { and, eq, gte, lt } from 'drizzle-orm';

import { db } from '@/app/db';
import { users } from '@/app/db/schema';

/** Non-staff users who signed up in [from, to). `users` has no RLS. */
export async function fetchUsersCreatedBetween(from: Date, to: Date, limit = 1000) {
  return db.query.users.findMany({
    where: and(gte(users.createdAt, from), lt(users.createdAt, to), eq(users.platformStaff, false)),
    columns: { id: true, email: true, firstName: true, platformStaff: true, createdAt: true },
    limit,
  });
}
