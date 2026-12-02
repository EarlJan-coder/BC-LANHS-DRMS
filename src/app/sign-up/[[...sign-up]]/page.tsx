import { AuthForm } from "@/components/auth-form";
import { AppLogo } from "@/components/layout/app-logo";
import { PendingLink } from "@/components/ui/pending-link";

export default function SignUpPage() {
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto w-full max-w-3xl">
        <header className="mb-8 flex flex-col items-center gap-6">
          <AppLogo />
          <div className="w-full border-b border-slate-200 pb-6 text-center">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">Create your account</h1>
            <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-slate-600">
              Register with your school details to access the LANHS student portal. Your account will be reviewed by the registrar.
            </p>
          </div>
        </header>

        <AuthForm mode="signup" />

        <p className="mt-6 text-center text-sm text-slate-600">
          Already registered?{" "}
          <PendingLink href="/sign-in" label="Log in" className="font-semibold text-brand hover:text-brand-dark" />
        </p>
      </div>
    </main>
  );
}
