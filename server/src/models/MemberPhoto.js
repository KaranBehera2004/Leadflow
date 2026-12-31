import mongoose from 'mongoose';

// A team member's profile photo, kept apart from the person, whom every request loads. There can be two: the one
// added in LeadFlow (own: My profile, or Team) is shown, and without it the one HRMS sent (data, contentType,
// version: HRMS's name for it; routes/hrms.js).
// link: the secret part of the address it is shown from, also kept in User.photo and new with every change, so
// browsers may keep the picture.
const pictureSchema = new mongoose.Schema({ data: { type: Buffer, required: true }, contentType: { type: String, required: true } }, { _id: false });
const memberPhotoSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  business: { type: mongoose.Schema.Types.ObjectId, ref: 'Business', default: null, index: true }, // a Super Admin has none
  link: { type: String, required: true, unique: true },
  own: { type: pictureSchema, default: null },
  version: { type: String, default: '' },
  data: Buffer,
  contentType: String,
}, { timestamps: true });

export default mongoose.model('MemberPhoto', memberPhotoSchema);
