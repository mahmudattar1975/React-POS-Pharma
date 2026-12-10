<?php
// SPA fallback shim for hosts whose front server routes unknown paths to
// index.php (e.g. Cloudways WordPress-configured Nginx). Existing static
// files are served directly by the web server before PHP is reached, so
// this only handles "/" and client-side routes (/inventory, /reports, ...),
// returning the built app shell instead of a 404.
header('Content-Type: text/html; charset=UTF-8');
readfile(__DIR__ . '/index.html');
