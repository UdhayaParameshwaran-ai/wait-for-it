import type { ReactNode } from "react";
import { Link } from "react-router";

type Props = { title: string; children: ReactNode; back?: { to: string; label: string } };

export function Page({ title, children, back }: Props) {
  return (
    <div className="min-h-dvh">
      <header className="border-b border-stone-200">
        <div className="mx-auto flex max-w-xl items-center justify-between px-6 py-4">
          <Link to="/" className="font-semibold tracking-tight">
            Wait For It
          </Link>
        </div>
      </header>
      <main className="mx-auto flex max-w-xl flex-col gap-6 px-6 py-10">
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
    </div>
  );
}
