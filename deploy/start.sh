#!/bin/sh
# Migrates, seeds an empty database once, then serves. The database lives in the `storage` volume.
set -e

if [ -f storage/app/database.sqlite ]; then
  inertia-ember-demo migrate --force -n
else
  inertia-ember-demo migrate --force --seed -n
fi

exec inertia-ember-demo serve
