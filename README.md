# SDH Dev Server

Companion server for the Stripe Decline Helper Chrome Extension.
Enables Claude AI to read live logs, diagnose bugs, write fixes to disk, and reload the extension automatically.

## Setup

```bash
npm install
./start.sh /absolute/path/to/stripe-helper-extension
```

Or manually:
```bash
node server.js --ext-dir /path/to/stripe-helper-extension --port 7821
```

## Then open the Dev Panel

```
chrome-extension://YOUR_EXTENSION_ID/devpanel.html
```

## What it does

| Endpoint         | Description                                              |
|-----------------|----------------------------------------------------------|
| `WS /`          | Live log stream — receives events from extension          |
| `GET /status`   | Server health check                                       |
| `GET /files`    | Returns all extension source files for Claude to analyze  |
| `GET /logs`     | Returns buffered log history                              |
| `POST /log`     | Receives a log entry from extension                       |
| `POST /apply`   | Writes Claude-generated fix files to disk, triggers reload|

## Security

- Only binds to `127.0.0.1` (localhost only, not exposed to network)
- Only allows writes to whitelisted extension files
- Backs up original file before overwriting (`.bak` extension)
