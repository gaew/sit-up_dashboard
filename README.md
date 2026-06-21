# Sit-Up Challenge Dashboard

Real-time leaderboard dashboard for sit-up competitions powered by ESP32 devices communicating over MQTT.

## Features

- Live leaderboard ranked by completed sets → total reps → fastest time
- Gold / silver / bronze styling for top 3 players
- Active / Offline status per device (offline after 2 min silence)
- Auto-reconnecting WebSocket — no page refresh needed
- Summary stats: active devices, total players, total reps, total sets

## Architecture

```
ESP32 ──MQTT──► Mosquitto :1883 ──► Node.js bridge :3001 ──WS──► nginx :80 ──► Browser
```

- **Mosquitto** — MQTT broker (runs locally on the server)
- **server/server.js** — subscribes to `situp/#`, maintains device state, broadcasts leaderboard via WebSocket
- **index.html** — dashboard UI, connects via WebSocket through nginx proxy

## Requirements

- Node.js v18+
- Mosquitto MQTT broker
- nginx

## Setup

### 1. Install Node.js dependencies

```bash
cd server
npm install
```

### 2. Start the WebSocket bridge

```bash
node server.js
```

Or run as a systemd service (recommended):

```bash
sudo systemctl enable situp-dashboard
sudo systemctl start situp-dashboard
```

### 3. nginx configuration

Add these location blocks to your nginx server block:

```nginx
# Dashboard static files
location /sit-up_dashboard {
    alias /var/www/html/sit-up_dashboard;
    index index.html;
}

# WebSocket proxy to Node.js bridge
location /sit-up_dashboard/ws {
    proxy_pass http://127.0.0.1:3001;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "Upgrade";
    proxy_set_header Host $host;
    proxy_read_timeout 3600s;
    proxy_send_timeout 3600s;
}
```

## ESP32 MQTT Message Format

Publish to topic `situp/<device_id>` with a JSON payload:

```json
{
  "device_id": "ESP32_001",
  "player_name": "Alice",
  "total_reps": 150,
  "completed_sets": 5,
  "best_time": 42.5
}
```

| Field | Type | Description |
|---|---|---|
| `device_id` | string | Unique device / player ID |
| `player_name` | string | Display name on leaderboard |
| `total_reps` | number | Total sit-up reps completed |
| `completed_sets` | number | Number of completed sets |
| `best_time` | number | Best set time in seconds (lower = better) |

## Leaderboard Ranking

1. **Completed sets** — most sets ranked first
2. **Total reps** — tie-break by most reps
3. **Best set time** — tie-break by fastest time (seconds)

## Device Status

| Status | Condition |
|---|---|
| **Live** | Data received within the last 2 minutes |
| **Offline** | No data for 2 – 10 minutes |
| *(removed)* | No data for more than 10 minutes |
