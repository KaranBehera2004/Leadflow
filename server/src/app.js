import cors from 'cors';
import dotenv from 'dotenv';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import morgan from 'morgan';
import { originAllowed } from './lib/publicAddress.js';
import { errorHandler, notFound } from './middleware/errors.js';
import authRoutes from './routes/auth.js';
import businessRoutes from './routes/businesses.js';
import catalogRoutes from './routes/catalog.js';
import customerRoutes from './routes/customers.js';
import dashboardRoutes from './routes/dashboard.js';
import discountRoutes from './routes/discounts.js';
import deletedLeadRoutes from './routes/deletedLeads.js';
import emailRoutes, { emailEventRoutes, emailLogoRoutes } from './routes/email.js';
import gstRoutes from './routes/gst.js';
import hrmsRoutes, { hrmsKeyRoutes, photoRoutes } from './routes/hrms.js';
import leadRoutes from './routes/leads.js';
import platformRoutes from './routes/platform.js';
import quotationRoutes from './routes/quotations.js';
import settingsRoutes from './routes/settings.js';
import userRoutes from './routes/users.js';
import whatsappRoutes, { sharedRoutes } from './routes/whatsapp.js';

dotenv.config();
const app = express();
app.set('trust proxy', 1);
app.use(helmet());
app.use(cors({
  // A site that is not allowed gets no CORS headers (the browser blocks it), not a server error.
  origin(origin, callback) { return callback(null, originAllowed(origin)); },
  credentials: true,
  exposedHeaders: ['Content-Disposition'],
}));
// An email may carry files, so its request can be large: routes/email.js reads that one itself, after
// it has checked who is sending.
const readJson = express.json({ limit: '1mb' });
const carriesFiles = (req) => req.method === 'POST' && /^\/api\/v1\/email\/(lead|customer)\/[a-f0-9]{24}\/send\/?$/i.test(req.path);
app.use((req, res, next) => (carriesFiles(req) ? next() : readJson(req, res, next)));
// The address Brevo reports to ends in a secret, so it stays out of the log.
if (process.env.NODE_ENV !== 'test') app.use(morgan('dev', { skip: (req) => req.originalUrl.startsWith('/api/v1/shared/email-events/') }));
// A WhatsApp call window asks how its call is going about once a second (routes/whatsapp.js): those reads
// are not counted, so a long call never uses up the limit of the people sharing an office connection.
const callProgress = (req) => req.method === 'GET' && /^\/v1\/whatsapp\/call\/(lead|customer)\/[a-f0-9]{24}\/[a-f0-9]{24}$/.test(req.path);
app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, max: 1500, standardHeaders: true, legacyHeaders: false, skip: callProgress }));

app.get('/health', (req, res) => res.json({ status: 'ok', service: 'flowdesk-api' }));
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/platform', platformRoutes);
app.use('/api/v1/businesses', businessRoutes);
app.use('/api/v1/settings', settingsRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/catalog', catalogRoutes);
app.use('/api/v1/customers', customerRoutes);
app.use('/api/v1/gst', gstRoutes);
app.use('/api/v1/leads', leadRoutes);
app.use('/api/v1/discounts', discountRoutes);
app.use('/api/v1/deleted-leads', deletedLeadRoutes);
app.use('/api/v1/whatsapp', whatsappRoutes);
app.use('/api/v1/email', emailRoutes);
// Links that work without signing in: Brevo's delivery reports, the logo in an email for mail apps, a team
// member's photo (a picture on a page cannot sign in), and an approved quotation's PDF for WhatsApp to fetch.
app.use('/api/v1/shared/email-events', emailEventRoutes);
app.use('/api/v1/shared/email-logo', emailLogoRoutes);
app.use('/api/v1/shared/photo', photoRoutes);
app.use('/api/v1/shared', sharedRoutes);
app.use('/api/v1/hrms/key', hrmsKeyRoutes);
app.use('/api/v1/hrms', hrmsRoutes); // opened by that key, not by signing in
app.use('/api/v1/quotations', quotationRoutes);
app.use('/api/v1/dashboard', dashboardRoutes);
app.use(notFound);
app.use(errorHandler);

export default app;
