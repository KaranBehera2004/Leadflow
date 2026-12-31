import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import Business from '../models/Business.js';
import User from '../models/User.js';

export async function protect(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ message: 'Please sign in to continue.' });
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.sub);
    // Also ended: a sign-in from before the password was reset by email (models/User.js sessionVersion).
    if (!user || !user.isActive || (decoded.v || 0) !== (user.sessionVersion || 0)) return res.status(401).json({ message: 'Your session is no longer valid. Please sign in again.' });
    req.user = user;
    return next();
  } catch {
    return res.status(401).json({ message: 'Your session has expired. Please sign in again.' });
  }
}

export function allowRoles(...roles) {
  return (req, res, next) => (roles.includes(req.user.role)
    ? next()
    : res.status(403).json({ message: 'You do not have permission to do this.' }));
}

export const businessUnavailable = (business) => !business?.isActive || ['suspended', 'cancelled'].includes(business?.subscriptionStatus);

// Works out which business a request is about. A Super Admin picks one (X-Business-Id header);
// everyone else always works in their own.
export async function workspace(req, res, next) {
  try {
    const isSuper = req.user.role === 'super_admin';
    const id = isSuper ? (req.get('x-business-id') || req.query.business) : req.user.business;
    if (!id) {
      return res.status(400).json({
        code: 'NO_BUSINESS',
        message: isSuper ? 'Choose a business to work in.' : 'Your account is not part of a business yet. Ask your Super Admin to add you.',
      });
    }
    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ code: 'NO_BUSINESS', message: 'That business could not be found.' });
    const business = await Business.findById(id);
    if (!business) return res.status(404).json({ code: 'NO_BUSINESS', message: 'That business could not be found.' });
    if (!isSuper && businessUnavailable(business)) {
      return res.status(403).json({ code: 'BUSINESS_UNAVAILABLE', message: 'This business workspace is currently unavailable. Please contact your Super Admin.' });
    }
    req.business = business;
    if (req.user.role === 'operational_manager') {
      const reports = await User.find({ business: business._id, reportsTo: req.user._id, role: 'agent' }).select('_id').lean();
      req.teamUserIds = [req.user._id, ...reports.map((member) => member._id)];
    }
    return next();
  } catch (error) {
    return next(error);
  }
}

// Super Admin switches features on or off per business. The Super Admin can still open a switched-off
// feature, so it can be set up before the business sees it.
export function requireFeature(feature) {
  return (req, res, next) => (req.user.role === 'super_admin' || req.business?.features?.[feature] === true
    ? next()
    : res.status(403).json({ code: 'FEATURE_OFF', message: 'This feature is switched off for your business. Ask your Super Admin to turn it on.' }));
}
