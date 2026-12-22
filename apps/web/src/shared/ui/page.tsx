import type { ReactNode } from "react";
import { Link } from "react-router";

const footerLinks = [
  { to: "/how-locks-work", label: "How locks work" },
  { to: "/terms", label: "Terms" },
  { to: "/privacy", label: "Privacy" },
];

type Props = { title: string; children: ReactNode; back?: { to: string; label: string } };

export function Page({ title, children, back }: Props) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-stone-200">
        <div className="mx-auto flex max-w-xl items-center justify-between px-6 py-4">
          <Link to="/" className="font-semibold tracking-tight">
            Wait For It
          </Link>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-6 py-10">
        {back && (
          <Link
            to={back.to}
            className="-mb-4 self-start text-sm text-stone-600 underline underline-offset-4"
          >
            {back.label}
          </Link>
        )}
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {children}
      </main>
      <footer className="border-t border-stone-200">
        <nav
          aria-label="About Wait For It"
          className="mx-auto flex max-w-xl flex-wrap gap-x-6 gap-y-2 px-6 py-4 text-sm text-stone-600"
        >
          {footerLinks.map((link) => (
            <Link key={link.to} to={link.to} className="underline underline-offset-4">
              {link.label}
            </Link>
          ))}
        </nav>
      </footer>
    </div>
  );
}
