// The logo on top of emails (Settings → Email → Logo): a picture already on the web, kept by its address, or
// a file, made ready here in the browser. Mail apps show no SVG or WebP, a large file is slow to load, and a
// dark logo on a clear background cannot be seen in a phone's dark mode. So a file becomes a small PNG on
// white, with the empty space around it cut off.

export const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'];
const MAX_BYTES = 5 * 1024 * 1024;
const DRAWN = 1600; // the picture is first drawn at most this large
const SHOWN = { width: 200, height: 48 }; // the most a logo takes in an email (server lib/email.js LOGO_ROOM)
const EDGE = 4; // white around it, seen only in dark mode
const SHARP = 3; // dots for each pixel shown, for phone screens
const WHITE = 240; // red, green and blue all from here up cannot be told from white

const open = (url, problem) => new Promise((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error(problem));
  image.src = url;
});

/** For api.email.saveLogo: a logo on the web, for example on the business's own website. */
export async function logoAt(typed) {
  const address = typed.trim().replace(/^http:/i, 'https:');
  const link = /^[a-z]+:/i.test(address) ? address : `https://${address}`;
  const image = await open(link, 'No picture opened at this address. On your website, right-click the logo itself and choose “Copy image address”.');
  return { link, width: image.naturalWidth, height: image.naturalHeight };
}

function whiteSheet(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.imageSmoothingQuality = 'high';
  return { canvas, pen };
}

/** The part of the sheet that is not white, or null when all of it is. */
function drawnPart({ canvas: { width, height }, pen }) {
  const { data } = pen.getImageData(0, 0, width, height);
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      if (data[at] < WHITE || data[at + 1] < WHITE || data[at + 2] < WHITE) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        bottom = y;
      }
    }
  }
  return right < 0 ? null : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/** For api.email.saveLogo: a PNG of a File, or of the picture at an object URL (freed here). */
export async function logoFrom(source) {
  const file = source instanceof Blob ? source : null;
  if (file && !LOGO_TYPES.includes(file.type)) throw new Error('Use a PNG, JPEG, WebP or SVG file.');
  if (file?.size > MAX_BYTES) throw new Error('This file is larger than 5 MB. Choose a smaller one.');
  const url = file ? URL.createObjectURL(file) : source;
  try {
    const image = await open(url, 'This picture could not be opened. Use a PNG, JPEG, WebP or SVG file.');
    const { naturalWidth: width, naturalHeight: height } = image;
    if (!width || !height) throw new Error('This picture does not say how large it is. Use a PNG of your logo.');
    // An SVG is drawn large, as it stays sharp at any size; other pictures are never enlarged.
    const scale = Math.min(DRAWN / width, DRAWN / height, file?.type === 'image/svg+xml' ? Infinity : 1);
    const whole = whiteSheet(width * scale, height * scale);
    whole.pen.drawImage(image, 0, 0, whole.canvas.width, whole.canvas.height);
    const part = drawnPart(whole);
    if (!part) throw new Error('This logo is white, so it cannot be seen in an email. Choose the one made for a white background.');

    const shown = Math.min(SHOWN.width / part.width, SHOWN.height / part.height, 1);
    const sharp = Math.min(SHARP, 1 / shown);
    const [across, down, edge] = [part.width * shown * sharp, part.height * shown * sharp, EDGE * sharp];
    const ready = whiteSheet(across + edge * 2, down + edge * 2);
    ready.pen.drawImage(whole.canvas, part.x, part.y, part.width, part.height, edge, edge, across, down);
    return await new Promise((resolve, reject) => {
      ready.canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('This picture could not be used. Choose another file.'))), 'image/png');
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}
