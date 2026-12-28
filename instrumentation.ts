/** Runs once when the app starts: the server's Dhan login is read again, so pages open across a deploy go on without a gap. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { dayToken } = await import('./lib/auth/dayToken');
  void dayToken().warm();
}
