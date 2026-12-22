// The public form route's head needs only these strings. Importing them from
// the screens would load every respondent screen on every route.
export const responseTitle = 'Your response · Snapform';
export const unavailableTitle = 'Form unavailable · Snapform';
export const documentTitle = (title?: string, business?: string) =>
  title && business ? `${title} · ${business}` : responseTitle;
