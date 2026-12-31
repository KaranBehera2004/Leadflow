import crypto from 'node:crypto';
import express from 'express';
import MemberPhoto from '../models/MemberPhoto.js';
import User from '../models/User.js';
import { badRequest } from './http.js';

// Profile photos of the team. One added in LeadFlow (routes/auth.js, routes/users.js) is shown before the one
// HRMS sent (routes/hrms.js), which stays kept under it.

// How a picture file starts, whatever it says it is.
const PICTURES = [
  ['image/jpeg', /^\xff\xd8\xff/],
  ['image/png', /^\x89PNG\r\n\x1a\n/],
  ['image/webp', /^RIFF[\s\S]{4}WEBP/],
  ['image/gif', /^GIF8[79]a/],
];
/** Reads a photo sent as the file itself; then pictureOf(req) gives what is kept of it. */
export const photoBody = express.raw({ type: () => true, limit: '5mb' });
export function pictureOf(req) {
  const contentType = Buffer.isBuffer(req.body) && PICTURES.find(([, start]) => start.test(req.body.toString('latin1', 0, 12)))?.[0];
  if (!contentType) throw badRequest('Use a JPEG, PNG, WebP or GIF picture.');
  return { data: req.body, contentType };
}

// What is shown changes, so its address does too.
async function show(member, update, isOwn) {
  const link = crypto.randomBytes(16).toString('hex');
  await MemberPhoto.updateOne({ user: member._id }, { ...update, $set: { ...update.$set, business: member.business || null, link } }, { upsert: true, runValidators: true });
  await User.updateOne({ _id: member._id }, { $set: { photo: link, photoIsOwn: isOwn } }, { timestamps: false });
}

/** A photo added in LeadFlow: by the person, or by who manages them. */
export const saveOwnPhoto = (member, picture) => show(member, { $set: { own: picture } }, true);

/** Takes that one away. The photo from HRMS shows again, if there is one. */
export async function removeOwnPhoto(member) {
  const kept = await MemberPhoto.findOne({ user: member._id }).select('version').lean();
  if (kept?.version) await show(member, { $unset: { own: 1 } }, false);
  else await removePhotosOf(member);
}

/** The photo HRMS has of a person, in place of the one it sent before. */
export async function saveHrmsPhoto(member, picture, version) {
  const update = { $set: { ...picture, version } };
  const under = await MemberPhoto.updateOne({ user: member._id, own: { $ne: null } }, update);
  if (!under.matchedCount) await show(member, update, false);
}

/** Takes the ones from HRMS away: of everyone in a business, or of one person in it. */
export async function removeHrmsPhotos(business, member) {
  const those = { business, ...(member ? { user: member } : {}) };
  const shown = await MemberPhoto.distinct('user', { ...those, own: null });
  await User.updateMany({ _id: { $in: shown } }, { $set: { photo: '' } }, { timestamps: false });
  await MemberPhoto.deleteMany({ ...those, own: null });
  await MemberPhoto.updateMany(those, { $set: { version: '' }, $unset: { data: 1, contentType: 1 } });
}

/** Everything kept of one person, as they leave the team. */
export async function removePhotosOf(member) {
  await User.updateOne({ _id: member._id }, { $set: { photo: '', photoIsOwn: false } }, { timestamps: false });
  await MemberPhoto.deleteOne({ user: member._id });
}

/** The picture at an address, or nothing. */
export async function photoAt(link) {
  const photo = /^[a-f0-9]{32}$/.test(link) ? await MemberPhoto.findOne({ link }).select('own data contentType') : null;
  const picture = photo?.own || photo;
  return picture?.data ? picture : null;
}
