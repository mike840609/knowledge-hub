import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { identityProviderKind } from "@/server/config";
import { DemoWorkspace } from "./demo-workspace";

export const metadata = { title: "Explore demo · Knowledge Hub", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function DemoPage() {
  if (identityProviderKind() !== "google" || await auth()) redirect("/");
  return <DemoWorkspace />;
}
