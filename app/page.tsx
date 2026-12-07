import { AuthScreen } from "@/components/auth/auth-screen";
import { HandwritingStudio } from "@/components/studio/handwriting-studio";
import { getSessionUser } from "@/lib/auth";

// The account screen and the studio cannot be prerendered together: the cookie
// decides which one the visitor sees. `instant = false` marks the route as
// intentionally blocking under Cache Components.
export const instant = false;

export default async function HomePage() {
  const user = await getSessionUser();

  if (!user) {
    return <AuthScreen />;
  }

  return <HandwritingStudio user={user} />;
}
