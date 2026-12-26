import { redirect } from "next/navigation";

// Workspace settings are Team-only. Match the personal workspace's existing destination.
export default function PersonalSettings() {
  redirect("/knowledge");
}
