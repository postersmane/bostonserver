#!/bin/bash
# SDH Dev Server — Quick Start
# Usage: ./start.sh /path/to/stripe-helper-extension

EXT_DIR="${1:-../stripe-helper-extension}"

echo "⚡ Starting SDH Dev Server..."
echo "   Extension: $EXT_DIR"

# Install deps if needed
if [ ! -d "node_modules" ]; then
  echo "   Installing dependencies..."
  npm install
fi

node server.js --ext-dir "$EXT_DIR" --port 7821
