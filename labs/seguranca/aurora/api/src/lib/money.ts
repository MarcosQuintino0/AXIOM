export function formatBrl(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}R$ ${Math.floor(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
}

export function maskDocument(value: string | null): string | null {
  if (!value) return value;
  return value.replace(/\d(?=.*\d{2}$)/g, '*');
}

export function maskPhone(value: string | null): string | null {
  if (!value) return value;
  const digits = [...value].filter((c) => /\d/.test(c)).length;
  let seen = 0;
  return [...value].map((c) => {
    if (!/\d/.test(c)) return c;
    seen += 1;
    return seen > digits - 4 ? c : '*';
  }).join('');
}
