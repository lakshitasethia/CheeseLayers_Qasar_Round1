import type { Metadata } from "next";
import AuthStage from "@/components/auth/auth-stage";

export const metadata: Metadata = { title: "Sign up · Placify" };

export default function SignupPage() {
  return <AuthStage initial="signup" />;
}
