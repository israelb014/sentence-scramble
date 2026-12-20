<?php
// Crash-report relay for Sentence Scramble: browser → here → ntfy.sh.
// Needed because ntfy.sh answers 403 to any request that carries browser Sec-Fetch headers.
// Only the game's origin, small bodies, fixed topic, max 30 reports per IP per hour.
$topic = 'scramble-crash-3c578smk98h35fn5ql28';
$allowed = ['https://israelb014.github.io'];
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if (in_array($origin, $allowed, true)) {
  header('Access-Control-Allow-Origin: ' . $origin);
  header('Vary: Origin');
  header('Access-Control-Allow-Methods: POST, OPTIONS');
  header('Access-Control-Allow-Headers: Content-Type');
}
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') { http_response_code(204); exit; }
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST' || !in_array($origin, $allowed, true)) { http_response_code(403); exit('no'); }

$ip = hash('sha256', ($_SERVER['REMOTE_ADDR'] ?? '') . $topic);
$f = sys_get_temp_dir() . '/ss-crash-' . substr($ip, 0, 16);
$now = time();
$hits = array_filter(array_map('intval', @file($f, FILE_IGNORE_NEW_LINES) ?: []), fn($t) => $now - $t < 3600);
if (count($hits) >= 30) { http_response_code(429); exit('limit'); }
$hits[] = $now;
@file_put_contents($f, implode("\n", $hits));

$d = json_decode(substr(file_get_contents('php://input'), 0, 4000), true);
if (!is_array($d)) { http_response_code(400); exit('bad'); }
$body = json_encode([
  'topic' => $topic,
  'title' => mb_substr((string)($d['title'] ?? 'Sentence Scramble crash'), 0, 120),
  'message' => mb_substr((string)($d['message'] ?? ''), 0, 1800),
  'tags' => ['warning'],
]);
$ctx = stream_context_create(['http' => ['method' => 'POST', 'header' => "Content-Type: application/json\r\n", 'content' => $body, 'timeout' => 8, 'ignore_errors' => true]]);
$res = @file_get_contents('https://ntfy.sh/', false, $ctx);
http_response_code($res === false ? 502 : 200);
echo $res === false ? 'ntfy down' : 'ok';
