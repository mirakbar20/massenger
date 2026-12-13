// Legal configuration. Replace every [PLACEHOLDER] and have the final text
// reviewed by a lawyer for your operating jurisdiction before launch.
//
// LEGAL_DOCS_READY stays false until the operator details and documents are
// reviewed. Registration is blocked in production builds while it is false.

export const LEGAL_DOCS_READY = false;
export const LEGAL_DOCS_VERSION = '2026-12-13';
export const LEGAL_LAST_UPDATED = '13 декабря 2026 года';
export const MINIMUM_AGE = 13;

export const LEGAL_OPERATOR = {
  legalName: '[УКАЖИТЕ ЮРИДИЧЕСКОЕ ЛИЦО / ИП]',
  registrationNumber: '[УКАЖИТЕ ИНН / РЕГ. НОМЕР]',
  address: '[УКАЖИТЕ ЮРИДИЧЕСКИЙ АДРЕС]',
  country: '[УКАЖИТЕ СТРАНУ РЕГИСТРАЦИИ]',
  contactEmail: '[УКАЖИТЕ EMAIL ДЛЯ ОБРАЩЕНИЙ]',
  dpoEmail: '[УКАЖИТЕ EMAIL ОТВЕТСТВЕННОГО ЗА ДАННЫЕ]',
  hosting: 'Supabase, регион ap-southeast-1 (Сингапур), с резервными копиями',
  governingLaw: '[УКАЖИТЕ ПРИМЕНИМОЕ ПРАВО И МЕСТО РАЗРЕШЕНИЯ СПОРОВ]',
} as const;
