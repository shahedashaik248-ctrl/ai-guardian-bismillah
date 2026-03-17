/**
 * AI GUARDIAN - AUTOMAUTOUS PERSONAL SAFETY SYSTEM
 * Core Application Script
 * 
 * This script handles autonomous danger detection through 
 * Voice Recognition and Shake/Motion analysis.
 */

// --- Global State & Configuration ---
let isMonitoring = false;
let isEmergency = false;
let recognition = null; // Speech Recognition Instance
let watchId = null; // Geolocation watcher
let lastShakeTime = 0;
let shakeThreshold = 25; // Sensitivity for shake detection
const SERVER_URL = window.location.protocol === 'http:' || window.location.protocol === 'https:'
    ? window.location.origin
    : "http://localhost:3000"; // Default for local file testing

const config = {
    distressKeywords: ['help', 'emergency', 'save me'],
    emergencyContacts: ['911'],
    voiceEnabled: true,
    shakeEnabled: true
};

// --- Firebase Initialization ---
const firebaseConfig = {
  apiKey: "AIzaSyDRjFobdqp2nf_DlxWT2KfUXlTSyj2CEhI",
  authDomain: "studio-1086196391-456cf.firebaseapp.com",
  projectId: "studio-1086196391-456cf",
  storageBucket: "studio-1086196391-456cf.firebasestorage.app",
  messagingSenderId: "61233665007",
  appId: "1:61233665007:web:00f0d5095c116a4c6cdc1a"
};

firebase.initializeApp(firebaseConfig);
const db = firebase.firestore();

// --- DOM Elements ---
const screens = document.querySelectorAll('.screen');
const statusIndicator = document.getElementById('statusIndicator').querySelector('.pulse');
const statusText = document.getElementById('statusText');
const sirenAudio = document.getElementById('sirenAudio');
// --- Web Audio API Initialization (for extra LOUD volume) ---
let audioCtx = null;
let gainNode = null;
let source = null;
let oscillator1 = null;
let oscillator2 = null;

/**
 * Initializes the Audio System (Web Audio API).
 * Forces a resume of the context on user interaction.
 */
function initAudioSystem() {
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        gainNode = audioCtx.createGain();
        source = audioCtx.createMediaElementSource(sirenAudio);
        
        // --- EXTREME VOLUME BOOST ---
        // Warning: This pushes the audio signal to its absolute digital limit.
        gainNode.gain.value = 12.0; // Pushed even higher for maximum impact
        
        source.connect(gainNode);
        gainNode.connect(audioCtx.destination);
    }
    
    // Explicitly resume in case it's suspended
    if (audioCtx.state === 'suspended') {
        audioCtx.resume();
    }
}

/**
 * GENERATIVE SIREN (PIERCING)
 * This does NOT need any external files and is immune to 404/CORS errors.
 * It uses the Web Audio API to create a piercing police jeep frequency.
 */
function startDigitalSiren() {
    initAudioSystem();
    if (oscillator1) return; // Already running

    oscillator1 = audioCtx.createOscillator();
    oscillator2 = audioCtx.createOscillator();
    const sirenGain = audioCtx.createGain();

    oscillator1.type = 'square'; // Harsh, aggressive sound
    oscillator2.type = 'sine';

    // Set frequencies for a European / Jeep style siren
    oscillator1.frequency.setValueAtTime(440, audioCtx.currentTime); 
    
    // Modulation: To create the "Wailing" sound
    const lfo = audioCtx.createOscillator();
    const lfoGain = audioCtx.createGain();
    lfo.type = 'sine';
    lfo.frequency.value = 0.5; // Frequency of the wail
    lfoGain.gain.value = 400; // Depth of the wail

    lfo.connect(lfoGain);
    lfoGain.connect(oscillator1.frequency);
    lfo.start();

    sirenGain.gain.value = 0.5; // Base gain (will be boosted by gainNode)
    
    oscillator1.connect(sirenGain);
    sirenGain.connect(gainNode);
    
    oscillator1.start();
}

function stopDigitalSiren() {
    if (oscillator1) {
        oscillator1.stop();
        oscillator1.disconnect();
        oscillator1 = null;
    }
}

// Intense Police Jeep Siren Source
sirenAudio.src = "https://www.soundjay.com/emergency/police-siren-2.mp3";
sirenAudio.volume = 1.0; // Keep base volume at max
sirenAudio.loop = true;

sirenAudio.onerror = () => {
    console.error("Loud Siren Source Failed. Switching to backup.");
    sirenAudio.src = "https://assets.mixkit.co/active_storage/sfx/2568/2568-preview.mp3";
};

let recordingInterval;
let recordingSeconds = 0;

// --- Navigation Helpers ---
function showScreen(screenId) {
    screens.forEach(screen => {
        screen.classList.remove('active');
        if (screen.id === screenId) screen.classList.add('active');
    });
}

// --- Permission System ---
/**
 * Request all necessary permissions for autonomous monitoring.
 * This includes Microphone (Voice), Location (GPS), and Motion (Shake).
 */
async function requestPermissions() {
    try {
        console.log("Requesting permissions...");
        
        // 1. Microphone Access (Browser will prompt)
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach(track => track.stop()); // Stop immediately, we just need permission

        // 2. Location Access
        await new Promise((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(resolve, reject);
        });

        // 3. Motion Sensor (iOS Safari requires explicit request)
        if (typeof DeviceMotionEvent.requestPermission === 'function') {
            const permission = await DeviceMotionEvent.requestPermission();
            if (permission !== 'granted') throw new Error("Motion permission denied");
        }

        // 4. Pre-unlock Audio for browsers
        // Browsers block audio until a user interaction occurs.
        initAudioSystem(); // Activate boosted volume engine
        
        sirenAudio.load();
        sirenAudio.play().then(() => {
            sirenAudio.pause();
            sirenAudio.currentTime = 0;
        }).catch(() => {});

        startMonitoring();
    } catch (err) {
        alert("Permissions are required for AI Guardian to function. Error: " + err.message);
        console.error(err);
    }
}

// --- Voice Detection Mechanism ---
/**
 * Uses Web Speech API to continuously listen for distress keywords.
 * This works by converting speech to text and checking against a predefined list.
 */
function initVoiceRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
        console.warn("Speech Recognition not supported in this browser.");
        return;
    }

    recognition = new SpeechRecognition();
    recognition.continuous = true; // Keep listening
    recognition.lang = 'en-US';
    recognition.interimResults = false;

    recognition.onresult = (event) => {
        const lastResultIndex = event.results.length - 1;
        const transcript = event.results[lastResultIndex][0].transcript.toLowerCase().trim();
        
        console.log("Heard:", transcript);

        // Check if any distress keyword is present in the transcript
        const found = config.distressKeywords.some(keyword => transcript.includes(keyword.toLowerCase()));
        
        if (found && isMonitoring) {
            console.log("Distress keyword detected!");
            triggerEmergency();
        }
    };

    recognition.onerror = (event) => {
        console.error("Speech Recognition Error:", event.error);
        if (isMonitoring && event.error !== 'no-speech') {
            // Restart if it stops unexpectedly
            setTimeout(() => recognition.start(), 1000);
        }
    };

    recognition.onend = () => {
        // Automatically restart if monitoring is still active
        if (isMonitoring && !isEmergency) recognition.start();
    };

    recognition.start();
}

// --- Shake Detection Mechanism ---
/**
 * Uses DeviceMotionEvent to track rapid acceleration.
 * If the motion exceeds the threshold, it triggers Emergency Mode.
 */
function handleMotion(event) {
    if (!isMonitoring || isEmergency || !config.shakeEnabled) return;

    const acc = event.accelerationIncludingGravity;
    if (!acc) return;

    // Calculate total movement intensity
    const intensity = Math.abs(acc.x) + Math.abs(acc.y) + Math.abs(acc.z);

    if (intensity > shakeThreshold) {
        const now = Date.now();
        // Debounce to prevent multiple triggers from one shake
        if (now - lastShakeTime > 2000) {
            lastShakeTime = now;
            console.log("Strong motion detected!");
            triggerEmergency();
        }
    }
}

// --- Location Tracking Process ---
/**
 * Fetches user coordinates and updates the UI and SMS simulation.
 */
function updateLocation() {
    const locStatus = document.getElementById('locationStatus');
    const mapLink = document.getElementById('mapLink');

    if (!navigator.geolocation) {
        locStatus.textContent = "GPS Not Supported";
        return;
    }

    navigator.geolocation.getCurrentPosition((position) => {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        const url = `https://www.google.com/maps?q=${lat},${lng}`;

        locStatus.textContent = `Location Captured (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
        mapLink.href = url;
        mapLink.textContent = "View on Google Maps";
        
        console.log("Current Location:", url);
    }, (err) => {
        locStatus.textContent = "Location Access Denied";
        console.error(err);
    });
}

// --- Emergency Mode Activation ---
/**
 * The core logic that runs when danger is detected.
 * Stops monitoring, plays alarm, records data and simulates SOS.
 */
function triggerEmergency() {
    if (isEmergency) return;
    
    isEmergency = true;
    isMonitoring = false;

    // 1. UI Updates
    showScreen('emergencyScreen');
    statusIndicator.className = 'pulse emergency';
    statusText.textContent = 'EMERGENCY ACTIVE';

    // 2. Play Alarm Siren
    initAudioSystem(); // Ensure volume boost is active
    sirenAudio.muted = false;
    
    // Multi-Layer Alarm: Try MP3 first, if it fails or lags, the digital one kicks in
    const playPromise = sirenAudio.play();
    if (playPromise !== undefined) {
        playPromise.catch(error => {
            console.warn("MP3 Audio blocked or missing. Activating Digital Siren Backup.");
            startDigitalSiren();
        });
    }

    // Always start the digital layer for a "LOUDER" stacked effect (Police Hybrid)
    startDigitalSiren();

    // 3. Capture Data
    updateLocation();
    
    // 4. POST to Backend (INSTANT SYNC)
    logEmergencyToBackend();
    
    // 5. Start Live Camera Stream (Recording Simulation)
    startRecordingSimulation();
    
    // 6. Stop Voice Recognition
    if (recognition) recognition.stop();
}

/**
 * Sends a JSON payload to our Node.js server to log the emergency event permanently.
 * This simulates alerting a police dispatch or cloud server.
 */
async function logEmergencyToBackend() {
    const syncStatus = document.getElementById('backendSyncStatus');
    if (syncStatus) {
        syncStatus.innerHTML = '<i class="fas fa-sync fa-spin"></i> <span style="font-weight: bold; color: #fbbf24;">SYNCING TO FIREBASE CLOUD...</span>';
    }

    const logData = {
        timestamp: new Date().toLocaleString(),
        location: document.getElementById('mapLink').href,
        reason: isMonitoring ? 'Autonomous Detection' : 'Manual SOS Button',
        details: 'Alert level confirmed via Firebase',
        serverTimestamp: firebase.firestore.FieldValue.serverTimestamp()
    };

    try {
        // 1. Log to Firebase (Permanent Storage)
        await db.collection('emergency_logs').add(logData);
        console.log("Logged to Firebase successfully.");

        // 2. Fallback: Log to Node.js Backend (Vercel)
        fetch(`${SERVER_URL}/api/emergency`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(logData)
        }).catch(e => console.warn("Node backend skipped, using Firebase."));

        if (syncStatus) {
            syncStatus.innerHTML = '<i class="fas fa-check-circle" style="color: #10b981"></i> <span style="color: #10b981; font-weight: bold;">[SECURE] SAVED TO FIREBASE CLOUD</span>';
            syncStatus.style.border = "2px solid #10b981";
            syncStatus.style.padding = "15px";
            syncStatus.style.background = "rgba(16,185,129,0.1)";
        }
        
        fetchLogsFromBackend(); 
    } catch (err) {
        if (syncStatus) {
            syncStatus.innerHTML = '<i class="fas fa-exclamation-triangle" style="color: #ef4444"></i> <span style="color: #ef4444; font-weight: bold;">CLOUD ERROR</span>';
        }
        console.error("Firebase Error:", err);
    }
}

/**
 * Capture actual camera stream to show something is being recorded.
 */
async function startRecordingSimulation() {
    const recordingStatus = document.getElementById('recordingStatus');
    const recordPreview = document.getElementById('recordPreview');
    const timerElem = document.getElementById('recordingTimer');

    try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        
        // Show the camera feed
        recordPreview.srcObject = stream;
        recordPreview.style.display = 'block';
        
        // Highlight status
        if (recordingStatus) {
            recordingStatus.classList.add('recording-active');
        }

        // Start timer
        recordingSeconds = 0;
        recordingInterval = setInterval(() => {
            recordingSeconds++;
            const mins = String(Math.floor(recordingSeconds / 60)).padStart(2, '0');
            const secs = String(recordingSeconds % 60).padStart(2, '0');
            timerElem.textContent = `${mins}:${secs}`;
        }, 1000);

    } catch (err) {
        console.error("Camera access failed for simulation:", err);
    }
}

// --- Control Functions ---
function startMonitoring() {
    isMonitoring = true;
    isEmergency = false;
    
    showScreen('monitoringScreen');
    statusIndicator.className = 'pulse active';
    statusText.textContent = 'Monitoring Active';

    if (config.voiceEnabled) initVoiceRecognition();
    if (config.shakeEnabled) window.addEventListener('devicemotion', handleMotion);
}

function stopMonitoring() {
    isMonitoring = false;
    showScreen('homeScreen');
    statusIndicator.className = 'pulse';
    statusText.textContent = 'System Idle';

    if (recognition) recognition.stop();
    window.removeEventListener('devicemotion', handleMotion);
}

function cancelEmergency() {
    isEmergency = false;
    
    // Stop MP3 Siren
    sirenAudio.pause();
    sirenAudio.currentTime = 0;
    
    // Stop Digital Siren
    stopDigitalSiren();
    
    // Stop recording simulation
    const recordPreview = document.getElementById('recordPreview');
    if (recordPreview.srcObject) {
        recordPreview.srcObject.getTracks().forEach(track => track.stop());
        recordPreview.srcObject = null;
    }
    recordPreview.style.display = 'none';
    clearInterval(recordingInterval);
    
    const recordingStatus = document.getElementById('recordingStatus');
    if (recordingStatus) {
        recordingStatus.classList.remove('recording-active');
    }
    
    stopMonitoring();
}

// --- Event Listeners ---

// Home Buttons
document.getElementById('activateBtn').addEventListener('click', () => {
    initAudioSystem(); // Warm up context
    requestPermissions();
});
document.getElementById('emergencyBtn').addEventListener('click', () => {
    initAudioSystem(); // Warm up context
    triggerEmergency();
});
document.getElementById('settingsBtn').addEventListener('click', () => showScreen('settingsScreen'));

// Monitoring Buttons
document.getElementById('deactivateBtn').addEventListener('click', stopMonitoring);

// Emergency Buttons
document.getElementById('cancelEmergencyBtn').addEventListener('click', cancelEmergency);

// Settings Buttons
document.getElementById('backBtn').addEventListener('click', () => showScreen('homeScreen'));

// Refresh Logs
document.getElementById('refreshLogsBtn').addEventListener('click', fetchLogsFromBackend);

// Test Siren Sound (For Debugging)
let isTestingSiren = false;
document.getElementById('testSirenBtn').addEventListener('click', (e) => {
    initAudioSystem(); // Resume context
    if (!isTestingSiren) {
        sirenAudio.play().catch(() => {});
        startDigitalSiren();
        e.currentTarget.innerHTML = '<i class="fas fa-volume-mute"></i> Stop Siren Test';
        e.currentTarget.classList.add('pulse-red');
        isTestingSiren = true;
    } else {
        sirenAudio.pause();
        sirenAudio.currentTime = 0;
        stopDigitalSiren();
        e.currentTarget.innerHTML = '<i class="fas fa-volume-up"></i> Test Siren Sound';
        e.currentTarget.classList.remove('pulse-red');
        isTestingSiren = false;
    }
});

// Add Contact Logic
document.querySelector('.add-btn').addEventListener('click', () => {
    const input = document.getElementById('contactInput');
    const number = input.value.trim();
    if (number) {
        config.emergencyContacts.push(number);
        renderContacts();
        input.value = '';
    }
});

function renderContacts() {
    const container = document.getElementById('contactList');
    container.innerHTML = config.emergencyContacts.map((num, i) => `
        <span class="badge">${num} <i class="fas fa-times" onclick="removeContact(${i})"></i></span>
    `).join('');
}

window.removeContact = (index) => {
    config.emergencyContacts.splice(index, 1);
    renderContacts();
};

/**
 * Fetches the permanent logs from our Node.js server.
 * Displays the last 5 emergency events in the Settings UI.
 */
async function fetchLogsFromBackend() {
    const container = document.getElementById('logsHistory');
    if (!container) return;
    
    try {
        // Fetch from Firebase (Newest first, limit to 5)
        const snapshot = await db.collection('emergency_logs')
                                .orderBy('serverTimestamp', 'desc')
                                .limit(5)
                                .get();
        
        if (snapshot.empty) {
            container.innerHTML = '<div style="color: #94a3b8; text-align: center; padding: 20px;">No Firebase logs found.</div>';
            return;
        }

        let htmlStr = "";
        snapshot.forEach(doc => {
            const log = doc.data();
            const timeStr = log.timestamp || "Unknown Time";
            const reasonStr = log.reason || "Manual SOS";
            const icon = reasonStr.includes("Manual") ? "fa-hand-pointer" : "fa-robot";
            
            htmlStr += `
                <div style="border-bottom: 1px solid rgba(255,255,255,0.1); padding: 10px 0; margin-bottom: 5px;">
                    <div style="display: flex; justify-content: space-between; font-size: 11px; color: #94a3b8;">
                        <span>${timeStr}</span>
                        <span style="color: #10b981;">🛡️ SECURE CLOUD</span>
                    </div>
                    <div style="color: #fff; font-weight: 600; font-size: 14px; margin-top: 5px; display: flex; align-items: center; gap: 8px;">
                        <i class="fas ${icon}" style="color: #00e0b3;"></i>
                        ${reasonStr}
                    </div>
                </div>
            `;
        });
        
        container.innerHTML = htmlStr;
        console.log("Settings Logs Updated via Firebase.");
    } catch (err) {
        console.error("Firebase Fetch Error:", err);
        container.innerHTML = '<div style="color: #ff4757; text-align: center; padding: 10px;">Cloud Sync Error</div>';
    }
}

// Custom Keyword Input
document.getElementById('keywordInput').addEventListener('change', (e) => {
    if (e.target.value) {
        config.distressKeywords = e.target.value.split(',').map(k => k.trim());
        console.log("Updated Keywords:", config.distressKeywords);
    }
});

// Initial Load
console.log("AI Guardian Initialized. Standing by.");
renderContacts(); // Show default contact badges (e.g. 911)

// Server Health Check & Initial Data Sync
fetch(`${SERVER_URL}/api/logs`)
    .then(() => {
        statusText.textContent = "System Connected to Backend";
        console.log("Successfully connected to AI Guardian Backend.");
        fetchLogsFromBackend(); // Force sync logs on startup
    })
    .catch((err) => {
        console.log("Backend not detected at", SERVER_URL);
        const container = document.getElementById('logsHistory');
        if(container) container.innerHTML = '<div class="log-entry">Running in Local-Only Mode.</div>';
    });
