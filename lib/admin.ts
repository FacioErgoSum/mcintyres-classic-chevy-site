import 'server-only';
import { currentUser } from './supabase/server';

// Who can see costs and margins and change prices: the emails in ADMIN_EMAILS
// (comma separated) in .env.local and in Netlify's environment variables.
// They sign in like any customer (Google, Facebook or email); the check is
// done on the server with Supabase, so it can't be faked from the browser.

export function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/** The signed-in admin, or null for guests, customers and unconfirmed emails. */
export async function currentAdmin() {
  const list = adminEmails();
  if (!list.length) return null;
  const user = await currentUser();
  const email = user?.email?.toLowerCase();
  if (!user || !email || !user.email_confirmed_at || !list.includes(email)) return null;
  return user;
}
