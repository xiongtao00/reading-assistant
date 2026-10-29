/** Complete user-entered addresses only; resource URLs still resolve against their page. */
export function completeWebUrl(input: string): string {
  const value = input.trim();
  if (!value) return '';
  if (value.startsWith('//')) return `https:${value}`;
  return /^[a-z][a-z\d+.-]*:/i.test(value) ? value : `https://${value}`;
}
