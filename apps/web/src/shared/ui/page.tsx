import type { ReactNode } from "react";
import { Link } from "react-router";

export function Page({ title, children }: { title: string; children: ReactNode }) {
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
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {children}
      </main>
    </div>
  );
}
