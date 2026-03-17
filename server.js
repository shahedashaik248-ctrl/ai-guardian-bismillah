/**
 * AI GUARDIAN - BACKEND SYSTEM
 * Built with Express (Node.js)
 * 
 * This server handles incoming emergency alerts, logs them, 
 * and serves the frontend application.
 */

const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = 3000;
const LOG_FILE = path.join(__dirname, 'emergency_logs.json');

// --- Middleware ---
app.use(cors());
app.use(express.json()); // Automatically parses JSON request bodies
app.use(express.static(path.join(__dirname))); // Serve frontend (index.html, style.css, script.js)

// --- Helper: Get/Create Logs ---
if (!fs.existsSync(LOG_FILE)) {
    fs.writeFileSync(LOG_FILE, JSON.stringify([], null, 2));
}

// --- API Endpoints ---

/**
 * Endpoint for when the frontend triggers an Emergency SOS.
 * It logs the time, location, and reason for the alert.
 */
app.post('/api/emergency', (req, res) => {
    const { timestamp, location, reason, details } = req.body;
    
    console.log(`🚨 EMERGENCY ALERT RECEIVED: [${reason}]`);
    console.log(`Location: ${location}`);

    // Simulation: Save to a database (JSON Local File)
    const logs = JSON.parse(fs.readFileSync(LOG_FILE));
    const newEntry = {
        id: Date.now(),
        timestamp,
        location,
        reason,
        details,
        status: 'Sent to First Responders'
    };
    logs.push(newEntry);
    fs.writeFileSync(LOG_FILE, JSON.stringify(logs, null, 2));

    res.status(200).json({
        success: true,
        message: 'Emergency SOS received. Alerting contacts...',
        data: newEntry
    });
});

/**
 * Endpoint to retrieve all past emergency logs for the dashboard.
 */
app.get('/api/logs', (req, res) => {
    const logs = JSON.parse(fs.readFileSync(LOG_FILE));
    res.json(logs);
});

// --- Server Startup ---
app.listen(PORT, () => {
    console.log(`
    ==================================================
    AI GUARDIAN BACKEND ACTIVE
    Server running at: http://localhost:${PORT}
    Static files being served from: ${__dirname}
    ==================================================
    `);
});

// Export for Vercel
module.exports = app;
