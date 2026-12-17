import type { ElectionSummary, Phase } from '../../shared/types';

export const APP_NAME = 'OCS 99set voting system';

export const formatTime = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });

/** Date to the value a datetime-local input expects, in the viewer's own time zone. */
export function toInputValue(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export const phaseLabel: Record<Phase, string> = { draft: 'Draft', scheduled: 'Scheduled', open: 'Voting open', closed: 'Closed' };

export const people = (n: number, one = 'member', many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// The code sits after the #, which browsers never send to the server, so it
// stays out of access logs.
export const voteLink = (code: string) => `${window.location.origin}/#${code}`;

export function whatsappLink(voter: { name: string; phone: string }, code: string, election: Pick<ElectionSummary, 'title' | 'opensAt' | 'closesAt'>) {
  const text = `Hello ${voter.name}, here is your private voting link for ${election.title}:\n\n${voteLink(code)}\n\n` +
    `Voting is open from ${formatTime(election.opensAt)} to ${formatTime(election.closesAt)}. ` +
    'The link works once and is only for you, so please do not forward it.';
  return `https://wa.me/${voter.phone}?text=${encodeURIComponent(text)}`;
}

/** "0803 123 4567" and "+234 803 123 4567" both become 2348031234567. */
export function normalisePhone(raw: string) {
  const digits = raw.replace(/\D/g, '').replace(/^00/, '');
  if (/^0\d{10}$/.test(digits)) return `234${digits.slice(1)}`;
  if (/^[789]\d{9}$/.test(digits)) return `234${digits}`;
  return digits;
}

/** One member per line: a name, optionally followed by a phone number. */
export function parseMembers(text: string) {
  return text.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => {
    const match = line.match(/^(.*?)[\s,;:\t-]*(\+?\d[\d\s()-]{6,})$/);
    return match && match[1].trim()
      ? { name: match[1].trim(), phone: normalisePhone(match[2]) }
      : { name: line.replace(/[,;]+$/, '').trim(), phone: '' };
  }).filter((m) => m.name);
}

/** Shrink a photo to a 320px square JPEG and return it as base64. */
export async function shrinkPhoto(file: File): Promise<string> {
  const image = await createImageBitmap(file).catch(() => {
    throw new Error('That photo could not be read. Try a JPG or PNG.');
  });
  const side = Math.min(image.width, image.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 320;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 320, 320);
  // Crop from slightly above centre, where the face usually is in a portrait.
  ctx.drawImage(image, (image.width - side) / 2, (image.height - side) * 0.25, side, side, 0, 0, 320, 320);
  return canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
}
