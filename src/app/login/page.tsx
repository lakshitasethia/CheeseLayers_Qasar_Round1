import type { Metadata } from "next";
import AuthStage from "@/components/auth/auth-stage";

export const metadata: Metadata = { title: "Log in · Placify" };

export default function LoginPage() {
  return <AuthStage initial="login" />;
}
