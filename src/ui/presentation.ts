import { formatRubles, kopecks } from '../domain/money';

export function money(value: string): string {
  return `${formatRubles(kopecks(value))} ₽`;
}

export function date(value: string): string {
  const [year, month, day] = value.split('-');
  return `${day}.${month}.${year}`;
}

export function errorText(error: unknown): string {
  const code = error instanceof Error ? error.message : 'UNKNOWN_ERROR';
  if (code.includes('PDF_NO_TEXT_LAYER')) return 'Не удалось извлечь текст. Выберите текстовую выписку, а не скан.';
  if (code.includes('PDF_TEMPLATE_UNSUPPORTED')) return 'Этот шаблон выписки пока не поддерживается. Выберите выписку Сбербанка или Рокетбанка.';
  if (code.includes('IMPORT_WARNINGS_NOT_ACCEPTED')) return 'Подтвердите проверку расхождений перед импортом.';
  if (code.includes('IMPORT_CONFLICTS_NOT_RESOLVED')) return 'Выберите версию для каждой конфликтующей операции.';
  if (code.includes('PDF_WORKER_FAILED')) return 'Не удалось обработать PDF. Попробуйте открыть файл ещё раз.';
  if (code.includes('UPDATE_IN_PROGRESS')) return 'Дождитесь завершения текущей операции перед обновлением.';
  if (code.includes('INCOMPATIBLE_APP_SHELL_ROLLBACK')) return 'Эта версия приложения не поддерживает текущую схему данных. Откат заблокирован.';
  if (code.includes('BACKUP_AUTH_FAILED')) return 'Не удалось проверить парольную фразу или целостность копии.';
  if (code.includes('BACKUP_SCHEMA_UNSUPPORTED')) return 'Версия резервной копии не поддерживается.';
  if (code.includes('BACKUP_CHECKSUM_MISMATCH')) return 'Контрольные суммы резервной копии не совпали.';
  if (/STRUCTURE|OPERATION|TOTALS|PDF_PARSE/.test(code)) return 'Структура файла отличается от поддерживаемой выписки. Данные не изменены.';
  return 'Не удалось выполнить операцию. Локальные данные сохранены.';
}
