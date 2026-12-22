import type { ReactNode } from "react";
import { CONTACT } from "./policy-facts";

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 text-stone-700">
      <h2 className="text-lg font-semibold text-stone-900">{title}</h2>
      {children}
    </section>
  );
}

export function List({ items }: { items: ReactNode[] }) {
  return (
    <ul className="flex list-disc flex-col gap-1 pl-5">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  );
}

/** Remove once a lawyer has checked the text. */
export function DraftNote() {
  return (
    <p role="note" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">
      This is a draft. It describes how the service works today and has not had a legal check yet.
    </p>
  );
}

export function Contact() {
  return CONTACT ? (
    <p>
      Write to{" "}
      <a href={`mailto:${CONTACT}`} className="underline underline-offset-4">
        {CONTACT}
      </a>
      .
    </p>
  ) : (
    <p>Contact details will be added here before launch.</p>
  );
}
