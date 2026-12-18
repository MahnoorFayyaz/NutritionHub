const mongoose = require('mongoose');

let isConnected = false;
let reconnectTimer = null;
let listenersAttached = false;

// Disable query buffering globally so disconnected queries never hang
try {
  mongoose.set('bufferCommands', false);
} catch (e) {}

const scheduleReconnect = () => {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(async () => {
    reconnectTimer = null;
    if (mongoose.connection.readyState === 0) {
      await connectDB();
    }
  }, 10000);
  if (typeof reconnectTimer.unref === 'function') {
    reconnectTimer.unref();
  }
};

const attachConnectionListeners = () => {
  if (listenersAttached) return;
  listenersAttached = true;

  mongoose.connection.on('connected', () => {
    isConnected = true;
  });

  mongoose.connection.on('reconnected', () => {
    isConnected = true;
    console.log('[NutritionHub MongoDB] Reconnected successfully.');
  });

  mongoose.connection.on('disconnected', () => {
    isConnected = false;
    console.warn('[NutritionHub MongoDB Warning] Connection lost. Scheduling recovery check...');
    scheduleReconnect();
  });

  mongoose.connection.on('error', (err) => {
    isConnected = false;
    console.warn('[NutritionHub MongoDB Error]', err.message);
  });
};

const connectDB = async () => {
  attachConnectionListeners();
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/nutrisync';
  try {
    const conn = await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 2500,
      bufferCommands: false
    });
    isConnected = true;
    console.log(`[NutritionHub MongoDB] Connected successfully: ${conn.connection.host}`);
  } catch (error) {
    console.warn(`[NutritionHub MongoDB Warning] MongoDB not reachable at ${uri} (${error.message}).`);
    isConnected = false;
    scheduleReconnect();
  }
};

const getStatus = () => isConnected;
const isDBReady = () => isConnected && mongoose.connection.readyState === 1;

module.exports = { connectDB, getStatus, isDBReady };
