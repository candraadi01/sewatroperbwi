import { LoginScreen } from "../login/LoginScreen";

export const metadata = {
  title: "Masuk Admin | Sewa Trooper Banyuwangi",
  robots: { index: false, follow: false },
};

export default function AdminLoginPage() {
  return <LoginScreen admin />;
}
