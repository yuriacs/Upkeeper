/** Mensagens de erro dos grupos de jogo (o código vem do backend, playgroups/views.py) */
import { ApiError } from './api'
import type { useT } from './i18n'

const ERRORS: Record<string, string> = {
  bad_name: 'Give the group a name (up to 40 characters).',
  too_many_groups: 'You are already in 10 groups. Leave one first.',
  group_full: 'This group is full.',
  not_owner: 'Only the group owner can do that.',
  not_member: 'That player is not in the group.',
}

export const playgroupError = (t: ReturnType<typeof useT>, err: unknown) =>
  err instanceof ApiError
    ? err.status === 404
      ? t('Group not found. The invite may have changed.')
      : t(ERRORS[err.message] ?? err.message)
    : t('Something went wrong. Try again.')

