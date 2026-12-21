// The address people write to about Loro (privacy questions, deleting data, help). Set on Vercel as
// LORO_SUPPORT_EMAIL; the pages say plainly when it isn't set rather than showing a made-up address.
export const supportEmail = (): string => {
  const e = (process.env.LORO_SUPPORT_EMAIL ?? "").trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : "";
};
