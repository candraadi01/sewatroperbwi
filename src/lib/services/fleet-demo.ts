import { getAuthUser } from "@/lib/auth/helpers";
import { midtransIsLive } from "@/lib/midtrans/mode";

export function fleetDemoAllowed(email?: string) {
  return !midtransIsLive() && !!email && (process.env.FLEET_DEMO_TEST_EMAILS ?? "")
    .split(",")
    .some((allowed) => allowed.trim().toLowerCase() === email.toLowerCase());
}

export async function canSeeDemoFleet() {
  if (midtransIsLive() || !process.env.FLEET_DEMO_TEST_EMAILS) return false;
  return fleetDemoAllowed((await getAuthUser())?.email);
}
