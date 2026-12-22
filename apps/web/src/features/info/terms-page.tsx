import { Link } from "react-router";
import { Page } from "../../shared/ui/page";
import { facts } from "./policy-facts";
import { Contact, DraftNote, List, Section } from "./section";

export function TermsPage() {
  return (
    <Page title="Terms">
      <DraftNote />
      <Section title="What you agree to">
        <p>
          Wait For It keeps things locked until a date you choose. By using it, you accept that a
          lock is meant to hold: you can't open, change or replace an item before its date.{" "}
          <Link to="/how-locks-work" className="underline underline-offset-4">
            How locks work
          </Link>{" "}
          explains the details and is part of these terms.
        </p>
      </Section>
      <Section title="Your part">
        <List
          items={[
            "Keep your vault password, recovery code and note links safe. If you lose them, nobody can recover what they open.",
            "Don't lock the only copy of something you may need before the date, such as medicine details, travel documents or the password to your only email account.",
            "When you lock a password we generated, set it on the other account first and check that it works.",
            "Keep your email account safe. It is how you sign in.",
          ]}
        />
      </Section>
      <Section title="What is not allowed">
        <List
          items={[
            "Anything illegal, or notes that threaten, harass or deceive someone.",
            "Locking something that belongs to another person, to keep it from them.",
            "Attacking the service, or getting around its limits.",
          ]}
        />
        <p>
          We cannot read what is locked, so we act on reports. We may remove a note or close an
          account that breaks these rules.
        </p>
      </Section>
      <Section title="Emergency access">
        <p>
          You can ask for a vault item to be opened early for a serious reason, such as a medical
          emergency. Changing your mind is not one. A person decides, and may refuse. If approved,
          the item can be opened after {facts.emergencyWait}.
        </p>
      </Section>
      <Section title="What we promise, and what we don't">
        <p>
          We work to keep items safe and to open them on time, and we use our backup piece only as
          described. The service is free and comes without a guarantee that it is always available.
          Download an encrypted copy of anything important.
        </p>
      </Section>
      <Section title="Contact">
        <Contact />
      </Section>
    </Page>
  );
}
