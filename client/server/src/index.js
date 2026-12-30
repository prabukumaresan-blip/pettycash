const dns = require('dns');
if (dns.setDefaultResultOrder) {
  dns.setDefaultResultOrder('ipv4first');
}

const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
require('dotenv').config();

const authRoutes = require('./routes/authRoutes');
const companyRoutes = require('./routes/companyRoutes');
const employeeRoutes = require('./routes/employeeRoutes');
const expenseRoutes = require('./routes/expenseRoutes');
const zohoRoutes = require('./routes/zohoRoutes');
const reportRoutes = require('./routes/reportRoutes');
const webhookRoutes = require('./routes/webhookRoutes');
const syncService = require('./services/syncService');
const { authenticateUser } = require('./middleware/authMiddleware');

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());

// Strict No-Cache middleware for all dynamic API endpoints to eliminate browser caching issues
app.use(['/api', '/auth', '/companies', '/employees', '/expenses', '/zoho', '/reports', '/webhooks'], (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Surrogate-Control', 'no-store');
  next();
});

app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));

// Populate req.user from auth token/header
app.use(authenticateUser);

// Ensure background sync is initialized across all environments
syncService.init();

// Serve static uploads
const uploadDir = process.env.VERCEL === '1'
  ? path.join('/tmp', 'uploads')
  : path.join(__dirname, '../../uploads');

if (!fs.existsSync(uploadDir)) {
  try {
    fs.mkdirSync(uploadDir, { recursive: true });
  } catch (e) {
    console.warn('Could not create upload directory:', e.message);
  }
}

app.use('/uploads', express.static(uploadDir));
app.use('/api/uploads', express.static(uploadDir));

// Health check
app.get(['/api/health', '/health'], async (req, res) => {
  const { db } = require('./config/supabase');
  const live = await db.ensureLive();
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    service: 'Petty Cash Zoho Books Sync API',
    sync_mode: 'export_gated',
    database_mode: live ? 'supabase_postgresql' : 'local_file_fallback',
    supabase_configured: db.isConfigured,
    supabase_error: live ? null : db.lastError
  });
});

// API Routes (support both /api/* and /* if prefix is stripped)
app.use(['/api/auth', '/auth'], authRoutes);
app.use(['/api/companies', '/companies'], companyRoutes);
app.use(['/api/employees', '/employees'], employeeRoutes);
app.use(['/api/expenses', '/expenses'], expenseRoutes);
app.use(['/api/zoho', '/zoho'], zohoRoutes);
app.use(['/api/reports', '/reports'], reportRoutes);
app.use(['/api/webhooks', '/webhooks'], webhookRoutes);

// Serve client build if available
const clientDist = path.join(__dirname, '../../client/dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) {
      return next();
    }
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

// Error Handling Middleware
app.use((err, req, res, next) => {
  console.error('Unhandled Server Error:', err);
  res.status(500).json({
    success: false,
    error: err.message || 'Internal Server Error'
  });
});

// Start Background Cron Sync & Server (only when run directly as standalone server)
if (require.main === module) {
  syncService.init();

  const server = app.listen(PORT, () => {
    console.log(`====================================================`);
    console.log(`🚀 Petty Cash Management API running on port ${PORT}`);
    console.log(`📡 Zoho Books Sync & Supabase Bridge Active`);
    console.log(`🌐 Local App URL: http://localhost:${PORT}`);
    console.log(`====================================================`);
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      const fallbackPort = Number(PORT) + 1;
      console.warn(`⚠️ Port ${PORT} is in use (often macOS AirPlay Receiver). Retrying on port ${fallbackPort}...`);
      app.listen(fallbackPort, () => {
        console.log(`🚀 Petty Cash Management API running on port ${fallbackPort}`);
      });
    } else {
      console.error('Server listen error:', err);
    }
  });
}

module.exports = app;
