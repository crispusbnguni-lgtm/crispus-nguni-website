export function notificationCategoryLabel(type: string) {
  const safe = type.replace(/[^\p{L}\p{N} _-]/gu, " ").replace(/[_-]+/g, " ").trim().slice(0, 64);
  if (!safe) return "Notification";
  return safe.replace(/\b\p{L}/gu, (letter) => letter.toUpperCase());
}

export function notificationMessagePreview(message: string, hidden: boolean) {
  return hidden ? "Message preview hidden" : message;
}
