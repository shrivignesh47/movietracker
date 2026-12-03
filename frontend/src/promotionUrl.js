export function promotionUrl(raw) {
  const value = String(raw || '').trim();
  if (!value || /[\\\u0000-\u0020]/.test(value)) return null;
  if (/^\/(?!\/)/.test(value)) return value;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password ? parsed.href : null;
  } catch {
    return null;
  }
}
