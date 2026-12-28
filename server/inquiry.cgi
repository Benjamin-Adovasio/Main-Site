#!/bin/sh
set -eu
umask 077
set -a
. /etc/adovasio/inquiry.env
set +a
exec /usr/bin/python3 -I /opt/adovasio-inquiry/inquiry.py
