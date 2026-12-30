// Colours worked out from a business's own one (Quotation design), for what LeadFlow draws itself: the
// quotation PDF and the email about a new lead.

export const HEX = /^#[0-9a-f]{6}$/i;
export const INK = '#0f172a';

const channels = (hex) => [16, 8, 0].map((shift) => (parseInt(hex.slice(1), 16) >> shift) & 255);
const toHex = (values) => `#${values.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('')}`;
/** `hex` mixed with white: amount 0.9 is a pale tint of it. Flat colour, no gradient. */
export const tint = (hex, amount) => toHex(channels(hex).map((value) => value + (255 - value) * amount));
/** `hex` mixed with black: amount 0.4 is a deeper shade of it. */
const shade = (hex, amount) => toHex(channels(hex).map((value) => value * (1 - amount)));
/** How light a colour looks, 0 (black) to 1 (white). */
function lightness(hex) {
  const [r, g, b] = channels(hex).map((value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** Text on a fill of this colour: white, or ink on a light colour (a yellow a business typed in). */
export const on = (hex) => (lightness(hex) > 0.35 ? INK : '#ffffff');
/** The same colour for text on white, deepened when it is too light to read. */
export const readable = (hex) => (lightness(hex) > 0.25 ? shade(hex, 0.45) : hex);
