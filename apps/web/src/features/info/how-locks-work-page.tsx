import { Page } from "../../shared/ui/page";
import { facts } from "./policy-facts";
import { List, Section } from "./section";

export function HowLocksWorkPage() {
  return (
    <Page title="How locks work">
      <p className="text-stone-600">
        What happens when you lock something, what we can and cannot do, and what to keep safe.
      </p>
      <Section title="Locking">
        <p>
          Your browser encrypts the item before anything is sent, so we never see what is inside.
          Opening it takes two keys:
        </p>
        <List
          items={[
            <>
              <strong>Your key.</strong> For the vault, it is protected by your vault password and
              recovery code. For a note, it is in the link.
            </>,
            <>
              <strong>The time key.</strong> It is sealed until your date with drand, a public
              service run by independent organisations. drand publishes what unseals it only when
              that moment comes.
            </>,
          ]}
        />
        <p>Once locked, an item cannot be edited or replaced.</p>
      </Section>
      <Section title="The backup piece we keep">
        <p>
          We also keep a spare copy of the time key, encrypted. On its own it opens nothing: your
          key is always needed too, and we do not have it. Because we hold this backup piece, we
          cannot promise that an item can never be opened early. We promise to use it only in these
          two cases:
        </p>
        <List
          items={[
            <>
              <strong>A real emergency.</strong> While a vault item is locked, you can ask for it to
              be opened early. A person reviews your reason and answers within{" "}
              {facts.emergencyAnswer}. If they approve, there is still a wait of{" "}
              {facts.emergencyWait}. Notes cannot be opened early.
            </>,
            <>
              <strong>drand stops working.</strong> If it stays down for {facts.outageRelease}, we
              release the time key for items and notes at least {facts.outageRelease} past their
              date, never before it.
            </>,
          ]}
        />
      </Section>
      <Section title="If you lose your password">
        <List
          items={[
            "Your recovery code lets you set a new vault password.",
            "If you lose both, nobody can recover your items. We can't, and emergency access doesn't help, because your key is gone.",
            "A note opens only with its full link. If the link is lost, the note is lost.",
          ]}
        />
      </Section>
      <Section title="Deleting">
        <List
          items={[
            `Deleting a vault item or note takes ${facts.deletionWait}. It is closed during that time, and you can cancel.`,
            `Notes disappear ${facts.noteOpenedDays} after they are first opened, or ${facts.noteUnopenedDays} after their date if nobody opens them.`,
            "We cannot delete a copy you downloaded. It still opens on its date.",
          ]}
        />
      </Section>
      <Section title="If we are gone">
        <p>
          Download the encrypted copy of a vault item to keep it yourself. On its date, our free
          opener program opens it with your vault password or recovery code, without us. It does
          need drand to be running.
        </p>
      </Section>
    </Page>
  );
}
