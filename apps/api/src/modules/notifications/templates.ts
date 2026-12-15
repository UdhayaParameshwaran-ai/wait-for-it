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

// Emergency access emails. They never contain the reason text, which can be personal:
// they say something happened and point to the app.

export function emergencyRequestedEmail(
  to: string,
  appOrigin: string,
  answerHours: number,
): MailMessage {
  return {
    to,
    subject: "We received your emergency request",
    text: [
      "We received your request to open an item before its date.",
      `A reviewer will answer within ${answerHours} hours. You can follow it, answer questions and cancel at any time:`,
      `${appOrigin}/vault`,
      "",
      "If you did not make this request, open it there and cancel it, then change your vault password.",
    ].join("\n"),
  };
}

export function emergencyReviewerEmail(to: string, appOrigin: string): MailMessage {
  return {
    to,
    subject: "A new emergency request needs review",
    text: `A request is waiting for your answer:\n${appOrigin}/review`,
  };
}

export function emergencyQuestionEmail(to: string, appOrigin: string): MailMessage {
  return {
    to,
    subject: "A reviewer has a question about your emergency request",
    text: `Please answer in the app so the review can continue:\n${appOrigin}/vault`,
  };
}

export function emergencyApprovedEmail(to: string, appOrigin: string, hours: number): MailMessage {
  return {
    to,
    subject: "Your emergency request was approved",
    text: [
      `Your request was approved. The item can be opened in ${hours} hours.`,
      "Until then you can still cancel. If you did not ask for this, cancel it now and change your vault password:",
      `${appOrigin}/vault`,
    ].join("\n"),
  };
}

export function emergencyRefusedEmail(to: string, appOrigin: string): MailMessage {
  return {
    to,
    subject: "Your emergency request was not approved",
    text: `Your request was not approved. The item stays locked until its date.\n${appOrigin}/vault`,
  };
}
