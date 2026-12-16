import { useT } from '../../lib/i18n'
import { hotkeyHint, useHotkeys } from '../../lib/hotkeys'

/** Dica de tecla: escrita com a tecla padrão, mostra a que a pessoa escolheu (lib/hotkeys.ts) */
export function Hint({ k }: { k: string }) {
  return <>{hotkeyHint(useT(), k, useHotkeys())}</>
}
