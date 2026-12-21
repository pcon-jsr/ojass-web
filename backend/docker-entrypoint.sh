#!/bin/sh
# Prepares the database, then starts whatever command the container was given.
set -e
python -m app.bootstrap
exec "$@"
