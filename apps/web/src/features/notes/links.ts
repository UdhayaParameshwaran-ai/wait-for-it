const KEY = /^[A-Za-z0-9_-]{43}$/;

/** The recipient's link. The key sits after the # and is never sent to a server. */
export const noteLink = (origin: string, id: string, key: string) => `${origin}/n/${id}#${key}`;

/** The sender's private link for deleting the note. */
export const deleteLink = (origin: string, id: string, token: string) =>
  `${origin}/notes/${id}/delete#${token}`;

/** The 43-character key or token after the #, or null when the link is incomplete. */
function fromHash(hash: string) {
  const value = hash.startsWith("#") ? hash.slice(1) : hash;
  return KEY.test(value) ? value : null;
}
export const keyFromHash = fromHash;
export const tokenFromHash = fromHash;

export const whatsappUrl = (intro: string, link: string) =>
  `https://wa.me/?text=${encodeURIComponent(`${intro}\n${link}`)}`;
