const mqtt = require('mqtt');
const WebSocket = require('ws');

const MQTT_BROKER = 'mqtt://localhost:1883';
const MQTT_TOPIC = 'situp/#';
const WS_PORT = 3001;
const INACTIVE_TIMEOUT_MS = 120_000; // 2 min no data → inactive
const PRUNE_TIMEOUT_MS = 600_000;    // 10 min no data → remove

// device_id → device state
const devices = new Map();

// ── MQTT ──────────────────────────────────────────────────────────────────────

const mqttClient = mqtt.connect(MQTT_BROKER);

mqttClient.on('connect', () => {
  console.log('[MQTT] Connected to broker');
  mqttClient.subscribe(MQTT_TOPIC, (err) => {
    if (err) console.error('[MQTT] Subscribe error:', err);
    else console.log('[MQTT] Subscribed to', MQTT_TOPIC);
  });
});

mqttClient.on('error', (err) => console.error('[MQTT] Error:', err));

mqttClient.on('message', (topic, payload) => {
  try {
    const data = JSON.parse(payload.toString());

    // device_id can come from the payload or the topic segment after "situp/"
    const deviceId = data.device_id || topic.replace(/^situp\//, '');

    const prev = devices.get(deviceId) || {};
    devices.set(deviceId, {
      device_id: deviceId,
      player_name: data.player_name || data.name || deviceId,
      total_reps:     Number(data.total_reps     ?? data.reps ?? prev.total_reps ?? 0),
      completed_sets: Number(data.completed_sets ?? data.sets ?? prev.completed_sets ?? 0),
      // best_time in seconds (lower = better); undefined means not recorded yet
      best_time:      data.best_time != null ? Number(data.best_time) : prev.best_time,
      current_reps:   Number(data.current_reps ?? 0),
      last_seen: Date.now(),
      status: 'active',
    });

    broadcast();
  } catch (e) {
    console.error('[MQTT] Bad payload on', topic, ':', e.message);
  }
});

// ── WebSocket ─────────────────────────────────────────────────────────────────

const wss = new WebSocket.Server({ port: WS_PORT });
console.log('[WS] Listening on port', WS_PORT);

wss.on('connection', (ws) => {
  console.log('[WS] Client connected');
  ws.send(buildPacket());
  ws.on('error', () => {});
});

function buildPacket() {
  const now = Date.now();
  const list = [];

  for (const [, dev] of devices) {
    const age = now - dev.last_seen;
    if (age > PRUNE_TIMEOUT_MS) continue; // skip stale entries silently
    list.push({
      ...dev,
      status: age > INACTIVE_TIMEOUT_MS ? 'inactive' : 'active',
    });
  }

  // Sort: completed_sets DESC → total_reps DESC → best_time ASC (faster wins)
  list.sort((a, b) => {
    if (b.completed_sets !== a.completed_sets) return b.completed_sets - a.completed_sets;
    if (b.total_reps !== a.total_reps)         return b.total_reps - a.total_reps;
    const ta = a.best_time ?? Infinity;
    const tb = b.best_time ?? Infinity;
    return ta - tb;
  });

  return JSON.stringify({
    type: 'leaderboard',
    active_count: list.filter(d => d.status === 'active').length,
    total_count: list.length,
    data: list,
    timestamp: now,
  });
}

function broadcast() {
  const packet = buildPacket();
  for (const ws of wss.clients) {
    if (ws.readyState === WebSocket.OPEN) ws.send(packet);
  }
}

// Periodic push: refresh status flags & prune stale devices
setInterval(() => {
  const now = Date.now();
  for (const [id, dev] of devices) {
    if (now - dev.last_seen > PRUNE_TIMEOUT_MS) devices.delete(id);
  }
  broadcast();
}, 5_000);
