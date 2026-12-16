import { signOut } from "@/auth";
import { SignOutButton } from "./sign-out-button";

export function SignOutForm() {
  async function action() {
    "use server";
    await signOut({ redirectTo: "/login" });
  }

  return (
    <form action={action}>
      <SignOutButton />
    </form>
  );
}
