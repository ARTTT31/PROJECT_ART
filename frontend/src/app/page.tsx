import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';

export default async function Home() {
  // The installed app launches here (manifest start_url "/"), so signed-in
  // accounts go straight to the dashboard. The cookie is only a routing hint:
  // AuthGuard still verifies the session on the dashboard.
  const signedIn = Boolean((await cookies()).get('user')?.value);
  redirect(signedIn ? '/dashboard' : '/login');
}
