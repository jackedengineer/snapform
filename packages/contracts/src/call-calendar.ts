// A calendar file (RFC 5545) for one booked call. The same id with a higher
// change number replaces the earlier event instead of adding a second one.
const moment = (at: number) =>
  `${new Date(at).toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`;
const text = (value: string) =>
  value
    .toWellFormed()
    .replace(/[\\;,]/g, '\\$&')
    .replace(/\r\n?|\n/g, '\\n')
    .replace(/\p{Cc}/gu, ' ');
const bytes = new TextEncoder();
function fold(line: string) {
  let folded = '',
    size = 0;
  for (const character of line) {
    const next = bytes.encode(character).length;
    if (size + next > 75) {
      folded += '\r\n ';
      size = 1;
    }
    folded += character;
    size += next;
  }
  return folded;
}
export function calendarFile(
  call: {
    id: string;
    change: number;
    startsAt: string;
    endsAt: string;
    title: string;
    place: string;
  },
  now: number,
): string {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Snapform//Calls//EN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${call.id}@snapform`,
    `SEQUENCE:${call.change}`,
    `DTSTAMP:${moment(now)}`,
    `DTSTART:${moment(Date.parse(call.startsAt))}`,
    `DTEND:${moment(Date.parse(call.endsAt))}`,
    `SUMMARY:${text(call.title)}`,
    `LOCATION:${text(call.place)}`,
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ]
    .map(fold)
    .join('\r\n');
}
