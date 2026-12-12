import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Vote } from 'lucide-react'
import { Link } from 'react-router-dom'
import { api, type SupporterPollView } from '../lib/api'
import { useAuth } from '../lib/auth'
import { useT } from '../lib/i18n'

/**
 * Enquete do mês dos apoiadores (backend/accounts/polls.py): todos veem a pergunta, só quem apoia
 * vota (e pode trocar o voto até o fim do mês). As porcentagens aparecem depois de votar.
 */
export default function SupporterPoll() {
  const t = useT()
  const { user } = useAuth()
  const qc = useQueryClient()
  const poll = useQuery({ queryKey: ['supporter-poll', user?.id ?? 0], queryFn: api.supporterPoll, staleTime: 60_000 })
  const vote = useMutation({
    mutationFn: (option: number) => api.voteSupporterPoll(option),
    onSuccess: (r) => qc.setQueryData(['supporter-poll', user?.id ?? 0], r),
  })
  const p: SupporterPollView | null | undefined = poll.data?.poll
  if (!p) return null
  const total = p.counts?.reduce((a, b) => a + b, 0) ?? 0
  return (
    <section id="poll" className="space-y-3 rounded-xl border border-gold/40 bg-gradient-to-br from-gold/10 to-transparent p-5">
      <p className="flex items-center gap-2 text-xs font-semibold tracking-[0.2em] text-gold uppercase">
        <Vote className="h-4 w-4" aria-hidden /> {t('Supporters’ poll of the month')}
      </p>
      <h2 className="font-display text-2xl text-parchment">{p.question}</h2>
      <ul className="space-y-2">
        {p.options.map((option, i) => {
          const n = p.counts?.[i] ?? 0
          const pct = total ? Math.round((100 * n) / total) : 0
          const mine = p.voted === i
          return (
            <li key={option}>
              <button
                onClick={() => vote.mutate(i)}
                disabled={!p.can_vote || vote.isPending}
                className={`relative w-full overflow-hidden rounded-lg border px-3 py-2 text-left text-sm transition disabled:cursor-default ${
                  mine ? 'border-gold text-parchment' : 'border-line hover:border-gold/60'
                }`}
              >
                {p.counts && (
                  <span className="absolute inset-y-0 left-0 bg-gold/15" style={{ width: `${pct}%` }} aria-hidden />
                )}
                <span className="relative flex items-center gap-2">
                  {mine && <Check className="h-4 w-4 text-gold" aria-hidden />}
                  <span className="flex-1">{option}</span>
                  {p.counts && <span className="tabular-nums text-parchment/60">{pct}%</span>}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      <p className="text-xs text-parchment/55">
        {p.can_vote
          ? p.voted != null
            ? t('Vote counted ({n} so far). You can change it until the end of the month.', { n: total })
            : t('Choose one option. The result goes to #novidades on Discord when the month ends.')
          : user
            ? t('Only supporters and founders vote. Support any amount to choose what comes next.')
            : (
                <>
                  <Link to="/login" className="text-gold hover:underline">{t('Sign in')}</Link>{' '}
                  {t('and support to vote on what comes next.')}
                </>
              )}
      </p>
      {vote.isError && <p className="text-xs text-red-400">{t('Could not save your vote. Try again in a moment.')}</p>}
    </section>
  )
}
