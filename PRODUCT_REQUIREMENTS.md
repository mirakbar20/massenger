# Product Requirements — Competitive Messenger Foundation

## Цель первой рабочей версии

Пользователь должен без инструкции войти в приложение, найти другого пользователя, открыть личный чат, отправить текст, фото, файл и voice, увидеть корректные статусы, закрыть приложение, открыть его снова и не потерять сообщения. При отсутствии сети сообщение должно попасть в outbox и отправиться ровно один раз после reconnect.

## P0 acceptance criteria

- Нет кнопок, которые только меняют UI и не завершают действие.
- Каждая операция имеет loading/success/empty/offline/error state.
- Повторное нажатие не создаёт дубликат.
- Вложения не отправляются до подтверждения server bucket и policy.
- Ошибка показывается у конкретного сообщения и допускает retry.
- RLS запрещает чтение и запись чужого чата.
- Fresh migration и upgrade migration дают одну и ту же canonical schema.
- Web и Android не используют несовместимый API для одной и той же media operation.

## P1 product direction

После P0 внедряются единый liquid-glass дизайн, группы с topics и moderation, каналы, communities, calls, privacy hardening и universal search. Каждая новая функция должна приносить завершённый пользовательский сценарий, а не только экран.

## Non-goals текущего релиза

- полноценная связь без интернета;
- modem/mesh/Bluetooth relay;
- платежи;
- публичное обещание E2EE без аудита;
- marketplace mini apps;
- косметическое увеличение APK без измеримого результата.
