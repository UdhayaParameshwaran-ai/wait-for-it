import { Page } from "../../shared/ui/page";
import { facts } from "./policy-facts";
import { Contact, DraftNote, List, Section } from "./section";

export function PrivacyPage() {
  return (
    <Page title="Privacy">
      <DraftNote />
      <p className="text-stone-600">
        We keep as little as we can. We have no ads and no tracking, and we don't sell data.
      </p>
      <Section title="What we cannot see">
        <List
          items={[
            "What you lock: the content, title and file name are encrypted in your browser.",
            "The text of a note, and the names of the sender and recipient.",
            "Your vault password and recovery code. They never leave your browser.",
          ]}
        />
      </Section>
      <Section title="What we store">
        <List
          items={[
            "Your email address, and whether you sign in by email or Google.",
            `Your sign-ins: when, and a device name like "Chrome on Windows". Each ends after ${facts.sessionMax} at most.`,
            "For each item or note: its encrypted content, size, dates, and our encrypted spare copy of the time key.",
            `Emergency requests: your reason and the messages with the reviewer. The text is deleted ${facts.reasonsKept} after the decision.`,
            "A security record of actions such as signing in, locking and deleting. It uses internal numbers, never your email or what you locked.",
          ]}
        />
        <p>
          Your internet address is used for a short time to limit abuse. The app does not store it.
        </p>
      </Section>
      <Section title="Cookies">
        <p>One cookie, which keeps you signed in. Nothing else.</p>
      </Section>
      <Section title="Other services involved">
        <List
          items={[
            "drand: when an item or note opens, your browser asks its public servers for the key of that moment. They see your internet address, not what you are opening.",
            "Our hosting, storage and database providers: they hold the encrypted files and the data above.",
            "Our email provider: it delivers sign-in links and notices to your address.",
            "Google: only if you choose to sign in with it.",
            "WhatsApp: only if you use its button to share a note. The message contains the note link.",
          ]}
        />
      </Section>
      <Section title="Deleting your data">
        <List
          items={[
            `You can delete any vault item. It is destroyed after ${facts.deletionWait}, during which you can cancel.`,
            "The sender of a note can delete it with the private delete link.",
            `Deleted data leaves our backups within ${facts.backupsCleared}.`,
            "To see, correct or delete your account data, contact us.",
          ]}
        />
      </Section>
      <Section title="Contact">
        <Contact />
      </Section>
    </Page>
  );
}
