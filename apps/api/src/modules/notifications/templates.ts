import type { MailMessage } from "@wfi/server";

export function signInLinkEmail(to: string, link: string, minutes: number): MailMessage {
  return {
    to,
    subject: "Your Wait For It sign-in link",
    text: [
      "Open this link to sign in to Wait For It.",
      `It works once and expires in ${minutes} minutes.`,
      "",
      link,
      "",
      "If you didn't ask to sign in, you can ignore this email. Nobody can sign in without this link.",
    ].join("\n"),
  };
}
