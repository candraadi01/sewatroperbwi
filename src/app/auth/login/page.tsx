import { LoginScreen } from "./LoginScreen";

export default function LoginPage({ searchParams }: { searchParams: Promise<{ redirectTo?: string; error?: string }> }) {
  return <LoginScreen searchParams={searchParams} />;
}
