<?php
// https://ib-fix.com/scramble  → the game
// https://ib-fix.com/scramble/ABCD → the game, straight into room ABCD
$site = 'https://israelb014.github.io/sentence-scramble/';
$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
$code = strtoupper(trim(preg_replace('#^.*/scramble/?#i', '', $path), '/'));
$target = preg_match('/^[A-HJ-NP-Z]{4}$/', $code) ? $site . '?room=' . $code : $site;
header('Cache-Control: no-store');
header('Location: ' . $target, true, 302);
exit;
