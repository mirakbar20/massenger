// Применяет security-миграцию 202607180002 к вашему Supabase-проекту.
// Запуск (PowerShell):
//   $env:SUPABASE_ACCESS_TOKEN="sbp_ваш_токен"; node apply-migration.mjs
// После успешного применения файл можно удалить, а токен — отозвать.

import fs from 'fs';

const token = process.env.SUPABASE_ACCESS_TOKEN;
if (!token) {
  console.error('❌ Нет токена. Запустите:');
  console.error('   $env:SUPABASE_ACCESS_TOKEN="sbp_ВАШ_ТОКЕН"; node apply-migration.mjs');
  process.exit(1);
}
// A real personal access token is ASCII (sbp_ + hex). Catch the case where the
// example placeholder ("sbp_новый_токен") was pasted verbatim — its Cyrillic
// letters can't go into an HTTP header and would crash undici with a cryptic
// ByteString error.
if (!/^sbp_[\x21-\x7e]+$/.test(token)) {
  console.error('❌ Это не похоже на настоящий токен — похоже, вставлен пример.');
  console.error('   Создайте токен: https://supabase.com/dashboard/account/tokens');
  console.error('   Затем: $env:SUPABASE_ACCESS_TOKEN="sbp_НАСТОЯЩИЙ"; node apply-migration.mjs');
  console.error('   (токен начинается с sbp_ и состоит только из латинских букв и цифр)');
  process.exit(1);
}

const ref = 'ksbdutksktiwibwmllfx';
const sqlPath = new URL('./supabase/migrations/202607180002_security_hardening.sql', import.meta.url);
const sql = fs.readFileSync(sqlPath, 'utf8');

const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ query: sql }),
});

const text = await res.text();
if (res.ok) {
  console.log('✅ Security-миграция применена! HTTP', res.status);
  console.log(text.slice(0, 500));
} else {
  console.error('❌ Ошибка. HTTP', res.status);
  console.error(text.slice(0, 1500));
}
