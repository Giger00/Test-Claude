const express = require('express');
const Database = require('better-sqlite3');
const nodemailer = require('nodemailer');
const path = require('path');
const rateLimit = require('express-rate-limit');

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin1234';

// --- Database setup ---
const db = new Database(path.join(__dirname, 'rsvp.db'));

db.exec(`
  CREATE TABLE IF NOT EXISTS rsvps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    attending INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  INSERT OR IGNORE INTO settings (key, value) VALUES ('quorum', '5');
  INSERT OR IGNORE INTO settings (key, value) VALUES ('quorum_reached_notified', '0');
`);

// --- Email transporter ---
// Configure via environment variables:
//   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || 'smtp.gmail.com',
  port: parseInt(process.env.SMTP_PORT || '587'),
  secure: false,
  auth: {
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
  },
});

async function sendQuorumEmails(attendees) {
  const fromAddress = process.env.SMTP_FROM || process.env.SMTP_USER || 'pizzatime@example.com';
  const emailList = attendees.map(a => a.email);

  const mailOptions = {
    from: `"Pizza Time" <${fromAddress}>`,
    to: emailList.join(', '),
    subject: '🍕 Pizza Time è confermata!',
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background: linear-gradient(135deg, #ff6b35, #f7c59f); padding: 30px; border-radius: 12px 12px 0 0; text-align: center;">
          <h1 style="color: white; margin: 0; font-size: 2em;">🍕 Pizza Time</h1>
          <p style="color: white; font-size: 1.2em; margin: 10px 0 0 0;">L'evento è confermato!</p>
        </div>
        <div style="background: #fff; padding: 30px; border: 1px solid #ddd; border-radius: 0 0 12px 12px;">
          <h2 style="color: #333;">Ciao! 👋</h2>
          <p style="color: #555; font-size: 1.1em; line-height: 1.6;">
            Ottima notizia! Il numero minimo di partecipanti è stato raggiunto.
            <strong>Pizza Time è ufficialmente confermata!</strong>
          </p>
          <div style="background: #fff8f0; border-left: 4px solid #ff6b35; padding: 15px; margin: 20px 0; border-radius: 4px;">
            <p style="margin: 0; color: #333; font-size: 1em;">
              📋 Partecipanti confermati: <strong>${attendees.length}</strong>
            </p>
          </div>
          <p style="color: #555;">A presto e... buona pizza a tutti! 🍕🎉</p>
        </div>
      </div>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    console.log(`[EMAIL] Quorum emails sent to: ${emailList.join(', ')}`);
    return true;
  } catch (err) {
    console.error('[EMAIL] Failed to send emails:', err.message);
    return false;
  }
}

function checkAndNotifyQuorum() {
  const quorumRow = db.prepare("SELECT value FROM settings WHERE key = 'quorum'").get();
  const notifiedRow = db.prepare("SELECT value FROM settings WHERE key = 'quorum_reached_notified'").get();
  const quorum = parseInt(quorumRow.value);
  const alreadyNotified = notifiedRow.value === '1';

  if (alreadyNotified) return;

  const { count } = db.prepare("SELECT COUNT(*) as count FROM rsvps WHERE attending = 1").get();

  if (count >= quorum) {
    const attendees = db.prepare("SELECT name, email FROM rsvps WHERE attending = 1").all();
    db.prepare("UPDATE settings SET value = '1' WHERE key = 'quorum_reached_notified'").run();
    sendQuorumEmails(attendees);
  }
}

// --- Rate limiters ---
const generalLimiter = rateLimit({
  windowMs: 60 * 1000,       // 1 minute
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Troppe richieste. Riprova tra un minuto.' },
});

const rsvpLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 5,                    // max 5 RSVP submissions per minute per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Troppe richieste di RSVP. Riprova tra un minuto.' },
});

const quorumLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Troppe richieste. Riprova tra un minuto.' },
});

// --- Admin auth middleware ---
function requireAdmin(req, res, next) {
  const key = req.headers['x-admin-key'];
  if (!key || key !== ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'Password admin non valida.' });
  }
  next();
}

// --- Middleware ---
app.use(express.json({ limit: '10kb' }));   // limit body size
app.use(express.static(path.join(__dirname, 'public')));
app.use('/api/', generalLimiter);

// --- API Routes ---

// GET /api/status - current RSVPs and settings (emails hidden from public)
app.get('/api/status', (req, res) => {
  // Email is intentionally excluded to protect participant privacy
  const rsvps = db.prepare("SELECT id, name, attending, created_at FROM rsvps ORDER BY created_at DESC").all();
  const quorumRow = db.prepare("SELECT value FROM settings WHERE key = 'quorum'").get();
  const notifiedRow = db.prepare("SELECT value FROM settings WHERE key = 'quorum_reached_notified'").get();
  const { count: yesCount } = db.prepare("SELECT COUNT(*) as count FROM rsvps WHERE attending = 1").get();
  const { count: noCount } = db.prepare("SELECT COUNT(*) as count FROM rsvps WHERE attending = 0").get();

  res.json({
    rsvps,
    quorum: parseInt(quorumRow.value),
    quorumReached: notifiedRow.value === '1',
    yesCount,
    noCount,
  });
});

// POST /api/rsvp - submit RSVP (rate-limited per IP)
app.post('/api/rsvp', rsvpLimiter, (req, res) => {
  const { name, email, attending } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'Il nome è obbligatorio.' });
  }
  if (name.trim().length > 100) {
    return res.status(400).json({ error: 'Il nome è troppo lungo (max 100 caratteri).' });
  }
  if (!email || !email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: "L'indirizzo email è obbligatorio e deve essere valido." });
  }
  if (email.trim().length > 254) {
    return res.status(400).json({ error: "L'indirizzo email è troppo lungo." });
  }
  if (typeof attending !== 'boolean') {
    return res.status(400).json({ error: 'La risposta (partecipa/non partecipa) è obbligatoria.' });
  }

  try {
    const existing = db.prepare("SELECT id FROM rsvps WHERE email = ?").get(email.toLowerCase());
    if (existing) {
      db.prepare("UPDATE rsvps SET name = ?, attending = ? WHERE email = ?")
        .run(name.trim(), attending ? 1 : 0, email.toLowerCase());
    } else {
      db.prepare("INSERT INTO rsvps (name, email, attending) VALUES (?, ?, ?)")
        .run(name.trim(), email.toLowerCase(), attending ? 1 : 0);
    }

    // Reset notification if quorum not yet re-reached after an update
    const notifiedRow = db.prepare("SELECT value FROM settings WHERE key = 'quorum_reached_notified'").get();
    if (notifiedRow.value === '1') {
      const quorumRow = db.prepare("SELECT value FROM settings WHERE key = 'quorum'").get();
      const { count } = db.prepare("SELECT COUNT(*) as count FROM rsvps WHERE attending = 1").get();
      if (count < parseInt(quorumRow.value)) {
        db.prepare("UPDATE settings SET value = '0' WHERE key = 'quorum_reached_notified'").run();
      }
    }

    checkAndNotifyQuorum();

    res.json({ success: true, message: existing ? 'RSVP aggiornato!' : 'RSVP registrato!' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Errore interno del server.' });
  }
});

// PUT /api/quorum - set quorum (admin only, rate-limited)
app.put('/api/quorum', quorumLimiter, requireAdmin, (req, res) => {
  const { quorum } = req.body;
  const q = parseInt(quorum);

  if (isNaN(q) || q < 1) {
    return res.status(400).json({ error: 'Il quorum deve essere un numero intero positivo.' });
  }

  db.prepare("UPDATE settings SET value = ? WHERE key = 'quorum'").run(String(q));
  // Reset notification so it can re-fire if quorum is now met
  db.prepare("UPDATE settings SET value = '0' WHERE key = 'quorum_reached_notified'").run();

  checkAndNotifyQuorum();

  res.json({ success: true, quorum: q });
});

// GET /api/rsvp/check?email=... - check if email already voted
app.get('/api/rsvp/check', (req, res) => {
  const { email } = req.query;
  if (!email) return res.json({ found: false });
  const row = db.prepare("SELECT name, attending FROM rsvps WHERE email = ?").get(email.toLowerCase());
  res.json(row ? { found: true, name: row.name, attending: row.attending === 1 } : { found: false });
});

// --- Start server ---
app.listen(PORT, () => {
  console.log(`🍕 Pizza Time RSVP server running at http://localhost:${PORT}`);
  console.log(`   SMTP config: SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM`);
  console.log(`   Admin password: set ADMIN_PASSWORD env var (current: ${ADMIN_PASSWORD === 'admin1234' ? '⚠️  default "admin1234" — change it!' : '✅ custom'})`);
});
