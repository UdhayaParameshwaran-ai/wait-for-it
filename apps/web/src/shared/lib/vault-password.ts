export const MIN_VAULT_PASSWORD_LENGTH = 12;

/** The message to show when a new vault password is not acceptable, or null when it is fine. */
export function checkNewPassword(password: string, repeat: string): string | null {
  if (password.length < MIN_VAULT_PASSWORD_LENGTH) {
    return `Use at least ${MIN_VAULT_PASSWORD_LENGTH} characters. A few unrelated words work well.`;
  }
  if (password !== repeat) return "The two passwords don't match.";
  return null;
}
