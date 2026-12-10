/** Grupos de jogo: código do convite e mensagens de erro (códigos de playgroups/views.py) */
/** Código de um convite colado como link inteiro ou só o código */
export const inviteCode = (text: string) => text.trim().split('/').filter(Boolean).pop()?.toUpperCase() ?? ''

export function groupError(t: (s: string) => string, e: unknown) {
  const code = e instanceof Error ? e.message : ''
  return (
    {
      bad_name: t('Give the group a name (up to 40 characters).'),
      too_many_groups: t('You are already in 10 groups. Leave one first.'),
      group_full: t('This group is full.'),
    }[code] ?? (code && !/^[a-z_]+$/.test(code) ? code : t('Something went wrong. Try again.'))
  )
}
