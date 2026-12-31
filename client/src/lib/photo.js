// A profile photo made ready in the browser: a square of up to 512 × 512 dots, as a JPEG on white. A phone's
// photo of several MB becomes about 50 KB, so a list with many people opens fast.

const SIDE = 512;
const MAX_MB = 25;

/** For PhotoField and api.photos: { blob, url }, from a File. */
export async function photoFrom(file) {
  if (file.size > MAX_MB * 1024 * 1024) throw new Error(`This file is larger than ${MAX_MB} MB. Choose a smaller photo.`);
  const source = URL.createObjectURL(file);
  try {
    const image = await new Promise((resolve, reject) => {
      const picture = new Image();
      picture.onload = () => resolve(picture);
      picture.onerror = () => reject(new Error('This picture could not be opened. Use a JPG or PNG photo.'));
      picture.src = source;
    });
    const { naturalWidth: width, naturalHeight: height } = image;
    const cut = Math.min(width, height);
    if (!cut) throw new Error('This picture could not be opened. Use a JPG or PNG photo.');
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(SIDE, cut);
    canvas.height = canvas.width;
    const pen = canvas.getContext('2d');
    pen.fillStyle = '#fff';
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.imageSmoothingQuality = 'high';
    // From the middle; of a tall photo from nearer the top, where the face is.
    pen.drawImage(image, (width - cut) / 2, (height - cut) / 4, cut, cut, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/jpeg', 0.86); });
    if (!blob) throw new Error('This picture could not be used. Choose another photo.');
    return { blob, url: canvas.toDataURL('image/jpeg', 0.86) };
  } finally {
    URL.revokeObjectURL(source);
  }
}
