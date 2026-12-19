import cors from 'cors';
import dotenv from 'dotenv';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import morgan from 'morgan';
import { errorHandler, notFound } from './middleware/errors.js';
import authRoutes from './routes/auth.js';
import businessRoutes from './routes/businesses.js';
import catalogRoutes from './routes/catalog.js';
import customerRoutes from './routes/customers.js';
import dashboardRoutes from './routes/dashboard.js';
import discountRoutes from './routes/discounts.js';
import deletedLeadRoutes from './routes/deletedLeads.js';
import gstRoutes from './routes/gst.js';
import leadRoutes from './routes/leads.js';
import platformRoutes from './routes/platform.js';
import quotationRoutes from './routes/quotations.js';
import settingsRoutes from './routes/settings.js';
import userRoutes from './routes/users.js';
import whatsappRoutes, { sharedRoutes } from './routes/whatsapp.js';

dotenv.config();
const app = express();
const allowlist = (process.env.CLIENT_URL || 'https://leadflow-app-git-main-karanbehera844-7153.vercel.app').split(',').map((origin) => origin.trim()).filter(Boolean);

app.set('trust proxy', 1);
app.use(helmet());
app.use(cors({
  origin(origin, callback) { return !origin || allowlist.includes(origin) ? callback(null, true) : callback(new Error(`CORS: ${origin} is not in CLIENT_URL`)); },
  credentials: true,
  exposedHeaders: ['Content-Disposition'],
}));
app.use(express.json({ limit: '1mb' }));
if (process.env.NODE_ENV !== 'test') app.use(morgan('dev'));
app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, max: 1500, standardHeaders: true, legacyHeaders: false }));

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
// Links that work without signing in (an approved quotation's PDF, for WhatsApp to fetch).
app.use('/api/v1/shared', sharedRoutes);
app.use('/api/v1/quotations', quotationRoutes);
app.use('/api/v1/dashboard', dashboardRoutes);
app.use(notFound);
app.use(errorHandler);

export default app;
